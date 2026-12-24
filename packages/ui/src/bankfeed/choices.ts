import type { SelectItem } from "../select-field";
import {
  BANKFEED_NEW_ACCOUNT,
  BANKFEED_SKIP,
  type BankfeedAccountView,
  type BankfeedChartOption,
} from "./types";
import { words } from "./words";

/** What each account's question offers and says, kept apart from the components so the rules are tested without a
 * browser. */

/** An overlap with statement files the owner can close with one button: start the day after they end. */
export interface BankfeedOverlap {
  /** The last day the statement files already cover. */
  readonly through: string;
  /** The day after it. */
  readonly startOn: string;
}

/** What a picker offers besides the accounts in the books. Each is off until the service can do it (the new account is
 * made, and a skipped account is remembered, by the service), so the page that does not say so offers only the books'
 * accounts, as before. */
export interface BankfeedOffers {
  /** A new account named as the bank names it. */
  readonly newAccount?: boolean | undefined;
  /** Not reading the account at all. */
  readonly skip?: boolean | undefined;
}

/** Where an account can go: a new account named as the bank names it, each account in the books it could be, and not
 * at all. */
export function bankfeedChoices(
  account: BankfeedAccountView,
  chart: readonly BankfeedChartOption[],
  offers: BankfeedOffers = { newAccount: true, skip: true },
): SelectItem[] {
  return [
    ...(offers.newAccount
      ? [{ value: BANKFEED_NEW_ACCOUNT, label: words.newAccount(account.name) }]
      : []),
    ...chart,
    ...(offers.skip ? [{ value: BANKFEED_SKIP, label: words.skip }] : []),
  ];
}

/** A word under a choice: the day it starts (for the answer chosen already), what another currency means, or what
 * skipping does. */
export function bankfeedHint(account: BankfeedAccountView, value: string): string | null {
  if (value === BANKFEED_SKIP) return words.skipHint;
  const starts = value !== "" && value === account.suggested ? account.startsOn : null;
  if (starts)
    return account.foreignCurrency
      ? words.fromForeign(starts, account.currency)
      : words.from(starts);
  return account.foreignCurrency && value !== "" ? words.foreign(account.currency) : null;
}

/** The accounts that wait for the owner to say where they go. */
export function waitingAccounts(accounts: readonly BankfeedAccountView[]): BankfeedAccountView[] {
  return accounts.filter((account) => account.state === "unlinked" && !account.skipped);
}
