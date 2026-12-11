import type {
  AccountRow,
  InboxSummary,
  StripePayoutRow,
  StripeRoleStatus,
  StripeStatus,
  StripeSyncRun,
} from "@rastrata/application/client-contracts";
import type {
  StripeAccountOption,
  StripeBalanceView,
  StripeCardSummary,
  StripePayoutView,
  StripeRoleKey,
  StripeRoleView,
  StripeRun,
} from "@rastrata/ui/stripe/types";

/** Pure translation between what the Stripe operations return and what the screen shows. No
 * fetching, no state: so every rule here (what a change sends, what a refused key says) is tested
 * without a browser. */

export const SETTINGS = "stripe:configure";
export const SYNC = "stripe:sync";

export function accountOptions(accounts: readonly AccountRow[]): StripeAccountOption[] {
  return accounts.map((account) => ({
    value: account.id,
    label: `${account.code}  ${account.name}`,
    kind: account.role,
    closed: account.closedOn !== null,
  }));
}

export function roleView(role: StripeRoleStatus): StripeRoleView {
  return {
    role: role.role,
    required: role.required,
    state: role.state,
    accountId: role.accountId,
    code: role.code,
    problem: role.problem,
    removed: role.removed === true,
  };
}

export function runView(run: StripeSyncRun): StripeRun {
  return {
    id: run.id,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    disposition: run.disposition,
    requests: run.requests,
    transactions: run.transactions,
    newLines: run.newLines,
    duplicateLines: run.duplicateLines,
    heldLines: run.heldLines,
    payouts: run.payouts,
    through: run.through,
    errorCode: run.errorCode,
    errorMessage: run.errorMessage,
    notes: run.notes,
  };
}

export function balanceView(status: StripeStatus): StripeBalanceView {
  const b = status.balance;
  const snapshot = b.snapshot;
  return {
    readAt: snapshot?.readAt ?? null,
    currency: snapshot?.currency ?? status.bookCurrency,
    stripeTotal: snapshot?.total ?? null,
    available: snapshot?.available ?? null,
    pending: snapshot?.pending ?? null,
    unpaid: b.unpaid,
    unpaidCount: b.unpaidCount,
    difference: b.difference,
    inTransit: b.inTransit,
    ties: b.ties,
    stale: b.stale,
    explanation: b.explanation,
  };
}

export function payoutView(row: StripePayoutRow): StripePayoutView {
  return {
    id: row.id,
    arrivalOn: row.arrivalOn,
    amount: row.amount,
    currency: row.currency,
    status: row.status,
    automatic: row.automatic,
    booking: row.booking,
    memberCount: row.memberCount,
    memberNet: row.memberNet,
    difference: row.difference,
    deposit: row.deposit,
    reason: row.reason,
  };
}

/** The chosen accounts with one kind of Stripe money moved to another: what `stripe.configure` is sent, since its
 * mapping replaces the chosen accounts in full. The others stay as they are. */
export function mappingWith(
  status: StripeStatus,
  role: StripeRoleKey,
  accountId: string,
): { role: StripeRoleKey; accountId: string }[] {
  return [
    ...(status.settings?.mapping ?? [])
      .filter((m) => m.role !== role)
      .map((m) => ({ role: m.role, accountId: m.accountId })),
    { role, accountId },
  ];
}

/** How many of Stripe's lines wait for a person in the Inbox, across every Stripe source. */
export function stripeToReview(summary: InboxSummary | undefined): number | null {
  if (!summary) return null;
  return summary.sources
    .filter((source) => source.provider === "stripe")
    .reduce((sum, source) => sum + source.counts.toReview, 0);
}

export function cardSummary(status: StripeStatus): StripeCardSummary {
  const last = status.lastSync;
  return {
    stage: !status.configured
      ? "unconfigured"
      : !status.key.present && !status.link
        ? "no-key"
        : "ready",
    lastSync: last
      ? {
          at: last.finishedAt ?? last.startedAt,
          ok: last.disposition !== "failed",
          payouts: last.payouts,
        }
      : null,
    held: status.payouts.held,
    mismatched: status.payouts.mismatched,
    waiting: status.payouts.waiting,
    unmatched: status.payouts.unmatched,
  };
}

/** The first day of the fiscal year the book began in, "YYYY-MM-DD". */
export function fiscalYearStart(setup: {
  readonly fiscalYear: number;
  readonly fiscalYearStartMonth?: number | undefined;
}): string {
  return `${setup.fiscalYear}-${String(setup.fiscalYearStartMonth ?? 1).padStart(2, "0")}-01`;
}
