import type { BookState } from "@rastrata/kernel";

import type { AccountTagMap } from "../account-tags.ts";
import type {
  PayeeTotals,
  ReportBasis,
  ReportWarning,
  VarianceAccount,
  VarianceCompare,
  VarianceKind,
  VarianceMissingPayee,
  VarianceReport,
  VarianceStatement,
  VarianceUnusualBalance,
} from "../client-contracts.gen.ts";
import { ApplicationError } from "../errors.ts";
import { sanitizeText } from "../ingest/text.ts";
import { formatMoney, isMoney, parseMoney } from "../money.ts";
import { compareAccounts, isProfitLossRole, type ChartAccount } from "./chart.ts";
import { compileColumn, reportContext, resolveRange, type ReportContext } from "./columns.ts";
import { comparisonColumn } from "./core.ts";
import { addMonths, isEndOfMonth, isStartOfMonth, monthSpan } from "./dates.ts";
import { balanceSheetFigures, formatShare, profitLossFigures, shareTenths } from "./statements.ts";

export const VARIANCE_COMPILER_VERSION = "rastrata-variance-v1";
export const VARIANCE_DEFAULT_MIN_AMOUNT = "250.00";
export const VARIANCE_DEFAULT_MIN_PERCENT = 25;
export const VARIANCE_MAX_ACCOUNTS = 100;
export const VARIANCE_MAX_MISSING_PAYEES = 50;
export const VARIANCE_MAX_UNUSUAL_BALANCES = 50;

/** Account names that legitimately carry a credit balance under assets (or debit under liabilities). */
const CONTRA_ACCOUNT = /\b(?:accumulated|depreciation|amortization|allowance|contra)\b/i;

export interface VarianceQuery {
  readonly asOf: string;
  readonly from?: string;
  readonly basis?: ReportBasis;
  readonly compare?: VarianceCompare;
  readonly minAmount?: string;
  readonly minPercent?: number;
}

export interface VarianceDependencies {
  readonly tags?: AccountTagMap;
  readonly booksStartOn?: string;
  /** Trailing 3-month payee totals (`byMonth: true`) covering the current calendar month and the two
   * calendar months immediately before it, when the range is one calendar month inside the calendar. */
  readonly payeesTotals?: Pick<PayeeTotals, "months" | "rows">;
  readonly payeesUnavailable?: boolean;
}

const abs = (value: bigint): bigint => (value < 0n ? -value : value);

/** Default start date for a variance check when `from` is omitted: the first day of the regular fiscal
 * period containing `asOf` (a month for monthly books, a quarter for quarterly books), falling back to
 * the fiscal year start if none matches. */
export function defaultVarianceFrom(context: ReportContext, asOf: string): string {
  const period = context.chart.periods.find(
    (item) => item.kind === "regular" && item.startsOn <= asOf && asOf <= item.endsOn,
  );
  if (period) return period.startsOn;
  return context.calendar.yearOf(asOf)?.startsOn ?? asOf;
}

/** The 3-month calendar window needed to spot named recurring payees that appeared in the prior two
 * calendar months and dropped to 0.00 in the current month, or null when the range is not a single
 * full calendar month with two prior months inside the calendar and after `booksStartOn`. */
export function recurringPayeeWindow(
  from: string,
  asOf: string,
  calendarFirstDate: string,
  booksStartOn?: string,
): { readonly from: string; readonly to: string } | null {
  if (!isStartOfMonth(from) || !isEndOfMonth(asOf) || monthSpan(from, asOf) !== 1) return null;
  const trailingFrom = addMonths(from, -2);
  if (trailingFrom < calendarFirstDate) return null;
  if (booksStartOn && trailingFrom < booksStartOn) return null;
  return { from: trailingFrom, to: asOf };
}

function classifySwing(current: bigint, prior: bigint): VarianceKind {
  if ((prior > 0n && current < 0n) || (prior < 0n && current > 0n)) return "sign_flip";
  if (prior === 0n) return "new";
  if (current === 0n) return "dropped";
  return current > prior ? "increase" : "decrease";
}

function accountLabel(account: ChartAccount): string {
  return `${account.code} ${sanitizeText(account.name, 60)}`;
}

function accountSummary(
  account: ChartAccount,
  kind: VarianceKind,
  current: bigint,
  prior: bigint,
  change: bigint,
  changePercent: string | null,
): string {
  const label = accountLabel(account);
  switch (kind) {
    case "new":
      return `${label} had ${formatMoney(current)} (was 0.00 in the prior period).`;
    case "dropped":
      return `${label} dropped to 0.00 (was ${formatMoney(prior)} in the prior period).`;
    case "sign_flip":
      return `${label} moved from ${formatMoney(prior)} to ${formatMoney(current)}.`;
    case "increase":
      return `${label} rose by ${formatMoney(change)}${changePercent !== null ? ` (+${changePercent}%)` : ""}, from ${formatMoney(prior)} to ${formatMoney(current)}.`;
    case "decrease":
      return `${label} fell by ${formatMoney(-change)}${changePercent !== null ? ` (${changePercent}%)` : ""}, from ${formatMoney(prior)} to ${formatMoney(current)}.`;
  }
}

