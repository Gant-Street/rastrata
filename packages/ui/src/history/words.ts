/** The words of Bring in your books / Bring in history. Plain, short, zero accountant jargon where human
 * words are clearer. */
export const historyWords = {
  title: "Bring in history",
  bringInTitle: "Bring in your books",
  loading: "Reading your history…",
  descriptionEmpty: "Import past years from Xero, QuickBooks or a spreadsheet, oldest year first.",
  descriptionYears:
    "Past years in your books. Verify each year against a trial balance, then close it.",
  descriptionReview: (fileName: string, unmapped: number): string | undefined =>
    unmapped > 0
      ? fileName
        ? `${fileName} — Choose where unrecognized accounts should post.`
        : "Choose where unrecognized accounts should post."
      : fileName || undefined,
  reviewTitle: (year: number | null) => (year !== null ? `Review ${year} import` : "Review import"),
  importTitle: "Import a year",
  changeFile: "Change file",
  cancel: "Cancel",
  moreOptions: "More migration options",
  startFromDate: "Start from a date",
  compareXero: "Compare with Xero",
  thingsToCheck: "Things to check",
  drop: {
    title: "Upload your exports",
    hint: "Past entries, trial balance, and chart of accounts (.xlsx or .csv)",
    accept:
      ".csv,.txt,.tsv,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
  exportHelp: {
    summary: "Where to export from Xero",
    steps: [
      "Chart of accounts: Accounting → Chart of accounts → Export (CSV).",
      "Past entries: Reporting → All reports → Journal Report → set the dates to one fiscal year → Export → Excel (.xlsx).",
      "Trial balance: Reporting → All reports → Trial Balance → set the date to December 31 of that year → Export → Excel (.xlsx).",
    ],
  },
  chartLoaded: (count: string) => `${count} accounts read from your chart of accounts.`,
  chartLoadedDetail: "New accounts from your entries will use these account types automatically.",
  tbQueued: (name: string) => `${name} will run automatically once the import finishes.`,
  summary: (entries: string, from: string, to: string) =>
    `${entries} entries, from ${from} to ${to}.`,
  alreadyIn: (count: string) => `${count} of them are already in your books.`,
  metaYear: "Fiscal year",
  metaEntries: "Entries",
  metaRange: "Date range",
  metaDebits: "Debits",
  dateOrder: "How the dates are written",
  dateOrderHint: "A date like 03/04/2019 can be read either way.",
  dateOrders: { mdy: "Month first (03/14/2019)", dmy: "Day first (14/03/2019)" },
  years: "Years",
  year: "Fiscal year",
  entries: "Entries",
  debits: "Debits",
  accounts: "Accounts",
  accountsHint: "Review the choices below before importing.",
  accountsReadyHint: "Every account is mapped. Review below or import now.",
  attentionHeading: (missing: number, missingShown: string, total: number, totalShown: string) =>
    missing > 0
      ? `${missingShown} ${missing === 1 ? "account needs" : "accounts need"} a choice`
      : `${totalShown} ${total === 1 ? "account mapped" : "accounts mapped"} for review`,
  suggestedMatch: "Suggested match",
  matchedFold: (count: number, shown: string) =>
    `${shown} ${count === 1 ? "account matched" : "accounts matched"} automatically`,
  addAs: {
    asset: "Add as an asset account",
    liability: "Add as a liability account",
    equity: "Add as an equity account",
    income: "Add as an income account",
    expense: "Add as an expense account",
  },
  fileAccount: "In the file",
  uses: "Uses",
  postedTo: "Posted to",
  notInBook: "Choose an account…",
  stillToChoose: (count: number, shown: string) =>
    `Choose ${shown} ${count === 1 ? "account" : "accounts"} to enable import.`,
  readyToImport: "Ready to import.",
  problems: "What needs fixing in the file",
  problem: (row: number, message: string) => `Row ${row}: ${message}`,
  moreProblems: (count: number) => `And ${count} more.`,
  fixFile: "Fix the file and choose it again.",
  conflicts: "What stands in the way",
  import: (count: string) => `Import ${count} entries`,
  importAgain: (count: string) => `Import the other ${count}`,
  nothingToDo: "Every entry of this file is already in your books.",
  importing: (done: string, total: string) => `Posting ${done} of ${total}…`,
  stopped: (key: string, date: string, message: string) =>
    `Stopped at entry ${key}, dated ${date}: ${message} Everything before it is posted. Fix the cause, then import again: nothing is posted twice.`,
  doneTitle: (count: string) => `${count} entries are in your books`,
  doneBody: (date: string | null) =>
    date === null
      ? "Compare each year with your old books, then close it."
      : `Your books begin on ${date}. Compare each year with your old books, then close it.`,
  next: { reports: "Open Reports", close: "Close the books" },
  startOver: "Import another year",
  ledger: {
    title: "Years brought in",
    year: "Year",
    entries: "Entries",
    check: "Trial balance",
    status: "Status",
    action: "Action",
    tied: "Matched",
    differs: (count: number, shown: string) =>
      `${shown} ${count === 1 ? "account differs" : "accounts differ"}`,
    notChecked: "Not checked",
    closed: "Closed",
    open: "Open",
    closeYear: (year: number) => `Close ${year}`,
    closingYear: (year: number) => `Closing ${year}…`,
    checkTrialBalance: "Check trial balance",
    viewDifference: "View difference",
    importAnother: "Import another year",
  },
  handoff: {
    body: (afterDate: string | null) =>
      afterDate === null
        ? "Ready for live transactions?"
        : `Ready for live transactions after ${afterDate}?`,
    connectedBody: "Live feeds are connected.",
    connectBank: "Connect a bank",
    connectStripe: "Connect Stripe",
    connectRamp: "Connect Ramp",
    reviewTransactions: "Review transactions",
    importStatement: "Import a statement",
  },
  compare: {
    title: "Check trial balance",
    yearTitle: (year: number) => `${year} trial balance`,
    drop: {
      title: "Upload your trial balance",
      hint: "CSV or Excel (.xlsx) with each account and its debit and credit",
      accept:
        ".csv,.txt,.tsv,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
    date: "As of",
    missingDate: "This file does not include a date. Choose the date the trial balance is as of.",
    changeDate: "Change date",
    differentFile: "Try another file",
    action: "Compare",
    comparing: "Comparing…",
    done: "Done",
    tied: (date: string) => `Every account agrees with your old books as of ${date}.`,
    compared: (count: number, shown: string) =>
      `${shown} ${count === 1 ? "account" : "accounts"} matched ($0.00 difference).`,
    otherMatched: (count: number, shown: string) =>
      `${shown} other ${count === 1 ? "account matches" : "accounts match"} ($0.00 difference).`,
    differ: (count: number, shown: string) =>
      `${shown} ${count === 1 ? "account differs" : "accounts differ"} from your old books.`,
    differTable: "Accounts that differ",
    account: "Account",
    oldBooks: "Old books",
    yourBooks: "Rastrata",
    gap: "Difference",
    notInBooks: "In the file and not in your books",
    problems: "What needs fixing in the file",
    next: "Close the year",
  },
} as const;
