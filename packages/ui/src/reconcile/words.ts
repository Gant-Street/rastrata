import { formatDate } from "../format";
/** Every word the reconcile components own, in one place, in plain terms: say what happened and
 * what to do next, and never claim an outcome that is not confirmed. Data (account names,
 * descriptions, amounts) is never in this file. The app says "transactions"; the terminal and the API
 * keep "lines". */
const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);
const transactions = (count: number) => `${count} ${plural(count, "transaction", "transactions")}`;

export const words = {
  // The page
  pageLine: "Check an account against its statement.",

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
  clearedBalance: "Cleared balance",
  figures: "Reconciliation figures",
  balanced: "Balanced. Ready to finish.",
  balancedRecord: "Balanced: the transactions add up to the statement exactly.",
  higher: (amount: string) => `The statement is ${amount} higher than your cleared balance.`,
  lower: (amount: string) => `The statement is ${amount} lower than your cleared balance.`,

  // Workspace
  find: "Find a transaction",
  findHint:
    "Type an amount or part of a description. With one match, Enter marks it cleared. With several, Enter moves to the first.",
  findNone: "No transaction matches.",
  findTicked: (what: string) => `Cleared ${what}.`,
  findUnticked: (what: string) => `Uncleared ${what}.`,
  findCount: (shown: number, total: number) =>
    `Showing ${shown} of ${total} ${plural(total, "transaction", "transactions")}.`,
  selectEvery: "Select all transactions",
  clearEvery: "Clear all",
  editStatement: "Edit statement",
  refresh: "Refresh transactions",
  saved: "All changes saved.",
  saving: "Saving…",
  uncertainTitle: "Could not confirm your last change",
  uncertainBody:
    "We could not confirm whether your last change saved. Check its status before making another change; nothing will be saved twice.",
  resume: "Check status",
  failed: "The last change could not be saved. Reload this reconciliation to see what is stored.",
  /** A tick the service refused: the screen then shows what is stored. */
  tickNotSaved: "Your last tick was not saved. We reloaded what is stored.",
  changeNotSaved: "Your last change was not saved. We reloaded what is stored.",
  staleTitle: "The books changed after these transactions were loaded",
  staleBody:
    "New entries may be missing from the lists. Refresh the transactions; your cleared selections are kept.",
  finish: "Finish reconciliation",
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
  hintFromImport: (balance: string, date: string) =>
    `An imported statement ends ${formatDate(date)} with ${balance}.`,
  useHint: "Use these",
  filledFromImport: (balance: string, date: string) =>
    `Filled in from the statement file you imported, which ends ${formatDate(date)} with ${balance}. Check it against your statement and change it if it differs.`,
  startFailed: "The reconciliation could not be started.",
  retainedTitle: "Previous reconciliation needs confirmation",
  retainedBody:
    "We could not confirm whether starting this reconciliation saved. Check its status before trying again.",

  // Lists
  statusCaption: "Accounts",
  account2: "Account",
  lastReconciled: "Last reconciled",
  notOnStatement: "Unreconciled",
  never: "Never",
  reconcile: "Reconcile",
  continueDraft: "Continue",
  noAccountsTitle: "No accounts to reconcile yet",
  noAccountsBody:
    "Import a statement or connect an account, and it is listed here to check against its statement.",
  importStatement: "Import statement",
  unavailableTitle: "Reconciliation is unavailable",
  unavailableBody: "The accounts could not be read. Your books have not been changed.",
  unclearedSummary: (count: number, total: string, oldest: string | null) =>
    `${transactions(count)}, ${total}${oldest ? `, from ${formatDate(oldest)}` : ""}`,
  allOnStatements: "All reconciled",
  /** An account nothing has reached yet: no posting, no statement, no reconciliation. */
  nothingYet: "Nothing to reconcile yet.",
  historyCaption: "Reconciliation history",
  statementCol: "Statement",
  linesCol: "Transactions",
  statusCol: "Status",
  open: "Open",
  noHistoryTitle: "No reconciliations yet",
  noHistory: "Each statement you check an account against is kept here.",
  historyFailed: "The history could not be loaded",
  inProgress: "In progress",
  completed: "Completed",
  voided: "Voided",

  // The report on a finished reconciliation
  reportAction: "Download report",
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
  tieSentence:
    "Statement balance plus uncleared transactions equals your book balance on that date.",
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
  dialogError: "It could not be done",
  finishFailed: "The reconciliation was not finished. Try again.",
  discardFailed: "The draft was not discarded. Try again.",
  refreshFailed: "The transactions were not refreshed. Try again.",
  statementFailed: "The statement was not saved. Try again.",
  voidFailed: "The reconciliation was not voided. Try again.",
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
      "Some of these transactions were reconciled somewhere else. Refresh the transactions.",
    reconcile_difference:
      "The difference is not 0.00 yet. Check off what is on the statement, or fix the statement balance.",
    reconcile_not_open: "This reconciliation is already finished.",
    reconcile_not_completed: "Only a finished reconciliation can be voided.",
    reconcile_already_voided: "This reconciliation is already voided.",
    reconcile_void_out_of_order:
      "A later reconciliation continues from this one. Void the later one first.",
    reconcile_not_found: "This reconciliation is no longer there. Reload the page.",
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
