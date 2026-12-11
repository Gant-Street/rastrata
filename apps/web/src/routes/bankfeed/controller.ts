import type {
  AccountRow,
  BankfeedAccount,
  BankfeedAttention,
  BankfeedRun,
  BankfeedStatus,
  BankfeedSyncResult,
} from "@rastrata/application/client-contracts";
import type { BankfeedOverlap } from "@rastrata/ui";
import {
  BANKFEED_NEW_ACCOUNT,
  type BankfeedAccountView,
  type BankfeedAttentionView,
  type BankfeedCardSummary,
  type BankfeedChartOption,
  type BankfeedPauseView,
  type BankfeedRunView,
} from "@rastrata/ui/bankfeed/types";
import { formatInstant } from "@rastrata/ui/format";
import type { NewBankAccount } from "../accounting/create-bank-account";

/** Pure translation between what the bank feed operations return and what the screen shows. No
 * fetching, no state: so every rule here (which chart accounts may take a feed, why syncing is
 * blocked, what the Home line says) is tested without a browser. */

/** The workflow names under which a write is kept until the service has answered it, so a reply that
 * is lost can be resumed with exactly what was sent. The setup token is never one of them: it is
 * sent from a client that keeps nothing (see page.tsx). */
export const SYNC = "bankfeed:sync";
export const SETTINGS = "bankfeed:settings";
export const REFRESH = "bankfeed:accounts";
export const DISCONNECT = "bankfeed:disconnect";
export const linkKey = (accountId: string): string => `bankfeed:link:${accountId}`;
/** The workflow under which a new account for a bank account is made (its plan, commit and tags). */
export const createKey = (accountId: string): string => `bankfeed:create:${accountId}`;
export const unlinkKey = (accountId: string): string => `bankfeed:unlink:${accountId}`;

/** Roles whose accounts are Stripe's own: a bank feed does not feed them. */
const STRIPE_ROLE_KEYS = new Set(["stripe.balance", "payouts.in-transit"]);

/** The chart accounts a feed may be booked to: an open asset or liability that is not one of the
 * Stripe accounts. The service refuses anything else, and says why. */
export function chartOptions(accounts: readonly AccountRow[]): BankfeedChartOption[] {
  return accounts
    .filter(
      (account) =>
        (account.role === "asset" || account.role === "liability") &&
        account.closedOn === null &&
        !STRIPE_ROLE_KEYS.has(account.tags?.roleKey ?? ""),
    )
    .map((account) => ({ value: account.id, label: `${account.code} ${account.name}` }));
}

const UNSUPPORTED: Readonly<Record<string, string>> = {
  custom_currency:
    "This account is in a custom currency (an address, not a national currency), which Rastrata cannot book.",
  bad_id: "SimpleFIN Bridge gives this account an id Rastrata cannot keep, so it cannot be read.",
  ambiguous:
    "SimpleFIN Bridge lists another account with the same id, so Rastrata cannot tell them apart and will not read this one.",
};

/** The accounts the books already hold that a bank account could be: an open account the chart marks as a bank
 * account or a card (or as cash), not one of Stripe's, and not one another bank account is read into. With none, the
 * answer chosen already is a new account named as the bank names it. */
export function sameAccountCandidates(
  chart: readonly AccountRow[],
  taken: ReadonlySet<string>,
): AccountRow[] {
  return chart.filter(
    (account) =>
      (account.role === "asset" || account.role === "liability") &&
      account.closedOn === null &&
      (account.tags?.kind === "bank" ||
        account.tags?.kind === "card" ||
        account.tags?.cashFlowClass === "cash") &&
      !STRIPE_ROLE_KEYS.has(account.tags?.roleKey ?? "") &&
      !taken.has(account.id),
  );
}

/** The chart accounts another bank account is read into already. */
export function takenAccounts(accounts: readonly BankfeedAccount[]): ReadonlySet<string> {
  return new Set(
    accounts.flatMap((account) => (account.link ? [account.link.ledgerAccountId] : [])),
  );
}

/** The answer chosen already for an account that waits: the account the service's evidence points to, a new account
 * when the books hold nothing it could be, or "" for the owner to choose. Nothing for an account that does not wait. */
export function suggestionOf(
  account: BankfeedAccount,
  chart: readonly AccountRow[],
  taken: ReadonlySet<string>,
): string | undefined {
  if (account.state !== "unlinked" || account.skipped) return undefined;
  if (account.match?.ledgerAccountId) return account.match.ledgerAccountId;
  return sameAccountCandidates(chart, taken).length === 0 ? BANKFEED_NEW_ACCOUNT : "";
}

const CARD_NAME = /\b(card|credit|visa|mastercard|amex|american express|discover)\b/i;

/** The account the books get for a bank account that has none: named as the bank names it, and a card when its name
 * says so or the bank shows money owed on it; otherwise a bank account. */
