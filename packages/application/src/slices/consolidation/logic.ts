import { createHash } from "node:crypto";
import {
  type AccountId,
  type BookId,
  type BookState,
  type CommodityId,
  type ConsolidationAccountMapping,
  type ConsolidationElimination,
  type ConsolidationPolicy,
  type ConsolidationSource,
  type ConsolidationTranslationRule,
  type ConsolidationValuationPolicy,
  type ContentHash,
  type DerivationRecord,
  ExactRational,
  accountId,
  actorId,
  bookId,
  commodityId,
  compileConsolidation,
  consolidationCompilationId,
  derivationId,
  evidenceId,
  hashAccountingPolicyArtifact,
  hashCanonical,
  instant,
  localDate,
  policyId,
  postingId,
  semanticVersion,
} from "@rastrata/kernel";
import type { AccountTagMap } from "../../account-tags.ts";
import { ApplicationError } from "../../errors.ts";
import { formatMoney, parseMoney } from "../../money.ts";
import { compileCoreReports } from "../../reports.ts";
import { detailPlaces, placeDetailRows } from "../../reports/details.ts";
import { costOfGoodsSoldAccounts } from "../../reports/statements.ts";

export interface SourceAccountSnapshot {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly role: string;
  readonly periodSigned: string;
  readonly cumulativeSigned: string;
  readonly samplePostingId: string | null;
  /** An expense account on a cost of goods sold tax line on `asOf`, which the consolidated profit and loss
   * shows under Cost of goods sold, as the business's own does. Absent is false. */
  readonly costOfGoodsSold?: boolean;
  /** The id of the account this one is listed under, as the business's own balance sheet lists it (Stripe's payouts
   * on the way, under the Stripe balance). Absent, it is a line of its own. */
  readonly detailOf?: string;
}

export interface SourceSnapshot {
  readonly workspaceId: string;
  readonly name: string;
  readonly currency: string;
  readonly from: string;
  readonly asOf: string;
  readonly bookRevision: string;
  readonly postingSequence: string;
  readonly populationHash: string;
  readonly accounts: readonly SourceAccountSnapshot[];
  readonly netIncome: string;
  readonly trialBalanceZero: boolean;
}

export interface GroupMemberInput {
  readonly workspaceId: string;
  readonly name: string;
  readonly ownershipPercent?: string | undefined;
  readonly control?: "controlled" | "jointlyControlled" | "significantInfluence" | undefined;
}

export interface EliminationRuleInput {
  readonly id: string;
  readonly description: string;
  readonly debitWorkspaceId: string;
  readonly debitAccountCode: string;
  readonly creditWorkspaceId: string;
  readonly creditAccountCode: string;
  readonly amount?: string | null | undefined;
}

export interface AccountOverrideInput {
  readonly sourceWorkspaceId: string;
  readonly sourceAccountCode: string;
  readonly targetCode: string;
  readonly targetName: string;
}

type Classification = "asset" | "liability" | "equity" | "income" | "expense";
/** Where a row sits in a consolidated statement: its classification, or, on a profit and loss that shows
 * cost of goods sold, that group or the gains (which then sit after gross profit, as on a business's own
 * statement, rather than inside income). */
type Section = Classification | "costOfGoodsSold" | "gain";

const isGainRole = (role: string): boolean => role === "gain" || role === "unrealizedGain";

function roleToClassification(role: string): Classification {
  if (role === "asset") return "asset";
  if (role === "liability") return "liability";
  if (role === "equity") return "equity";
  if (role === "income" || role === "gain" || role === "unrealizedGain") return "income";
  return "expense";
}

function isProfitLossRole(role: string): boolean {
  const cls = roleToClassification(role);
  return cls === "income" || cls === "expense";
}

function parseOwnershipShare(percentRaw: string | undefined): ExactRational {
  if (!percentRaw || percentRaw.trim() === "") return ExactRational.of(1n, 1n);
  const trimmed = percentRaw.trim().replace(/%$/, "");
  if (!/^\d{1,3}(?:\.\d{1,4})?$/.test(trimmed)) {
    throw new ApplicationError(
      "invalid_input",
      `Invalid ownership percentage "${percentRaw}". Enter a number between 0 and 100.`,
    );
  }
  const [whole = "0", frac = ""] = trimmed.split(".");
  const scale = 10n ** BigInt(frac.length + 2);
  const num = BigInt(whole) * 10n ** BigInt(frac.length) + BigInt(frac || "0");
  if (num < 0n || num > scale) {
    throw new ApplicationError("invalid_input", "Ownership percentage must be between 0 and 100.");
  }
  return ExactRational.of(num, scale);
}

function decimalToCents(value: {
  readonly coefficient: bigint;
  readonly scale: bigint | number;
}): bigint {
  const scale = Number(value.scale);
  if (scale === 2) return value.coefficient;
  const diff = 2 - scale;
  if (diff > 0) return value.coefficient * 10n ** BigInt(diff);
  return value.coefficient / 10n ** BigInt(-diff);
}

/** Extract a pinned, balanced consolidation snapshot from one book's verified state. With the book's
 * account tags, an expense account on a cost of goods sold tax line on `asOf` is marked as one. */
