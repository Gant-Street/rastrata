import type { StripeRoleKey } from "./types";

/** Every sentence the Stripe screen says, in one place. A sentence says the thing in plain words and never names a
 * screen or a control: the name of a place is its link or its button, and nowhere else (the founder, 2026-11-22, of
 * "each payout arrives in For review": "You can't just reference UI components in the middle of a sentence, it's
 * really hard to read."). The empty page is written as such pages are (Shopify's Polaris, QuickBooks's Stripe
 * connector): what the person gets, in a plain sentence, and a button that is a verb and a noun. */

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const roleLabels: Readonly<Record<StripeRoleKey, string>> = {
  "payouts.in-transit": "Payouts on the way",
  "revenue.sales": "Sales",
  "tax.sales": "Sales tax payable",
  refunds: "Refunds",
  chargebacks: "Chargebacks and disputes",
  "stripe.fees": "Stripe fees",
  "stripe.adjustments": "Other Stripe adjustments",
  "stripe.balance": "Stripe balance",
};

/** Each kind of Stripe money, as the fold of where it goes in the books names it. */
export const bookLabels: Readonly<Record<StripeRoleKey, string>> = {
  "stripe.balance": "Stripe balance",
  "revenue.sales": "Sales",
  "tax.sales": "Sales tax",
  refunds: "Refunds",
  chargebacks: "Disputes",
  "stripe.fees": "Stripe fees",
  "stripe.adjustments": "Other adjustments",
  "payouts.in-transit": "Payouts on the way to your bank",
};

/** The plain name of the account Rastrata makes for a kind of Stripe money the books have no account for. */
export const newAccountNames: Readonly<Record<StripeRoleKey, string>> = {
  "stripe.balance": "Stripe",
  "revenue.sales": "Stripe sales",
  "tax.sales": "Sales tax collected",
  refunds: "Refunds",
  chargebacks: "Disputes",
  "stripe.fees": "Stripe fees",
  "stripe.adjustments": "Other Stripe adjustments",
  "payouts.in-transit": "Stripe payouts on the way",
};

