/** `review.get`: everything that needs a person, gathered from the lanes that know it. Each part is another
 * lane's own operation, read the way a client would read it, so what is said here is what that lane's screen
 * says; this only puts them side by side, names every account, and shows as one the two lines of a transfer and
 * a payout with its deposit. */
import type {
  AccountList,
  BanksStatus,
  CutoverChecklist,
  InboxItem,
  InboxDetail,
  InboxPage,
  InboxSuggestion,
  ReconcileStatus,
  Review,
  ReviewInput,
  ReviewLine,
  ReviewOtherSide,
  ReviewPosting,
  ReviewSuggestion,
  StripeStatus,
} from "../../client-contracts.gen.ts";
import { ApplicationError } from "../../errors.ts";
import { isRuleOrMatch } from "../../ingest/suggested-by.ts";
import { sanitizeText } from "../../ingest/text.ts";
import { negateMoney, parseMoney } from "../../money.ts";
import { callOperation } from "../shadow/operations.ts";
import { matchWindow, planForBook } from "../stripe/matching.ts";
import { STRIPE_PROPOSER } from "../stripe/proposer.ts";
import { stripeStore } from "../stripe/store.ts";
import type { SliceContext, SliceHandlers } from "../types.ts";
import { type EarlierLookup, earlierLookup } from "./earlier.ts";
import { rulesWorthMaking } from "./rules.ts";
import { DEFAULT_REVIEW_LINES, MAX_REVIEW_PENDING } from "./schema.ts";

/** A transfer whose other side could be any of several lines is held to this confidence (`ingest/match.ts`). */
const UNCLEAR_TRANSFER = 50;

type Section = Review["unavailable"][number]["section"];
type NameOf = (accountId: string) => string;

function sourceOf(suggestion: InboxSuggestion): ReviewSuggestion["from"] {
  const { proposer, kind } = suggestion;
  if (kind === "match" || proposer === "journal-match") return "match";
  if (proposer.startsWith("rule:")) return "rule";
  if (proposer.startsWith("payee:")) return "payee";
  if (proposer === "transfer" || proposer === "duplicate") return proposer;
  if (kind === "event" || proposer === "stripe" || proposer.startsWith("plugin:")) return "payout";
  if (proposer === "classifier") return "history";
  if (proposer === "starter") return "merchant";
  return "other";
}

function suggestionOf(suggestion: InboxSuggestion, nameOf: NameOf): ReviewSuggestion {
  const from = sourceOf(suggestion);
  const books = (suggestion.legs ?? []).map(({ accountId, amount }): ReviewPosting => {
    const side = parseMoney(amount) < 0n ? { credit: negateMoney(amount) } : { debit: amount };
    return { accountId, account: nameOf(accountId), ...side };
  });
  const { entry } = suggestion;
  return {
    from,
    confidence: suggestion.confidence,
    // A payout's reason restates its entry, at length.
    ...(from !== "payout" && suggestion.reason !== "" ? { reason: suggestion.reason } : {}),
    ...(books.length > 0 && from !== "match" ? { books } : {}),
    ...(entry
      ? {
          entry: {
            journalId: entry.journalId,
            number: entry.number,
            date: entry.date,
            ...(entry.payee !== undefined ? { payee: entry.payee } : {}),
            description: entry.description,
            accounts: entry.accountIds.map(nameOf),
          },
        }
      : {}),
  };
}

const placed = (accountId: string | null, nameOf: NameOf) => ({
  accountId,
  account: accountId === null ? null : nameOf(accountId),
});

const words = (item: InboxItem): string => item.line.name ?? item.line.description;

const besideOf = (item: InboxItem, nameOf: NameOf): ReviewOtherSide => ({
  itemId: item.id,
  date: item.line.date,
  ...placed(item.ledgerAccountId, nameOf),
  amount: item.line.amount,
  description: words(item),
});

/** The line shown in the same row as another. */
type Beside = { readonly otherSide: InboxItem } | { readonly deposit: InboxItem };

