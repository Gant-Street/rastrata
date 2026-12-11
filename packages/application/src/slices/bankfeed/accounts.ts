import { BridgeBudgetSpent, BridgeClient, BridgeError } from "../../bankfeed/client.ts";
import { QUOTA_WINDOW_MS } from "../../bankfeed/constants.ts";
import type { AccessUrl } from "../../bankfeed/credentials.ts";
import { listAccounts } from "../../bankfeed/listing.ts";
import { accountKeyOf } from "../../bankfeed/normalise.ts";
import type { ProblemView } from "../../bankfeed/problems.ts";
import { scrub } from "../../bankfeed/redact.ts";
import type {
  AccountList,
  BankfeedAccount,
  BankfeedFeedBalance,
  BankfeedMatch,
  BankfeedOverlap,
  InboxBalanceCheckList,
  InboxSourceList,
} from "../../client-contracts.gen.ts";
import { ApplicationError } from "../../errors.ts";
import { addDays } from "../../ingest/text.ts";
import { coverageOf, cutoverOrStart, lastCoveredOn } from "../banks/handlers.ts";
import { matchesFor } from "../banks/match.ts";
import type { BankAccountRow } from "../banks/store.ts";
import { callOperation } from "../shadow/operations.ts";
import type { SliceContext } from "../types.ts";
import { budgetGuard, recorder } from "./budget.ts";
import { bankfeedRuntime } from "./runtime.ts";
import { type AccountRow, type BankfeedStore, bankfeedStore, type LinkRow } from "./store.ts";
import { describeAll, namesFrom, pipeline } from "./sync.ts";
import { type BooksView, accountWire, note } from "./view.ts";

/** Asking the Bridge which accounts it lists, and showing the answer next to the book. */

/** A budget or an error from the Bridge as the error an operation reports. The message is scrubbed of
 * the credential whatever it says. */
export function asApplicationError(error: unknown, access: AccessUrl | null): ApplicationError {
  const clean = (text: string): string => scrub(text, access?.secrets ?? []);
  if (error instanceof BridgeBudgetSpent) {
    const when =
      error.until === null ? "" : ` It can ask again after ${new Date(error.until).toISOString()}.`;
    return new ApplicationError(
      error.reason === "rate_limited" ? "bankfeed_rate_limited" : "bankfeed_budget_spent",
      error.reason === "rate_limited"
        ? `SimpleFIN Bridge asked Rastrata to slow down, so no request is made for now.${when}`
        : `Rastrata has used its share of SimpleFIN Bridge's requests for the day (SimpleFIN Bridge expects about 24 a day and Rastrata stops at 20).${when}`,
      429,
      [],
      true,
    );
  }
  if (error instanceof BridgeError)
    return new ApplicationError(
      error.code,
      clean(error.message),
      error.code === "bankfeed_rate_limited"
        ? 429
        : error.code === "bankfeed_unavailable"
          ? 502
          : 424,
      [],
      error.retryable,
    );
  throw error;
}

/** One request: list the accounts (balances only), keep the answer's bytes and refresh what is known
 * about the accounts. The connection's problems and notes are replaced by what this answer said. */
export async function refreshListing(
  context: SliceContext,
  store: BankfeedStore,
  access: AccessUrl,
): Promise<{ readonly problems: ProblemView[]; readonly messages: string[] }> {
  const { service } = context;
  const runtime = bankfeedRuntime(service);
  const clock = (): number => Date.parse(runtime.now());
  const client = new BridgeClient(access, {
    fetch: runtime.fetch,
    now: clock,
    guard: budgetGuard(store, clock, null),
    onRequest: recorder(store),
    ...(runtime.sleep ? { sleep: runtime.sleep } : {}),
    ...(runtime.timeoutMs ? { timeoutMs: runtime.timeoutMs } : {}),
  });
  let listing: Awaited<ReturnType<typeof listAccounts>>;
  try {
    listing = await listAccounts(client, access.secrets);
  } catch (error) {
    const failure = asApplicationError(error, access);
    if (failure.code === "bankfeed_rate_limited" && error instanceof BridgeError)
      store.setPausedUntil(new Date(error.until ?? clock() + QUOTA_WINDOW_MS).toISOString());
    if (failure.code === "bankfeed_access_denied" || failure.code === "bankfeed_payment_required")
      store.setAttention(
        failure.code === "bankfeed_access_denied" ? "access_denied" : "payment_required",
        failure.message,
        runtime.now(),
      );
    throw failure;
  }
  const at = runtime.now();
  try {
    pipeline(service).archive(listing.bytes, "application/json", "simplefin-accounts.json");
  } catch {
    // The Inbox may not be available in this build; the answer is still used.
  }
  store.replaceAccounts(listing.accounts, at);
  const problems = describeAll(listing.set.problems, namesFrom(store));
  const messages = listing.set.messages.map((message) => note(message));
  store.saveListing(problems, messages, at);
  // The Bridge answered: whatever it had refused or asked before is over.
  if (store.connection().attentionCode !== null) store.setAttention(null, null, null);
  return { problems, messages };
}

