import type { PeriodView } from "../calendar/types";
import { formatDate, formatMoney, formatMoneyAbsolute, formatShare, monthName } from "../format";
import type { ChecklistView } from "../shadow/types";
import { closeWords } from "./close-words";

/** Close the books, as pure decisions: how far the books are closed, which months one press can close,
 * and what is left before it can, each with the one place that deals with it. Nothing here reads the book
 * or the clock: the periods, the checklist and today are passed in. */

/** How far the books are closed: the last day of the newest month that is closed, every month before it
 * closed too (the months before the books began hold nothing and are not counted). */
export interface ClosedThrough {
  /** The last day of the newest month in an unbroken run of closed months; null when none is closed. */
  readonly through: string | null;
  /** The month that run ends on. */
  readonly label: string | null;
}

export function closedThrough(periods: readonly PeriodView[]): ClosedThrough {
  let through: PeriodView | null = null;
  for (const period of periods) {
    if (period.beforeBooks) continue;
    if (period.status === "closed" && !period.closeSuperseded) through = period;
    else break;
  }
  return through
    ? { through: through.endsOn, label: through.label }
    : { through: null, label: null };
}

/** The months a person can act on now: not closed, not before the books began, and begun (the months
 * still to come are not listed: they open as they start). In date order, so the first is the one to close
 * next, because months close in order. */
export function monthsToClose(periods: readonly PeriodView[], today: string): PeriodView[] {
  return periods.filter(
    (period) => !period.beforeBooks && period.status === "open" && period.startsOn <= today,
  );
}

/** The months that are closed (newest first, for Reopen) and the months a close no longer describes. */
export function closedMonths(periods: readonly PeriodView[]): PeriodView[] {
  return periods.filter((period) => period.status === "closed").reverse();
}

/** The months the card can be about: the open months that have ended and hold something. `first` is the
 * one Home names (months close in order, so it is the one to deal with); `last` is as far as one press can
 * close when nothing stands in its way. A month nothing was recorded in is never either: it closes with the
 * next month that holds something, so a business that began in October is not asked to close January. Both
 * are null when there is nothing to close. */
export interface CloseTargets {
  readonly first: PeriodView | null;
  readonly last: PeriodView | null;
}

export function closeTargets(periods: readonly PeriodView[], today: string): CloseTargets {
  const work = monthsToClose(periods, today).filter((period) => period.ended && !period.empty);
  return { first: work[0] ?? null, last: work[work.length - 1] ?? null };
}

/** What "Close through October 2026" closes: every open month up to and including that one, oldest first,
 * the months that hold nothing among them. Empty when the month is not one that can be closed. */
export function closeThrough(
  periods: readonly PeriodView[],
  today: string,
  targetId: string,
): PeriodView[] {
  const open = monthsToClose(periods, today);
  const at = open.findIndex((period) => period.id === targetId);
  return at < 0 ? [] : open.slice(0, at + 1);
}

/** A run of months as one phrase, from the names of its first and last ("February 2026", "November
 * 2026"): "February to November 2026", or "November 2026 to January 2027" when the run crosses a year. One
 * month is its own name. */
export function monthRange(first: string, last: string): string {
  if (first === last) return first;
  const year = /\s(\d{4})$/.exec(first)?.[1];
  return year !== undefined && last.endsWith(` ${year}`)
    ? `${first.slice(0, -year.length - 1)} to ${last}`
    : `${first} to ${last}`;
}

/** One thing left before the books can be closed through a month: a sentence, and the one place that
 * deals with it, named for what it does ("Reconcile Business savings"), never a bare "Fix this". */
export interface CloseLine {
  readonly id: string;
  readonly text: string;
  readonly action?:
    | { readonly label: string; readonly href: string; readonly name: string }
    | undefined;
}

/** Where each thing is done. `reconcile` and the others are addresses the app knows; a line whose screen
 * is not in this version has no link, and says so rather than linking nowhere. */
export interface CloseLinks {
  readonly reconcile: (accountId: string) => string;
  readonly inbox: string | undefined;
  readonly opening: string | undefined;
  readonly stripe: string | undefined;
  readonly import?: string | undefined;
  readonly account?: ((accountId: string) => string) | undefined;
}

/** The order the lines are said in: what to decide first (transactions), then what follows from it. */
const RANK = { review: 0, reconcile: 1, stripe: 2, opening: 3, other: 4 } as const;