function lineOf(
  item: InboxItem,
  beside: Beside | null,
  nameOf: NameOf,
  earlier: EarlierLookup | null,
): ReviewLine {
  const { line } = item;
  const receipts = line.attachments?.length ?? 0;
  const before =
    line.kind === "bankLine" && earlier ? earlier(line, parseMoney(line.amount) > 0n) : [];
  return {
    itemId: item.id,
    date: line.date,
    ...placed(item.ledgerAccountId, nameOf),
    amount: line.amount,
    description: words(item),
    ...(line.counterparty !== undefined ? { counterparty: line.counterparty } : {}),
    ...(line.memo !== undefined && line.memo.trim() !== "" ? { note: line.memo } : {}),
    ...(receipts > 0 ? { receipts } : {}),
    ...(item.flags.length > 0 ? { flags: item.flags } : {}),
    ...(beside && "otherSide" in beside ? { otherSide: besideOf(beside.otherSide, nameOf) } : {}),
    ...(beside && "deposit" in beside ? { deposit: besideOf(beside.deposit, nameOf) } : {}),
    ...(item.suggestion ? { suggestion: suggestionOf(item.suggestion, nameOf) } : {}),
    ...(before.length > 0
      ? {
          earlier: before.map(({ accountIds, times, lastOn }) => ({
            accounts: accountIds.map((accountId) => ({ accountId, account: nameOf(accountId) })),
            times,
            lastOn,
          })),
        }
      : {}),
  };
}

/** Whether a line can be accepted with the others once the owner has seen the list: a rule or a match speaks
 * for it, its other side is known when it is a transfer, and nothing about its text asks for care. */
const isReady = (item: InboxItem): boolean =>
  item.suggestion !== undefined &&
  isRuleOrMatch(item.suggestion) &&
  !(item.suggestion.kind === "transfer" && item.suggestion.confidence <= UNCLEAR_TRANSFER) &&
  item.flags.length === 0;

/** The bank deposits shown in their payout's row, by the payout's line: both wait, Stripe's own record speaks for
 * both, and to a person they are one thing. */
function depositsOf(
  items: readonly InboxItem[],
  service: SliceContext["service"],
): ReadonlyMap<string, InboxItem> {
  const payouts = new Map(
    items
      .filter(({ line }) => line.kind === "event" && line.provider === "stripe")
      .filter(isReady)
      .map((item) => [item.line.providerId, item.id]),
  );
  const found = new Map<string, InboxItem>();
  if (payouts.size === 0) return found;
  const { forDeposit } = planForBook(service, stripeStore(service).payouts(), matchWindow(service));
  for (const item of items) {
    if (item.line.kind !== "bankLine" || item.suggestion?.proposer !== STRIPE_PROPOSER) continue;
    const payout = payouts.get(forDeposit.get(item.id)?.payout ?? "");
    if (payout !== undefined && isReady(item)) found.set(payout, item);
  }
  return found;
}