/** Named, non-retired payees that had activity in each of the two immediately preceding calendar months
 * (averaging at least `minAmountCents`) and exactly 0.00 in the current calendar month. */
export function detectMissingRecurringPayees(
  totals: Pick<PayeeTotals, "months" | "rows">,
  minAmountCents: bigint,
): VarianceMissingPayee[] {
  const months = totals.months;
  if (!months || months.length < 3) return [];
  const last = months.length - 1;
  const prev2 = last - 2;
  const prev1 = last - 1;
  const currentMonth = months[last]?.month;
  const priorMonth = months[prev1]?.month;
  if (!currentMonth || !priorMonth) return [];

  interface Candidate {
    readonly item: VarianceMissingPayee;
    readonly averageCents: bigint;
  }
  const found: Candidate[] = [];
  for (const row of totals.rows) {
    if (row.retired || !row.months || row.months.length !== months.length) continue;
    const m0 = row.months[prev2];
    const m1 = row.months[prev1];
    const m2 = row.months[last];
    if (!m0 || !m1 || !m2) continue;
    const name = sanitizeText(row.name, 60);
    for (const direction of ["spent", "received"] as const) {
      const a0 = parseMoney(m0[direction]);
      const a1 = parseMoney(m1[direction]);
      const a2 = parseMoney(m2[direction]);
      if (a0 <= 0n || a1 <= 0n || a2 !== 0n) continue;
      // Integer average rounded half away from zero: (a0 + a1 + 1) / 2.
      const averageCents = (a0 + a1 + 1n) / 2n;
      if (averageCents < minAmountCents) continue;
      const priorAverage = formatMoney(averageCents);
      const lastAmount = formatMoney(a1);
      const verb = direction === "spent" ? "averaged spending" : "averaged income of";
      found.push({
        averageCents,
        item: {
          payeeId: row.payeeId,
          name: row.name,
          direction,
          priorAverage,
          lastAmount,
          lastMonth: priorMonth,
          monthsPresent: 2,
          summary: `${name} ${verb} ${priorAverage} in the prior 2 months and has 0.00 in ${currentMonth}.`,
        },
      });
    }
  }
  found.sort(
    (left, right) =>
      (left.averageCents === right.averageCents
        ? 0
        : left.averageCents > right.averageCents
          ? -1
          : 1) ||
      (left.item.name < right.item.name ? -1 : left.item.name > right.item.name ? 1 : 0) ||
      (left.item.payeeId < right.item.payeeId
        ? -1
        : left.item.payeeId > right.item.payeeId
          ? 1
          : 0),
  );
  return found.slice(0, VARIANCE_MAX_MISSING_PAYEES).map((entry) => entry.item);
}

/** Deterministic period-over-period variance check: material P&L and balance-sheet swings, missing
 * recurring payees, and unusual or open clearing balances. Exact integer arithmetic throughout. */
