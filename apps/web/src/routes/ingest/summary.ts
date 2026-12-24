import type {
  AccountList,
  AccountRow,
  BankfeedStatus,
  InboxBalanceCheck,
  InboxSource,
  InboxConnectStripe,
  InboxSummary,
  ReconcileStatus,
  StripeStatus,
} from "@rastrata/application/client-contracts";
import { negateMoney } from "@rastrata/application/money";
import type { AccountChoiceItem, BankTileData, BankTileLinks } from "@rastrata/ui/banking/types";
import { tileWords } from "@rastrata/ui/banking/words";
import { createMemo, createRoot } from "solid-js";
import { BrowserApplicationClient } from "../../application-client";
import { capabilities, has } from "../../capabilities";
import { currentEpoch } from "../../held";
import { createLoader } from "../../loader";
import { STATEMENT_BALANCE_PROVIDERS } from "../reconcile/figures";

/** What the bank tiles, the account strip and the tab row's count know about the book's banking, read
 * once and shared. Everything here is built from the operations the lanes already have
 * (`accounts.list`, `inbox.summary`, `inbox.balanceChecks`, `reconcile.status`, and the two
 * connection summaries), so no screen asks for these again: Home draws the tiles, the Banking tabs
 * draw a count, and all of them read the same answer. */

export type BankingState = "loading" | "ready" | "error";

/** The raw answers the tiles are built from. `feed` and `stripe` are `null` when that read could not
 * be made: a tile then says nothing about its connection, and never guesses. */
export interface BankingReads {
  readonly accounts: AccountList;
  readonly inbox: InboxSummary;
  /** Empty when the read failed: a tile then has no statement line, which is a smaller claim. */
  readonly checks: readonly InboxBalanceCheck[];
  readonly status: ReconcileStatus;
  readonly feed?: BankfeedStatus | null;
  readonly stripe?: StripeStatus | null;
}

export interface BankingRead {
  readonly tiles: readonly BankTileData[];
  /** Transactions waiting for a person across every source, including ones with no chart account yet. */
  readonly toReview: number;
  /** What Stripe's status said, for Banks and cards' Stripe block; null when it could not be read. */
  readonly stripe: StripeRead | null;
  /** The deposits the book says Stripe paid out while Stripe is not connected (`inbox.summary`), or null when there
   * are none, Stripe is connected or the business said Not now. */
  readonly connectStripe: InboxConnectStripe | null;
}

/** What Stripe's status said, with the account in the books its balance is in (null before there is one). */
export interface StripeRead {
  readonly status: StripeStatus;
  readonly ledger: { readonly id: string; readonly code: string; readonly name: string } | null;
}

export interface BankingSummary {
  /** One tile per bank, card and Stripe account, in chart order. Empty until the first read. */
  tiles(): readonly BankTileData[];
  /** `loading` until the first read finishes; `error` when the first read failed. A later read that
   * fails leaves the last answer in place and sets `stale`. */
  state(): BankingState;
  /** The last answer could not be refreshed, so what is shown may be out of date. */
  stale(): boolean;
  /** A read is under way (the last answer stays on screen while it runs). */
  refreshing(): boolean;
  /** Transactions waiting for review, or undefined until it has been read. */
  toReview(): number | undefined;
  /** What Stripe's status said, or null until it has been read or when it could not be. */
  stripe(): StripeRead | null;
  /** Stripe payouts in the bank while Stripe is not connected, or null (see `BankingRead`). */
  connectStripe(): InboxConnectStripe | null;
  /** Read again. A caller that only wants fresh numbers on arrival passes `maxAgeMs` so a read that
   * just finished is not repeated. */
  reload(maxAgeMs?: number): Promise<void>;
}

const sum = (values: Iterable<number>): number => {
  let total = 0;
  for (const value of values) total += value;
  return total;
};

/** A balance as a statement prints it, in the way the books carry it. A card's balance owed is
 * positive on the statement and negative in the books. */
const inBooks = (balance: string, normalSide: "debit" | "credit"): string =>
  normalSide === "credit" ? negateMoney(balance) : balance;

const RANK = { reconciliation: 3, statement: 2, feed: 1 } as const;

interface Reported {
  readonly balance: string;
  readonly asOf: string;
  readonly source: "statement" | "feed" | "reconciliation";
}