async function reviewGet(input: ReviewInput, context: SliceContext): Promise<Review> {
  const limit = input.limit ?? DEFAULT_REVIEW_LINES;
  const unavailable: { section: Section; reason: string }[] = [];
  /** A section another lane refuses is named and left out; anything but a refusal is a fault and is thrown. */
  const section = async <T>(name: Section, operation: string): Promise<T | null> => {
    try {
      return await callOperation<T>(context, operation);
    } catch (error) {
      if (!(error instanceof ApplicationError)) throw error;
      unavailable.push({ section: name, reason: sanitizeText(error.message, 600) });
      return null;
    }
  };

  const chart = await callOperation<AccountList>(context, "accounts.list");
  const names = new Map(chart.accounts.map((row) => [row.id, `${row.code} ${row.name}`]));
  const nameOf: NameOf = (accountId) => names.get(accountId) ?? accountId;

  const inbox = await callOperation<InboxPage>(context, "inbox.list", {
    filter: { status: ["new", "proposed"], covered: false },
    sort: "date_asc",
    pageSize: limit,
  });
  const pending = inbox.pending ?? [];

  const earlier = inbox.items.length > 0 ? await earlierLookup(context.service) : null;
  const listed = new Map(inbox.items.map((item) => [item.id, item]));
  const deposits = depositsOf(inbox.items, context.service);
  const shown = new Set([...deposits.values()].map((item) => item.id));
  const ready: ReviewLine[] = [];
  const decide: ReviewLine[] = [];
  for (const item of inbox.items) {
    if (shown.has(item.id)) continue;
    shown.add(item.id);
    const pair = item.suggestion?.kind === "transfer" ? item.suggestion.pairItemId : undefined;
    if (pair === undefined) {
      const deposit = deposits.get(item.id);
      (isReady(item) ? ready : decide).push(
        lineOf(item, deposit ? { deposit } : null, nameOf, earlier),
      );
      continue;
    }
    const other =
      listed.get(pair) ??
      (await callOperation<InboxDetail>(context, "inbox.get", { itemId: pair })).item;
    // Two lines are one transfer when each says so of the other. A line that could be the other side of several
    // is suggested to all of them, and each of those is still a line of its own, for the owner to look at.
    if (other.suggestion?.pairItemId !== item.id) {
      decide.push(lineOf(item, { otherSide: other }, nameOf, earlier));
      continue;
    }
    shown.add(other.id);
    // The side the money left is the side a person thinks of it from.
    const [from, to] = parseMoney(item.line.amount) > 0n ? [other, item] : [item, other];
    (isReady(from) && isReady(to) ? ready : decide).push(
      lineOf(from, { otherSide: to }, nameOf, earlier),
    );
  }

  const rules = await rulesWorthMaking(context, decide, chart, nameOf);

  const reconcile = await section<ReconcileStatus>("accounts", "reconcile.status");
  const checklist = await section<CutoverChecklist>("close", "cutover.checklist");
  const banks = await section<BanksStatus>("connections", "banks.status");
  const stripe = await section<StripeStatus>("stripe", "stripe.status");

  return {
    asOf: context.service.today(),
    bookRevision: (await context.service.readAggregate()).aggregate.state.bookRevision.toString(),
    currency: chart.currency,
    toReview: inbox.counts.toReview,
    ready,
    decide,
    notListed: Math.max(0, inbox.counts.toReview - shown.size),
    drafted: inbox.counts.postable ?? inbox.counts.drafted,
    coveredByPayouts: inbox.counts.covered ?? 0,
    rules,
    pending: pending.slice(0, MAX_REVIEW_PENDING).map((charge) => ({
      date: charge.date,
      ...placed(charge.ledgerAccountId, nameOf),
      amount: charge.amount,
      description: charge.description,
      ...(charge.counterparty !== undefined ? { counterparty: charge.counterparty } : {}),
    })),
    pendingCount: pending.length,
    accounts: (reconcile?.accounts ?? [])
      .filter((row) => row.tracked)
      .slice(0, 200)
      .map((row) => ({
        accountId: row.account.id,
        account: nameOf(row.account.id),
        balance: row.bookBalance,
        reconciledThrough: row.lastReconciledDate,
        uncleared: row.unclearedCount,
        reconciling: row.openReconciliationId !== null,
      })),
    close:
      checklist === null
        ? null
        : {
            month: checklist.period?.label ?? null,
            endsOn: checklist.period?.endsOn ?? null,
            state: checklist.verdict.state,
            left: checklist.verdict.blocking.map((reason) => reason.message),
            // What the month shows besides: money in an account for what fits nowhere else, and where it came from.
            notes: [...checklist.verdict.attention, ...(checklist.notes ?? [])]
              .slice(0, 80)
              .map((note) => sanitizeText(note.message, 600)),
            openMonths: checklist.openPeriods.filter((period) => period.ended).length,
          },
    connections: (banks?.accounts ?? [])
      .flatMap((row) =>
        row.attention === null
          ? []
          : [
              {
                institution: row.institution,
                name: row.last4 ? `${row.name} ${row.last4}` : row.name,
                attention: row.attention,
              },
            ],
      )
      .slice(0, 100),
    stripe:
      stripe === null || !stripe.configured
        ? null
        : {
            balance: stripe.balance.snapshot?.total ?? null,
            ties: stripe.balance.ties,
            explanation: stripe.balance.explanation,
          },
    unavailable,
  };
}

export const reviewHandlers: SliceHandlers = {
  "review.get": (input, context) => reviewGet(input as ReviewInput, context),
};
