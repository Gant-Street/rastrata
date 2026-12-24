import { formatDate } from "../format";
/** Every word the reconcile components own, in one place, in plain terms: say what happened and
 * what to do next, and never claim an outcome that is not confirmed. Data (account names,
 * descriptions, amounts) is never in this file. The app says "transactions"; the terminal and the API
 * keep "lines". */
const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);
const transactions = (count: number) => `${count} ${plural(count, "transaction", "transactions")}`;

export const words = {
  // The page
  pageLine: "Match your books to your bank statement.",
  /** On a reconciliation: the way to the list of every account and reconciliation. */
  allReconciliations: "All reconciliations",

  // Columns and transactions
  date: "Date",
  description: "Description",
  amount: "Amount",
  moneyOut: { asset: "Money out", liability: "Payments and credits" },
  moneyIn: { asset: "Money in", liability: "Charges" },
  noun: {
    out: { asset: "money out", liability: "payments and credits" },
    in: { asset: "money in", liability: "charges" },
  },
  columnCount: (selected: number, total: number) => `${selected} of ${total} selected`,
  /** "0 of 2 selected, 0.00": a count and the total of what it counts, said as one phrase. */
  countAndTotal: ", ",
  columnLoading: "Loading transactions…",
  columnFailed: "The transactions could not be loaded. Your books have not been changed.",
  empty: (noun: string) => `No ${noun} to reconcile.`,
  noMatches: (noun: string) => `No ${noun} match your search.`,
  tableCaption: (title: string, count: number) => `${title}: ${transactions(count)}`,
  selectAll: (noun: string) => `Select all ${noun} shown`,
  viewEntry: "View entry",
  recordCount: (count: number) => transactions(count),
  recordNone: (noun: string) => `No ${noun} on this reconciliation.`,

  // Summary
  difference: "Difference",
  statementBalance: "Statement balance",
  opening: "Beginning balance",
  selected: (count: number) => `Selected (${transactions(count)})`,
  /** On a finished record nothing is being selected: what it holds is cleared. */
  cleared: (count: number) => `Cleared (${transactions(count)})`,
  clearedBalance: "Cleared balance",
  figures: "Reconciliation figures",
  balanced: "Balanced. Ready to finish.",
  /** Balanced, while a tick is still being saved: Finish waits for it. */
  balancedSaving: "Balanced. Saving your changes.",
  /** Balanced, but the books changed after the transactions were read: Finish waits for a refresh. */
  balancedStale: "Balanced. Refresh before you finish.",
  balancedRecord: "Balanced: the transactions add up to the statement exactly.",
  higher: (amount: string) => `The statement is ${amount} higher than your cleared balance.`,
  lower: (amount: string) => `The statement is ${amount} lower than your cleared balance.`,

  // Workspace
  find: "Find a transaction",
  findPlaceholder: "Amount or description",
  /** The rest of the keys (j, k, x and with several matches Enter) are in the keyboard shortcuts (?). */
  findHint: "Press Enter to clear a single match.",
  findNone: "No transaction matches.",
  findTicked: (what: string) => `Cleared ${what}.`,
  findUnticked: (what: string) => `Uncleared ${what}.`,
  findCount: (shown: number, total: number) =>
    `Showing ${shown} of ${total} ${plural(total, "transaction", "transactions")}.`,
  /** Unticks every transaction in both columns. Not "Clear all": here clearing a transaction is ticking it. */
  deselectEvery: "Deselect all",
  editStatement: "Edit statement",
  refresh: "Refresh transactions",
  /** The same, beside "Edit statement" by the page's title, where the page says what is refreshed. */
  refreshShort: "Refresh",
  saved: "All changes saved.",
  saving: "Saving…",
  uncertainTitle: "Could not confirm your last change",
  uncertainBody:
    "We could not confirm whether your last change saved. Check its status before making another change; nothing will be saved twice.",
  resume: "Check status",
  /** Above the workspace when a change was refused and what is stored was read again. */
  noticeTitle: "Check this",
  dismiss: "Dismiss",
  /** The screen's difference and the service's disagreed after a save, so the draft was read again. */
  differenceMismatch:
    "Your books and this screen did not agree on the difference, so the reconciliation was reloaded.",
  /** What a draft's own warnings say, by their code. The service's text says "lines" and is for agents. */
  warnings: {
    selection_stale:
      "Some transactions you cleared are no longer in your books, so they are not counted. Refresh the transactions.",
    baseline_changed:
      "An earlier reconciliation of this account was voided after these transactions were loaded. Refresh the transactions before you go on.",
  } as Readonly<Record<string, string>>,
  warningOther: "Something changed in your books. Refresh the transactions before you finish.",
  failed: "The last change could not be saved. Reload this reconciliation to see what is stored.",
  /** A tick the service refused: the screen then shows what is stored. */
  tickNotSaved: "Your last tick was not saved. We reloaded what is stored.",
  changeNotSaved: "Your last change was not saved. We reloaded what is stored.",
  staleTitle: "The books changed after these transactions were loaded",
  staleBody:
    "New entries may be missing from the lists. Refresh the transactions. The ones you cleared stay cleared.",
  finish: "Finish reconciliation",
  /** Beside Finish on a phone, where the figures above have scrolled away. */
  differenceShort: "Difference",
  discard: "Discard draft",
  finishReady: "Ready: the difference is 0.00.",
  finishNeedsZero: "You can finish when the difference is exactly 0.00.",
  finishNeedsSave: "You can finish when your changes are saved.",
  finishNeedsFresh: "Refresh the transactions first; the books changed.",
  keyboard:
    "Keyboard: j and k or the arrow keys move between transactions, space or x clears one, shift with an arrow clears a run, / finds a transaction.",
  warningsTitle: "Check before finishing",

  // Starting one: a small form, over the page
  startAction: "Reconcile an account",
  startTitle: "Reconcile an account",
  startTitleFor: (account: string) => `Reconcile ${account}`,
  startIntro: "Enter the ending date and balance from your statement.",
  account: "Account",
  /** Under the account field while none is chosen: what to pick, plainly. */
  accountHint: "The bank or card account on the statement.",
  required: "required",
  statementDate: "Statement end date",
  statementDateHint: "The last day the statement covers.",
  statementBalanceField: "Statement ending balance",
  statementBalanceHint:
    "Enter the balance shown on your statement (negative if overdrawn or a credit balance).",
  statementBalanceInvalid: "Enter an amount like 1,190.00.",
  start: "Start reconciling",
  starting: "Starting…",
  startErrors: "Check the statement details",
  needAccount: "Choose an account.",
  needDate: "Enter the date the statement ends.",
  needBalance: "Enter the statement ending balance, for example 1234.56.",
  /** Under the account once one is chosen: where the new reconciliation starts from. */
  beginningFrom: (balance: string, date: string) =>
    `Beginning balance ${balance}, from your ${formatDate(date)} reconciliation.`,
  beginningFirst: "Beginning balance 0.00. This is the first reconciliation.",
  hintFromImport: (balance: string, date: string) =>
    `An imported statement ends ${formatDate(date)} with ${balance}.`,
  useHint: "Use these",
  filledFromImport: (balance: string, date: string) =>
    `Filled in from the statement file you imported, which ends ${formatDate(date)} with ${balance}. Check it against your statement and change it if it differs.`,
  startFailed: "The reconciliation could not be started.",
  retainedTitle: "We could not confirm this reconciliation started",
  retainedBody: "Check whether it started before you try again. Nothing will be started twice.",
  retainedResume: "Check whether it started",

  // Lists
  statusCaption: "Accounts",
  account2: "Account",
  lastReconciled: "Last reconciled",
  notOnStatement: "Unreconciled",
  never: "Never",
  reconcile: "Reconcile",
  continueDraft: "Continue",
  noAccountsTitle: "Nothing to reconcile yet",
  noAccountsBody: "Import a bank statement and match it here.",
  /** "Jan 31, 2026, ending at 1,190.00": when it was last reconciled, and the balance it ended at. */
  endingAt: "ending at",
  importStatement: "Import statement",
  unavailableTitle: "Reconciliation is unavailable",
  unavailableBody: "The accounts could not be read. Your books have not been changed.",
  unclearedSummary: (count: number, total: string, oldest: string | null) =>
    `${transactions(count)}, ${total}${oldest ? `, from ${formatDate(oldest)}` : ""}`,
  /** On a phone an account's grey line under its name: when it was last reconciled, then what is left. */
  neverReconciled: "Never reconciled",
  toClear: (count: number, total: string) => `${count} to clear, ${total}`,
  allOnStatements: "All reconciled",
  /** An account nothing has reached yet: no posting, no statement, no reconciliation. */
  nothingYet: "Nothing to reconcile yet.",
  historyCaption: "Reconciliation history",
  statementCol: "Statement",
  linesCol: "Transactions",
  statusCol: "Status",
  open: "Open",
  noHistoryTitle: "No reconciliations yet",
  noHistory: "Each reconciliation of this account is listed here once you start one.",
  /** On a phone a history row is two lines: the account and its balance, then the statement and its status. */
  historyTransactions: (count: number) => transactions(count),
  historyFailed: "The history could not be loaded",
  inProgress: "In progress",
  completed: "Completed",
  voided: "Voided",

  // The report on a finished reconciliation
  reportAction: "Export",
  reportPrint: "Print or save as PDF",
  reportCsv: "Download CSV",
  reportPreparing: "Preparing the report…",
  reportSaved: (name: string) => `Saved ${name}. It opens in any spreadsheet.`,
  reportFailedTitle: "The report could not be made",
  reportFailedBody: "Nothing in your books has changed. Try again.",
  outstandingTitle: "Uncleared transactions",
  outstandingCaption: (count: number) => `Uncleared transactions: ${transactions(count)}`,
  outstandingLoading: "Loading uncleared transactions…",
  outstandingFailedTitle: "Uncleared transactions could not be loaded",
  outstandingFailedBody: "Nothing in your books has changed.",
  outstandingExplain:
    "Transactions recorded on or before the statement date that had not yet cleared, such as an uncashed check or a deposit in transit.",
  outstandingNone: (date: string) => `No uncleared transactions on or before ${formatDate(date)}.`,
  tieStatement: "Statement balance",
  tieNotYet: (count: number) => `Uncleared transactions (${transactions(count)})`,
  tieBooks: (date: string) => `Your books on ${formatDate(date)}`,
  tryAgain: "Try again",

  // Dialogs
  finishTitle: "Finish this reconciliation?",
  finishBody:
    "Once finished it cannot be edited. If it was wrong, void it with a reason and reconcile again.",
  finishSummary: (account: string, date: string, count: number, balance: string) =>
    `${account}, statement ending ${formatDate(date)}. ${count} ${plural(count, "transaction adds", "transactions add")} up to the statement balance of ${balance}.`,
  cancel: "Cancel",
  finishing: "Finishing…",
  voidTitle: "Void this reconciliation?",
  voidSummary: (account: string, date: string) =>
    `${account}, statement ending ${formatDate(date)}. Its transactions become unreconciled again. The record stays in the history, with your reason.`,
  reason: "Reason",
  reasonHint: "Say why it is being voided, for example: wrong statement balance.",
  needReason: "Enter a reason.",
  void: "Void reconciliation",
  voiding: "Voiding…",
  discardTitle: "Discard this draft?",
  discardBody: "The transactions you cleared are not kept. Nothing in your books changes.",
  keepEditing: "Keep editing",
  discarding: "Discarding…",
  /** Each dialog's failure says what did not happen as its title; the body says why, or what to do. */
  finishErrorTitle: "This reconciliation was not finished",
  voidErrorTitle: "This reconciliation was not voided",
  discardErrorTitle: "This draft was not discarded",
  statementErrorTitle: "The statement was not saved",
  refreshErrorTitle: "The transactions were not refreshed",
  startErrorTitle: "This reconciliation was not started",
  /** Said under one of those titles when the service gave no reason the app has words for. */
  tryAgainLater: "Try again in a moment. Nothing in your books has changed.",
  finishFailed: "Try again in a moment. Nothing in your books has changed.",
  discardFailed: "Try again in a moment. Nothing in your books has changed.",
  refreshFailed: "The transactions were not refreshed. Try again.",
  statementFailed: "Try again in a moment. Nothing in your books has changed.",
  voidFailed: "Try again in a moment. Nothing in your books has changed.",
  voidUnconfirmed:
    "We could not confirm whether it was voided. Reload this page to check before you try again.",

  /** What a refusal of the service says, by its code. The service's own message names postings and
   * reconciliations by their ids, which a person never sees. */
  problems: {
    reconcile_version_conflict:
      "This reconciliation changed somewhere else. Reload it and check it before you go on.",
    reconcile_stale:
      "Your books changed after these transactions were loaded. Refresh the transactions and try again.",
    reconcile_selection_stale:
      "Some transactions you checked off changed in your books. Refresh the transactions and check them again.",
    reconcile_line_unavailable:
      "Some transactions you checked off are no longer on this reconciliation. Refresh the transactions.",
    reconcile_line_conflict:
      "A transaction here was reconciled somewhere else. Refresh to see what changed.",
    reconcile_difference:
      "The difference is not 0.00 yet. Check off what is on the statement, or fix the statement balance.",
    reconcile_not_open: "This reconciliation is already finished.",
    reconcile_not_completed: "Only a finished reconciliation can be voided.",
    reconcile_already_voided: "This reconciliation is already voided.",
    reconcile_void_out_of_order:
      "A later reconciliation continues from this one. Void the later one first.",
    reconcile_not_found: "This reconciliation is no longer there. Reload the page.",
    reconcile_draft_exists:
      "This account already has a reconciliation in progress. Continue it, or discard it first.",
    reconcile_account_not_found: "That account is no longer in your books. Choose another.",
    reconcile_account_not_reconcilable:
      "Only an account that holds money or money you owe can be reconciled. Choose a bank or card account.",
    reconcile_too_many_lines:
      "Too many transactions are on or before this date for one reconciliation. Choose an earlier statement date.",
    reconcile_integrity:
      "The transactions on earlier reconciliations no longer match your books. Ask for help before you reconcile this account again.",
    reconcile_report_mismatch:
      "The transactions on this record no longer match your books. Ask for help before you reconcile this account again.",
    statement_date_in_future: "The statement date is after today. Check the date.",
    statement_date_not_after_last:
      "A new statement must end after the last finished one. To redo an earlier one, void the later ones first.",
    statement_date_invalid: "Enter the statement date as a real date.",
    statement_balance_invalid: "Enter the balance as printed, with two decimal places.",
    fiscal_period_admission: "The statement date is in a closed month. Reopen that month first.",
  },
} as const;