export function buildSourceSnapshot(
  state: BookState,
  input: {
    readonly from: string;
    readonly asOf: string;
    readonly workspaceId: string;
    readonly name: string;
  },
  tags?: AccountTagMap,
): SourceSnapshot {
  const periodReport = compileCoreReports(state, input.asOf, { from: input.from });
  const costOfGoods = tags
    ? costOfGoodsSoldAccounts(
        state.admissionSnapshot.accounts.map((account) => ({
          id: account.id as string,
          code: account.code,
          name: account.name,
          role: account.role,
        })),
        tags,
        input.asOf,
      )
    : new Set<string>();
  // Stripe's payouts on the way are listed under Stripe, as on the business's own balance sheet.
  const places = detailPlaces(
    state.admissionSnapshot.accounts.map((account) => account.id as string),
    tags,
    input.asOf,
  );

  // Exact cumulative signed balance (<= asOf) and period activity ([from, asOf]) per account
  // in kernel sign convention (debit positive, credit negative), plus sample posting ID.
  const cumulativeById = new Map<string, bigint>();
  const periodById = new Map<string, bigint>();
  const samplePostingByAccount = new Map<string, string>();
  for (let i = state.journals.length - 1; i >= 0; i -= 1) {
    const booked = state.journals[i];
    if (!booked || booked.journal.accountingDate > input.asOf) continue;
    const inPeriod = booked.journal.accountingDate >= input.from;
    for (const p of booked.journal.postings) {
      const aid = p.accountId as string;
      const cents = decimalToCents(p.bookValue.amount);
      cumulativeById.set(aid, (cumulativeById.get(aid) ?? 0n) + cents);
      if (inPeriod) {
        periodById.set(aid, (periodById.get(aid) ?? 0n) + cents);
      }
      if (!samplePostingByAccount.has(aid)) {
        samplePostingByAccount.set(aid, p.id as string);
      }
    }
  }

  let trialSum = 0n;
  const accounts: SourceAccountSnapshot[] = state.admissionSnapshot.accounts.map((acc) => {
    const place = places.get(acc.id as string);
    const cum = cumulativeById.get(acc.id as string) ?? 0n;
    const per = isProfitLossRole(acc.role) ? (periodById.get(acc.id as string) ?? 0n) : 0n;
    trialSum += cum;
    return {
      id: acc.id as string,
      code: acc.code,
      name: acc.name,
      role: acc.role,
      periodSigned: formatMoney(per),
      cumulativeSigned: formatMoney(cum),
      samplePostingId: samplePostingByAccount.get(acc.id as string) ?? null,
      ...(costOfGoods.has(acc.id as string) ? { costOfGoodsSold: true } : {}),
      ...(place !== undefined ? { detailOf: place } : {}),
    };
  });

  const netIncomeRow = periodReport.profitAndLoss.totals.find((t) => t.key === "netIncome");
  return {
    workspaceId: input.workspaceId,
    name: input.name,
    currency: state.identity.functionalCommodityId as string,
    from: input.from,
    asOf: input.asOf,
    bookRevision: periodReport.bookRevision,
    postingSequence: periodReport.postingSequence,
    populationHash: periodReport.populationHash,
    accounts,
    netIncome: netIncomeRow?.amount ?? "0.00",
    trialBalanceZero: trialSum === 0n,
  };
}

interface UnifiedAccount {
  readonly key: string;
  readonly targetAccountId: AccountId;
  readonly code: string;
  readonly name: string;
  readonly role: string;
}

function normalizeName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function buildUnifiedMapping(
  sources: readonly SourceSnapshot[],
  overrides: readonly AccountOverrideInput[],
  sectionOf: (account: SourceAccountSnapshot) => Section,
) {
  const overrideMap = new Map<string, AccountOverrideInput>();
  for (const ov of overrides) {
    overrideMap.set(`${ov.sourceWorkspaceId}::${ov.sourceAccountCode}`, ov);
  }

  const byKey = new Map<string, UnifiedAccount>();
  const sourceToUnified = new Map<string, UnifiedAccount>();

  for (const source of sources) {
    for (const acc of source.accounts) {
      const cls = sectionOf(acc);
      const ov = overrideMap.get(`${source.workspaceId}::${acc.code}`);
      const targetCode = ov?.targetCode ?? acc.code;
      const targetName = ov?.targetName ?? acc.name;
      // Auto-align accounts with the same classification + normalized name (or same code when names match).
      const key = ov
        ? `${cls}::override::${ov.targetCode}`
        : `${cls}::${normalizeName(targetName)}`;

      let unified = byKey.get(key);
      if (!unified) {
        const digest = createHash("sha256").update(key).digest("hex").slice(0, 12);
        unified = {
          key,
          targetAccountId: accountId(`cons-${cls}-${digest}`),
          code: targetCode,
          name: targetName,
          role: acc.role,
        };
        byKey.set(key, unified);
      }
      sourceToUnified.set(`${source.workspaceId}::${acc.id}`, unified);
    }
  }

  return { byKey, sourceToUnified };
}

function centsToRational(cents: bigint): ExactRational {
  return ExactRational.of(cents, 100n);
}

function rationalToCents(rat: ExactRational): bigint {
  // Exact 2-decimal rounding (half-even / exact when denominator divides 100).
  const scaled = rat.multiply(ExactRational.of(100n, 1n));
  const q = scaled.numerator / scaled.denominator;
  const r = scaled.numerator % scaled.denominator;
  if (r === 0n) return q;
  const absR = r < 0n ? -r : r;
  const absD = scaled.denominator < 0n ? -scaled.denominator : scaled.denominator;
  if (absR * 2n > absD) return q + (scaled.numerator < 0n ? -1n : 1n);
  if (absR * 2n === absD && q % 2n !== 0n) return q + (scaled.numerator < 0n ? -1n : 1n);
  return q;
}

function makeHashObj(hex: string): ContentHash {
  return {
    algorithm: "sha256",
    canonicalizationVersion: "rastrata-canonical-v1",
    digest: hex,
  };
}

