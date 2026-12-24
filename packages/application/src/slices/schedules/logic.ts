import { createHash } from "node:crypto";
import {
  type AccountSnapshot,
  type AllocationPolicy,
  type AllocationRecognition,
  type AllocationSchedule,
  type AllocationScheduleRevision,
  type BookState,
  type DerivationRecord,
  CUMULATIVE_ALLOCATION_ALGORITHM_VERSION,
  ExactDecimal,
  ExactRational,
  type QuantizationPolicy,
  createAllocationSchedule,
  derivationId,
  evidenceId,
  hashCanonical,
  instant,
  localDate,
  policyId,
  quantize,
  semanticVersion,
  actorId,
} from "@rastrata/kernel";
import { ApplicationError } from "../../errors.ts";
import { formatMoney, parseMoney } from "../../money.ts";
import { bookView } from "../../reports/ledger.ts";
import type { ScheduleKind, ScheduleMeta } from "./store.ts";

export type ScheduleFrequency = "monthly" | "quarterly" | "annual";
export type ScheduleMethod = "straightLine" | "decliningBalance";
export type ScheduleStatus = "active" | "completed" | "revised" | "terminated" | "disposed";
export type ScheduleInstallmentStatus = "posted" | "due" | "upcoming" | "superseded";

/** Deterministic 36-char UUID derived from a parent operationId + tag so chained actions are
 * idempotent on retry and satisfy `retainAction`'s UUID check. */
export function derivedUuid(operationId: string, tag: string): string {
  const bytes = createHash("sha256").update(`${operationId}:${tag}`).digest();
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function moneyToRational(amount: string): ExactRational {
  const cents = parseMoney(amount);
  return ExactRational.of(cents, 100n);
}

export function moneyToDecimal(amount: string): ExactDecimal {
  const cents = parseMoney(amount);
  return ExactDecimal.of(cents, 2n);
}

export function decimalToMoney(value: ExactDecimal): string {
  const scale = Number(value.scale);
  if (scale === 2) return formatMoney(value.coefficient);
  const scaleDiff = 2 - scale;
  if (scaleDiff > 0) return formatMoney(value.coefficient * 10n ** BigInt(scaleDiff));
  const divisor = 10n ** BigInt(-scaleDiff);
  return formatMoney(value.coefficient / divisor);
}

export function rationalToMoney(value: ExactRational, qp: QuantizationPolicy): string {
  const q = quantize(value, qp);
  return decimalToMoney(q.amount);
}

export function parseDecliningRate(raw: string | undefined): ExactRational | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const trimmed = raw.trim();
  if (!/^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?)$/.test(trimmed)) {
    throw new ApplicationError(
      "invalid_input",
      "Declining balance rate must be a decimal between 0 and 1 (for example, 0.25 for 25%).",
    );
  }
  const [whole = "0", frac = ""] = trimmed.split(".");
  const scale = 10n ** BigInt(frac.length);
  const numerator = BigInt(whole) * scale + BigInt(frac || "0");
  if (numerator <= 0n || numerator > scale) {
    throw new ApplicationError(
      "invalid_input",
      "Declining balance rate must be greater than 0 and at most 1.",
    );
  }
  return ExactRational.of(numerator, scale);
}

export function nextDay(isoDate: string): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

export function buildEvidence(
  idTag: string,
  sourceRecordId: string,
  observedAt: string,
): DerivationRecord["evidence"][number] {
  return {
    id: evidenceId(idTag),
    sourceSystem: "rastrata-schedules",
    sourceRecordId,
    observedAt: instant(observedAt),
    contentHash: hashCanonical({ sourceSystem: "rastrata-schedules", sourceRecordId, observedAt }),
  };
}

export function buildDerivation(
  policy: AllocationPolicy,
  tag: string,
  recordedAt: string,
  evidence: readonly DerivationRecord["evidence"][number][],
  actor: string,
): DerivationRecord {
  return {
    id: derivationId(`sched-deriv-${tag}`),
    policyId: policy.id,
    policyVersion: policy.version,
    algorithmVersion: policy.algorithmVersion,
    inputHash: hashCanonical({ policyId: policy.id, tag, recordedAt }),
    actorId: actorId(actor),
    state: "approved",
    recordedAt: instant(recordedAt),
    evidence,
  };
}