export const words = {
  title: "Stripe",
  /** Once connected, where Rastrata reads Stripe itself. */
  lead: "New payouts sync automatically.",
  /** Before anything is connected: the one sentence, and the button. */
  empty: "Import your Stripe payouts automatically.",
  emptyMember: "An owner can connect Stripe.",
  appUnavailable: "Connecting Stripe is not available here yet.",
  appConnect: "Connect Stripe",
  appConnecting: "Taking you to Stripe…",
  checking: "Checking the connection…",
  connectionFailed: "Stripe could not be read. Your books have not been changed.",
  unavailableTitle: "Stripe is unavailable",

  // The key, where the service is given one (a service a person runs themselves): one field and one button
  connectionTitle: "Connect Stripe",
  keyLabel: "Stripe key",
  keyHint: "Rastrata only reads from Stripe, so a key that can only read is the safest kind.",
  connect: "Connect",
  connecting: "Connecting…",
  /** The one link, to Stripe's page of keys. */
  makeKey: "Make a key in Stripe",
  newTab: "(opens in a new tab)",
  keyNeeded: "Paste your Stripe key first.",
  keySavedUnusable: "Stripe no longer accepts the saved key. Paste a new one to keep reading.",
  keyEnding: (last: string) => `Key ending in ${last}`,
  keyCanWrite: "This key can also make changes in Stripe. A key that can only read is safer.",
  changeKey: "Change key",
  changeKeyLead:
    "Paste the new key. Rastrata checks it with Stripe first, and keeps reading with the old one if Stripe says no.",
  /** A key the page sent that was not kept, by the service's code. Never the key, and never Stripe's raw words. */
  keyRefusal: (code: string | null): string => {
    switch (code) {
      case "stripe_key_invalid":
        return "That is not a Stripe key. Copy the whole secret or restricted key from Stripe and paste it again.";
      case "stripe_key_rejected":
        return "Stripe did not accept this key. Check that you copied all of it.";
      case "stripe_permission_denied":
        return "Stripe says this key cannot read your account. Give it read access and paste it again.";
      case "stripe_account_changed":
        return "This key is for a different Stripe account than the one these books read. Nothing was saved.";
      case "stripe_mode_changed":
        return "This key is for the other Stripe mode (live or test mode) than these books use. Nothing was saved.";
      case "stripe_key_from_environment":
        return "Rastrata reads its Stripe key from where it runs, and that key wins over a pasted one.";
      case "stripe_key_not_kept":
        return "Rastrata could not save the key where it runs. Nothing was changed.";
      default:
        return "Stripe could not be reached to check the key. Nothing was saved. Try again in a moment.";
    }
  },
  keyUncertain: "We could not confirm that the key was saved. Paste it again to be sure.",

  // The account and its payouts
  accountFallback: "Stripe",
  payoutsTitle: "Payouts",
  payoutCaption: "Stripe payouts",
  /** The page of the payouts, under Accounts. */
  payoutsPage: "Stripe payouts",
  /** The button on Settings, Stripe that opens them. */
  viewPayouts: "View payouts",
  /** In the payouts page's menu: the way to the connection, in Settings. */
  connection: "Stripe connection",
  actionsLabel: "Actions for Stripe",
  practice: "Test mode",
  disconnected: "Disconnected",
  updated: (when: string) => `Updated ${when}`,
  lastUpdated: (when: string) => `Last updated ${when}`,
  importingSince: (date: string) => `Importing since ${date}`,
  importingFrom: (date: string) => `Importing payouts from ${date}…`,
  importingGeneric: "Importing payouts…",
  payoutCount: (count: number) => plural(count, "payout", "payouts"),
  reading: "Syncing…",
  readNow: "Sync now",
  syncNow: "Sync now",
  syncing: "Syncing…",
  syncProgress: (payouts: number) => `${plural(payouts, "payout", "payouts")} booked so far…`,
  changeStartDate: "Change start date",
  changeStartTitle: "Change start date",
  disconnect: "Disconnect",
  disconnectTitle: "Disconnect Stripe?",
  disconnectBody: "Rastrata stops reading Stripe. What is in your books stays.",
  keep: "Cancel",
  payoutColumns: {
    arrives: "Arrives",
    status: "Bank deposit",
    amount: (currency: string) => `Amount, ${currency}`,
  },
  depositMatched: "Matched",
  depositReversed: "Returned to Stripe",
  depositInbox: "Match deposit",
  payoutWaiting: "Waiting for Stripe",
  payoutHeld: "Needs review",
  payoutOff: (difference: string) => `Off by ${difference}`,
  payoutNotBooked: "Not booked",
  payoutsEmpty: "No payouts yet.",
  payoutsLoading: "Loading payouts…",
  payoutsFailed: "Payouts could not be read.",
  tryAgain: "Try again",

  // What needs the person
  offPayouts: (count: number) =>
    count === 1 ? "1 payout does not add up." : `${count} payouts do not add up.`,
  showThem: "Show",
  showAll: "Show all",
  moreInStripe: (difference: string) => `Stripe holds ${difference} more than Rastrata has read.`,
  moreInRastrata: (difference: string) => `Rastrata has read ${difference} more than Stripe holds.`,
  syncFailed: "The sync stopped. Nothing was posted.",
  syncUncertain: "The last sync did not answer, so its result is not known.",
  resume: "Resume",
  /** What Stripe sent the person back with, where there is something to say: a connection that worked says nothing (the page shows it), and neither does a person who changed their mind. */
  appBack: {
    failed: { tone: "problem", text: "Stripe could not be connected. Nothing was changed." },
    expired: { tone: "info", text: "The connection timed out. Try again." },
    signin: { tone: "info", text: "Sign in and try again." },
    other_account: {
      tone: "problem",
      text: "These books read a different Stripe account, and never switch to another.",
    },
    other_mode: {
      tone: "problem",
      text: "These books use a different Stripe mode (live or test mode) and cannot mix the two.",
    },
    unavailable: { tone: "info", text: "Connecting Stripe is not available here yet." },
  } as Readonly<Record<string, { tone: "ok" | "problem" | "info"; text: string }>>,
  /** What the code of a reading that did not work means to a person; null when there is nothing for them to do or know. */
  appProblem: (code: string | null): string | null => {
    switch (code) {
      case null:
        return null;
      case "stripe_account_removed":
        return "An account Stripe uses is no longer in your books.";
      case "workspace_read_only":
        return "These books are read-only until a subscription starts, so Stripe is not being read.";
      case "app_removed":
        return "The Rastrata app was removed in Stripe. Reconnect to continue.";
      case "stripe_mode_changed":
      case "mode_changed":
      case "stripe_mode_mismatch":
        return "These books use a different Stripe mode (live or test mode) and cannot mix the two.";
      case "stripe_account_changed":
      case "account_changed":
        return "These books read a different Stripe account, and never switch to another.";
      case "stripe_permission_denied":
      case "stripe_key_rejected":
        return "Stripe refused access to this account. Reconnect to continue.";
      case "oauth_reconnect_required":
        return "Stripe authorization expired. Reconnect to continue.";
      case "no_sandbox_key":
        return "Test mode accounts cannot be read here yet.";
      default:
        return "Stripe could not be read. Rastrata is trying again.";
    }
  },

  chooseAccount: "Choose an account",
  newAccount: (name: string) => `New account: ${name}`,

  // Where Stripe goes in the books: shown, never asked
  balanceRow: "Stripe balance",
  booksFold: "Where Stripe goes in your books",
  /** Where the Stripe balance has no account yet, on Banks and cards. */
  madeWhenNeeded: "Made the first time Stripe needs it",
  /** Said once under the fold's heading, where any kind of money has no account yet; its row shows a dash. */
  unmadeNote: "Accounts not chosen yet are made the first time Stripe needs them.",
  /** What a screen reader hears for that dash. */
  notMadeYet: "Not made yet",
  removed: "The account it used is no longer in your books.",
  removedAttention: "An account Stripe uses is no longer in your books.",
  changeAccount: "Change account in books",
  cancel: "Cancel",
  choiceLabel: (what: string) => `Account in your books for ${what}`,
  rowActions: (what: string) => `Actions for ${what}`,
  syncFrom: "First day to import",
  syncFromHint: "Move earlier to backfill past payouts, or later to set aside unposted ones.",
  save: "Save",
  saving: "Saving…",
  changeFailed: "That change could not be saved. Nothing was changed.",
  saveUncertain: "We could not confirm whether your change saved. Check it and try again.",
  saveNothing: "The change could not be saved. Nothing was changed.",
  needDate: "Enter the first day as a date.",
} as const;