/** The last four digits of an account as the bank names it ("Business Checking (1234)", "Visa ...5134"): the last group
 * of exactly four digits in its name, or null. SimpleFIN Bridge gives no other. */
export function lastFourOf(name: string): string | null {
  return [...name.matchAll(/(?<![0-9])[0-9]{4}(?![0-9])/g)].at(-1)?.[0] ?? null;
}

/** A listed account as Banks and cards' matching reads a connected account (banks/match.ts): the bank, the name, the
 * last digits from the name, and whether it waits for an answer. SimpleFIN Bridge does not say whether an account is a
 * checking account or a card, so any open bank, card or loan account in the books could be it. */
function asBankRow(row: AccountRow, link: LinkRow | undefined, skipped: boolean): BankAccountRow {
  return {
    accountId: row.accountId,
    institution: row.orgName ?? "",
    name: row.name,
    last4: lastFourOf(row.name),
    kind: "other",
    state: row.listed && row.support === "ok" && !skipped ? "active" : "inactive",
    ledgerAccountId: link?.ledgerAccountId ?? null,
    startOn: link?.startOn ?? null,
    bookedAt: link?.linkedAt ?? null,
    bookedBy: link?.linkedBy ?? null,
    firstSeenAt: row.firstSeenAt,
    seenAt: row.seenAt,
    lastReceivedAt: null,
    refreshId: null,
    queuedLines: 0,
  };
}

/** Statement files that already cover the first days of a linked account: the last day they cover and the day after
 * it, or null when the link starts after them. Another connection's lines are not statement files and do not count. */
export function overlapOf(
  sources: InboxSourceList | null,
  ledgerAccountId: string,
  accountKey: string,
  startOn: string,
): BankfeedOverlap | null {
  const through = (sources?.sources ?? [])
    .filter(
      (other) =>
        other.provider !== "simplefin" &&
        other.accountKey !== accountKey &&
        other.ledgerAccountId === ledgerAccountId &&
        other.batches > 0 &&
        other.lastLineOn !== null,
    )
    .map((other) => other.lastLineOn as string)
    .sort()
    .at(-1);
  return through !== undefined && through >= startOn
    ? { through, startOn: addDays(through, 1) }
    : null;
}

/** The first day an account is read from when nothing else is said: the day after the last line already in the
 * account in the books (a statement file, another connection, imported history), never before the cutover date or
 * the day the books start. */
export async function firstDayFor(
  context: SliceContext,
  ledgerAccountId: string,
  accountKey: string,
): Promise<{ readonly startOn: string; readonly after: string | null }> {
  const fallback = await cutoverOrStart(context, context.service.setupState());
  const coverage = await coverageOf(context, [ledgerAccountId], true);
  const after = lastCoveredOn(coverage, ledgerAccountId, accountKey);
  const next = after === null ? null : addDays(after, 1);
  return { startOn: next !== null && next > fallback ? next : fallback, after };
}

/** Everything a view of the accounts reads from the rest of the book. A quick view (`books: false`)
 * reads none of it and shows nothing that needs the ledger. */
