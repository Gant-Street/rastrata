import {
  type AllocationSchedule,
  type AllocationScheduleChangeKind,
  type BookCommand,
  BOOK_COMMAND_PROTOCOL_VERSION,
  ExactDecimal,
  ExactRational,
  allocationRecognitionId,
  allocationScheduleId,
  allocationScheduleRevisionId,
  canonicalPostingReferenceId,
  commandId,
  createCanonicalPostingReference,
  effectKey,
  instant,
  journalId,
  localDate,
  postingId,
  resolveJournal,
  sealCommand,
  type JournalTransaction,
  type ResolvedTransaction,
} from "@rastrata/kernel";
import { readAccountTags } from "../../account-tags.ts";
import { describePrincipal } from "../../agent/principal.ts";
import { ApplicationError } from "../../errors.ts";
import { calendarCoverage } from "../../calendar/kernel-calendar.ts";
import { formatMoney, parseMoney } from "../../money.ts";
import { bookView, ledgerView } from "../../reports/ledger.ts";
import { linksOf } from "../../reports/ledger-links.ts";
import type { SliceHandlers } from "../types.ts";
import {
  buildAllocationPolicy,
  buildDerivation,
  buildEvidence,
  derivedUuid,
  findMatchingAllocationPolicy,
  moneyToRational,
  nextDay,
  parseDecliningRate,
  previewSchedulePlan,
  projectSchedules,
  type ScheduleFrequency,
  type ScheduleMethod,
} from "./logic.ts";
import { canBeDrawnFrom, type SpreadAccount, spreadLines } from "./source.ts";
import { schedulesStore, type ScheduleKind } from "./store.ts";

function sanitizeOptional(text: string | undefined, max: number): string | null {
  if (text === undefined) return null;
  const trimmed = text.trim();
  return trimmed === "" ? null : trimmed.slice(0, max);
}

function committerFor(by: string, operation: string) {
  return { by, operation };
}

/** Monotonic ISO instant for kernel command timestamps (`issuedAt <= completedAt <= committedAt`),
 * always at or after the book's latest committed revision so tests with custom clocks never collide
 * with wall-clock setup timestamps. */
function monotonicCommandInstant(state: {
  readonly revisions?: readonly { readonly committedAt?: string }[];
}): string {
  const wall = new Date().toISOString();
  const last = state.revisions?.[state.revisions.length - 1]?.committedAt;
  if (!last || wall >= last) return wall;
  return new Date(Date.parse(last) + 1000).toISOString();
}