export function allocationPolicyIdFor(input: {
  readonly method: ScheduleMethod;
  readonly frequency: ScheduleFrequency;
  readonly allocationAccountId: string;
  readonly contraAccountId: string;
  readonly decliningRate?: ExactRational | undefined;
}): ReturnType<typeof policyId> {
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        method: input.method,
        frequency: input.frequency,
        allocationAccountId: input.allocationAccountId,
        contraAccountId: input.contraAccountId,
        decliningRate: input.decliningRate
          ? `${input.decliningRate.numerator}/${input.decliningRate.denominator}`
          : null,
      }),
    )
    .digest("hex")
    .slice(0, 16);
  return policyId(`alloc-${digest}`);
}

export function findMatchingAllocationPolicy(
  state: BookState,
  input: {
    readonly method: ScheduleMethod;
    readonly frequency: ScheduleFrequency;
    readonly allocationAccountId: string;
    readonly contraAccountId: string;
    readonly decliningRate?: ExactRational | undefined;
  },
): AllocationPolicy | undefined {
  return state.accountingPolicySnapshot.policies.find(
    (policy): policy is AllocationPolicy =>
      policy.kind === "allocationSchedule" &&
      policy.postingAlgorithm === "cumulative-posted-allocation-v1" &&
      policy.algorithmVersion === CUMULATIVE_ALLOCATION_ALGORITHM_VERSION &&
      policy.method === input.method &&
      policy.frequency === input.frequency &&
      policy.convention === "fullPeriod" &&
      policy.allocationAccountId === input.allocationAccountId &&
      policy.contraAccountId === input.contraAccountId &&
      ((input.decliningRate === undefined && policy.decliningRate === undefined) ||
        (input.decliningRate !== undefined &&
          policy.decliningRate !== undefined &&
          input.decliningRate.equals(policy.decliningRate))),
  );
}

export function buildAllocationPolicy(
  state: BookState,
  input: {
    readonly method: ScheduleMethod;
    readonly frequency: ScheduleFrequency;
    readonly allocationAccountId: string;
    readonly contraAccountId: string;
    readonly decliningRate?: ExactRational | undefined;
  },
): AllocationPolicy {
  const qp = state.quantizationPolicies[0];
  if (!qp) throw new ApplicationError("book_not_configured", "Book has no quantization policy");
  const allocAccount = state.admissionSnapshot.accounts.find(
    (a) => a.id === input.allocationAccountId,
  );
  const contraAccount = state.admissionSnapshot.accounts.find(
    (a) => a.id === input.contraAccountId,
  );
  if (!allocAccount)
    throw new ApplicationError(
      "account_not_found",
      "Allocation account (debited each period) not found",
      404,
    );
  if (!contraAccount)
    throw new ApplicationError(
      "account_not_found",
      "Contra account (credited each period) not found",
      404,
    );
  if (allocAccount.id === contraAccount.id)
    throw new ApplicationError(
      "invalid_input",
      "The two accounts on a schedule must be different.",
    );

  const pid = allocationPolicyIdFor(input);
  return {
    id: pid,
    version: semanticVersion("1.0.0"),
    bookId: state.identity.bookId,
    algorithmVersion: CUMULATIVE_ALLOCATION_ALGORITHM_VERSION,
    postingAlgorithm: "cumulative-posted-allocation-v1",
    validFrom: instant("2000-01-01T00:00:00Z"),
    quantizationPolicy: qp,
    kind: "allocationSchedule",
    method: input.method,
    frequency: input.frequency,
    convention: "fullPeriod",
    ...(input.decliningRate ? { decliningRate: input.decliningRate } : {}),
    allocationAccountId: allocAccount.id,
    contraAccountId: contraAccount.id,
    capability: {
      feature: "allocationSchedule",
      status: "supported",
      implementationVersion: CUMULATIVE_ALLOCATION_ALGORITHM_VERSION,
      verificationEvidenceIds: [evidenceId("allocation-policy-v1")],
      admittedCombinations: [
        { method: input.method, frequency: input.frequency, convention: "fullPeriod" },
      ],
    },
  };
}

