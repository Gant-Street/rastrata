import { formatDate } from "../format";
import type { SelectItem } from "../select-field";

/** The words of the Ramp block and the answer it chooses before the owner is asked. Kept apart from the component so
 * the rules are tested without a browser. */

export interface RampAccountOption {
  readonly id: string;
  readonly label: string;
}

/** The choice that makes a new card account for Ramp. */
export const RAMP_NEW_ACCOUNT = "new";

/** The words of the Ramp block. A sentence never names a screen or a control. */
export const rampWords = {
  /** The name a new account for Ramp's cards gets. */
  newAccountName: "Ramp card",
  newAccount: (name: string) => `New account: ${name}`,
  question: "Where do your Ramp transactions go?",
  choose: "Choose an account",
  books: "In your books",
  review: "To review",
  toReview: (count: number) =>
    count === 1 ? "1 transaction to review" : `${count} transactions to review`,
  countWords: "to review",
  save: "Save",
  saving: "Saving…",
  waitingForOwner: "An owner chooses where your Ramp transactions go.",
  unavailable: "An account no longer in your books",
  importingSince: (date: string) => `Importing since ${formatDate(date)}`,
  from: (date: string) => `From ${formatDate(date)}`,
  changeAccount: "Change account in books",
  cancel: "Cancel",
  actions: "Ramp actions",
};

/** The card accounts Ramp can go into, and a new one named for Ramp when the page can make it: the picker's list, new
 * account first, as Banks and cards lists a connected account's choices. */
export function rampCardChoices(
  cards: readonly RampAccountOption[],
  newName?: string | undefined,
): SelectItem[] {
  return [
    ...(newName ? [{ value: RAMP_NEW_ACCOUNT, label: rampWords.newAccount(newName) }] : []),
    ...cards.map((card) => ({ value: card.id, label: card.label })),
  ];
}

/** The answer chosen before the owner is asked, from what the books hold: the one card account named for Ramp, else
 * the only card account there is, else a new one when there is none (and the page can make it). With several cards
 * and nothing to tell them apart, nothing is chosen and the owner picks. */
export function rampSuggestion(cards: readonly RampAccountOption[], canMake = false): string {
  const named = cards.filter((card) => /\bramp\b/i.test(card.label));
  if (named.length === 1 && named[0]) return named[0].id;
  if (cards.length === 1 && cards[0]) return cards[0].id;
  if (cards.length === 0 && canMake) return RAMP_NEW_ACCOUNT;
  return "";
}