export async function booksView(
  context: SliceContext,
  bookCurrency: string,
  books: boolean,
): Promise<BooksView> {
  const keyOf = (accountId: string): string => accountKeyOf(accountId) ?? `simplefin:${accountId}`;
  if (!books)
    return {
      bookCurrency,
      chartLabel: () => null,
      sourceStartOn: () => null,
      feedBalance: () => null,
      accountKey: keyOf,
      match: () => null,
      overlap: () => null,
    };
  const [chart, sources, checks] = await Promise.all([
    callOperation<AccountList>(context, "accounts.list").catch(() => null),
    callOperation<InboxSourceList>(context, "inbox.sources").catch(() => null),
    callOperation<InboxBalanceCheckList>(context, "inbox.balanceChecks", {
      provider: "simplefin",
    }).catch(() => null),
  ]);
  const labels = new Map((chart?.accounts ?? []).map((a) => [a.id, `${a.code} ${a.name}`]));
  const starts = new Map(
    (sources?.sources ?? [])
      .filter((source) => source.provider === "simplefin")
      .map((source) => [source.accountKey, source.startOn]),
  );
  const balances = new Map<string, BankfeedFeedBalance>(
    (checks?.checks ?? []).flatMap((check) =>
      check.provider === "simplefin"
        ? [
            [
              check.accountKey,
              {
                asOf: check.asOf,
                reported: check.reported,
                ledger: check.ledger,
                waiting: check.waiting,
                excluded: check.excluded,
                difference: check.difference,
              },
            ] as const,
          ]
        : [],
    ),
  );
  const matches = chart === null ? new Map<string, BankfeedMatch>() : await matched(context, chart);
  return {
    bookCurrency,
    chartLabel: (id) => labels.get(id) ?? null,
    sourceStartOn: (key) => starts.get(key) ?? null,
    feedBalance: (key) => balances.get(key) ?? null,
    accountKey: keyOf,
    match: (accountId) => matches.get(accountId) ?? null,
    overlap: (ledgerAccountId, key, startOn) => overlapOf(sources, ledgerAccountId, key, startOn),
  };
}

/** Where each account that waits for an answer goes by the evidence, and the day it would start: an earlier link of
 * the same account, its last digits or its name in an account's name (banks/match.ts), read from the day after the
 * last line already there; with no evidence, no account and the cutover date or the day the books start. Read only
 * while an account waits: right after connecting. */
async function matched(
  context: SliceContext,
  chart: AccountList,
): Promise<ReadonlyMap<string, BankfeedMatch>> {
  const store = bankfeedStore(context.service);
  const links = new Map(store.links().map((link) => [link.accountId, link]));
  const skips = store.skips();
  const rows = store.accounts();
  const waiting = rows.filter(
    (row) =>
      row.listed && row.support === "ok" && !links.has(row.accountId) && !skips.has(row.accountId),
  );
  if (waiting.length === 0) return new Map();
  const found = matchesFor(
    rows.map((row) => asBankRow(row, links.get(row.accountId), skips.has(row.accountId))),
    chart,
  );
  const fallback = await cutoverOrStart(context, context.service.setupState());
  const coverage =
    found.size > 0
      ? await coverageOf(
          context,
          [...found.values()].map((match) => match.ledgerAccountId),
          true,
        )
      : null;
  const out = new Map<string, BankfeedMatch>();
  for (const row of waiting) {
    const match = found.get(row.accountId);
    const key = accountKeyOf(row.accountId);
    const after =
      match && coverage && key !== null
        ? lastCoveredOn(coverage, match.ledgerAccountId, key)
        : null;
    const next = after === null ? null : addDays(after, 1);
    out.set(row.accountId, {
      ledgerAccountId: match?.ledgerAccountId ?? null,
      ledgerAccount: match?.ledgerAccount ?? null,
      reason: match?.reason ?? null,
      startOn: next !== null && next > fallback ? next : fallback,
      after,
    });
  }
  return out;
}

/** Every account SimpleFIN Bridge has listed, with whether it is linked or skipped. */
export function accountViews(store: BankfeedStore, books: BooksView): BankfeedAccount[] {
  const links = new Map(store.links().map((link) => [link.accountId, link]));
  const skips = store.skips();
  return store
    .accounts()
    .map((row) => accountWire(row, links.get(row.accountId), books, skips.has(row.accountId)));
}