export function previewSchedulePlan(
  state: BookState,
  input: {
    readonly amount: string;
    readonly residualValue?: string | undefined;
    readonly startsOn: string;
    readonly endsOn: string;
    readonly frequency: ScheduleFrequency;
    readonly method: ScheduleMethod;
    readonly decliningRate?: string | undefined;
  },
) {
  const qp = state.quantizationPolicies[0];
  if (!qp) throw new ApplicationError("book_not_configured", "Book has no quantization policy");
  const sourceBasis = moneyToRational(input.amount);
  const residualValue = moneyToRational(input.residualValue ?? "0.00");
  if (sourceBasis.isZero() || sourceBasis.isNegative()) {
    throw new ApplicationError("invalid_input", "Amount must be greater than 0.00.");
  }
  if (residualValue.isNegative() || residualValue.compare(sourceBasis) > 0) {
    throw new ApplicationError(
      "invalid_input",
      "Salvage value cannot be negative or larger than the total amount.",
    );
  }
  if (input.startsOn > input.endsOn) {
    throw new ApplicationError("invalid_input", "Start date must be on or before the end date.");
  }
  const decliningRate =
    input.method === "decliningBalance" ? parseDecliningRate(input.decliningRate) : undefined;
  if (input.method === "decliningBalance" && !decliningRate) {
    throw new ApplicationError(
      "invalid_input",
      "Declining balance schedules require an annual rate between 0 and 1.",
    );
  }

  // Pick any two distinct accounts from the book solely for pure math preview.
  const firstAccount = state.admissionSnapshot.accounts[0];
  const secondAccount = state.admissionSnapshot.accounts[1];
  if (!firstAccount || !secondAccount) {
    throw new ApplicationError("book_not_configured", "Book requires at least two accounts.");
  }
  const policy: AllocationPolicy = {
    id: policyId("preview-allocation-policy"),
    version: semanticVersion("1.0.0"),
    bookId: state.identity.bookId,
    algorithmVersion: CUMULATIVE_ALLOCATION_ALGORITHM_VERSION,
    postingAlgorithm: "cumulative-posted-allocation-v1",
    validFrom: instant("2000-01-01T00:00:00Z"),
    quantizationPolicy: qp,
    kind: "allocationSchedule",
    method: input.method,
    frequency: input.frequency,
    convention: "fullPeriod",
    ...(decliningRate ? { decliningRate } : {}),
    allocationAccountId: firstAccount.id,
    contraAccountId: secondAccount.id,
    capability: {
      feature: "allocationSchedule",
      status: "supported",
      implementationVersion: CUMULATIVE_ALLOCATION_ALGORITHM_VERSION,
      verificationEvidenceIds: [evidenceId("preview-policy")],
      admittedCombinations: [
        { method: input.method, frequency: input.frequency, convention: "fullPeriod" },
      ],
    },
  };
  const now = "2026-01-01T00:00:00Z";
  const ev = buildEvidence("preview-ev", "preview", now);
  const calc = createAllocationSchedule([policy], state.identity.bookId, {
    id: "preview-schedule" as AllocationSchedule["id"],
    policyId: policy.id,
    policyVersion: policy.version,
    governedAt: instant(now),
    sourceBasis,
    residualValue,
    startsOn: localDate(input.startsOn),
    endsOn: localDate(input.endsOn),
    derivation: buildDerivation(policy, "preview", now, [ev], "preview"),
  });
  if (calc.disposition === "rejected") {
    throw new ApplicationError(
      "invalid_input",
      calc.diagnostics[0]?.message ?? "Could not build schedule plan.",
    );
  }
  const effect = calc.draft.effects.find((item) => item.type === "allocationSchedule");
  if (effect?.type !== "allocationSchedule" || !effect.value.postingPlan) {
    throw new ApplicationError("invalid_input", "Could not build schedule plan.");
  }

  const totalCents = parseMoney(input.amount);
  const residualCents = parseMoney(input.residualValue ?? "0.00");
  const allocableCents = totalCents - residualCents;
  let cumulativeCents = 0n;
  const installments = effect.value.postingPlan.installments.map((item) => {
    const amountStr = decimalToMoney(item.postedAmount);
    const amountCents = parseMoney(amountStr);
    cumulativeCents += amountCents;
    return {
      ordinal: Number(item.ordinal),
      accountingDate: item.accountingDate as string,
      amount: amountStr,
      cumulative: formatMoney(cumulativeCents),
      remaining: formatMoney(allocableCents - cumulativeCents),
    };
  });

  return {
    currency: state.identity.functionalCommodityId as string,
    sourceBasis: formatMoney(totalCents),
    residualValue: formatMoney(residualCents),
    allocableTotal: formatMoney(allocableCents),
    count: installments.length,
    installments,
  };
}