/** What is left for a month, from its checklist's own verdict: one line for each reason the service gives
 * for "not yet", in the page's words where the page has a place that deals with it, and in the service's
 * own sentence otherwise. Nothing the service says stands in the way is left out and nothing is added: the
 * list is empty exactly when the verdict has no reason, so the page, Home, the command line and an agent
 * agree on whether a month can close. */
export function closeLeft(view: ChecklistView, links: CloseLinks): CloseLine[] {
  const w = closeWords.left;
  const end = view.period ? formatDate(view.period.endsOn) : "";
  const found = new Map<string, { readonly line: CloseLine; readonly rank: number }>();
  const add = (kind: keyof typeof RANK, line: CloseLine) => {
    if (!found.has(line.id)) found.set(line.id, { line, rank: RANK[kind] });
  };
  const link = (href: string | undefined, label: string, name: string): CloseLine["action"] =>
    href ? { label, href, name } : undefined;
  view.verdict.blocking.forEach((reason, index) => {
    const asSaid = () => add("other", { id: `${reason.code}-${index}`, text: reason.message });
    switch (reason.code) {
      case "inbox_waiting":
        add("review", {
          id: "review",
          text: w.review(view.inbox.waiting),
          action: link(links.inbox, w.reviewAction, w.reviewName),
        });
        break;
      case "never_reconciled":
      case "not_through_period": {
        const account = view.accounts.find((item) => item.id === reason.accountId);
        if (!account) {
          asSaid();
          break;
        }
        add("reconcile", {
          id: `reconcile-${account.id}`,
          text: w.reconcile(account.name, end),
          action: link(
            account.draft?.href ?? links.reconcile(account.id),
            w.reconcileAction,
            w.reconcileName(account.name),
          ),
        });
        break;
      }
      case "not_imported":
      case "empty_account": {
        const account = view.accounts.find((item) => item.id === reason.accountId);
        const since = reason.code === "empty_account" ? account?.last?.date : account?.filesThrough;
        if (!account || !since) {
          asSaid();
          break;
        }
        add("reconcile", {
          id: `reconcile-${account.id}`,
          text:
            reason.code === "empty_account"
              ? w.empty(account.name, formatDate(since))
              : w.notImported(account.name, formatDate(since)),
          action:
            reason.code === "empty_account"
              ? link(links.account?.(account.id), w.emptyAction, w.emptyName(account.name))
              : link(links.import, w.importAction, w.importName(account.name)),
        });
        break;
      }
      case "opening_not_posted":
        add("opening", {
          id: "opening",
          text: w.opening,
          action: link(links.opening, w.openingAction, w.openingAction),
        });
        break;
      case "stripe_not_compared":
      case "stripe_differs":
        add("stripe", {
          id: "stripe",
          text: reason.code === "stripe_differs" ? w.stripeDiffers : w.stripeNotCompared,
          action: link(links.stripe, w.stripeAction, w.stripeAction),
        });
        break;
      case "period_not_ended":
        add("other", {
          id: "not-ended",
          text: w.notEnded(view.period?.label ?? "", end),
        });
        break;
      case "stripe_payouts_mismatched":
        add("stripe", {
          id: "stripe-payouts",
          text: w.payouts(view.stripe?.payouts.mismatched ?? 0),
          action: link(links.stripe, w.payoutsAction, w.payoutsAction),
        });
        break;
      default:
        asSaid();
    }
  });
  return [...found.values()].sort((left, right) => left.rank - right.rank).map((item) => item.line);
}

/** Whether the books can be closed through the month: the service's own verdict, and nothing else. */
export function closeReady(view: ChecklistView): boolean {
  return view.verdict.state === "ready";
}

/** What does not stand in the way and is worth a look before closing, in the service's own sentences. */
export function closeLook(view: ChecklistView): string[] {
  return view.verdict.attention.map((reason) => reason.message);
}

/** The subset of a `reports.variance` reply that Close the books needs: plain data, no client coupling. */
export interface VarianceReportView {
  readonly periodStart: string;
  readonly asOf: string;
  readonly comparison: { readonly periodStart: string; readonly asOf: string } | null;
  readonly accounts: readonly {
    readonly statement: "profit-loss" | "balance-sheet";
    readonly accountId: string;
    readonly code: string;
    readonly name: string;
    readonly current: string;
    readonly prior: string;
    readonly change: string;
    readonly changePercent: string | null;
    readonly kind: "increase" | "decrease" | "new" | "dropped" | "sign_flip";
  }[];
  readonly missingPayees: readonly {
    readonly payeeId: string;
    readonly name: string;
    readonly direction: "spent" | "received";
    readonly priorAverage: string;
    readonly lastAmount: string;
    readonly lastMonth: string;
  }[];
  readonly unusualBalances: readonly {
    readonly accountId: string;
    readonly code: string;
    readonly name: string;
    readonly balance: string;
    readonly kind: "unusual_side" | "clearing_balance";
  }[];
}