function runKernelConsolidation(input: {
  readonly tag: string;
  readonly targetBookId: BookId;
  readonly currency: CommodityId;
  readonly asOf: string;
  readonly governedAt: string;
  readonly quantizationPolicy: BookState["quantizationPolicies"][number];
  readonly sources: readonly ConsolidationSource[];
  readonly mappings: readonly ConsolidationAccountMapping[];
  readonly eliminations: readonly ConsolidationElimination[];
  readonly actor: string;
}) {
  const validFrom = instant("2000-01-01T00:00:00Z");
  const valuationPolicy: ConsolidationValuationPolicy = {
    id: policyId(`cons-val-${input.tag}`),
    version: semanticVersion("1.0.0"),
    validFrom,
    maximumHops: 2n,
    allowInverseObservation: true,
    preferDirectObservation: true,
  };
  const firstMapping = input.mappings[0];
  if (!firstMapping) {
    throw new ApplicationError("invalid_input", "Consolidation requires at least one account.");
  }
  const ruleBody = {
    id: policyId(`cons-tr-${input.tag}-0`),
    ...(firstMapping.sourceBookId ? { sourceBookId: firstMapping.sourceBookId } : {}),
    sourceAccountId: firstMapping.sourceAccountId,
    targetAccountId: firstMapping.targetAccountId,
    validFrom,
    valuationPolicy,
  };
  const translationRule: ConsolidationTranslationRule = {
    ...ruleBody,
    contentHash: hashAccountingPolicyArtifact("ConsolidationTranslationRule", ruleBody),
  };

  const consPolicyId = policyId(`cons-policy-${input.tag}`);
  const consPolicyVersion = semanticVersion("1.0.0");
  const policy: ConsolidationPolicy = {
    id: consPolicyId,
    version: consPolicyVersion,
    bookId: input.targetBookId,
    algorithmVersion: semanticVersion("1.0.0"),
    validFrom,
    quantizationPolicy: input.quantizationPolicy,
    kind: "consolidation",
    supportedMethods: ["full", "equity", "jointOperationShare"],
    accountMappings: input.mappings,
    translationRules: [translationRule],
    valuationPolicy,
    translationAdjustmentAccountId: accountId("cons-cta"),
    parentAttributableEquityAccountId: accountId("cons-parent-equity"),
    nonControllingInterestAccountId: accountId("cons-nci"),
    capability: {
      feature: "consolidation",
      status: "supported",
      implementationVersion: semanticVersion("1.0.0"),
      verificationEvidenceIds: [evidenceId("cons-cap-v1")],
      admittedCombinations: [
        { method: "full" },
        { method: "equity" },
        { method: "jointOperationShare" },
      ],
    },
  };

  const ev: DerivationRecord["evidence"][number] = {
    id: evidenceId(`cons-ev-${input.tag}`),
    sourceSystem: "rastrata-consolidation",
    sourceRecordId: `${input.tag}:${input.asOf}`,
    observedAt: instant(input.governedAt),
    contentHash: hashCanonical({ tag: input.tag, asOf: input.asOf }),
  };
  const derivation: DerivationRecord = {
    id: derivationId(`cons-deriv-${input.tag}`),
    policyId: consPolicyId,
    policyVersion: consPolicyVersion,
    algorithmVersion: semanticVersion("1.0.0"),
    inputHash: hashCanonical({
      tag: input.tag,
      asOf: input.asOf,
      sources: BigInt(input.sources.length),
    }),
    actorId: actorId(input.actor),
    state: "approved",
    recordedAt: instant(input.governedAt),
    evidence: [ev],
  };

  const compilationId = consolidationCompilationId(`cons-${input.tag}-${input.asOf}`);
  return compileConsolidation([policy], input.currency, {
    id: compilationId,
    policyId: consPolicyId,
    policyVersion: consPolicyVersion,
    governedAt: instant(input.governedAt),
    throughOn: localDate(input.asOf),
    targetBookId: input.targetBookId,
    sources: input.sources,
    eliminations: input.eliminations,
    derivation,
  });
}

/** Compile verified Consolidated Profit & Loss and Consolidated Balance Sheet across multiple
 * businesses using `@rastrata/kernel`'s Lean-4-proved `compileConsolidation()`. */