/** The newest balance an outside party has reported for one account: a statement file, the bank's
 * feed or a reconciled statement. The newest date wins; on one date the reconciled statement is the
 * one the owner confirmed, then a statement, then a feed. */
function newestReport(candidates: readonly Reported[]): Reported | undefined {
  return [...candidates].sort(
    (left, right) => right.asOf.localeCompare(left.asOf) || RANK[right.source] - RANK[left.source],
  )[0];
}

function feedConnection(
  feed: BankfeedStatus | null | undefined,
  accountId: string,
): BankTileData["connection"] | undefined {
  const linked = feed?.accounts.find((entry) => entry.link?.ledgerAccountId === accountId);
  if (!feed || !linked?.link) return undefined;
  const syncedAt = linked.link.lastOkAt ?? linked.link.lastSyncAt;
  // What is wrong is said on the tile: the connection is gone, or the bank's last sync did not finish.
  const problem = !feed.connected
    ? tileWords.connectionStopped
    : linked.link.lastError !== null
      ? tileWords.readFailed(linked.bank ?? "your bank")
      : null;
  return {
    kind: "feed",
    state: problem !== null ? "attention" : "connected",
    ...(problem !== null ? { problem } : {}),
    ...(syncedAt ? { syncedAt } : {}),
  };
}

function accountTiles(reads: BankingReads): BankTileData[] {
  const byId = new Map(reads.accounts.accounts.map((account) => [account.id, account]));
  const tiles: BankTileData[] = [];
  for (const row of reads.status.accounts) {
    if (!row.tracked) continue;
    const chartAccount = byId.get(row.account.id);
    if (chartAccount?.closedOn) continue;
    const sources = reads.inbox.sources.filter(
      (source) => source.ledgerAccountId === row.account.id,
    );
    const candidates: Reported[] = reads.checks
      .filter((check) => check.ledgerAccountId === row.account.id)
      .map((check) => ({
        balance: check.reported,
        asOf: check.asOf,
        source: STATEMENT_BALANCE_PROVIDERS.has(check.provider) ? "statement" : "feed",
      }));
    const last =
      row.lastReconciledDate !== null && row.lastReconciledBalance !== null
        ? {
            date: row.lastReconciledDate,
            balance: inBooks(row.lastReconciledBalance, row.account.normalSide),
          }
        : undefined;
    if (last) candidates.push({ balance: last.balance, asOf: last.date, source: "reconciliation" });
    const report = newestReport(candidates);
    const connection = feedConnection(reads.feed, row.account.id);
    tiles.push({
      accountId: row.account.id,
      code: row.account.code,
      name: row.account.name,
      kind: row.account.role === "liability" ? "card" : "bank",
      bookBalance:
        byId.get(row.account.id)?.balance ?? inBooks(row.bookBalance, row.account.normalSide),
      ...(report
        ? {
            statementBalance: report.balance,
            statementAsOf: report.asOf,
            statementSource: report.source,
          }
        : {}),
      toReview: sum(sources.map((source) => source.counts.toReview)),
      imported: sources.some((source) => source.counts.total > 0),
      ...(last ? { lastReconciled: last } : {}),
      ...(connection ? { connection } : {}),
    });
  }
  return tiles;
}

/** The account in the books Stripe's balance is in: the one Stripe's settings name, else the one tagged for it. */
function stripeLedger(reads: BankingReads): AccountRow | undefined {
  const balanceRole = reads.stripe?.roles.find((role) => role.role === "stripe.balance");
  return (
    (balanceRole?.accountId
      ? reads.accounts.accounts.find((account) => account.id === balanceRole.accountId)
      : undefined) ??
    reads.accounts.accounts.find((account) => account.tags?.roleKey === "stripe.balance")
  );
}

/** Stripe, as a tile: shown when the book has the Stripe accounts, a connection (a key or a linked
 * Stripe account), or anything imported from Stripe, so a book with no Stripe in it is not offered
 * one. Not connected is a state of the tile, with the one way in, and never a warning. */