export function newAccountFor(account: Pick<BankfeedAccount, "name" | "balance">): NewBankAccount {
  const owed = account.balance?.trim().startsWith("-") ?? false;
  return {
    name: account.name.trim(),
    kind: CARD_NAME.test(account.name) || owed ? "card" : "bank",
  };
}

/** What the books hold in an account, and how many of its transactions wait for review: the tiles of Banks and cards. */
export interface BooksFigures {
  readonly bookBalance: string | null;
  readonly toReview: number;
}

/** Statement files that still cover the first days of each linked account, by account. */
export function overlapsOf(
  accounts: readonly BankfeedAccount[],
): Readonly<Record<string, BankfeedOverlap>> {
  return Object.fromEntries(
    accounts.flatMap((account) =>
      account.link?.overlap ? [[account.id, account.link.overlap] as const] : [],
    ),
  );
}

export function accountView(
  account: BankfeedAccount,
  chart: readonly AccountRow[] = [],
  taken: ReadonlySet<string> = new Set(),
  figures: (ledgerAccountId: string) => BooksFigures | null = () => null,
): BankfeedAccountView {
  const link = account.link;
  const suggested = suggestionOf(account, chart, taken);
  const books = link ? figures(link.ledgerAccountId) : null;
  return {
    id: account.id,
    name: account.name,
    bank: account.bank,
    currency: account.currency,
    foreignCurrency: account.foreignCurrency,
    balance: account.balance,
    balanceOn: account.balanceOn,
    state: account.state,
    unsupported: account.support === "ok" ? null : (UNSUPPORTED[account.support] ?? null),
    link: link
      ? {
          ledgerAccountId: link.ledgerAccountId,
          ledgerAccount: link.ledgerAccount,
          startOn: link.startOn,
          through: link.through,
          lastSyncAt: link.lastSyncAt,
          lastError: link.lastError?.message ?? null,
          feedBalance: link.feedBalance,
        }
      : null,
    ...(suggested === undefined ? {} : { suggested, startsOn: account.match?.startOn ?? null }),
    skipped: account.skipped,
    bookBalance: books?.bookBalance ?? null,
    review:
      link && books
        ? {
            count: books.toReview,
            href: `/inbox?account=${encodeURIComponent(link.ledgerAccountId)}`,
          }
        : null,
  };
}

export function runView(run: BankfeedRun): BankfeedRunView {
  return {
    id: run.id,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    disposition: run.disposition,
    trigger: run.trigger,
    requests: run.requests,
    newLines: run.newLines,
    duplicateLines: run.duplicateLines,
    pendingSkipped: run.pendingSkipped,
    heldLines: run.heldLines,
    errorCode: run.errorCode,
    errorMessage: run.errorMessage,
    notes: run.notes,
  };
}

export function attentionView(items: readonly BankfeedAttention[]): BankfeedAttentionView[] {
  return items.map((item) => ({ code: item.code, severity: item.severity, message: item.message }));
}

/** Why a sync is paused, from the result of a sync. */
export function pauseOf(result: BankfeedSyncResult): BankfeedPauseView | null {
  return result.paused ? { message: result.paused.message, until: result.paused.until } : null;
}

/** Why requests are held back right now, from the status: SimpleFIN Bridge asked Rastrata to slow down. */
export function pauseFromStatus(status: BankfeedStatus, now: Date): BankfeedPauseView | null {
  const until = status.requests.pausedUntil;
  if (until === null || Date.parse(until) <= now.getTime()) return null;
  return {
    message:
      "SimpleFIN Bridge asked Rastrata to slow down, so nothing is asked of it until the pause ends.",
    until,
  };
}

/** Why syncing is not possible right now, in words; null when it is. */
export function syncBlocked(status: BankfeedStatus, now: Date): string | null {
  if (!status.connected) return "Connect your bank first.";
  if (status.linked === 0) return "Choose where an account goes first.";
  const pause = pauseFromStatus(status, now);
  if (pause?.until)
    return `Paused until ${formatInstant(pause.until)}. SimpleFIN Bridge limits how often Rastrata can ask.`;
  return null;
}

/** The Home line. Something that needs the owner is every error or warning; "info" is only good to
 * know ("2 accounts are not linked"). */
export function cardSummary(status: BankfeedStatus, now: Date): BankfeedCardSummary {
  const last = status.lastSync;
  return {
    stage: !status.connected ? "not-connected" : status.linked === 0 ? "no-links" : "ready",
    lastSync: last
      ? {
          at: last.finishedAt ?? last.startedAt,
          ok: last.disposition !== "failed",
          newLines: last.newLines,
        }
      : null,
    needsYou: status.attention.filter((item) => item.severity !== "info").length,
    paused: pauseFromStatus(status, now) !== null,
    unlinked: status.unlinked,
  };
}

/** The words for an error of a request: the service's own message (which already says what to do),
 * or a plain sentence when the failure was not the service's. */
export function messageOf(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message !== "" ? cause.message : fallback;
}