export function compileConsolidatedStatements(
  hostState: BookState,
  input: {
    readonly from: string;
    readonly asOf: string;
    readonly currency?: string | undefined;
    readonly groupName?: string | undefined;
    readonly sources: readonly SourceSnapshot[];
    readonly members?: readonly GroupMemberInput[] | undefined;
    readonly eliminations?: readonly EliminationRuleInput[] | undefined;
    readonly accountOverrides?: readonly AccountOverrideInput[] | undefined;
    readonly governedAt: string;
    readonly actor: string;
  },
) {
  if (input.sources.length === 0) {
    throw new ApplicationError("invalid_input", "Select at least one business to consolidate.");
  }
  const uniqueIds = new Set(input.sources.map((s) => s.workspaceId));
  if (uniqueIds.size !== input.sources.length) {
    throw new ApplicationError("invalid_input", "Each business can only be included once.");
  }

  const firstSource = input.sources[0];
  const targetCurrencyStr = (input.currency ?? firstSource?.currency ?? "USD").toUpperCase();
  const targetCurrency = commodityId(targetCurrencyStr);
  const mismatchedCurrency = input.sources.find(
    (s) => s.currency.toUpperCase() !== targetCurrencyStr,
  );
  if (mismatchedCurrency) {
    throw new ApplicationError(
      "currency_mismatch",
      `${mismatchedCurrency.name} uses ${mismatchedCurrency.currency}, which differs from the group currency ${targetCurrencyStr}.`,
    );
  }

  const qp = hostState.quantizationPolicies[0];
  if (!qp) {
    throw new ApplicationError("book_not_configured", "Book has no quantization policy.");
  }
  const targetBook = bookId("consolidation-target-book");
  const validFrom = instant("2000-01-01T00:00:00Z");
  const membersByWorkspace = new Map((input.members ?? []).map((m) => [m.workspaceId, m]));
  // Cost of goods sold is its own group only when one of its accounts has an amount in the period, as on a
  // business's own profit and loss. The gains then come out of income into a group of their own after the
  // gross profit, so gross profit means what it means on one business's statement: income less cost of goods
  // sold. Otherwise every account sits where it always did, and so does every figure the kernel compiles.
  const costOfGoodsActive = input.sources.some((source) =>
    source.accounts.some(
      (acc) =>
        acc.costOfGoodsSold === true &&
        roleToClassification(acc.role) === "expense" &&
        parseMoney(acc.periodSigned) !== 0n,
    ),
  );
  const sectionOf = (acc: SourceAccountSnapshot): Section => {
    const cls = roleToClassification(acc.role);
    if (!costOfGoodsActive) return cls;
    if (cls === "expense" && acc.costOfGoodsSold === true) return "costOfGoodsSold";
    return isGainRole(acc.role) ? "gain" : cls;
  };
  const { sourceToUnified } = buildUnifiedMapping(
    input.sources,
    input.accountOverrides ?? [],
    sectionOf,
  );

  // Build entity metadata & account lookup per source.
  const sourcesById = new Map(input.sources.map((s) => [s.workspaceId, s]));
  const accountByWorkspaceAndCode = new Map<string, SourceAccountSnapshot>();
  for (const s of input.sources) {
    for (const acc of s.accounts) {
      accountByWorkspaceAndCode.set(`${s.workspaceId}::${acc.code}`, acc);
    }
  }

  // Resolve elimination rules into exact P&L and Balance Sheet elimination entries.
  const plKernelEliminations: ConsolidationElimination[] = [];
  const bsKernelEliminations: ConsolidationElimination[] = [];
  const plElimByTarget = new Map<string, bigint>();
  const bsElimByTarget = new Map<string, bigint>();
  const appliedEliminations: {
    readonly id: string;
    readonly description: string;
    readonly statement: "profitLoss" | "balanceSheet";
    readonly debitWorkspaceName: string;
    readonly debitAccountName: string;
    readonly creditWorkspaceName: string;
    readonly creditAccountName: string;
    readonly amount: string;
    readonly autoMatched: boolean;
  }[] = [];
  const diagnostics: string[] = [];

  for (const [idx, rule] of (input.eliminations ?? []).entries()) {
    const debitSource = sourcesById.get(rule.debitWorkspaceId);
    const creditSource = sourcesById.get(rule.creditWorkspaceId);
    if (!debitSource || !creditSource) {
      diagnostics.push(
        `Skipped elimination "${rule.description}": one of the businesses is not selected.`,
      );
      continue;
    }
    const debitAcc = accountByWorkspaceAndCode.get(
      `${rule.debitWorkspaceId}::${rule.debitAccountCode}`,
    );
    const creditAcc = accountByWorkspaceAndCode.get(
      `${rule.creditWorkspaceId}::${rule.creditAccountCode}`,
    );
    if (!debitAcc || !creditAcc) {
      diagnostics.push(
        `Skipped elimination "${rule.description}": account not found in selected business.`,
      );
      continue;
    }

    const debitIsPL = isProfitLossRole(debitAcc.role);
    const creditIsPL = isProfitLossRole(creditAcc.role);
    if (debitIsPL !== creditIsPL) {
      diagnostics.push(
        `Skipped elimination "${rule.description}": both accounts must be on the same statement (both P&L or both Balance Sheet).`,
      );
      continue;
    }
    const statement: "profitLoss" | "balanceSheet" = debitIsPL ? "profitLoss" : "balanceSheet";

    let amountCents: bigint;
    let autoMatched = false;
    if (rule.amount !== undefined && rule.amount !== null && rule.amount !== "") {
      amountCents = parseMoney(rule.amount);
    } else {
      autoMatched = true;
      const dBal = parseMoney(
        statement === "profitLoss" ? debitAcc.periodSigned : debitAcc.cumulativeSigned,
      );
      const cBal = parseMoney(
        statement === "profitLoss" ? creditAcc.periodSigned : creditAcc.cumulativeSigned,
      );
      const absD = dBal < 0n ? -dBal : dBal;
      const absC = cBal < 0n ? -cBal : cBal;
      amountCents = absD < absC ? absD : absC;
    }
    if (amountCents <= 0n) continue;

    const debitTarget = sourceToUnified.get(`${debitSource.workspaceId}::${debitAcc.id}`);
    const creditTarget = sourceToUnified.get(`${creditSource.workspaceId}::${creditAcc.id}`);
    if (!debitTarget || !creditTarget) continue;

    const debitBook = bookId(`src-${debitSource.workspaceId}`);
    const creditBook = bookId(`src-${creditSource.workspaceId}`);
    const targetList = statement === "profitLoss" ? plKernelEliminations : bsKernelEliminations;
    const targetMap = statement === "profitLoss" ? plElimByTarget : bsElimByTarget;

    // Kernel signed convention: debit = +amountCents, credit = -amountCents.
    targetList.push(
      {
        id: `${rule.id}-dr-${idx}`,
        sourceBookId: debitBook,
        sourceAccountId: accountId(debitAcc.id),
        targetAccountId: debitTarget.targetAccountId,
        amount: centsToRational(amountCents),
        evidenceIds: [`elim-${rule.id}`],
        sourcePostingIds: [postingId(`elim-src-${rule.id}-dr-${idx}`)],
      },
      {
        id: `${rule.id}-cr-${idx}`,
        sourceBookId: creditBook,
        sourceAccountId: accountId(creditAcc.id),
        targetAccountId: creditTarget.targetAccountId,
        amount: centsToRational(-amountCents),
        evidenceIds: [`elim-${rule.id}`],
        sourcePostingIds: [postingId(`elim-src-${rule.id}-cr-${idx}`)],
      },
    );

    targetMap.set(
      debitTarget.targetAccountId as string,
      (targetMap.get(debitTarget.targetAccountId as string) ?? 0n) + amountCents,
    );
    targetMap.set(
      creditTarget.targetAccountId as string,
      (targetMap.get(creditTarget.targetAccountId as string) ?? 0n) - amountCents,
    );

    appliedEliminations.push({
      id: rule.id,
      description: rule.description,
      statement,
      debitWorkspaceName: debitSource.name,
      debitAccountName: `${debitAcc.code} ${debitAcc.name}`,
      creditWorkspaceName: creditSource.name,
      creditAccountName: `${creditAcc.code} ${creditAcc.name}`,
      amount: formatMoney(amountCents),
      autoMatched,
    });
  }

  // ---------------------------------------------------------------------------
  // 1. Build & run kernel compileConsolidation for Balance Sheet (cumulative asOf)
  // ---------------------------------------------------------------------------
  const bsMappings: ConsolidationAccountMapping[] = [];
  const bsKernelSources: ConsolidationSource[] = [];
  const bsZeroOffsetId = accountId("cons-zero-offset");

  for (const source of input.sources) {
    const member = membersByWorkspace.get(source.workspaceId);
    const control = member?.control ?? "controlled";
    const method =
      control === "controlled"
        ? "full"
        : control === "significantInfluence"
          ? "equity"
          : "jointOperationShare";
    const ownershipShare = parseOwnershipShare(member?.ownershipPercent);
    const srcBookId = bookId(`src-${source.workspaceId}`);

    const balances: ConsolidationSource["balances"][number][] = [];
    let sumCheck = 0n;
    for (const acc of source.accounts) {
      const balCents = parseMoney(acc.cumulativeSigned);
      const unified = sourceToUnified.get(`${source.workspaceId}::${acc.id}`);
      if (!unified) continue;
      const mapBody = {
        id: policyId(`cons-map-bs-${source.workspaceId}-${acc.id}`),
        sourceBookId: srcBookId,
        sourceAccountId: accountId(acc.id),
        targetAccountId: unified.targetAccountId,
        validFrom,
      };
      bsMappings.push({
        ...mapBody,
        contentHash: hashAccountingPolicyArtifact("ConsolidationAccountMapping", mapBody),
      });
      balances.push({
        sourceAccountId: accountId(acc.id),
        unitsCommodityId: targetCurrency,
        classification: roleToClassification(acc.role),
        amount: centsToRational(balCents),
        valuationPaths: [],
      });
      sumCheck += balCents;
    }

    if (balances.length === 0) {
      const emptyAccId = accountId(`empty-${source.workspaceId}`);
      const mapBody = {
        id: policyId(`cons-map-empty-${source.workspaceId}`),
        sourceBookId: srcBookId,
        sourceAccountId: emptyAccId,
        targetAccountId: bsZeroOffsetId,
        validFrom,
      };
      bsMappings.push({
        ...mapBody,
        contentHash: hashAccountingPolicyArtifact("ConsolidationAccountMapping", mapBody),
      });
      balances.push({
        sourceAccountId: emptyAccId,
        unitsCommodityId: targetCurrency,
        classification: "equity",
        amount: ExactRational.zero(),
        valuationPaths: [],
      });
    } else if (sumCheck !== 0n) {
      throw new ApplicationError(
        "unbalanced_source",
        `${source.name} trial balance does not sum to zero (${formatMoney(sumCheck)}).`,
      );
    }

    bsKernelSources.push({
      bookId: srcBookId,
      revision: BigInt(source.bookRevision) > 0n ? BigInt(source.bookRevision) : 1n,
      postingSequence: BigInt(source.postingSequence),
      populationHash: makeHashObj(source.populationHash),
      expectedRevision: BigInt(source.bookRevision) > 0n ? BigInt(source.bookRevision) : 1n,
      expectedPostingSequence: BigInt(source.postingSequence),
      expectedPopulationHash: makeHashObj(source.populationHash),
      relationshipId: `rel-bs-${source.workspaceId}`,
      relationshipValidFrom: validFrom,
      control,
      method,
      ownershipShare,
      votingShare: ownershipShare,
      ...(method === "full" && ownershipShare.compare(ExactRational.of(1n, 1n)) < 0
        ? { nonControllingInterestMethod: "proportionateNetAssets" as const }
        : {}),
      controlEvidenceIds: [`owner-${source.workspaceId}`],
      balances,
    });
  }

  const bsCalc = runKernelConsolidation({
    tag: "bs",
    targetBookId: targetBook,
    currency: targetCurrency,
    asOf: input.asOf,
    governedAt: input.governedAt,
    quantizationPolicy: qp,
    sources: bsKernelSources,
    mappings: bsMappings,
    eliminations: bsKernelEliminations,
    actor: input.actor,
  });

  if (bsCalc.disposition === "rejected") {
    throw new ApplicationError(
      "consolidation_failed",
      bsCalc.diagnostics[0]?.message ?? "Balance sheet consolidation rejected by kernel.",
    );
  }

  // ---------------------------------------------------------------------------
  // 2. Build & run kernel compileConsolidation for Profit & Loss (from..asOf)
  // ---------------------------------------------------------------------------
  const plMappings: ConsolidationAccountMapping[] = [];
  const plKernelSources: ConsolidationSource[] = [];
  const plNetIncomeOffsetTarget = accountId("cons-pl-net-income-offset");

  for (const source of input.sources) {
    const member = membersByWorkspace.get(source.workspaceId);
    const control = member?.control ?? "controlled";
    const method =
      control === "controlled"
        ? "full"
        : control === "significantInfluence"
          ? "equity"
          : "jointOperationShare";
    const ownershipShare = parseOwnershipShare(member?.ownershipPercent);
    const srcBookId = bookId(`src-${source.workspaceId}`);

    const balances: ConsolidationSource["balances"][number][] = [];
    let plSum = 0n;
    for (const acc of source.accounts) {
      if (!isProfitLossRole(acc.role)) continue;
      const perCents = parseMoney(acc.periodSigned);
      const unified = sourceToUnified.get(`${source.workspaceId}::${acc.id}`);
      if (!unified) continue;
      const mapBody = {
        id: policyId(`cons-map-bs-${source.workspaceId}-${acc.id}`),
        sourceBookId: srcBookId,
        sourceAccountId: accountId(acc.id),
        targetAccountId: unified.targetAccountId,
        validFrom,
      };
      plMappings.push({
        ...mapBody,
        contentHash: hashAccountingPolicyArtifact("ConsolidationAccountMapping", mapBody),
      });
      balances.push({
        sourceAccountId: accountId(acc.id),
        unitsCommodityId: targetCurrency,
        classification: roleToClassification(acc.role),
        amount: centsToRational(perCents),
        valuationPaths: [],
      });
      plSum += perCents;
    }

    // Balancing equity offset so the P&L slice is an exact zero-sum population for the kernel.
    const offsetAccId = accountId(`pl-offset-${source.workspaceId}`);
    const offsetMapBody = {
      id: policyId(`cons-map-pl-offset-${source.workspaceId}`),
      sourceBookId: srcBookId,
      sourceAccountId: offsetAccId,
      targetAccountId: plNetIncomeOffsetTarget,
      validFrom,
    };
    plMappings.push({
      ...offsetMapBody,
      contentHash: hashAccountingPolicyArtifact("ConsolidationAccountMapping", offsetMapBody),
    });
    balances.push({
      sourceAccountId: offsetAccId,
      unitsCommodityId: targetCurrency,
      classification: "equity",
      amount: centsToRational(-plSum),
      valuationPaths: [],
    });

    plKernelSources.push({
      bookId: srcBookId,
      revision: BigInt(source.bookRevision) > 0n ? BigInt(source.bookRevision) : 1n,
      postingSequence: BigInt(source.postingSequence),
      populationHash: makeHashObj(source.populationHash),
      expectedRevision: BigInt(source.bookRevision) > 0n ? BigInt(source.bookRevision) : 1n,
      expectedPostingSequence: BigInt(source.postingSequence),
      expectedPopulationHash: makeHashObj(source.populationHash),
      relationshipId: `rel-pl-${source.workspaceId}`,
      relationshipValidFrom: validFrom,
      control,
      method,
      ownershipShare,
      votingShare: ownershipShare,
      ...(method === "full" && ownershipShare.compare(ExactRational.of(1n, 1n)) < 0
        ? { nonControllingInterestMethod: "proportionateNetAssets" as const }
        : {}),
      controlEvidenceIds: [`owner-${source.workspaceId}`],
      balances,
    });
  }

  const plCalc = runKernelConsolidation({
    tag: "pl",
    targetBookId: targetBook,
    currency: targetCurrency,
    asOf: input.asOf,
    governedAt: input.governedAt,
    quantizationPolicy: qp,
    sources: plKernelSources,
    mappings: plMappings,
    eliminations: plKernelEliminations,
    actor: input.actor,
  });

  if (plCalc.disposition === "rejected") {
    throw new ApplicationError(
      "consolidation_failed",
      plCalc.diagnostics[0]?.message ?? "Profit & loss consolidation rejected by kernel.",
    );
  }

  // ---------------------------------------------------------------------------
  // 3. Project kernel-verified consolidated postings into presentation tables
  // ---------------------------------------------------------------------------
  const plKernelTotalsByTarget = new Map<string, bigint>();
  for (const posting of plCalc.draft.journals[0]?.postings ?? []) {
    const aid = posting.accountId as string;
    plKernelTotalsByTarget.set(
      aid,
      (plKernelTotalsByTarget.get(aid) ?? 0n) + rationalToCents(posting.exactBookValue),
    );
  }

  const bsKernelTotalsByTarget = new Map<string, bigint>();
  for (const posting of bsCalc.draft.journals[0]?.postings ?? []) {
    const aid = posting.accountId as string;
    bsKernelTotalsByTarget.set(
      aid,
      (bsKernelTotalsByTarget.get(aid) ?? 0n) + rationalToCents(posting.exactBookValue),
    );
  }

  // Helper to assemble a statement section with per-entity columns, eliminations, and kernel totals. A
  // profit and loss section is a section of the statement (cost of goods sold apart from the expenses); a
  // balance sheet one is a classification (every expense, for the earnings it rolls into equity).
  function buildSection(
    label: string,
    targetClassification: Section,
    mode: "profitLoss" | "balanceSheet",
  ) {
    const unifiedAccounts = new Map<string, UnifiedAccount>();
    const entityCents = new Map<string, Map<string, bigint>>();

    for (const source of input.sources) {
      const member = membersByWorkspace.get(source.workspaceId);
      const control = member?.control ?? "controlled";
      const share =
        control === "controlled"
          ? ExactRational.of(1n, 1n)
          : parseOwnershipShare(member?.ownershipPercent);

      for (const acc of source.accounts) {
        const placed = mode === "profitLoss" ? sectionOf(acc) : roleToClassification(acc.role);
        if (placed !== targetClassification) continue;
        const unified = sourceToUnified.get(`${source.workspaceId}::${acc.id}`);
        if (!unified) continue;
        const tid = unified.targetAccountId as string;
        unifiedAccounts.set(tid, unified);
        const signed = parseMoney(mode === "profitLoss" ? acc.periodSigned : acc.cumulativeSigned);
        const scaled = rationalToCents(centsToRational(signed).multiply(share));
        let perEntity = entityCents.get(tid);
        if (!perEntity) {
          perEntity = new Map();
          entityCents.set(tid, perEntity);
        }
        perEntity.set(source.workspaceId, (perEntity.get(source.workspaceId) ?? 0n) + scaled);
      }
    }

    const elimMap = mode === "profitLoss" ? plElimByTarget : bsElimByTarget;
    const kernelTotals = mode === "profitLoss" ? plKernelTotalsByTarget : bsKernelTotalsByTarget;
    const flip =
      targetClassification === "liability" ||
      targetClassification === "equity" ||
      targetClassification === "income" ||
      targetClassification === "gain";
    const toDisplay = (signedCents: bigint) => (flip ? -signedCents : signedCents);

    // A row listed under another (Stripe's payouts on the way, under Stripe) where a business's own balance sheet
    // lists it so, and no business lists it under a different row.
    const detailUnder = new Map<string, string | null>();
    for (const source of input.sources)
      for (const acc of source.accounts) {
        if (acc.detailOf === undefined) continue;
        const detail = sourceToUnified.get(`${source.workspaceId}::${acc.id}`);
        const place = sourceToUnified.get(`${source.workspaceId}::${acc.detailOf}`);
        if (!detail || !place) continue;
        const tid = detail.targetAccountId as string;
        const pid = place.targetAccountId as string;
        if (tid === pid || !unifiedAccounts.has(tid) || !unifiedAccounts.has(pid)) continue;
        const before = detailUnder.get(tid);
        detailUnder.set(tid, before === undefined || before === pid ? pid : null);
      }
    const placeOf = (tid: string): string | undefined => detailUnder.get(tid) ?? undefined;

    const entries = [...unifiedAccounts.values()]
      .sort(
        (a, b) =>
          a.code.localeCompare(b.code, undefined, { numeric: true }) ||
          a.name.localeCompare(b.name),
      )
      .map((u) => {
        const tid = u.targetAccountId as string;
        const perEntity = entityCents.get(tid) ?? new Map<string, bigint>();
        const byEntity = input.sources.map((s) => ({
          workspaceId: s.workspaceId,
          name: s.name,
          amount: formatMoney(toDisplay(perEntity.get(s.workspaceId) ?? 0n)),
        }));
        const elim = toDisplay(elimMap.get(tid) ?? 0n);
        const consolidated = toDisplay(kernelTotals.get(tid) ?? 0n);
        const row = {
          code: u.code,
          name: u.name,
          role: u.role,
          byEntity,
          elimination: formatMoney(elim),
          consolidated: formatMoney(consolidated),
        };
        const quiet =
          consolidated === 0n &&
          elim === 0n &&
          byEntity.every((entity) => parseMoney(entity.amount) === 0n);
        return { tid, row, quiet };
      });
    // A row with nothing in it is left out, unless a detail line listed under it is shown: Stripe stays at 0.00 above
    // its payouts on the way, so the detail line never stands alone.
    const heldUnder = new Set(
      entries.flatMap((entry) => {
        const place = placeOf(entry.tid);
        return place !== undefined && !entry.quiet ? [place] : [];
      }),
    );
    const names = new Map(entries.map((entry) => [entry.tid, entry.row.name]));
    const kept = entries.filter((entry) => !entry.quiet || heldUnder.has(entry.tid));
    const keptIds = new Set(kept.map((entry) => entry.tid));
    const rows = placeDetailRows(
      kept,
      (entry) => entry.tid,
      (entry) => placeOf(entry.tid),
    ).map((entry) => {
      const place = placeOf(entry.tid);
      const under = place !== undefined && keptIds.has(place) && placeOf(place) === undefined;
      return under ? { ...entry.row, detailOf: names.get(place) ?? "" } : entry.row;
    });

    const byEntityTotal = input.sources.map((s) => {
      const total = rows.reduce((sum, row) => {
        const found = row.byEntity.find((e) => e.workspaceId === s.workspaceId);
        return sum + (found ? parseMoney(found.amount) : 0n);
      }, 0n);
      return { workspaceId: s.workspaceId, name: s.name, amount: formatMoney(total) };
    });
    const eliminationTotal = rows.reduce((sum, row) => sum + parseMoney(row.elimination), 0n);
    const consolidatedTotal = rows.reduce((sum, row) => sum + parseMoney(row.consolidated), 0n);

    return {
      label,
      rows,
      byEntityTotal,
      eliminationTotal: formatMoney(eliminationTotal),
      consolidatedTotal: formatMoney(consolidatedTotal),
    };
  }

  // Profit & Loss sections: income, cost of goods sold and the gross profit it leaves, then the gains (when
  // cost of goods sold is active and a gain has an amount), then the expenses. Net income is income less cost
  // of goods sold, plus gains, less expenses: the same figure as income (gains included) less every expense.
  const plIncome = buildSection("Income", "income", "profitLoss");
  const plCostOfGoods = costOfGoodsActive
    ? buildSection("Cost of goods sold", "costOfGoodsSold", "profitLoss")
    : undefined;
  const plGainsSection = costOfGoodsActive
    ? buildSection("Gains", "gain", "profitLoss")
    : undefined;
  const plGains = plGainsSection && plGainsSection.rows.length > 0 ? plGainsSection : undefined;
  const plExpenses = buildSection("Expenses", "expense", "profitLoss");
  const entityTotal = (
    section:
      | { readonly byEntityTotal: readonly { workspaceId: string; amount: string }[] }
      | undefined,
    workspaceId: string,
  ): bigint =>
    parseMoney(section?.byEntityTotal.find((e) => e.workspaceId === workspaceId)?.amount ?? "0.00");
  const grossProfitByEntity = input.sources.map((s) => ({
    workspaceId: s.workspaceId,
    name: s.name,
    amount: formatMoney(
      entityTotal(plIncome, s.workspaceId) - entityTotal(plCostOfGoods, s.workspaceId),
    ),
  }));
  const grossProfitElimCents =
    parseMoney(plIncome.eliminationTotal) - parseMoney(plCostOfGoods?.eliminationTotal ?? "0.00");
  const grossProfitConsolidatedCents =
    parseMoney(plIncome.consolidatedTotal) - parseMoney(plCostOfGoods?.consolidatedTotal ?? "0.00");
  const netIncomeByEntity = input.sources.map((s) => ({
    workspaceId: s.workspaceId,
    name: s.name,
    amount: formatMoney(
      entityTotal(plIncome, s.workspaceId) -
        entityTotal(plCostOfGoods, s.workspaceId) +
        entityTotal(plGains, s.workspaceId) -
        entityTotal(plExpenses, s.workspaceId),
    ),
  }));
  const netIncomeElimCents =
    grossProfitElimCents +
    parseMoney(plGains?.eliminationTotal ?? "0.00") -
    parseMoney(plExpenses.eliminationTotal);
  const netIncomeConsolidatedCents =
    grossProfitConsolidatedCents +
    parseMoney(plGains?.consolidatedTotal ?? "0.00") -
    parseMoney(plExpenses.consolidatedTotal);

  // Balance Sheet sections (roll cumulative net income into Equity so Assets === Liabilities + Equity!)
  const bsAssets = buildSection("Assets", "asset", "balanceSheet");
  const bsLiabilities = buildSection("Liabilities", "liability", "balanceSheet");
  const bsEquityBase = buildSection("Equity", "equity", "balanceSheet");

  // Compute cumulative net income (all cumulative income - cumulative expenses) per entity & consolidated.
  const cumIncome = buildSection("Income", "income", "balanceSheet");
  const cumExpenses = buildSection("Expenses", "expense", "balanceSheet");
  const cumNiByEntity = input.sources.map((s) => {
    const inc = parseMoney(
      cumIncome.byEntityTotal.find((e) => e.workspaceId === s.workspaceId)?.amount ?? "0.00",
    );
    const exp = parseMoney(
      cumExpenses.byEntityTotal.find((e) => e.workspaceId === s.workspaceId)?.amount ?? "0.00",
    );
    return { workspaceId: s.workspaceId, name: s.name, amount: formatMoney(inc - exp) };
  });
  const cumNiElim =
    parseMoney(cumIncome.eliminationTotal) - parseMoney(cumExpenses.eliminationTotal);
  const cumNiConsolidated =
    parseMoney(cumIncome.consolidatedTotal) - parseMoney(cumExpenses.consolidatedTotal);

  // Also include NCI / parent equity adjustments if any entity has < 100% ownership.
  const nciCents = -(bsKernelTotalsByTarget.get("cons-nci") ?? 0n);
  const parentEqAdjCents = -(bsKernelTotalsByTarget.get("cons-parent-equity") ?? 0n);

  const equityRows = [...bsEquityBase.rows];
  if (
    cumNiConsolidated !== 0n ||
    cumNiElim !== 0n ||
    cumNiByEntity.some((e) => parseMoney(e.amount) !== 0n)
  ) {
    // Earnings of every year, not one account: no code of its own (no business has one), and named for
    // what it holds, so earlier years' profit is never called this year's net income.
    equityRows.push({
      code: "",
      name: "Retained earnings (all years)",
      role: "equity",
      byEntity: cumNiByEntity,
      elimination: formatMoney(cumNiElim),
      consolidated: formatMoney(cumNiConsolidated),
    });
  }
  if (nciCents !== 0n || parentEqAdjCents !== 0n) {
    equityRows.push({
      code: "",
      name: "Non-controlling interest",
      role: "equity",
      byEntity: input.sources.map((s) => ({
        workspaceId: s.workspaceId,
        name: s.name,
        amount: "0.00",
      })),
      elimination: formatMoney(nciCents + parentEqAdjCents),
      consolidated: formatMoney(nciCents + parentEqAdjCents),
    });
  }

  const equityByEntityTotal = input.sources.map((s) => {
    const total = equityRows.reduce((sum, row) => {
      const found = row.byEntity.find((e) => e.workspaceId === s.workspaceId);
      return sum + (found ? parseMoney(found.amount) : 0n);
    }, 0n);
    return { workspaceId: s.workspaceId, name: s.name, amount: formatMoney(total) };
  });
  const equityElimTotal = equityRows.reduce((sum, row) => sum + parseMoney(row.elimination), 0n);
  const equityConsolidatedTotal = equityRows.reduce(
    (sum, row) => sum + parseMoney(row.consolidated),
    0n,
  );

  const bsEquity = {
    label: "Equity",
    rows: equityRows,
    byEntityTotal: equityByEntityTotal,
    eliminationTotal: formatMoney(equityElimTotal),
    consolidatedTotal: formatMoney(equityConsolidatedTotal),
  };

  const liabAndEquityByEntity = input.sources.map((s) => {
    const l = parseMoney(
      bsLiabilities.byEntityTotal.find((e) => e.workspaceId === s.workspaceId)?.amount ?? "0.00",
    );
    const eq = parseMoney(
      bsEquity.byEntityTotal.find((e) => e.workspaceId === s.workspaceId)?.amount ?? "0.00",
    );
    return { workspaceId: s.workspaceId, name: s.name, amount: formatMoney(l + eq) };
  });
  const liabAndEquityElim =
    parseMoney(bsLiabilities.eliminationTotal) + parseMoney(bsEquity.eliminationTotal);
  const liabAndEquityConsolidated =
    parseMoney(bsLiabilities.consolidatedTotal) + parseMoney(bsEquity.consolidatedTotal);
  const balances = parseMoney(bsAssets.consolidatedTotal) === liabAndEquityConsolidated;

  const bsEffect = bsCalc.draft.effects.find((e) => e.type === "consolidationCompilation");
  const plEffect = plCalc.draft.effects.find((e) => e.type === "consolidationCompilation");
  const combinedDigest = hashCanonical({
    bs: bsEffect?.type === "consolidationCompilation" ? bsEffect.value.contentHash.digest : "",
    pl: plEffect?.type === "consolidationCompilation" ? plEffect.value.contentHash.digest : "",
  }).digest;

  return {
    groupName: input.groupName?.trim() || "Consolidated group",
    currency: targetCurrencyStr,
    from: input.from,
    asOf: input.asOf,
    verified: true,
    compilationId: `cons-${input.asOf}-${combinedDigest.slice(0, 8)}`,
    compilationHash: combinedDigest,
    entities: input.sources.map((s) => ({
      workspaceId: s.workspaceId,
      name: s.name,
      currency: s.currency,
      ownershipPercent: membersByWorkspace.get(s.workspaceId)?.ownershipPercent ?? "100",
      bookRevision: s.bookRevision,
      populationHash: s.populationHash,
    })),
    profitLoss: {
      income: plIncome,
      ...(plCostOfGoods
        ? {
            costOfGoodsSold: plCostOfGoods,
            grossProfitByEntity,
            grossProfitElimination: formatMoney(grossProfitElimCents),
            grossProfitConsolidated: formatMoney(grossProfitConsolidatedCents),
          }
        : {}),
      ...(plGains ? { gains: plGains } : {}),
      expenses: plExpenses,
      netIncomeByEntity,
      netIncomeElimination: formatMoney(netIncomeElimCents),
      netIncomeConsolidated: formatMoney(netIncomeConsolidatedCents),
    },
    balanceSheet: {
      assets: bsAssets,
      liabilities: bsLiabilities,
      equity: bsEquity,
      liabilitiesAndEquityByEntity: liabAndEquityByEntity,
      liabilitiesAndEquityElimination: formatMoney(liabAndEquityElim),
      liabilitiesAndEquityConsolidated: formatMoney(liabAndEquityConsolidated),
      balances,
    },
    appliedEliminations,
    diagnostics,
  };
}