export interface CloseVarianceLinks {
  readonly transactions: (accountId: string, from: string, to: string) => string;
  readonly payees: string | undefined;
  readonly profitLossCompare: (from: string, asOf: string) => string;
}

export interface CloseVarianceItem {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly amount: string;
  readonly href?: string | undefined;
  readonly actionLabel?: string | undefined;
  readonly actionName?: string | undefined;
}

export interface CloseVarianceSummary {
  readonly summary: string;
  readonly items: readonly CloseVarianceItem[];
  readonly compareHref?: string | undefined;
}

const CLOSE_VARIANCE_LIMIT = 8;

function priorPeriodLabel(comparison: {
  readonly periodStart: string;
  readonly asOf: string;
}): string {
  const startMonth = Number(comparison.periodStart.slice(5, 7));
  const endMonth = Number(comparison.asOf.slice(5, 7));
  if (comparison.periodStart.slice(0, 7) === comparison.asOf.slice(0, 7))
    return monthName(endMonth);
  return `${monthName(startMonth)} to ${monthName(endMonth)}`;
}

/** Turn a variance report into a calm, bounded list for Close the books. Routine balance-sheet cash
 * movements are left out here (the full CLI/API report still carries them): only profit-and-loss swings,
 * balance-sheet sign flips, missing recurring payees and unusual balances appear. Null when nothing is
 * flagged. */
export function closeVariances(
  report: VarianceReportView | null | undefined,
  links: CloseVarianceLinks,
): CloseVarianceSummary | null {
  if (!report) return null;
  const w = closeWords.variance;
  const priorLabel = report.comparison ? priorPeriodLabel(report.comparison) : "";
  const items: CloseVarianceItem[] = [];

  for (const row of report.unusualBalances) {
    items.push({
      id: `unusual-${row.accountId}`,
      label: row.name,
      detail: row.kind === "clearing_balance" ? w.clearingBalance : w.unusualSide,
      amount: row.balance,
      href: links.transactions(row.accountId, report.periodStart, report.asOf),
      actionLabel: w.seeTransactions,
      actionName: w.seeTransactionsIn(row.name),
    });
  }

  for (const payee of report.missingPayees) {
    items.push({
      id: `missing-${payee.direction}-${payee.payeeId}`,
      label: payee.name,
      detail:
        payee.direction === "received"
          ? w.missingPayeeReceived(formatMoney(payee.priorAverage))
          : w.missingPayeeSpent(formatMoney(payee.priorAverage)),
      amount: "0.00",
      ...(links.payees
        ? {
            href: links.payees,
            actionLabel: w.seePayees,
            actionName: w.seePayeesFor(payee.name),
          }
        : {}),
    });
  }

  const relevantSwings = report.accounts.filter(
    (row) => row.statement === "profit-loss" || row.kind === "sign_flip",
  );
  for (const row of relevantSwings) {
    const pct = row.changePercent !== null ? formatShare(row.changePercent) : undefined;
    let detail: string;
    if (row.kind === "new") detail = w.newSince(priorLabel);
    else if (row.kind === "dropped") detail = w.droppedFrom(formatMoney(row.prior), priorLabel);
    else if (row.kind === "sign_flip") detail = w.flippedFrom(formatMoney(row.prior), priorLabel);
    else if (row.kind === "increase")
      detail = w.upFrom(formatMoneyAbsolute(row.change), formatMoney(row.prior), pct);
    else detail = w.downFrom(formatMoneyAbsolute(row.change), formatMoney(row.prior), pct);
    items.push({
      id: `swing-${row.accountId}`,
      label: row.name,
      detail,
      amount: row.current,
      href: links.transactions(row.accountId, report.periodStart, report.asOf),
      actionLabel: w.seeTransactions,
      actionName: w.seeTransactionsIn(row.name),
    });
  }

  if (items.length === 0) return null;
  const shown = items.slice(0, CLOSE_VARIANCE_LIMIT);
  const hasComparison =
    report.comparison !== null && (relevantSwings.length > 0 || report.missingPayees.length > 0);
  return {
    summary: hasComparison ? w.since(items.length, priorLabel) : w.unusualOnly(items.length),
    items: shown,
    ...(hasComparison
      ? { compareHref: links.profitLossCompare(report.periodStart, report.asOf) }
      : {}),
  };
}
