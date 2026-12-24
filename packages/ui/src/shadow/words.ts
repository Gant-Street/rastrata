/** Every word the shadow lane's components own, in one place, in plain terms: say what happened and
 * what to do next, and never claim an outcome that is not confirmed. Data (account names, amounts,
 * dates) is never in this file. The product books and reports; it gives no tax advice. */
import { formatCount, formatDate } from "../format";

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

export const words = {
  // ---- The opening balances screen ----------------------------------------------------------
  openingTitle: "Opening balances",
  openingEyebrow: "Moving to Rastrata",
  openingIntro:
    "Start the books from what the business holds on the day you leave your old system.",
  loading: "Loading your accounts…",
  noBookTitle: "Set up your books first",
  noBookLink: "Set up your books",
  loadFailed: "Your accounts could not be loaded. Nothing has been changed.",
  requestFailed: "That request did not complete. Nothing was changed.",
  retry: "Try again",
  noAccounts: "This book has no accounts yet.",

  // Step one: the balances, and the start date they are for
  stepBalances: "Balances",
  /** What a finished first step says beside its name: how many balances, and the day the books start. */
  saidBalances: (count: number, date: string) =>
    `${count} ${plural(count, "account", "accounts")}, starting ${formatDate(date)}`,
  change: "Change",
  stepsLabel: "Opening balances, step by step",
  /** The books already hold past years: opening balances may not be needed. */
  historyTitle: (entries: number, through: string) =>
    `Your books already have ${formatCount(entries)} ${entries === 1 ? "entry" : "entries"} up to ${formatDate(through)}.`,
  historyBody: "You may not need opening balances. Live transactions can start the day after.",
  historyStart: (on: string) => `Start live transactions on ${formatDate(on)}`,
  historyStarting: "Saving…",
  historyAnyway: "Enter balances anyway",
  historyStarted: (on: string) =>
    `Live transactions start on ${formatDate(on)}. If you still need opening balances, enter them below.`,
  dateLabel: "Start date",
  dateNeeded: "Choose the start date.",
  /** The one line over the table: the day the balances are for, which is the day before the start date. */
  balancesOn: (dayBefore: string) =>
    `Enter each account's balance at the end of ${formatDate(dayBefore)}, as your statement shows it. A balance below zero, like an overdrawn account, takes a minus sign.`,
  balancesIntro:
    "Enter each account's balance at the end of the day before the start date. A balance below zero, like an overdrawn account, takes a minus sign.",
  statementsLegend: "Start these accounts on this date",
  /** What the start date does to each source of an account's statements, one plain sentence each. */
  effectSetAside: (count: number) =>
    `${count} earlier ${plural(count, "transaction", "transactions")} will be set aside.`,
  effectNothingEarlier: "Nothing earlier to set aside.",
  effectNothingYet: "Nothing is imported yet.",
  effectMoves: (to: string, from: string) =>
    `Starts ${formatDate(to)} instead of ${formatDate(from)}.`,
  effectComeBack: (count: number) =>
    `${count} set-aside ${plural(count, "transaction comes", "transactions come")} back.`,
  effectAlready: "Already starts on this date.",
  effectAlreadySetAside: (count: number) =>
    `Already starts on this date, with ${count} earlier ${plural(count, "transaction", "transactions")} set aside.`,
  /** The name of a statement source, said only when an account has more than one. */
  provider: (provider: string): string =>
    provider === "csv"
      ? "CSV file"
      : provider === "ofx" || provider === "qfx"
        ? "Bank file"
        : provider === "stripe"
          ? "Stripe"
          : provider === "ramp"
            ? "Ramp"
            : "Bank connection",
  unlinked: (count: number) =>
    count === 1
      ? "One imported file is not linked to an account yet, so it is left as it is."
      : `${count} imported files are not linked to an account yet, so they are left as they are.`,
  previewing: "Working out what the date does…",
  recordFailed: "The start date could not be saved.",

  // The balances table
  balancesCaption: "Opening balances by account",
  findAccount: "Find an account",
  findAccountPlaceholder: "Name or number",
  noAccountFound: "No account matches. Accounts with a balance stay in the list.",
  account: "Account",
  balance: "Balance",
  debit: "Debit",
  credit: "Credit",
  /** The totals on a phone, one line each: "Debits 15,800.75". */
  debits: "Debits",
  credits: "Credits",
  balanceFor: (account: string) => `Balance for ${account}`,
  /** Under a balance on a phone, only when it lands on the side its account does not usually have. */
  unusualSide: (side: "debit" | "credit") =>
    side === "debit" ? "Debit balance" : "Credit balance",
  /** Said under an amount that is not one: one short line for each cause. */
  amountProblem: "Enter a number, like 1,234.56.",
  decimalsProblem: "Use two decimal places at most.",
  sectionAssets: "Assets",
  sectionLiabilities: "Liabilities",
  sectionEquity: "Equity",
  sectionProfitLoss: "Income and expenses, year to date (optional)",
  profitLossHint:
    "Leave these empty unless you want the profit and loss from before the start date in these books. They are dated with the opening entry, so the month that date falls in shows them.",
  showProfitLoss: "Show income and expense accounts",
  hideProfitLoss: "Hide income and expense accounts",
  entered: "Entered balances",
  /** The offset row: the account's name, and under it what the row is for. */
  offsetNote: "Takes the difference, so the entry balances.",
  offsetMissing: "The difference goes to the equity account you choose.",
  offsetChoice: "Which equity account takes the difference?",
  offsetPlaceholder: "Choose an account",
  offsetNeeded: "Choose the equity account that takes the difference.",
  total: "Total",
  importCsv: "Import balances from a CSV file",
  importHint: "A file with a Code or Name column and a Balance, or a Debit and a Credit, column.",
  importReading: "Reading the file…",
  importDone: (count: number, name: string) =>
    `Read ${count} ${plural(count, "balance", "balances")} from ${name}.`,
  importFailed: "The file could not be read.",
  importTooLarge:
    "That file is too large. Opening balances are one row per account, and a request carries about 120,000 characters.",
  importNotText: "That file is not a CSV or text file.",
  clearAll: "Clear all balances",

  // Step two: one review of the entry, and the one button that posts it
  stepReview: "Review and post",
  reviewButton: "Review the entry",
  reviewFailed: "The entry could not be reviewed.",
  /** The warning about entries dated before the start date: a button to the list of them. */
  showEarlier: "Show these entries",
  reviewing: "Reviewing…",
  fixAmounts: (count: number) =>
    `Fix ${count} ${plural(count, "amount", "amounts")} before reviewing.`,
  nothingEntered: "Enter at least one balance to review.",
  entryCaption: (date: string) => `Opening entry dated ${formatDate(date)}`,
  entryEmpty: "The entry has no lines yet.",
  offsetLine: "Takes the difference",
  entryUnbalanced: "Debits and credits do not agree.",
  errorsTitle: "Fix these first",
  warningsTitle: "Check before you post",
  cannotPost: "This entry cannot be posted yet",
  post: "Post opening balances",
  posting: "Posting…",
  postRejected: "The entry was not posted.",
  postRefusedAgain: "The ledger refused the entry. Review it again.",
  /** What the reversal dialog calls the entry it reverses. */
  openingEntry: "the opening entry",

  // Once it is posted
  posted: "Opening balances are posted.",
  alreadyByHand: "Opening balances were entered by hand.",
  alreadyByHandBody: (date: string) =>
    `They are in an entry dated ${formatDate(date)}, so there is nothing to enter here.`,
  postedCaption: (date: string) => `Balances on ${formatDate(date)}`,
  moreActions: "More actions",
  entryLink: "Open the entry",
  reverse: "Reverse and start again",
  nextTitle: "What to do next",
  nextImport: "Import your bank and card statements",
  nextReconcile: "Reconcile each account to its statement",
  nextChecklist: "Close the books",
  stepDate: "Start date",
  startsOn: (date: string) => `Your books start on ${formatDate(date)}.`,
  sourcesCaption: "Where each statement starts",
  notLinked: "Not linked to an account yet",
  startsAfter: "Starts on",
  setAside: "Set aside",
  /** After a source's count on a phone, where the column has no heading: "183 set aside". */
  setAsideAfter: " set aside",
  notSet: "Not set",
  handoffDone: (count: number, asOf: string | null) =>
    `Filled ${count} ${plural(count, "balance", "balances")} from the Xero trial balance${asOf ? ` as of ${formatDate(asOf)}` : ""}. Xero's bank, card and Stripe figures are Xero's books, not your statements: replace each with the balance on its statement before you review the entry.`,
  handoffNeedsCutover:
    "Choose the start date first, then bring the balances from Xero again: they are checked against it.",
  handoffFailed: "The balances from Xero could not be read.",
  plannedWaiting:
    "You reviewed an opening entry earlier and did not post it. Review it again to post it.",
  reversedNote: "The opening entry was reversed. You can enter the balances again.",

  // Writes that were not confirmed
  uncertainTitle: "Could not confirm your last change",
  uncertainBody:
    "We could not confirm whether your last change saved. Check its status before making another change; nothing will be applied twice.",
  resume: "Check status",
  resuming: "Checking…",
} as const;
