import { createSignal } from "solid-js";

/** How the owner asked for accounts to be shown in lists (Settings, Accounting, "Show account numbers").
 * It is one preference for the whole app, held in a signal so a list that reads it follows a change at
 * once. The web app sets it from `book.get` and after the owner saves; a story or a test sets it itself.
 * The chart, the pickers and the reports always show an account's number (muted); this is about lists. */
const [numbers, setNumbers] = createSignal(false);

/** Whether lists show an account's number beside its name. Reactive. */
export const showsAccountNumbers = (): boolean => numbers();

/** Set the preference (the web app does, from the book's settings). */
export const setShowsAccountNumbers = (show: boolean): void => {
  setNumbers(show);
};

/** An account as a list shows it: its name, and its number before the name when the owner asked for
 * numbers ("1000 Business checking"). An account without a number is just its name. */
export function listAccountLabel(name: string, code?: string | undefined): string {
  return numbers() && code ? `${code} ${name}` : name;
}

/** The identifier Stripe gives an object (a payout `po_…`, a balance transaction `txn_…`, a charge `ch_…`, a
 * refund `re_…`), where a description written for Stripe's own lines names one. */
const STRIPE_ID = /\b(?:po|txn|ch|py|re|pyr|dp|du|tr|fee|ad|ipi|in|pi)_[A-Za-z0-9]{3,}\b/g;
/** The plugin's own note on a payout it held back ("held for review: no itemised legs"): what the review is
 * for is said in the transaction's pane, in the app's words, not the engine's. */
const STRIPE_HELD = /:?\s+held for review(?::.*)?$/i;

/** A description as the app shows it: what the bank or the provider wrote, without the identifiers and
 * engine notes that Stripe's lines carry ("Stripe charge txn_3Q0A" reads "Stripe charge"). The stored text
 * and search are not changed. */
export function formatTransactionDescription(text: string): string {
  const stripe = /\bstripe\b/i.test(text);
  const shown = stripe ? text.replace(STRIPE_ID, "").replace(STRIPE_HELD, "") : text;
  return shown
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.:;)])/g, "$1")
    .trim();
}

/** What a person reads for a transaction: the name the books give it when they give one, else its own text as
 * `formatTransactionDescription` shows it. The books give a name to a Stripe payout that was written down by
 * Stripe's id, before payouts were named in words ("Stripe payout, 3 sales", "Stripe payout to Business
 * checking"); its stored text, and what agents read, stay as they are. */
export function transactionName(text: string, name?: string | null | undefined): string {
  return name?.trim() || formatTransactionDescription(text);
}