function stripeTile(reads: BankingReads): BankTileData | null {
  const stripe = reads.stripe ?? null;
  const connected = Boolean(stripe && (stripe.key.present || stripe.link != null));
  const sources: readonly InboxSource[] = reads.inbox.sources.filter(
    (source) => source.provider === "stripe",
  );
  const chart = stripeLedger(reads);
  if (!connected && !chart && sources.length === 0) return null;
  const snapshot = stripe?.balance.snapshot ?? null;
  const ties = stripe?.balance.ties === true;
  const chartBalance = chart?.balance ?? null;
  // Rastrata books Stripe by payout, so the Stripe balance account clears to 0.00 after each payout
  // while recent sales wait inside Stripe for the next payout. When Stripe and Rastrata agree to the
  // cent, show Stripe's balance with "Waiting for payout" instead of a false discrepancy (`0.00` /
  // `Stripe says ...`). Only show `Stripe says ...` when the two figures genuinely differ.
  const payoutPending =
    snapshot !== null && ties && (chartBalance === null || chartBalance === "0.00");
  const bookBalance = payoutPending ? snapshot.total : chartBalance;
  const waitingForPayout = payoutPending && snapshot.total !== "0.00";
  // Where the service cannot connect Stripe (no credential of its own and no Stripe app on the control
  // plane), the tile has no connection to speak of: it shows the balance and the way Stripe is booked.
  const connection: BankTileData["connection"] | undefined =
    stripe && has(capabilities(), "stripe")
      ? {
          kind: "stripe",
          // A key with a problem or a sync that failed is a fault; a connection whose accounts are not
          // chosen yet is the next step, and the tile does not call it one.
          state: !connected
            ? "not_connected"
            : stripe.key.problem !== null
              ? "attention"
              : !stripe.configured
                ? "setup"
                : stripe.lastSync?.disposition === "failed"
                  ? "attention"
                  : "connected",
          ...(connected && stripe.key.problem !== null
            ? { problem: tileWords.stripeKeyProblem }
            : connected && stripe.configured && stripe.lastSync?.disposition === "failed"
              ? { problem: tileWords.stripeReadFailed }
              : {}),
          ...(stripe.lastSync?.finishedAt ? { syncedAt: stripe.lastSync.finishedAt } : {}),
        }
      : undefined;
  return {
    accountId: chart?.id ?? "",
    code: chart?.code ?? "",
    name: "Stripe",
    kind: "stripe",
    bookBalance,
    ...(!payoutPending && snapshot
      ? {
          statementBalance: snapshot.total,
          statementAsOf: snapshot.readAt,
          statementSource: "feed" as const,
        }
      : {}),
    ...(waitingForPayout ? { waitingForPayout: true } : {}),
    toReview: sum(sources.map((source) => source.counts.toReview)),
    imported: sources.some((source) => source.counts.total > 0),
    ...(connection ? { connection } : {}),
  };
}

/** The tiles and the count, from what the operations returned. Pure: no reading, no clock. */
export function buildBanking(reads: BankingReads): BankingRead {
  const stripe = stripeTile(reads);
  const ledger = reads.stripe ? stripeLedger(reads) : undefined;
  return {
    tiles: [...accountTiles(reads), ...(stripe ? [stripe] : [])],
    toReview: reads.inbox.counts.toReview,
    stripe: reads.stripe
      ? {
          status: reads.stripe,
          ledger: ledger ? { id: ledger.id, code: ledger.code, name: ledger.name } : null,
        }
      : null,
    connectStripe: reads.inbox.connectStripe ?? null,
  };
}

/** Where a tile goes: a bank or card account opens its own transactions; Stripe opens its payouts. Connecting
 * Stripe is done in Settings. */
export const bankTileLinks: BankTileLinks = {
  open: (tile) =>
    tile.kind === "stripe"
      ? "/accounts/stripe"
      : `/ledger?accountId=${encodeURIComponent(tile.accountId)}`,
  connect: () => "/settings/stripe",
};

/** Where a bank is connected: through Stripe on a hosted service with accounts, through a feed of the service's own
 * where it keeps the credential, nowhere else. */
export function connectBankPath(): string | null {
  const can = capabilities();
  return can.banks ? "/settings/banks" : can.connections ? "/settings/bankfeed" : null;
}