export const schedulesHandlers: SliceHandlers = {
  "schedules.list": async (input, { service }) => {
    const raw = input as {
      status?: "active" | "completed" | "revised" | "all";
      throughOn?: string;
    };
    const asOf = raw.throughOn ?? service.today();
    const filter = raw.status ?? "all";
    const { aggregate } = await service.readAggregate();
    const store = schedulesStore(service);
    const projected = projectSchedules(aggregate.state, store.list(), asOf);

    const activeCount = projected.filter((item) => item.schedule.status === "active").length;
    let dueCount = 0;
    let dueCents = 0n;
    let totalRemainingCents = 0n;
    for (const item of projected) {
      if (item.schedule.status === "active") {
        dueCount += item.schedule.dueCount;
        dueCents += parseMoney(item.schedule.dueAmount);
        totalRemainingCents += parseMoney(item.schedule.remainingAmount);
      }
    }

    const filtered = projected
      .filter((item) => {
        if (filter === "all") return true;
        if (filter === "active") return item.schedule.status === "active";
        if (filter === "completed") return item.schedule.status === "completed";
        return (
          item.schedule.status === "revised" ||
          item.schedule.status === "terminated" ||
          item.schedule.status === "disposed"
        );
      })
      .sort((a, b) => {
        if (a.schedule.dueCount !== b.schedule.dueCount)
          return b.schedule.dueCount - a.schedule.dueCount;
        if (a.schedule.status === "active" && b.schedule.status !== "active") return -1;
        if (a.schedule.status !== "active" && b.schedule.status === "active") return 1;
        return a.schedule.name.localeCompare(b.schedule.name);
      });

    return {
      asOf,
      currency: aggregate.state.identity.functionalCommodityId as string,
      activeCount,
      dueCount,
      dueAmount: formatMoney(dueCents),
      totalRemaining: formatMoney(totalRemainingCents),
      schedules: filtered.map((item) => item.schedule),
    };
  },

  "schedules.get": async (input, { service }) => {
    const raw = input as { scheduleId: string; throughOn?: string };
    const asOf = raw.throughOn ?? service.today();
    const { aggregate } = await service.readAggregate();
    const store = schedulesStore(service);
    const projected = projectSchedules(aggregate.state, store.list(), asOf);
    const found = projected.find((item) => item.schedule.id === raw.scheduleId);
    if (!found) {
      throw new ApplicationError("not_found", "Schedule not found.", 404);
    }
    return found;
  },

  "schedules.preview": async (input, { service }) => {
    const raw = input as {
      amount: string;
      residualValue?: string;
      startsOn: string;
      endsOn: string;
      frequency?: ScheduleFrequency;
      method?: ScheduleMethod;
      decliningRate?: string;
    };
    const { aggregate } = await service.readAggregate();
    return previewSchedulePlan(aggregate.state, {
      amount: raw.amount,
      residualValue: raw.residualValue,
      startsOn: raw.startsOn,
      endsOn: raw.endsOn,
      frequency: raw.frequency ?? "monthly",
      method: raw.method ?? "straightLine",
      decliningRate: raw.decliningRate,
    });
  },

  "schedules.create": async (input, { service, operationId, access }) => {
    const by = describePrincipal(access.principal);
    if (!operationId)
      throw new ApplicationError("invalid_operation_id", "Operation identity required");
    const raw = input as {
      name: string;
      kind: ScheduleKind;
      allocationAccountId: string;
      contraAccountId: string;
      startsOn: string;
      endsOn: string;
      residualValue?: string;
      frequency?: ScheduleFrequency;
      method?: ScheduleMethod;
      decliningRate?: string;
      notes?: string;
      sourceJournalId?: string;
      sourcePostingId?: string;
      sourceBasis?: string;
      basisAccountId?: string;
      counterpartyAccountId?: string;
      purchaseDate?: string;
    };

    return service.retainAsyncRequest(operationId, "schedules.create", raw, async () => {
      const name = raw.name.trim();
      const frequency: ScheduleFrequency = raw.frequency ?? "monthly";
      const method: ScheduleMethod = raw.method ?? "straightLine";
      const decliningRate =
        method === "decliningBalance" ? parseDecliningRate(raw.decliningRate) : undefined;
      if (method === "decliningBalance" && !decliningRate) {
        throw new ApplicationError(
          "invalid_input",
          "Declining balance schedules require an annual rate between 0 and 1.",
        );
      }
      if (raw.startsOn > raw.endsOn) {
        throw new ApplicationError(
          "invalid_input",
          "Start date must be on or before the end date.",
        );
      }

      // Validate schedule account existence and accounting roles before writing any source journal
      // or allocation policy, so swapped debit/credit accounts fail cleanly with no partial writes.
      const initialAggregate = (await service.readAggregate()).aggregate;
      const accounts = initialAggregate.state.admissionSnapshot.accounts;
      const allocAccount = accounts.find((a) => a.id === raw.allocationAccountId);
      const contraAccount = accounts.find((a) => a.id === raw.contraAccountId);
      if (!allocAccount) {
        throw new ApplicationError(
          "account_not_found",
          "Allocation account (debited each period) not found.",
          404,
        );
      }
      if (!contraAccount) {
        throw new ApplicationError(
          "account_not_found",
          "Contra account (credited each period) not found.",
          404,
        );
      }
      if (allocAccount.id === contraAccount.id) {
        throw new ApplicationError(
          "invalid_input",
          "The two accounts on a schedule must be different.",
        );
      }
      const basisAccount = raw.basisAccountId
        ? accounts.find((a) => a.id === raw.basisAccountId)
        : undefined;
      if (raw.basisAccountId && !basisAccount) {
        throw new ApplicationError(
          "account_not_found",
          "Basis balance-sheet account not found.",
          404,
        );
      }
      if (raw.kind === "deferredRevenue") {
        if (allocAccount.role !== "liability" || contraAccount.role !== "income") {
          throw new ApplicationError(
            "invalid_input",
            `For deferredRevenue schedules, allocationAccountId is debited each period and must be a liability account (got ${allocAccount.code} ${allocAccount.name}, role "${allocAccount.role}"), and contraAccountId is credited each period and must be an income account (got ${contraAccount.code} ${contraAccount.name}, role "${contraAccount.role}").`,
          );
        }
        if (basisAccount && basisAccount.role !== "liability") {
          throw new ApplicationError(
            "invalid_input",
            `For deferredRevenue schedules, basisAccountId must be a liability account (got ${basisAccount.code} ${basisAccount.name}, role "${basisAccount.role}").`,
          );
        }
      } else {
        if (allocAccount.role !== "expense" || contraAccount.role !== "asset") {
          throw new ApplicationError(
            "invalid_input",
            `For ${raw.kind} schedules, allocationAccountId is debited each period and must be an expense account (got ${allocAccount.code} ${allocAccount.name}, role "${allocAccount.role}"), and contraAccountId is credited each period and must be an asset account (got ${contraAccount.code} ${contraAccount.name}, role "${contraAccount.role}").`,
          );
        }
        if (basisAccount && basisAccount.role !== "asset") {
          throw new ApplicationError(
            "invalid_input",
            `For ${raw.kind} schedules, basisAccountId must be an asset account (got ${basisAccount.code} ${basisAccount.name}, role "${basisAccount.role}").`,
          );
        }
      }

      // What a schedule draws from has to be there to draw (source.ts). Checked before anything is written.
      const tags = readAccountTags(service.store);
      const today = service.today();
      const accountOf = (accountId: string): SpreadAccount | undefined => {
        const account = accounts.find((a) => a.id === accountId);
        return (
          account && {
            name: account.name,
            role: account.role,
            tags: tags.tagsFor(account.id, today),
          }
        );
      };
      const drawnFrom = raw.kind === "deferredRevenue" ? allocAccount : contraAccount;
      for (const account of [drawnFrom, basisAccount]) {
        const held = account && accountOf(account.id);
        if (held && !canBeDrawnFrom(raw.kind, held)) {
          throw new ApplicationError(
            "invalid_input",
            `${held.name} can't be spread over months. Choose a prepaid, equipment or deferred revenue account.`,
          );
        }
      }

      const committer = committerFor(by, "schedules.create");
      const nowIso = new Date().toISOString();
      const schedId = allocationScheduleId(`sched-${operationId}`);

      // Step 1: Ensure source posting exists (either already posted or created atomically first).
      let resolvedSourceJournalId = raw.sourceJournalId;
      let resolvedSourcePostingId = raw.sourcePostingId;

      if (resolvedSourceJournalId) {
        const state = initialAggregate.state;
        const source = bookView(state).find(resolvedSourceJournalId);
        if (!source) {
          throw new ApplicationError("not_found", "Source journal entry not found.", 404);
        }
        if (linksOf(state.corrections).naming([source.journal.id]).length > 0) {
          throw new ApplicationError(
            "invalid_input",
            "A reversed entry, or a reversal, can't be spread over months.",
          );
        }
        const lines = source.journal.postings.map((posting) => ({
          postingId: posting.id as string,
          accountId: posting.accountId as string,
          debit: !posting.bookValue.amount.toRational().isNegative(),
          amount: posting.bookValue.amount.toRational().abs(),
        }));
        if (
          resolvedSourcePostingId &&
          !lines.some((l) => l.postingId === resolvedSourcePostingId)
        ) {
          throw new ApplicationError(
            "not_found",
            "The specified posting was not found on that journal entry.",
            404,
          );
        }
        // A prepaid cost and unearned revenue draw on the very account the entry put them in. Equipment is
        // written down against another account, so any asset the entry bought will do unless one is named.
        const wanted =
          raw.kind === "deferredRevenue"
            ? raw.allocationAccountId
            : raw.kind === "prepaid"
              ? raw.contraAccountId
              : raw.basisAccountId;
        const fitting = spreadLines(raw.kind, lines, accountOf).filter(
          (l) =>
            (wanted === undefined || l.accountId === wanted) &&
            (resolvedSourcePostingId === undefined || l.postingId === resolvedSourcePostingId),
        );
        const stated = raw.sourceBasis ? moneyToRational(raw.sourceBasis) : undefined;
        const chosen = fitting.find((l) => stated && l.amount.equals(stated)) ?? fitting[0];
        if (!chosen) {
          const name = (wanted && accountOf(wanted)?.name) || "an asset account";
          throw new ApplicationError(
            "invalid_input",
            `Only an amount this entry put into ${name} can be spread over months.`,
          );
        }
        if (
          state.accountingState.allocationSchedules.some(
            (s) => s.id !== schedId && s.source?.postingId === chosen.postingId,
          )
        ) {
          throw new ApplicationError("invalid_input", "This amount already has a schedule.");
        }
        resolvedSourcePostingId = chosen.postingId;
      }

      if (!resolvedSourceJournalId) {
        if (!raw.sourceBasis || !raw.counterpartyAccountId) {
          throw new ApplicationError(
            "invalid_input",
            "Provide either an existing transaction (sourceJournalId) or a total amount and payment account (sourceBasis and counterpartyAccountId).",
          );
        }
        const basisAmountCents = parseMoney(raw.sourceBasis);
        if (basisAmountCents <= 0n) {
          throw new ApplicationError("invalid_input", "Total amount must be greater than 0.00.");
        }
        const purchaseDate = raw.purchaseDate ?? raw.startsOn;
        await service.ensureCalendarCovers(
          purchaseDate,
          "input.purchaseDate",
          committer,
          operationId,
        );

        const defaultBasisAccountId =
          raw.basisAccountId ??
          (raw.kind === "deferredRevenue" ? raw.allocationAccountId : raw.contraAccountId);
        if (defaultBasisAccountId === raw.counterpartyAccountId) {
          throw new ApplicationError(
            "invalid_input",
            "The balance-sheet account and payment account must be different.",
          );
        }

        const sourceActionId = derivedUuid(operationId, "source-journal");
        const srcJournalId = journalId(`sched-src-${operationId}`);
        const basisPostingId = postingId(`sched-src-${operationId}-basis`);
        const counterPostingId = postingId(`sched-src-${operationId}-counter`);

        const sourceBasisRaw = raw.sourceBasis;
        const sourceReceipt = await service.executeAction(
          sourceActionId,
          "postScheduleSource",
          {
            scheduleOperationId: operationId,
            name,
            purchaseDate,
            basisAccountId: defaultBasisAccountId,
            counterpartyAccountId: raw.counterpartyAccountId,
            amount: sourceBasisRaw,
          },
          (state): BookCommand => {
            const qp = state.quantizationPolicies[0];
            if (!qp) {
              throw new ApplicationError("book_not_configured", "Book has no quantization policy.");
            }
            const commodity = state.identity.functionalCommodityId;
            const amountRat = moneyToRational(sourceBasisRaw);
            const basisPositive = raw.kind !== "deferredRevenue";
            const basisValue = basisPositive ? amountRat : amountRat.negate();
            const counterValue = basisPositive ? amountRat.negate() : amountRat;
            const basisDec = ExactDecimal.of(
              basisPositive ? basisAmountCents : -basisAmountCents,
              2n,
            );
            const counterDec = ExactDecimal.of(
              basisPositive ? -basisAmountCents : basisAmountCents,
              2n,
            );

            const journal: JournalTransaction = {
              id: srcJournalId,
              bookId: state.identity.bookId,
              functionalCommodityId: commodity,
              kind: "ordinary",
              economicAt: instant(`${purchaseDate}T12:00:00Z`),
              accountingDate: localDate(purchaseDate),
              recordedAt: instant(nowIso),
              narration: name,
              postings: [
                {
                  id: basisPostingId,
                  ordinal: 0n,
                  accountId:
                    defaultBasisAccountId as JournalTransaction["postings"][number]["accountId"],
                  units: {
                    commodityId: commodity,
                    canonicalNumber: basisValue,
                  },
                  bookValue: {
                    functionalCommodityId: commodity,
                    amount: basisDec,
                  },
                  dimensionMemberIds: [],
                },
                {
                  id: counterPostingId,
                  ordinal: 1n,
                  accountId:
                    raw.counterpartyAccountId as JournalTransaction["postings"][number]["accountId"],
                  units: {
                    commodityId: commodity,
                    canonicalNumber: counterValue,
                  },
                  bookValue: {
                    functionalCommodityId: commodity,
                    amount: counterDec,
                  },
                  dimensionMemberIds: [],
                },
              ],
            };
            const resolved = resolveJournal(journal, state.policies, state.identity.ownerId, qp, [
              basisValue,
              counterValue,
            ]);
            if (Array.isArray(resolved)) {
              throw new ApplicationError(
                "invalid_input",
                resolved[0]?.message ?? "Could not record source entry for schedule.",
              );
            }
            const cmdNow = monotonicCommandInstant(state);
            return sealCommand({
              id: commandId(sourceActionId),
              type: "postJournal",
              protocolVersion: BOOK_COMMAND_PROTOCOL_VERSION,
              bookId: state.identity.bookId,
              expectedBookRevision: state.bookRevision,
              actorId: service.commandActor,
              issuedAt: instant(cmdNow),
              completedAt: instant(cmdNow),
              committedAt: instant(cmdNow),
              resolved: resolved as ResolvedTransaction,
            });
          },
          false,
          committer,
        );
        if (sourceReceipt.disposition !== "committed") {
          throw new ApplicationError(
            "invalid_input",
            "diagnostics" in sourceReceipt
              ? (sourceReceipt.diagnostics[0] ?? "Could not record source entry for schedule.")
              : "Could not record source entry for schedule.",
          );
        }
        resolvedSourceJournalId = srcJournalId as string;
        resolvedSourcePostingId = basisPostingId as string;
      }

      // Step 2: Adopt cumulative AllocationPolicy if the book does not already have a matching one.
      let { aggregate } = await service.readAggregate();
      let policy = findMatchingAllocationPolicy(aggregate.state, {
        method,
        frequency,
        allocationAccountId: raw.allocationAccountId,
        contraAccountId: raw.contraAccountId,
        decliningRate,
      });

      if (!policy) {
        const builtPolicy = buildAllocationPolicy(aggregate.state, {
          method,
          frequency,
          allocationAccountId: raw.allocationAccountId,
          contraAccountId: raw.contraAccountId,
          decliningRate,
        });
        const policyActionId = derivedUuid(operationId, "adopt-policy");
        const policyReceipt = await service.executeAction(
          policyActionId,
          "adoptAllocationPolicy",
          {
            scheduleOperationId: operationId,
            policyId: builtPolicy.id,
            method,
            frequency,
            allocationAccountId: raw.allocationAccountId,
            contraAccountId: raw.contraAccountId,
          },
          (state): BookCommand => {
            const latestDate = ledgerView(state).latestJournalDate;
            const effectiveOn = latestDate
              ? nextDay(latestDate)
              : calendarCoverage(state.periods).startsOn;
            const cmdNow = monotonicCommandInstant(state);
            return sealCommand({
              id: commandId(policyActionId),
              type: "replaceConfiguration",
              protocolVersion: BOOK_COMMAND_PROTOCOL_VERSION,
              bookId: state.identity.bookId,
              expectedBookRevision: state.bookRevision,
              expectedConfigurationRevision: state.configurationRevision,
              actorId: service.commandActor,
              issuedAt: instant(cmdNow),
              completedAt: instant(cmdNow),
              committedAt: instant(cmdNow),
              effectiveOn: localDate(effectiveOn),
              periods: state.periods,
              admissionSnapshot: state.admissionSnapshot,
              policies: state.policies,
              quantizationPolicies: state.quantizationPolicies,
              accountingPolicies: [...state.accountingPolicySnapshot.policies, builtPolicy],
            });
          },
          false,
          committer,
        );
        if (policyReceipt.disposition !== "committed") {
          throw new ApplicationError(
            "invalid_input",
            "diagnostics" in policyReceipt
              ? (policyReceipt.diagnostics[0] ?? "Could not adopt allocation policy.")
              : "Could not adopt allocation policy.",
          );
        }
        aggregate = (await service.readAggregate()).aggregate;
        policy = findMatchingAllocationPolicy(aggregate.state, {
          method,
          frequency,
          allocationAccountId: raw.allocationAccountId,
          contraAccountId: raw.contraAccountId,
          decliningRate,
        });
        if (!policy) {
          throw new ApplicationError(
            "internal_error",
            "Adopted allocation policy was not found.",
            500,
          );
        }
      }

      // Step 3: Commit createAllocationSchedule linked to the canonical source posting.
      if (!resolvedSourceJournalId) {
        throw new ApplicationError("not_found", "Source journal entry not found.", 404);
      }
      const booked = bookView(aggregate.state).find(resolvedSourceJournalId);
      if (!booked) {
        throw new ApplicationError("not_found", "Source journal entry not found.", 404);
      }
      const sourcePosting = booked.journal.postings.find((p) => p.id === resolvedSourcePostingId);
      if (!sourcePosting) {
        throw new ApplicationError(
          "not_found",
          "The specified posting was not found on that journal entry.",
          404,
        );
      }
      const sourceBasis = sourcePosting.bookValue.amount.toRational().abs();
      const residualValue = moneyToRational(raw.residualValue ?? "0.00");
      if (residualValue.isNegative() || residualValue.compare(sourceBasis) > 0) {
        throw new ApplicationError(
          "invalid_input",
          "Salvage value cannot be negative or greater than the source amount.",
        );
      }

      const createActionId = derivedUuid(operationId, "create-schedule");
      const adoptedPolicy = policy;
      const ev = buildEvidence(`sched-ev-${operationId}`, booked.journal.id as string, nowIso);
      const deriv = buildDerivation(adoptedPolicy, `create-${operationId}`, nowIso, [ev], by);
      const sourceRef = createCanonicalPostingReference(
        canonicalPostingReferenceId(`sched-ref-${operationId}`),
        aggregate.state.identity.bookId,
        booked.journal.id,
        sourcePosting,
        effectKey(booked.effectKey),
      );

      const createReceipt = await service.executeAction(
        createActionId,
        "createAllocationSchedule",
        {
          scheduleId: schedId,
          policyId: adoptedPolicy.id,
          sourceJournalId: booked.journal.id,
          sourcePostingId: sourcePosting.id,
          startsOn: raw.startsOn,
          endsOn: raw.endsOn,
          residualValue: raw.residualValue ?? "0.00",
        },
        (state): BookCommand => {
          const cmdNow = monotonicCommandInstant(state);
          return sealCommand({
            id: commandId(createActionId),
            type: "createAllocationSchedule",
            protocolVersion: BOOK_COMMAND_PROTOCOL_VERSION,
            bookId: state.identity.bookId,
            expectedBookRevision: state.bookRevision,
            actorId: service.commandActor,
            issuedAt: instant(cmdNow),
            completedAt: instant(cmdNow),
            committedAt: instant(cmdNow),
            request: {
              id: schedId,
              policyId: adoptedPolicy.id,
              policyVersion: adoptedPolicy.version,
              governedAt: instant(cmdNow),
              source: sourceRef,
              sourceBasis,
              residualValue,
              startsOn: localDate(raw.startsOn),
              endsOn: localDate(raw.endsOn),
              derivation: deriv,
            },
          });
        },
        false,
        committer,
      );

      if (createReceipt.disposition !== "committed") {
        throw new ApplicationError(
          "invalid_input",
          "diagnostics" in createReceipt
            ? (createReceipt.diagnostics[0] ?? "Could not create allocation schedule.")
            : "Could not create allocation schedule.",
        );
      }

      const store = schedulesStore(service);
      store.upsert({
        scheduleId: schedId as string,
        name,
        kind: raw.kind,
        notes: sanitizeOptional(raw.notes, 500),
        createdAt: nowIso,
      });

      const updated = (await service.readAggregate()).aggregate;
      const detail = projectSchedules(updated.state, store.list(), service.today()).find(
        (item) => item.schedule.id === (schedId as string),
      );
      if (!detail) {
        throw new ApplicationError("internal_error", "Created schedule could not be loaded.", 500);
      }
      return detail;
    });
  },

  "schedules.recognize": async (input, { service, operationId, access }) => {
    const by = describePrincipal(access.principal);
    if (!operationId)
      throw new ApplicationError("invalid_operation_id", "Operation identity required");
    const raw = input as {
      scheduleId?: string;
      ordinal?: number;
      throughOn?: string;
    };

    return service.retainAsyncRequest(operationId, "schedules.recognize", raw, async () => {
      const throughOn = raw.throughOn ?? service.today();
      const committer = committerFor(by, "schedules.recognize");
      const nowIso = new Date().toISOString();
      const store = schedulesStore(service);
      const { aggregate } = await service.readAggregate();
      const projected = projectSchedules(aggregate.state, store.list(), throughOn);
      const scheduleMap = new Map<string, AllocationSchedule>(
        aggregate.state.accountingState.allocationSchedules.map((s) => [s.id as string, s]),
      );

      const candidates: {
        scheduleId: string;
        scheduleName: string;
        ordinal: number;
        accountingDate: string;
        amount: string;
        schedule: AllocationSchedule;
      }[] = [];

      for (const item of projected) {
        if (raw.scheduleId && item.schedule.id !== raw.scheduleId) continue;
        if (item.schedule.status !== "active") continue;
        const kernelSched = scheduleMap.get(item.schedule.id);
        if (!kernelSched) continue;
        for (const inst of item.installments) {
          if (inst.status === "posted" || inst.status === "superseded") continue;
          if (raw.ordinal !== undefined) {
            if (inst.ordinal !== raw.ordinal) continue;
          } else if (inst.accountingDate > throughOn) {
            continue;
          }
          candidates.push({
            scheduleId: item.schedule.id,
            scheduleName: item.schedule.name,
            ordinal: inst.ordinal,
            accountingDate: inst.accountingDate,
            amount: inst.amount,
            schedule: kernelSched,
          });
        }
      }

      // Order chronologically by accountingDate, then scheduleId, then ordinal.
      candidates.sort(
        (a, b) =>
          a.accountingDate.localeCompare(b.accountingDate) ||
          a.scheduleId.localeCompare(b.scheduleId) ||
          a.ordinal - b.ordinal,
      );

      const posted: {
        scheduleId: string;
        scheduleName: string;
        ordinal: number;
        accountingDate: string;
        amount: string;
        recognitionId: string;
        journalId: string;
      }[] = [];
      const skipped: {
        scheduleId: string;
        scheduleName: string;
        ordinal: number;
        accountingDate: string;
        code: string;
        message: string;
      }[] = [];
      let totalCents = 0n;

      for (const candidate of candidates) {
        try {
          await service.ensureCalendarCovers(
            candidate.accountingDate,
            "input.throughOn",
            committer,
            operationId,
          );
        } catch (cause) {
          skipped.push({
            scheduleId: candidate.scheduleId,
            scheduleName: candidate.scheduleName,
            ordinal: candidate.ordinal,
            accountingDate: candidate.accountingDate,
            code: cause instanceof ApplicationError ? cause.code : "calendar_error",
            message: cause instanceof Error ? cause.message : "Could not cover installment date.",
          });
          continue;
        }

        const actionId = derivedUuid(
          operationId,
          `rec:${candidate.scheduleId}:${candidate.ordinal}`,
        );
        const recId = allocationRecognitionId(`rec-${actionId}`);
        const ev = buildEvidence(
          `rec-ev-${actionId}`,
          `${candidate.scheduleId}#${candidate.ordinal}`,
          nowIso,
        );
        const deriv = buildDerivation(
          candidate.schedule.policy,
          `rec-${actionId}`,
          nowIso,
          [ev],
          by,
        );

        const receipt = await service.executeAction(
          actionId,
          "recognizeScheduledAllocation",
          {
            scheduleId: candidate.scheduleId,
            ordinal: candidate.ordinal,
            accountingDate: candidate.accountingDate,
          },
          (state): BookCommand => {
            const cmdNow = monotonicCommandInstant(state);
            return sealCommand({
              id: commandId(actionId),
              type: "recognizeScheduledAllocation",
              protocolVersion: BOOK_COMMAND_PROTOCOL_VERSION,
              bookId: state.identity.bookId,
              expectedBookRevision: state.bookRevision,
              actorId: service.commandActor,
              issuedAt: instant(cmdNow),
              completedAt: instant(cmdNow),
              committedAt: instant(cmdNow),
              request: {
                id: recId,
                scheduleId: candidate.schedule.id,
                ordinal: BigInt(candidate.ordinal),
                governedAt: instant(cmdNow),
                derivation: deriv,
              },
            });
          },
          false,
          committer,
        );

        if (receipt.disposition === "committed") {
          totalCents += parseMoney(candidate.amount);
          posted.push({
            scheduleId: candidate.scheduleId,
            scheduleName: candidate.scheduleName,
            ordinal: candidate.ordinal,
            accountingDate: candidate.accountingDate,
            amount: candidate.amount,
            recognitionId: recId as string,
            journalId: `${recId}-journal`,
          });
        } else {
          const message =
            "diagnostics" in receipt
              ? (receipt.diagnostics[0] ?? "Installment could not be posted.")
              : "Installment could not be posted.";
          skipped.push({
            scheduleId: candidate.scheduleId,
            scheduleName: candidate.scheduleName,
            ordinal: candidate.ordinal,
            accountingDate: candidate.accountingDate,
            code: "recognition_refused",
            message: message.slice(0, 500),
          });
        }
      }

      return {
        throughOn,
        currency: aggregate.state.identity.functionalCommodityId as string,
        postedCount: posted.length,
        totalAmount: formatMoney(totalCents),
        posted,
        skipped,
      };
    });
  },

  "schedules.revise": async (input, { service, operationId, access }) => {
    const by = describePrincipal(access.principal);
    if (!operationId)
      throw new ApplicationError("invalid_operation_id", "Operation identity required");
    const raw = input as {
      scheduleId: string;
      kind: AllocationScheduleChangeKind;
      effectiveOn: string;
      revisedEndsOn?: string;
      revisedResidualValue?: string;
      impairmentAmount?: string;
      reason?: string;
    };

    return service.retainAsyncRequest(operationId, "schedules.revise", raw, async () => {
      const committer = committerFor(by, "schedules.revise");
      const nowIso = new Date().toISOString();
      const store = schedulesStore(service);
      await service.ensureCalendarCovers(
        raw.effectiveOn,
        "input.effectiveOn",
        committer,
        operationId,
      );

      const { aggregate } = await service.readAggregate();
      const state = aggregate.state;
      const original = state.accountingState.allocationSchedules.find(
        (s) => (s.id as string) === raw.scheduleId,
      );
      if (!original) {
        throw new ApplicationError("not_found", "Schedule not found.", 404);
      }

      const recognitions = state.accountingState.allocationRecognitions.filter(
        (r) => r.scheduleId === original.id,
      );
      const priorRecognitionIds = recognitions.map((r) => r.id);

      const postedRecognized = recognitions.reduce((acc, rec) => {
        const planned = original.postingPlan?.installments.find((i) => i.ordinal === rec.ordinal);
        const exact = original.installments.find((i) => i.ordinal === rec.ordinal);
        return acc.add(
          planned ? planned.postedAmount.toRational() : (exact?.amount ?? ExactRational.zero()),
        );
      }, ExactRational.zero());
      const effectiveCarrying = original.sourceBasis.subtract(postedRecognized);

      const revisedResidualValue =
        raw.kind === "disposal" || raw.kind === "termination"
          ? ExactRational.zero()
          : moneyToRational(raw.revisedResidualValue ?? "0.00");

      let exactAdjustmentAmount: ExactRational | undefined;
      if (raw.kind === "disposal" || raw.kind === "termination") {
        if (!effectiveCarrying.isZero()) {
          exactAdjustmentAmount = effectiveCarrying.negate();
        }
      } else if (raw.kind === "impairment") {
        if (!raw.impairmentAmount) {
          throw new ApplicationError("invalid_input", "Impairment requires an impairment amount.");
        }
        const imp = moneyToRational(raw.impairmentAmount);
        if (imp.isZero() || imp.isNegative()) {
          throw new ApplicationError(
            "invalid_input",
            "Impairment amount must be greater than 0.00.",
          );
        }
        exactAdjustmentAmount = imp.negate();
      }

      const afterAdjustment = effectiveCarrying.add(exactAdjustmentAmount ?? ExactRational.zero());
      const successorRequired =
        raw.kind === "estimateChange" ||
        (raw.kind === "impairment" && revisedResidualValue.compare(afterAdjustment) < 0);

      if (successorRequired && !raw.revisedEndsOn) {
        throw new ApplicationError(
          "invalid_input",
          "Revising a schedule requires a revised end date.",
        );
      }

      const actionId = derivedUuid(operationId, "revise-schedule");
      const revId = allocationScheduleRevisionId(`rev-${actionId}`);
      const successorId = successorRequired
        ? allocationScheduleId(`sched-succ-${actionId}`)
        : undefined;
      const ev = buildEvidence(
        `rev-ev-${actionId}`,
        raw.reason?.trim() || `${raw.kind}:${raw.scheduleId}`,
        nowIso,
      );
      const deriv = buildDerivation(original.policy, `rev-${actionId}`, nowIso, [ev], by);

      const receipt = await service.executeAction(
        actionId,
        "reviseAllocationSchedule",
        {
          scheduleId: raw.scheduleId,
          kind: raw.kind,
          effectiveOn: raw.effectiveOn,
          revisedEndsOn: raw.revisedEndsOn ?? null,
          revisedResidualValue: raw.revisedResidualValue ?? "0.00",
          impairmentAmount: raw.impairmentAmount ?? null,
        },
        (currentState): BookCommand => {
          const cmdNow = monotonicCommandInstant(currentState);
          return sealCommand({
            id: commandId(actionId),
            type: "reviseAllocationSchedule",
            protocolVersion: BOOK_COMMAND_PROTOCOL_VERSION,
            bookId: currentState.identity.bookId,
            expectedBookRevision: currentState.bookRevision,
            actorId: service.commandActor,
            issuedAt: instant(cmdNow),
            completedAt: instant(cmdNow),
            committedAt: instant(cmdNow),
            request: {
              id: revId,
              kind: raw.kind,
              effectiveOn: localDate(raw.effectiveOn),
              policyEffectiveAt: instant(cmdNow),
              ...(exactAdjustmentAmount !== undefined
                ? { generatedEffectKey: effectKey(`${actionId}:journal:0`) }
                : {}),
              originalScheduleId: original.id,
              priorRecognitionIds,
              policyId: original.policy.id,
              policyVersion: original.policy.version,
              revisedResidualValue,
              ...(exactAdjustmentAmount !== undefined ? { exactAdjustmentAmount } : {}),
              ...(successorId !== undefined ? { successorScheduleId: successorId } : {}),
              ...(successorRequired && raw.revisedEndsOn
                ? { revisedEndsOn: localDate(raw.revisedEndsOn) }
                : {}),
              evidence: [ev],
              derivation: deriv,
            },
          });
        },
        false,
        committer,
      );

      if (receipt.disposition !== "committed") {
        throw new ApplicationError(
          "invalid_input",
          "diagnostics" in receipt
            ? (receipt.diagnostics[0] ?? "Could not revise allocation schedule.")
            : "Could not revise allocation schedule.",
        );
      }

      if (successorId) {
        const origMeta = store.get(raw.scheduleId);
        store.upsert({
          scheduleId: successorId as string,
          name: origMeta ? origMeta.name : "Revised schedule",
          kind: origMeta ? origMeta.kind : "prepaid",
          notes: sanitizeOptional(raw.reason, 500) ?? origMeta?.notes ?? null,
          createdAt: nowIso,
        });
      }

      const updated = (await service.readAggregate()).aggregate;
      const projected = projectSchedules(updated.state, store.list(), service.today());
      const schedule = projected.find((item) => item.schedule.id === raw.scheduleId);
      const revision = schedule?.revisions.find((item) => item.id === (revId as string));
      const successor = successorId
        ? (projected.find((item) => item.schedule.id === (successorId as string)) ?? null)
        : null;

      if (!schedule || !revision) {
        throw new ApplicationError("internal_error", "Revised schedule could not be loaded.", 500);
      }
      return { schedule, revision, successor };
    });
  },
};
