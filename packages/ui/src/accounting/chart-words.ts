import { isBalanceSheetType } from "../chart/chart-logic";

/** Every word the Chart of accounts page, its drawers and the account register say, in the product's vocabulary
 * (Chart of accounts, transactions, Start date). Data (account names, codes, balances, dates) is never in this
 * file. */
export const chartWords = {
  /** The place is Accounts; the list of categories on it is the Chart of accounts. */
  title: "Accounts",
  bankAndCards: "Banks and cards",
  chart: "Chart of accounts",
  connectBank: "Connect account",
  newAccount: "New account",
  exportCsv: "Export CSV",
  exportedCsv: (file: string) => `Downloaded ${file}.`,
  loading: "Reading your accounts…",
  noBookTitle: "Set up your business first",
  noBookBody: "Add your business to see its accounts.",
  failedTitle: "Accounts unavailable",
  failedBody: "The chart could not be loaded. Nothing has changed.",
  retry: "Try again",
  checkTags: "About this tag change",
  empty: {
    title: "No accounts match",
    body: "Try another search.",
  },
  /** What changes an account, on its own page under Account details. */
  actions: {
    edit: "Edit account",
    reopen: "Reopen account",
  },
  /** The tag editor's name for an account of this role, in its menu item and its title: a tax line for
   * income and expense, a cash flow section for the balance sheet. No screen calls either a tag. */
  tagsFor: (role: string) => (isBalanceSheetType(role) ? "Cash flow section" : "Tax line"),
  added: (name: string) => `Added ${name}.`,
  addedTagsLost: (name: string, problem: string) =>
    `Added ${name}, but its tags were not saved${problem ? `: ${problem}` : ""}. Open the account to set them.`,
  changed: (name: string) => `Saved ${name}.`,
  savedPlain: "Account change saved.",
  closedToast: (name: string) => `Closed ${name}.`,
  reopenedToast: (name: string) => `Reopened ${name}.`,
  tagsSaved: "Tag change saved.",
  tagsUnchanged: "Nothing changed: the tags were already as asked.",
  tagsWaitingTitle: "Tag change needs confirmation",
  tagsWaiting:
    "We could not confirm whether your last tag change saved. Check its status before making another change.",
  resume: "Check status",

  /** The drawer that adds an account. The form is the review: it says what it will do, and its button does it. */
  add: {
    title: "New account",
    description: "An account for money you keep, owe, earn or spend.",
    close: "Close the new account form",
    name: "Name",
    nameRequired: "Enter a name.",
    type: "Type",
    code: "Code",
    codeHint: (suggested: string) => `Suggested ${suggested}. You can change it.`,
    codeRequired: "Enter a code.",
    codeShape: "Use letters, digits, hyphens or underscores, from 2 to 20 characters.",
    codeUsed: (code: string, name: string) => `${code} is already used by ${name}.`,
    effectiveRequired: "Enter a date.",
    taxLine: "Tax line (optional)",
    taxLineHint: "A line of the IRS form.",
    noTaxLine: "No tax line",
    advanced: "Advanced",
    parent: "Parent account",
    parentNone: "None",
    cashFlow: "Cash flow (optional)",
    cashFlowHint: "Where this account's changes belong on the cash-flow statement.",
    notSet: "Not set",
    effective: "Starts on",
    effectiveHint: "The account takes effect on this date.",
    summary: (code: string, name: string, kind: string) => `This adds ${code} ${name} as ${kind}.`,
    summaryEmpty: "Enter a name and a code to see what this adds.",
    submit: "Add account",
    working: "Adding…",
    cancel: "Cancel",
    checkTitle: "Check before you add",
    problemTitle: "This account cannot be added",
    confirm: "Add anyway",
    /** Said on the code field when the books already have the code. */
    codeTaken: (code: string) => `${code} is already used. Choose another code.`,
    /** Said for a refusal the app has no words of its own for. */
    refused: "This account could not be added. Try again.",
    waitingTitle: "Previous change needs confirmation",
    retained:
      "We could not confirm whether your last change saved. Check its status before making another change.",
  },

  /** The kinds of account a person adds, in plain English. */
  kinds: {
    bank: "Bank account",
    card: "Credit card",
    asset: "Asset",
    liability: "Liability",
    equity: "Equity",
    income: "Income",
    expense: "Expense",
  } as Record<string, string>,
  kindHints: {
    bank: "Money in a bank account.",
    card: "A credit card you owe.",
    asset: "Something the business owns, such as equipment.",
    liability: "Money the business owes, such as a loan.",
    equity: "What the owner has put in or taken out.",
    income: "Money coming in from customers.",
    expense: "Money going out for the business.",
  } as Record<string, string>,
  /** The kind in a sentence: "This adds 6300 Software as an Expense". */
  kindAs: {
    bank: "a Bank account",
    card: "a Credit card",
    asset: "an Asset",
    liability: "a Liability",
    equity: "Equity",
    income: "Income",
    expense: "an Expense",
  } as Record<string, string>,

  /** The drawer that renames or closes an account. */
  edit: {
    title: "Edit account",
    description: "Rename an account, or close it. Its history stays.",
    close: "Close the account form",
    name: "Name",
    nameRequired: "Enter a name.",
    effectiveRequired: "Enter a date.",
    closeAccount: "Close this account",
    closeHint: "An account needs a zero balance before it can be closed.",
    advanced: "Advanced",
    effective: "Takes effect on",
    summaryRename: (from: string, to: string, date: string) =>
      `This renames ${from} to ${to}, starting ${date}.`,
    summaryClose: (name: string, date: string) => `This closes ${name} on ${date}.`,
    summaryRenameClose: (from: string, to: string, date: string) =>
      `This renames ${from} to ${to} and closes it on ${date}.`,
    summaryNothing: "Change the name, or close the account.",
    submit: "Save changes",
    submitClose: "Close account",
    working: "Saving…",
    cancel: "Cancel",
    checkTitle: "Check before you save",
    problemTitle: "This change cannot be made",
    confirm: "Save anyway",
  },

  /** The dialog that reopens a closed account so it accepts new transactions again. */
  reopen: {
    title: "Reopen account",
    description: "Allow new transactions to post to this account again.",
    close: "Close the reopen account dialog",
    summary: (name: string, date: string) => `Reopen ${name} starting ${date}.`,
    advanced: "Advanced",
    effective: "Takes effect on",
    effectiveRequired: "Enter a date.",
    submit: "Reopen account",
    working: "Reopening…",
    cancel: "Cancel",
    checkTitle: "Check before you reopen",
    problemTitle: "This account cannot be reopened",
    confirm: "Reopen anyway",
  },

  /** An account's register: its transactions with a running balance. */
  register: {
    back: "Accounts",
    backToReport: "the report",
    closedChip: "Closed",
    loading: "Reading the account's transactions…",
    chooseTitle: "Choose an account first",
    chooseBody: "An account's transactions open from your chart of accounts or from a report.",
    chartLink: "Open Accounts",
    failedTitle: "The transactions could not be read",
    caption: (name: string) => `Transactions of ${name}`,
    scroll: (name: string) => `Transactions of ${name}, scroll horizontally on narrow screens`,
    columnDate: "Date",
    columnDescription: "Description",
    columnDebit: "Debit",
    columnCredit: "Credit",
    /** A bank or card account says its two amounts as money out and money in. */
    columnSpent: "Spent",
    columnReceived: "Received",
    columnBalance: "Balance",
    /** The other side of each line: the account its entry went to, or Split when it went to several. */
    columnAccount: "Account",
    split: "Split",
    /** The column of check marks on the lines of a finished reconciliation, in Reconcile's word. A line on none,
     * or ticked on one still in progress, is left blank. */
    reconciled: "Reconciled",
    opening: "Balance before this period",
    totals: "Totals for this period",
    empty: "No transactions in this period.",
    showing: (from: number, to: number, count: number) =>
      `Showing ${from} to ${to} of ${count} transactions.`,
    /** The line under a bank or card account's name: what the books hold, what the bank says when that is
     * another figure, and how many transactions wait. The figures and the date are passed formatted. */
    inBooks: (balance: string) => `${balance} in your books`,
    owedInBooks: (balance: string) => `${balance} owed in your books`,
    bankSays: (balance: string, date: string | null) =>
      date === null ? `Bank says ${balance}` : `Bank says ${balance} as of ${date}`,
    cardSays: (balance: string, date: string | null) =>
      date === null ? `Card says ${balance}` : `Card says ${balance} as of ${date}`,
    toReview: (count: string) => `${count} to review`,
    reviewPending: (count: number, formatted: string) =>
      count === 1 ? "Review 1 transaction" : `Review ${formatted} transactions`,
    importStatement: "Import statement",
    reconcile: "Reconcile",
    /** The two folds under the transactions. */
    reconciliations: "Reconciliations",
    reconciliationsNone: "None yet",
    reconciledThrough: (date: string) => `Through ${date}`,
    details: "Account details",
    detailsPreview: (code: string, kind: string) => `${code} ${kind}`,
    detailCode: "Code",
    detailType: "Type",
    detailTaxLine: "Tax line",
    detailCashFlow: "Cash flow",
    detailOpened: "Opened",
    detailClosed: "Closed",
    detailMonthEnd: "Month end",
    export: "Export",
    exporting: "Preparing the file…",
    exported: (file: string) => `Downloaded ${file}.`,
    exportFailed: "The file could not be made. Nothing was changed.",
    range: "Dates",
  },
};

export type ChartWords = typeof chartWords;