export function compileVariance(
  state: BookState,
  query: VarianceQuery,
  deps: VarianceDependencies = {},
): VarianceReport {
  const minAmount = query.minAmount ?? VARIANCE_DEFAULT_MIN_AMOUNT;
  if (!isMoney(minAmount) || parseMoney(minAmount) < 0n)
    throw new ApplicationError(
      "invalid_input",
      "minAmount must be a non-negative two-decimal amount",
      400,
      [{ path: "minAmount", message: "Expected a non-negative two-decimal amount" }],
    );
  const minPercent = query.minPercent ?? VARIANCE_DEFAULT_MIN_PERCENT;
  if (!Number.isSafeInteger(minPercent) || minPercent < 0 || minPercent > 1000)
    throw new ApplicationError(
      "invalid_input",
      "minPercent must be a whole number from 0 to 1000",
      400,
      [{ path: "minPercent", message: "Expected an integer from 0 to 1000" }],
    );

  const minAmountCents = parseMoney(minAmount);
  const minPercentTenths = BigInt(minPercent) * 10n;
  const compare: VarianceCompare = query.compare ?? "previousPeriod";

  const context = reportContext(state, query.asOf, query.basis);
  const effectiveFrom = query.from ?? defaultVarianceFrom(context, query.asOf);
  const range = resolveRange(context, query.asOf, effectiveFrom);
  const current = compileColumn(context, range.from, query.asOf);

  const compared = comparisonColumn(context, compare, range.from, query.asOf);
  let previous = compared.column;
  let comparison = compared.comparison;
  const warnings: ReportWarning[] = [...compared.warnings];

  if (comparison !== null && deps.booksStartOn && comparison.asOf < deps.booksStartOn) {
    previous = undefined;
    comparison = null;
    warnings.push({
      code: "comparison_before_books_start",
      message: `The books begin on ${deps.booksStartOn}, so there is no earlier period before ${range.from} to compare with.`,
    });
  } else if (comparison !== null && context.view.included(comparison.asOf).journals.length === 0) {
    previous = undefined;
    comparison = null;
    warnings.push({
      code: "no_prior_activity",
      message: `No entries were posted on or before ${compared.comparison?.asOf ?? range.from}, so period-over-period account swings are skipped.`,
    });
  }

  const { accounts } = context;
  const profit = profitLossFigures(accounts, current);
  const balance = balanceSheetFigures(accounts, current);

  interface RankedAccount {
    readonly row: VarianceAccount;
    readonly absChange: bigint;
    readonly account: ChartAccount;
  }
  const flaggedAccounts: RankedAccount[] = [];
  if (previous !== undefined) {
    const profitBefore = profitLossFigures(accounts, previous);
    const balanceBefore = balanceSheetFigures(accounts, previous);
    for (const account of accounts) {
      const isPL = isProfitLossRole(account.role);
      const statement: VarianceStatement = isPL ? "profit-loss" : "balance-sheet";
      const cur = (isPL ? profit.rows.get(account.id) : balance.rows.get(account.id)) ?? 0n;
      const prev =
        (isPL ? profitBefore.rows.get(account.id) : balanceBefore.rows.get(account.id)) ?? 0n;
      const change = cur - prev;
      const magnitude = abs(change);
      if (change === 0n || magnitude < minAmountCents) continue;

      const kind = classifySwing(cur, prev);
      const tenths = prev === 0n ? null : shareTenths(change, abs(prev));
      const changePercent = tenths === null ? null : formatShare(tenths);
      const material =
        kind === "sign_flip" ||
        kind === "new" ||
        kind === "dropped" ||
        (tenths !== null && abs(tenths) >= minPercentTenths);
      if (!material) continue;

      flaggedAccounts.push({
        absChange: magnitude,
        account,
        row: {
          statement,
          accountId: account.id,
          code: account.code,
          name: account.name,
          role: account.role,
          current: formatMoney(cur),
          prior: formatMoney(prev),
          change: formatMoney(change),
          changePercent,
          kind,
          summary: accountSummary(account, kind, cur, prev, change, changePercent),
        },
      });
    }
    flaggedAccounts.sort(
      (left, right) =>
        (left.absChange === right.absChange ? 0 : left.absChange > right.absChange ? -1 : 1) ||
        compareAccounts(left.account, right.account),
    );
  }

  interface RankedUnusual {
    readonly item: VarianceUnusualBalance;
    readonly absBalance: bigint;
    readonly account: ChartAccount;
  }
  const unusual: RankedUnusual[] = [];
  for (const account of accounts) {
    if (isProfitLossRole(account.role)) continue;
    const bal = balance.rows.get(account.id) ?? 0n;
    const roleKey = deps.tags?.tagsFor(account.id, query.asOf).roleKey;
    if (roleKey === "payouts.in-transit" && bal !== 0n) {
      unusual.push({
        absBalance: abs(bal),
        account,
        item: {
          accountId: account.id,
          code: account.code,
          name: account.name,
          role: account.role,
          balance: formatMoney(bal),
          kind: "clearing_balance",
          summary: `${accountLabel(account)} has an open balance of ${formatMoney(bal)} as of ${query.asOf}.`,
        },
      });
    } else if (
      (account.role === "asset" || account.role === "liability") &&
      bal < 0n &&
      -bal >= minAmountCents &&
      !CONTRA_ACCOUNT.test(account.name)
    ) {
      unusual.push({
        absBalance: -bal,
        account,
        item: {
          accountId: account.id,
          code: account.code,
          name: account.name,
          role: account.role,
          balance: formatMoney(bal),
          kind: "unusual_side",
          summary: `${accountLabel(account)} has a negative balance of ${formatMoney(bal)} as of ${query.asOf}.`,
        },
      });
    }
  }
  unusual.sort(
    (left, right) =>
      (left.absBalance === right.absBalance ? 0 : left.absBalance > right.absBalance ? -1 : 1) ||
      compareAccounts(left.account, right.account),
  );

  if (deps.payeesUnavailable)
    warnings.push({
      code: "payees_unavailable",
      message:
        "Payee totals could not be read, so missing recurring payees were not checked for this period.",
    });
  const missingPayees =
    comparison !== null && deps.payeesTotals
      ? detectMissingRecurringPayees(deps.payeesTotals, minAmountCents)
      : [];

  return {
    compilerVersion: VARIANCE_COMPILER_VERSION,
    populationHash: current.populationHash,
    bookRevision: state.bookRevision.toString(),
    postingSequence: state.latestPostingSequence.toString(),
    asOf: query.asOf,
    periodStart: range.from,
    currency: state.identity.functionalCommodityId,
    basis: context.basis,
    fiscalYear: range.fiscalYear,
    comparison,
    thresholds: { minAmount, minPercent },
    accountCount: flaggedAccounts.length,
    accounts: flaggedAccounts.slice(0, VARIANCE_MAX_ACCOUNTS).map((entry) => entry.row),
    missingPayees,
    unusualBalances: unusual.slice(0, VARIANCE_MAX_UNUSUAL_BALANCES).map((entry) => entry.item),
    warnings: warnings.slice(0, 16),
  };
}
