import {
  array,
  date,
  id,
  nullable,
  object,
  operation,
  ref,
  revision,
  signedMoney,
  money,
  text,
  type Schema,
} from "../../schema-kit.ts";
import type { SliceSchema } from "../types.ts";

const count: Schema = { type: "integer", minimum: 0, maximum: 2147483647 };
const oneOf = (...values: readonly string[]): Schema => ({ type: "string", enum: [...values] });

/** The most lines one answer lists; the rest are counted. A person decides a few dozen at a sitting. */
export const MAX_REVIEW_LINES = 100;
export const DEFAULT_REVIEW_LINES = 50;
export const MAX_REVIEW_PENDING = 50;
export const MAX_REVIEW_RULES = 10;

/** Every account is given with its name beside its identifier, so that what is shown to a person never needs
 * the chart to be read first. */
const account = { accountId: id, account: text(300) };

const definitions: Readonly<Record<string, Schema>> = {
  ReviewInput: object({ limit: { type: "integer", minimum: 1, maximum: MAX_REVIEW_LINES } }, []),
  ReviewAccountName: object(account),
  /** One side of an entry: a debit or a credit, never both. */
  ReviewPosting: object({ ...account, debit: money, credit: money }, ["accountId", "account"]),
  /** An entry already in the books that a line was found to be. */
  ReviewEntry: object(
    {
      journalId: id,
      number: revision,
      date,
      payee: text(200),
      description: text(1000),
      accounts: array(text(300), 100),
    },
    ["journalId", "number", "date", "description", "accounts"],
  ),
  ReviewSuggestion: object(
    {
      /** Where it comes from. `rule` and `payee` are the owner's own standing choices; `match`, `transfer`
       * and `payout` are the line's own record found elsewhere; `history` (how similar lines were booked),
       * `merchant` (what a merchant usually is) and `duplicate` (it looks like a line another source brought
       * in, and accepting it sets the line aside) are guesses. */
      from: oneOf(
        "rule",
        "payee",
        "match",
        "transfer",
        "duplicate",
        "payout",
        "history",
        "merchant",
        "other",
      ),
      confidence: { type: "integer", minimum: 0, maximum: 100 },
      reason: text(300),
      /** The entry accepting it would draft. Absent for a match, which books nothing. */
      books: array(ref("ReviewPosting"), 100),
      entry: ref("ReviewEntry"),
    },
    ["from", "confidence"],
  ),
  /** How posted lines that read the same, with money moving the same way, are booked. More than one account when
   * the entry is split. */
  ReviewEarlier: object({
    accounts: array(ref("ReviewAccountName"), 20),
    times: count,
    lastOn: date,
  }),
  /** The line that belongs with this one: the other side of a transfer, or the bank deposit of a payout. */
  ReviewOtherSide: object({
    itemId: id,
    date,
    accountId: nullable(id),
    account: nullable(text(300)),
    amount: signedMoney,
    description: text(4000),
  }),
  ReviewLine: object(
    {
      itemId: id,
      date,
      accountId: nullable(id),
      account: nullable(text(300)),
      /** As the bank or card says it: negative is money out, or a purchase on a card. */
      amount: signedMoney,
      description: text(4000),
      counterparty: text(1000),
      /** What the owner or the cardholder wrote about it, and how many receipts came with it. */
      note: text(2000),
      receipts: count,
      flags: array(text(40), 12),
      otherSide: ref("ReviewOtherSide"),
      /** For a Stripe payout: the bank line it arrived as, when that waits too. Each of the two lines books an
       * entry of its own, so both are accepted. */
      deposit: ref("ReviewOtherSide"),
      suggestion: ref("ReviewSuggestion"),
      earlier: array(ref("ReviewEarlier"), 3),
    },
    ["itemId", "date", "accountId", "account", "amount", "description"],
  ),
  /** A rule worth making: the owner has booked every line it matches to one account. */
  ReviewRule: object({
    /** The rule itself, as `rules.create` takes it. */
    rule: ref("RuleInput"),
    /** Where it books. */
    ...account,
    /** How many posted lines it matches, every one of them booked there. */
    times: count,
    /** The lines waiting now that it would speak for. */
    itemIds: array(id, 50),
  }),
  ReviewPending: object(
    {
      date,
      accountId: nullable(id),
      account: nullable(text(300)),
      amount: signedMoney,
      description: text(4000),
      counterparty: text(1000),
    },
    ["date", "accountId", "account", "amount", "description"],
  ),
  ReviewAccount: object({
    ...account,
    /** The books' balance in the account's normal orientation: what a bank account holds, what a card owes. */
    balance: signedMoney,
    reconciledThrough: nullable(date),
    uncleared: count,
    /** A reconciliation was started and is not finished. */
    reconciling: { type: "boolean" },
  }),
  ReviewClose: object({
    /** The earliest open month, or null when every month is closed. */
    month: nullable(text(80)),
    endsOn: nullable(date),
    state: oneOf("ready", "not_yet", "nothing_to_close"),
    left: array(text(600), 80),
    notes: array(text(600), 80),
    openMonths: count,
  }),
  ReviewConnection: object({ institution: text(200), name: text(200), attention: text(700) }),
  ReviewStripe: object({
    balance: nullable(signedMoney),
    ties: { type: "boolean" },
    explanation: text(1500),
  }),
  ReviewUnavailable: object({
    section: oneOf("accounts", "close", "connections", "stripe"),
    reason: text(600),
  }),
  Review: object(
    {
      asOf: date,
      bookRevision: revision,
      currency: text(3),
      /** The lines that wait for a decision. A transfer is two of them, and so are a payout and its deposit. */
      toReview: count,
      /** Lines a rule or a match speaks for: they can be accepted together once the owner has seen them. */
      ready: array(ref("ReviewLine"), MAX_REVIEW_LINES),
      /** Lines that need the owner: a guess, nothing suggested, a transfer with more than one possible other side, or
       * a flag. */
      decide: array(ref("ReviewLine"), MAX_REVIEW_LINES),
      /** Of `toReview`, the lines not listed here (the newest). */
      notListed: count,
      /** Lines decided and not posted yet. */
      drafted: count,
      /** Lines a payout books. They are decided and posted with it, and are not part of `toReview`. */
      coveredByPayouts: count,
      /** Rules that would end questions the owner has answered the same way three times or more. */
      rules: array(ref("ReviewRule"), MAX_REVIEW_RULES),
      pending: array(ref("ReviewPending"), MAX_REVIEW_PENDING),
      pendingCount: count,
      accounts: array(ref("ReviewAccount"), 200),
      close: nullable(ref("ReviewClose")),
      connections: array(ref("ReviewConnection"), 100),
      stripe: nullable(ref("ReviewStripe")),
      /** A section that could not be read. It is not known to be in order. */
      unavailable: array(ref("ReviewUnavailable"), 4),
    },
    // `rules` is newer than the first release of the contract.
    [
      "asOf",
      "bookRevision",
      "currency",
      "toReview",
      "ready",
      "decide",
      "notListed",
      "drafted",
      "coveredByPayouts",
      "pending",
      "pendingCount",
      "accounts",
      "close",
      "connections",
      "stripe",
      "unavailable",
    ],
  ),
};

export const reviewSchema: SliceSchema = {
  name: "review",
  definitions,
  operations: [
    operation(
      "review.get",
      "Everything that needs a person, in one answer. The lines waiting in the Inbox, oldest first, in two lists: ready (a rule or a match speaks for the line) and decide (a guess, nothing suggested, or something to look at). Each line has its account, amount, what the owner wrote about it and how many receipts came with it, the entry its suggestion would book with every account named, and how posted lines that read the same are booked. A transfer between two of the owner's accounts is one row with its other side, and a Stripe payout is one row with its bank deposit when both wait. Then rules worth making, each tried against the books, for lines the owner has always booked to one account. Then the charges still pending, each bank and card account's balance and how far it is reconciled, what is left before the month can close, bank connections that need attention and whether the Stripe balance ties. Reads the other lanes' operations; a section that cannot be read is named in unavailable. Changes nothing.",
      "read",
      "ReviewInput",
      false,
      "Review",
    ),
  ],
};