function accountRef(accounts: Map<string, AccountSnapshot>, id: string) {
  const found = accounts.get(id);
  return {
    id,
    code: found?.code ?? id,
    name: found?.name ?? id,
    role: (found?.role ?? "expense") as AccountSnapshot["role"],
  };
}

function inferKind(
  allocationAccount: AccountSnapshot | undefined,
  contraAccount: AccountSnapshot | undefined,
): ScheduleKind {
  if (allocationAccount?.role === "liability" || contraAccount?.role === "income") {
    return "deferredRevenue";
  }
  if (
    allocationAccount?.name.toLowerCase().includes("depreciation") ||
    contraAccount?.name.toLowerCase().includes("depreciation") ||
    contraAccount?.name.toLowerCase().includes("accumulated")
  ) {
    return "depreciation";
  }
  return "prepaid";
}

export interface ProjectedScheduleDetail {
  readonly schedule: {
    readonly id: string;
    readonly name: string;
    readonly kind: ScheduleKind;
    readonly status: ScheduleStatus;
    readonly frequency: ScheduleFrequency;
    readonly method: ScheduleMethod;
    readonly currency: string;
    readonly startsOn: string;
    readonly endsOn: string;
    readonly sourceBasis: string;
    readonly residualValue: string;
    readonly allocableTotal: string;
    readonly recognizedAmount: string;
    readonly remainingAmount: string;
    readonly installmentAmount: string;
    readonly installmentCount: number;
    readonly recognizedCount: number;
    readonly dueCount: number;
    readonly dueAmount: string;
    readonly nextDueDate: string | null;
    readonly allocationAccount: {
      readonly id: string;
      readonly code: string;
      readonly name: string;
      readonly role: AccountSnapshot["role"];
    };
    readonly contraAccount: {
      readonly id: string;
      readonly code: string;
      readonly name: string;
      readonly role: AccountSnapshot["role"];
    };
    readonly sourceJournalId: string | null;
    readonly sourcePostingId: string | null;
    readonly notes: string | null;
    readonly successorScheduleId: string | null;
    readonly predecessorScheduleId: string | null;
  };
  readonly installments: readonly {
    readonly ordinal: number;
    readonly accountingDate: string;
    readonly amount: string;
    readonly status: ScheduleInstallmentStatus;
    readonly recognitionId: string | null;
    readonly journalId: string | null;
  }[];
  readonly revisions: readonly {
    readonly id: string;
    readonly kind: AllocationScheduleRevision["kind"];
    readonly effectiveOn: string;
    readonly recognizedToDate: string;
    readonly carryingAmount: string;
    readonly revisedResidualValue: string;
    readonly adjustmentAmount: string | null;
    readonly successorScheduleId: string | null;
    readonly journalId: string | null;
  }[];
}

/** What a schedule is called and what kind it is: what the person gave it, or for a schedule made without
 * them, its source entry's description and the kind its accounts say. */
function nameAndKind(
  sched: AllocationSchedule,
  meta: ScheduleMeta | undefined,
  accounts: Map<string, AccountSnapshot>,
  view: ReturnType<typeof bookView>,
): { readonly name: string; readonly kind: ScheduleKind } {
  const allocAcc = accounts.get(sched.policy.allocationAccountId as string);
  const contraAcc = accounts.get(sched.policy.contraAccountId as string);
  const sourceJournalId = sched.source?.journalId as string | undefined;
  const sourceJournal = sourceJournalId ? view.find(sourceJournalId) : undefined;
  return {
    name:
      meta?.name ??
      (sourceJournal?.journal.narration?.trim() || `${allocAcc?.name ?? "Allocation"} schedule`),
    kind: meta?.kind ?? inferKind(allocAcc, contraAcc),
  };
}

