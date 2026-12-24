import { formatCount, formatDate, formatInstant } from "../format";
import type { BankfeedRunView } from "./types";

/** Every sentence the Banks and cards screen of a Rastrata a person runs themselves says, in one place. It is the same page as Banks and cards on the hosted
 * service, so it says the same things in the same words (banks/words.ts): one plain sentence where one is needed, and
 * nothing about how the connection works. What it costs, who sees the data and how the token is kept are in Help.
 * SimpleFIN Bridge is a paid service of its own that reads the owner's banks; the page names it, and never makes it
 * sound like less than that. */

const plural = (n: number, one: string, many: string): string =>
  `${formatCount(n)} ${n === 1 ? one : many}`;

export const words = {
  eyebrow: "Settings",
  title: "Banks and cards",
  /** Under the title once it is connected, as Banks and cards says it. */
  pageLine: "New transactions are imported automatically as they post.",
  /** Under the title while the daily sync is off: they come in when the owner syncs. */
  pageLineManual: "New transactions are imported each time you sync.",

  // ---- Not connected: what it is, the token, one button ------------------------------------------------
  connectionTitle: "Connect your bank",
  /** The one sentence before the token is asked for. */
  connectLead:
    "Import your bank transactions automatically through SimpleFIN Bridge, a paid service that reads your bank.",
  howToConnect: "How to connect",
  tokenLabel: "Setup token",
  tokenHint: "Paste it here only, never into a chat. It stays on this computer.",
  tokenMissing: "Paste the setup token first.",
  connect: "Connect",
  connecting: "Connecting…",
  connectFailed: "Your bank could not be connected",
  connectUncertain:
    "Rastrata could not tell whether it connected. A setup token works once, so if you are still not connected, make a new one and try again.",
  notConnected: "Not connected",
  noBookTitle: "Set up your books first",
  noBook: "Your bank's transactions go into your books, and there are none yet.",
  home: "Go to Home",

  // ---- Connected ---------------------------------------------------------------------------------------
  actionsLabel: "Bank connection actions",
  checkAccounts: "Check for new accounts",
  checkingAccounts: "Checking…",
  history: "Sync history",
  disconnect: "Disconnect",
  disconnectTitle: "Disconnect your bank?",
  disconnectBody:
    "Rastrata stops reading your bank. What is in your books stays, and a new setup token carries on where it left off.",
  disconnectKeep: "Cancel",
  disconnectDo: "Disconnect",
  disconnecting: "Disconnecting…",
  disconnectFailed: "Your bank could not be disconnected",
  unusable: "The saved connection cannot be used",

  // ---- What needs you, in plain words --------------------------------------------------------------------
  attentionTitles: {
    credential_unusable: "The saved connection cannot be used",
    credential_missing: "The connection is not saved on this computer",
    access_denied: "SimpleFIN Bridge refused the connection",
    payment_required: "SimpleFIN Bridge needs payment",
    rate_limited: "SimpleFIN Bridge asked Rastrata to slow down",
    paused: "Syncing is paused",
    bridge_access: "SimpleFIN Bridge refused the connection",
    bridge_connection: "A bank needs you to sign in again",
    bridge_account_failed: "An account could not be read",
    bridge_missing_data: "SimpleFIN Bridge sent an incomplete answer",
    bridge_rate_limit: "SimpleFIN Bridge asked Rastrata to slow down",
    bridge_api: "SimpleFIN Bridge reported a problem",
    bridge_other: "SimpleFIN Bridge reported a problem",
    account_gone: "An account is no longer at your bank",
    account_error: "An account could not be read",
    transactions_held: "Some transactions were not imported",
    stale: "The connection is out of date",
  } as Readonly<Record<string, string>>,
  attentionLabel: "What needs you",
  /** What the rows already ask: never said a second time above them. */
  askedOnRows: ["no_links", "unlinked_accounts"] as readonly string[],
  attentionFallback: { error: "Needs you", warning: "Needs you", info: "Good to know" },

  // ---- Accounts, as the rows of Banks and cards ---------------------------------------------------------
  accountsTitle: "Accounts",
  accountsNone: "SimpleFIN Bridge lists no accounts yet. Add your bank there, then check again.",
  checkAgain: "Check again",
  accountsLoading: "Reading your accounts…",
  accountsFailed: "Your accounts could not be loaded.",
  /** A bank whose name SimpleFIN does not give. */
  unnamedBank: "Your bank",
  updated: (when: string) => `Updated ${formatInstant(when)}`,
  waiting: "Waiting for transactions",
  notRead: "Not read",
  cannotRead: "Rastrata cannot read this account",
  gone: "No longer at your bank",
  linkedToUnknown: "An account no longer in your books",
  /** Under the choice: the day it starts, what another currency means, or what skipping does. */
  from: (day: string) => `From ${formatDate(day)}`,
  fromForeign: (day: string, currency: string) =>
    `From ${formatDate(day)}. It is in ${currency}, so each transaction waits for you.`,
  foreign: (currency: string) => `It is in ${currency}, so each transaction waits for you.`,
  skipHint: "It will not be read.",
  newAccount: (name: string) => `New account: ${name}`,
  skip: "Skip",
  startReading: "Start reading",
  changeAccount: "Change account in books",
  stopReading: "Stop reading",
  stopTitle: (name: string) => `Stop reading ${name}?`,
  stopBody: "Transactions already imported stay.",
  stopKeep: "Cancel",
  stopping: "Stopping…",
  change: {
    title: (name: string) => `Change where ${name} goes`,
    account: "Account in your books",
    from: "Bring in transactions from",
    save: "Save",
    cancel: "Cancel",
  },
  linkFailed: "The account could not be saved",
  unlinkFailed: "The account could not be stopped",
  /** A statement file already covers the days the connection would read. */
  overlap: (name: string, through: string) =>
    `Statement files already cover ${name} through ${formatDate(through)}.`,
  startAfter: (day: string) => `Start on ${formatDate(day)}`,
  /** The bank's balance and what Rastrata has read disagree, said as Stripe says it. */
  moreAtBank: (amount: string, name: string) =>
    `Your bank holds ${amount} more in ${name} than Rastrata has read.`,
  moreInRastrata: (amount: string, name: string) =>
    `Rastrata has read ${amount} more in ${name} than your bank holds.`,

  // ---- Sync ------------------------------------------------------------------------------------------
  syncNow: "Sync now",
  /** Why there is nothing to sync yet: no account has its place in the books. */
  syncBlocked: "Choose where an account goes first.",
  syncing: "Syncing…",
  syncProgress: (transactions: number) =>
    `Syncing. ${plural(transactions, "new transaction", "new transactions")} so far.`,
  syncFailed: "The last sync did not finish.",
  syncUncertain: "The last sync did not answer, so its result is not known.",
  syncPartial: "The last sync stopped part of the way. The next one carries on.",
  /** A pause's title; why it is paused is said under it (`pausedWhy`). */
  pausedUntil: (when: string) => `Paused until ${formatInstant(when)}`,
  paused: "Paused",
  pausedWhy: "SimpleFIN Bridge limits how often Rastrata can ask.",
  held: (count: number) =>
    count === 1
      ? "1 transaction could not be read exactly and was not imported."
      : `${formatCount(count)} transactions could not be read exactly and were not imported.`,
  resume: "Resume",
  tryAgain: "Try again",
  historyTitle: "Sync history",
  historyClose: "Close",
  triggers: { manual: "You", scheduled: "Daily sync" } as Readonly<
    Record<"manual" | "scheduled", string>
  >,
  columns: { when: "Started", by: "By", result: "Result", transactions: "New transactions" },
  runResult: (run: Pick<BankfeedRunView, "disposition" | "errorCode">): string => {
    switch (run.disposition) {
      case "complete":
        return "Finished";
      case "more":
        return "Part of the way";
      case "paused":
        return "Paused";
      case "running":
        return "Running";
      default:
        return run.errorCode === "bankfeed_unavailable"
          ? "SimpleFIN Bridge could not be reached"
          : run.errorCode === "bankfeed_access_denied"
            ? "SimpleFIN Bridge refused the connection"
            : run.errorCode === "bankfeed_interrupted"
              ? "Interrupted"
              : "Did not finish";
    }
  },

  // ---- Daily sync ------------------------------------------------------------------------------------
  dailyTitle: "Daily sync",
  dailyOn: "Sync once a day",
  dailyAt: "At",
  dailySave: "Save",
  dailySaving: "Saving…",
  dailySaved: "Saved.",
  dailyFailed: "The daily sync could not be saved",
  dailyNotRunning: "The daily sync runs only in the installed Rastrata.",

  // ---- Uncertain writes ------------------------------------------------------------------------------
  uncertainTitle: "The result is not known",
  uncertainBody:
    "The reply was lost, so Rastrata cannot tell whether this went through. Resume sends the same request again, and nothing is done twice.",

  unavailable: "Your bank connection could not be loaded",
  unavailableBody: "Try again in a moment.",
  checking: "Checking your bank connection…",
} as const;