async function readBanking(client: BrowserApplicationClient): Promise<BankingRead> {
  /** A read the tiles can do without: it narrows what a tile says, and never what is true. */
  const optional = async <T>(read: () => Promise<T>): Promise<T | null> => {
    try {
      return await read();
    } catch {
      return null;
    }
  };
  const [accounts, inbox, status, checks, feed, stripe] = await Promise.all([
    client.read("accounts.list", {}),
    client.read("inbox.summary", {}),
    client.read("reconcile.status", {}),
    optional(() => client.read("inbox.balanceChecks", {})),
    optional(() => client.read("bankfeed.status", { books: false })),
    optional(() => client.read("stripe.status", { books: false })),
  ]);
  return buildBanking({ accounts, inbox, status, checks: checks?.checks ?? [], feed, stripe });
}

function peekBanking(client: BrowserApplicationClient): BankingRead | undefined {
  const accounts = client.peek?.("accounts.list", {});
  const inbox = client.peek?.("inbox.summary", {});
  const status = client.peek?.("reconcile.status", {});
  if (!accounts || !inbox || !status) return undefined;
  const checks = client.peek?.("inbox.balanceChecks", {});
  const feed = client.peek?.("bankfeed.status", { books: false }) ?? null;
  const stripe = client.peek?.("stripe.status", { books: false }) ?? null;
  return buildBanking({ accounts, inbox, status, checks: checks?.checks ?? [], feed, stripe });
}

/** The banking summary for a client, held in plain signals (never a suspending resource): the last
 * answer stays on screen while the next is read, and a read that fails after one succeeded says the
 * figures may be out of date rather than replacing them with nothing. Create it inside a reactive
 * owner; `bankingSummary()` is the one the application shares. */
export function createBankingSummary(client: BrowserApplicationClient): BankingSummary {
  let finishedAt = 0;
  let loadedEpoch = -1;
  const reads = createLoader(
    async () => {
      const epoch = currentEpoch();
      try {
        const result = await readBanking(client);
        loadedEpoch = epoch;
        return result;
      } finally {
        finishedAt = Date.now();
      }
    },
    { peek: () => peekBanking(client) },
  );
  const tiles = createMemo(() => reads.value()?.tiles ?? []);
  return {
    tiles,
    state: () =>
      reads.value() !== undefined ? "ready" : reads.error() !== undefined ? "error" : "loading",
    stale: () => reads.value() !== undefined && reads.error() !== undefined,
    refreshing: () => reads.loading(),
    toReview: () => reads.value()?.toReview,
    stripe: () => reads.value()?.stripe ?? null,
    connectStripe: () => reads.value()?.connectStripe ?? null,
    reload: async (maxAgeMs = 0) => {
      if (
        maxAgeMs > 0 &&
        loadedEpoch === currentEpoch() &&
        (reads.loading() || Date.now() - finishedAt < maxAgeMs)
      )
        return;
      await reads.reload();
    },
  };
}

let shared: BankingSummary | undefined;

/** The one banking summary the whole application reads: the tiles on Home, the account strip, and
 * the count on the For review tab. It is made on first use, outside any page, so it outlives each
 * page that asks for it, and it reads again when the window comes back to the front. A page that
 * changes what is waiting (an action on For review, an import) calls `reload()`. */
export function bankingSummary(): BankingSummary {
  if (shared) return shared;
  const made = createRoot(() =>
    createBankingSummary(new BrowserApplicationClient(window.localStorage)),
  );
  shared = made;
  if (typeof document !== "undefined")
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void made.reload(15_000);
    });
  // Every successful write of the application says so (the shell re-reads its tab counts on it); what is
  // waiting, and the balances, may have moved, so the tiles read again.
  if (typeof window !== "undefined")
    window.addEventListener("rastrata:write", () => void made.reload());
  return made;
}

/** The accounts the list of transactions for review can be narrowed to: each bank account, card and Stripe
 * that a statement or a connection has brought transactions for. An account nothing has come in for is
 * left out (there is nothing of its own to show), and the page offers the select only when more than one
 * is here. Pure: the page draws it. */
export function accountChoicesOf(tiles: readonly BankTileData[]): AccountChoiceItem[] {
  return tiles
    .filter((tile) => tile.imported || tile.toReview > 0)
    .map((tile) => ({
      key: tile.kind === "stripe" ? "provider:stripe" : tile.accountId,
      label: tile.name,
    }));
}