/** Every schedule's name and kind, by its id, as the schedules list says them. */
export function scheduleNames(
  state: BookState,
  metaMap: Map<string, ScheduleMeta>,
): Map<string, { readonly name: string; readonly kind: ScheduleKind }> {
  const accounts = new Map(state.admissionSnapshot.accounts.map((a) => [a.id as string, a]));
  const view = bookView(state);
  return new Map(
    state.accountingState.allocationSchedules.map((sched) => [
      sched.id as string,
      nameAndKind(sched, metaMap.get(sched.id as string), accounts, view),
    ]),
  );
}

export function projectSchedules(
  state: BookState,
  metaMap: Map<string, ScheduleMeta>,
  asOfDate: string,
): ProjectedScheduleDetail[] {
  const qp = state.quantizationPolicies[0];
  if (!qp) {
    throw new ApplicationError("book_not_configured", "Book has no quantization policy.");
  }
  const accounts = new Map(state.admissionSnapshot.accounts.map((a) => [a.id as string, a]));
  const view = bookView(state);
  const currency = state.identity.functionalCommodityId as string;

  const recognitionsBySchedule = new Map<string, Map<bigint, AllocationRecognition>>();
  for (const rec of state.accountingState.allocationRecognitions) {
    const sid = rec.scheduleId as string;
    let map = recognitionsBySchedule.get(sid);
    if (!map) {
      map = new Map();
      recognitionsBySchedule.set(sid, map);
    }
    map.set(rec.ordinal, rec);
  }

  const revisionsByOriginal = new Map<string, AllocationScheduleRevision[]>();
  const predecessorBySuccessor = new Map<string, string>();
  for (const rev of state.accountingState.allocationScheduleRevisions) {
    const orig = rev.originalScheduleId as string;
    const list = revisionsByOriginal.get(orig) ?? [];
    list.push(rev);
    revisionsByOriginal.set(orig, list);
    if (rev.successorScheduleId) {
      predecessorBySuccessor.set(rev.successorScheduleId as string, orig);
    }
  }

  return state.accountingState.allocationSchedules.map((sched) => {
    const sid = sched.id as string;
    const meta = metaMap.get(sid);
    const { name, kind } = nameAndKind(sched, meta, accounts, view);
    const notes = meta?.notes ?? null;
    const recs = recognitionsBySchedule.get(sid) ?? new Map<bigint, AllocationRecognition>();
    const revs = revisionsByOriginal.get(sid) ?? [];
    const primaryRevision = revs[0];

    const planByOrdinal = new Map(
      (sched.postingPlan?.installments ?? []).map((item) => [item.ordinal, item.postedAmount]),
    );

    let recognizedCents = 0n;
    let dueCount = 0;
    let dueCents = 0n;
    let nextDueDate: string | null = null;
    let activeInstallmentsRemaining = 0;

    const installments = sched.installments.map((inst) => {
      const planned = planByOrdinal.get(inst.ordinal);
      const amountStr = planned ? decimalToMoney(planned) : rationalToMoney(inst.amount, qp);
      const amountCents = parseMoney(amountStr);
      const rec = recs.get(inst.ordinal);
      const superseded =
        primaryRevision !== undefined &&
        (primaryRevision.kind === "disposal" ||
          primaryRevision.kind === "termination" ||
          inst.accountingDate >= primaryRevision.effectiveOn);

      let status: ScheduleInstallmentStatus;
      let recognitionId: string | null = null;
      let journalId: string | null = null;

      if (rec) {
        status = "posted";
        recognitionId = rec.id as string;
        const jid = `${rec.id}-journal`;
        journalId = view.find(jid) ? jid : null;
        recognizedCents += amountCents;
      } else if (superseded) {
        status = "superseded";
      } else if (inst.accountingDate <= asOfDate) {
        status = "due";
        dueCount += 1;
        dueCents += amountCents;
        activeInstallmentsRemaining += 1;
        if (nextDueDate === null || inst.accountingDate < nextDueDate) {
          nextDueDate = inst.accountingDate as string;
        }
      } else {
        status = "upcoming";
        activeInstallmentsRemaining += 1;
        if (nextDueDate === null || inst.accountingDate < nextDueDate) {
          nextDueDate = inst.accountingDate as string;
        }
      }

      return {
        ordinal: Number(inst.ordinal),
        accountingDate: inst.accountingDate as string,
        amount: amountStr,
        status,
        recognitionId,
        journalId,
      };
    });

    const sourceBasisStr = rationalToMoney(sched.sourceBasis, qp);
    const residualStr = rationalToMoney(sched.residualValue, qp);
    const allocableCents = parseMoney(sourceBasisStr) - parseMoney(residualStr);
    const remainingCents =
      primaryRevision !== undefined
        ? 0n
        : allocableCents > recognizedCents
          ? allocableCents - recognizedCents
          : 0n;

    let status: ScheduleStatus;
    if (primaryRevision) {
      if (primaryRevision.kind === "disposal") status = "disposed";
      else if (primaryRevision.kind === "termination") status = "terminated";
      else status = "revised";
    } else if (activeInstallmentsRemaining === 0) {
      status = "completed";
    } else {
      status = "active";
    }

    const firstDate = (sched.installments[0]?.accountingDate as string | undefined) ?? asOfDate;
    const lastDate =
      (sched.installments[sched.installments.length - 1]?.accountingDate as string | undefined) ??
      firstDate;
    const firstAmount = installments[0]?.amount ?? "0.00";

    const revisions = revs.map((rev) => {
      const revJournalId = `${rev.id}-journal`;
      return {
        id: rev.id as string,
        kind: rev.kind,
        effectiveOn: rev.effectiveOn as string,
        recognizedToDate: rationalToMoney(rev.postedRecognizedToDate ?? rev.recognizedToDate, qp),
        carryingAmount: rationalToMoney(
          rev.postedCarryingAmountAtRevision ?? rev.carryingAmountAtRevision,
          qp,
        ),
        revisedResidualValue: rationalToMoney(rev.revisedResidualValue, qp),
        adjustmentAmount: rev.bookedAdjustment
          ? decimalToMoney(rev.bookedAdjustment.amount)
          : rev.exactAdjustmentAmount
            ? rationalToMoney(rev.exactAdjustmentAmount, qp)
            : null,
        successorScheduleId: (rev.successorScheduleId as string | undefined) ?? null,
        journalId: view.find(revJournalId) ? revJournalId : null,
      };
    });

    const frequency: ScheduleFrequency =
      sched.policy.frequency === "quarterly" || sched.policy.frequency === "annual"
        ? sched.policy.frequency
        : "monthly";
    const method: ScheduleMethod =
      sched.policy.method === "decliningBalance" ? "decliningBalance" : "straightLine";

    return {
      schedule: {
        id: sid,
        name,
        kind,
        status,
        frequency,
        method,
        currency,
        startsOn: firstDate,
        endsOn: lastDate,
        sourceBasis: sourceBasisStr,
        residualValue: residualStr,
        allocableTotal: formatMoney(allocableCents),
        recognizedAmount: formatMoney(recognizedCents),
        remainingAmount: formatMoney(remainingCents),
        installmentAmount: firstAmount,
        installmentCount: installments.length,
        recognizedCount: recs.size,
        dueCount,
        dueAmount: formatMoney(dueCents),
        nextDueDate: status === "active" ? nextDueDate : null,
        allocationAccount: accountRef(accounts, sched.policy.allocationAccountId as string),
        contraAccount: accountRef(accounts, sched.policy.contraAccountId as string),
        sourceJournalId: (sched.source?.journalId as string | undefined) ?? null,
        sourcePostingId:
          (sched.source?.postingId as string | undefined) ??
          (sched.sourcePostingId as string | undefined) ??
          null,
        notes,
        successorScheduleId: (primaryRevision?.successorScheduleId as string | undefined) ?? null,
        predecessorScheduleId: predecessorBySuccessor.get(sid) ?? null,
      },
      installments,
      revisions,
    };
  });
}
