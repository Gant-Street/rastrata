import { dateFormat, formatCount, formatDate, formatDateRange, parseDate } from "../format";

/** The words the payees screens use, in one place. A payee is anyone the book pays or is paid by. The
 * screens say "payee" (the 1099 tab says "vendor", the tax word), "received" for money in on income
 * accounts and "spent" for money out on expense accounts, and "transactions" for what the bank wrote.
 * Nothing here says what a payee is owed or owes: the report is the books, grouped. */

const transactions = (count: number): string =>
  count === 1 ? "1 transaction" : `${formatCount(count)} transactions`;

/** The dates of a row in a report that already says its year: "Mar 2–27", "Mar 28 – Apr 3" or "Mar 12".
 * Across two years, or in a numeric date format, it is the whole range. */
const rowDates = (from: string, to: string): string => {
  const first = parseDate(from);
  const last = parseDate(to);
  if (!first || !last || first.year !== last.year || dateFormat() !== "medium")
    return formatDateRange(from, to);
  const bare = (value: string) => formatDate(value).replace(/, \d{4}$/, "");
  if (from === to) return bare(from);
  if (first.month === last.month) return `${bare(from)}\u2013${last.day}`;
  return `${bare(from)} \u2013 ${bare(to)}`;
};

export const words = {
  // The page
  title: "Money by payee",
  reportTitle: "Income and expenses by payee",
  description: "Who you paid and who paid you, with one name for each.",
  helpWhat:
    "A payee is a person or a business you pay or are paid by. This report takes your income and your expenses for the dates you choose and groups them by payee, so you can see what you spent with each and who paid you the most.",
  helpNaming:
    "A bank writes the same payee in many ways (COFFEE SHOP 1234, COFFEE SHOP 5678). The words you give a payee find them: they must appear whole and in order in what the bank wrote, with no patterns and no guessing. What no payee finds is listed as not named yet, where numbers count as one, and each row has a button that names a payee from it.",
  helpTies:
    "Every transaction in your profit and loss is in exactly one place on this page: with a payee, not named yet, matched equally by more than one payee, or with no payee. Together they equal your total income and your total expenses; if they ever did not, the report would not be shown. Transfers between your own accounts, loan principal, equipment you bought and money you took out for yourself are not income or expenses, so they are not here. A refund takes away from the side it belongs to.",
  helpNothingPosted:
    "Naming a payee changes which row a transaction is in. It never changes the transaction, its account or your profit and loss.",
  loading: "the report by payee",
  loadingBook: "the book",
  chooseDates: "Choose the dates to read.",
  pinnedTitle: "Earlier snapshot",
  pinned: "You are viewing an earlier snapshot of your books, so figures may differ from today's.",
  pinnedAction: "View current books",
  openFailed: "The payee could not be read.",
  payeeNotFound: "This book has no payee with that address. The link may be from another book.",
  changedMeanwhile:
    "This payee was changed since you opened it, so nothing was saved. Close this and open it again to change the current version.",
  payeeFallback: "Payee",
  retry: "Try again",
  emptyTitle: "No payee activity in this period",
  emptyBody: "Nothing came in or went out in these dates. Choose other dates to see your payees.",

  // The controls
  controlsGroup: "Choose the dates and what to show",
  showLabel: "Show",
  showBoth: "Money received and spent",
  showSpent: "Money spent",
  showReceived: "Money received",
  export: "Export",
  exportSummary: "Download the report (CSV)",
  exportTransactions: "Download every transaction (CSV)",
  print: "Print or save as PDF",
  exporting: "Preparing the file…",
  exported: (name: string) => `Saved ${name}.`,
  exportFailed: "The file could not be made. Your books have not been changed.",

  // The figures above the tables
  summaryLabel: "Totals for these dates",
  summaryReceived: "Received",
  summarySpent: "Spent",
  summaryNet: "Net",
  summaryTransactions: "Transactions",

  // Payees
  payeesTitle: "Payees",
  payeesNone: "No payee has a transaction in these dates.",
  payeesNoneName: "No payee has a transaction in these dates yet. Name one from the list.",
  columnPayee: "Payee",
  columnReceived: "Received",
  columnSpent: "Spent",
  columnNet: "Net",
  columnWrote: "What the bank wrote",
  columnDescription: "Description",
  columnAmount: "Amount",
  columnEntries: "Entries",
  columnMatchedBy: "Matched by",
  columnAction: "Action",
  retired: "Retired",
  openPayee: (name: string) => `Open ${name}`,
  rowMeta: (count: number, from: string, to: string) =>
    `${transactions(count)}, ${rowDates(from, to)}`,
  payeesShown: (shown: number, total: number) =>
    `${formatCount(shown)} of ${formatCount(total)} payees`,
  transactionsShown: (shown: number, total: number) =>
    `${formatCount(shown)} of ${formatCount(total)} transactions`,
  tableScroll: (caption: string) => `${caption}. Scrolls sideways on a narrow screen.`,

  // Not named yet
  unnamedTitle: "Not named yet",
  unnamedIntro: "What the bank wrote for these matches no payee.",
  nameThis: "Name this payee",
  nameThisFor: (text: string) => `Name this payee, ${text}`,
  seeTransactions: "See transactions",
  seeTransactionsFor: (text: string) => `See transactions, ${text}`,
  unnamedShown: (shown: number, total: number) =>
    `${formatCount(shown)} of ${formatCount(total)} rows`,

  // More than one payee
  ambiguousTitle: "Matched by more than one payee",
  ambiguousIntro: "These match more than one payee equally. Add a word to one of them.",
  ambiguousRest: (groups: number, count: number) =>
    `${formatCount(groups)} more ${groups === 1 ? "row is" : "rows are"} not listed: ${transactions(count)}.`,
  matchedBy: (names: string) => `Matched by ${names}`,
  changePayee: (name: string) => `Change ${name}`,

  // No payee
  noPayeeTitle: "No payee",
  byHandName: "Entered by hand",
  byHandNote: "Entries you typed in yourself whose own description names no payee.",
  noBankTextName: "No name from the bank",
  noBankTextNote: "Transactions that came with no name and no description.",
  madeOther: "Made by your books",
  madeNote: (kind: "depreciation" | "prepaid" | "deferredRevenue" | "other"): string =>
    ({
      depreciation: "Depreciation your books post on a schedule.",
      prepaid: "A cost paid ahead that your books spread on a schedule.",
      deferredRevenue: "Income paid ahead that your books spread on a schedule.",
      other: "Entries your books work out on their own.",
    })[kind],
  madeRest: (groups: number, count: number) =>
    `${formatCount(groups)} more ${groups === 1 ? "schedule made" : "schedules made"} ${transactions(count)}.`,

  // The proof
  tieIncomeTitle: "Income adds up",
  tieExpensesTitle: "Expenses add up",
  tieIncome: "Total income",
  tieExpenses: "Total expenses",
  tiePayees: "Payees",
  tieUnnamed: "Not named yet",
  tieAmbiguous: "More than one payee",
  tieNoPayee: "No payee",
  tieHolds: "Adds up.",
  tieBroken: "Does not add up",
  tieOffBy: "Off by",
  tieBrokenBody: "Don't rely on this report until it adds up.",
  reload: "Reload report",

  // A warning the service attached
  warningInboxTitle: "Some payees may be missing",
  warningInboxBody: "What the bank wrote could not be read just now.",
  warningFallback: "Please note",

  // A payee's transactions
  sheetLoading: "Reading the transactions…",
  sheetFailed: "The transactions could not be read.",
  sheetNone: "No transactions in these dates.",
  sheetClose: "Close",
  sheetDates: (from: string, to: string) => formatDateRange(from, to),
  sheetTotals: (count: number) => transactions(count),
  sheetChange: "Change this payee",
  sheetWords: "Words that find this payee",
  sheetNoWords: "No words yet, so nothing is matched to this payee.",
  sheetNote: "Note",
  sheetCategory: "Category",
  sheetCategoryHint:
    "We suggest this category for their transactions waiting for review, unless a rule says otherwise.",
  chooseCategory: "Choose a category",
  categoryClear: "Clear",
  categorySaved: (name: string, category: string) => `${name} has the category ${category} now.`,
  categoryCleared: (name: string) => `${name} has no category now.`,
  categoryFailed: "The category could not be saved. Nothing was changed.",
  categoryChangedMeanwhile:
    "This payee was changed while you were choosing, so nothing was saved. Its newest version is shown now; choose the category again.",
  categoryUncertain:
    "We lost the answer, so we can't tell yet whether the category was saved. Choose it again and we'll find out.",
  categoryGone: "an account that is no longer in your chart",
  sheetTax: "This payee is also a 1099 vendor.",
  sheetTaxLink: "Open the 1099 vendors",
  sheetHistory: "History",
  sheetHistoryNone: "No earlier changes.",
  historyCreated: "Created.",
  historyFromVendor: "Created from your 1099 vendors.",
  historyRenamed: (from: string) => `Renamed from ${from}.`,
  historyChangedParts: (parts: readonly string[]) => `Changed the ${parts.join(" and the ")}.`,
  historyPartWords: "words",
  historyPartNote: "note",
  historyCategorySet: (category: string) => `Set the category to ${category}.`,
  historyCategoryCleared: "Cleared the category.",
  historyRetired: "Retired.",
  historyBack: "No longer retired.",
  historyNothing: "Saved with no changes.",
  // The same changes as what someone did, for the feed: "You renamed it from Stripe Inc and changed the note."
  didCreate: "added this payee",
  didCreateFromVendor: "added this payee from your 1099 vendors",
  didRename: (from: string) => `renamed it from ${from}`,
  didChangeParts: (parts: readonly string[]) => `changed the ${parts.join(" and the ")}`,
  didSetCategory: (category: string) => `set the category to ${category}`,
  didClearCategory: "cleared the category",
  didRetire: "retired it",
  didBringBack: "made it active again",
  didNothing: "saved it with no changes",
  sheetUnnamedTitle: "Not named yet",
  sheetAmbiguousTitle: "Matched by more than one payee",
  sheetByHandTitle: "Entered by hand",
  sheetNoBankTextTitle: "No name from the bank",
  sheetUnnamedNote: "Includes the same text with other numbers.",
  openSchedule: "Open the schedule",
  columnDate: "Date",
  columnAccounts: "Account",
  openEntry: "Open entry",
  openEntryFor: (date: string, text: string) => `Open the entry of ${formatDate(date)}, ${text}`,
  reversal: "A reversal: it is counted with the transaction it undoes.",
  noText: "No text",
  matchedWords: (key: string) => `Found by “${key}”`,

  // Naming and changing a payee
  nameTitle: "Name this payee",
  changeTitle: "Change this payee",
  nameFrom: "From what the bank wrote",
  fieldName: "Name",
  fieldNameHint: "How you know them. This is what the report shows.",
  fieldNamePick: "Type a new name, or pick a payee you already have.",
  fieldNameHave: "You already have this payee. These words will find it too.",
  fieldNameHaveCheck: "You already have this payee, so this check goes to them.",
  showPayees: "Show your payees",
  fieldWords: "Words that find them",
  fieldWordsHint:
    "Use words the bank always writes, like blue bottle, with each set on a row of its own. Never use an account number.",
  checkNote: "A check doesn't say who it's to, so this names the payee of this one check.",
  fieldNote: "Note",
  fieldNoteHint: "Only for you. Never a taxpayer identification number or an account number.",
  formTax: "This payee is also a 1099 vendor, so a change to its name or words is made there too.",
  fieldRetired: "Retired",
  fieldRetiredHint:
    "A retired payee is left out of lists. Its words still find its transactions, so no report changes.",
  nameRequired: "Give the payee a name.",
  wordsRequired: "Give the words that find this payee, or nothing will be matched to it.",
  wordsShort: "Each set of words needs at least 3 letters or digits, or it would match too much.",
  wordsLong: "Each set of words may be at most 120 characters.",
  wordsMany: "A payee has at most 20 sets of words.",
  errorsTitle: "Fix these before saving",
  save: "Save",
  saveAndName: "Name this payee",
  addTo: (name: string) => `Add to ${name}`,
  saving: "Saving…",
  cancel: "Cancel",
  closeDialog: "Close",
  saved: (name: string) => `Named ${name}.`,
  savedChanged: (name: string) => `Saved ${name}.`,
  savedMoved: (name: string, count: number) =>
    `${name} is a payee now, with ${transactions(count)} in these dates.`,
  savedAdded: (name: string) => `Added these words to ${name}.`,
  savedCheck: (name: string) => `${name} is the payee of this check now.`,
  uncertain:
    "We could not confirm whether this payee saved. Save again to check; nothing will be saved twice.",
  saveFailed: "The payee could not be saved. Nothing was changed.",
  testTitle: "What these words find",
  testIdle: "Type the words to see what they find.",
  testReading: "Checking what these words find…",
  testFailed: "What these words find could not be checked. You can still save.",
  testNothing: "These words find nothing in these dates. Check them against what the bank wrote.",
  testFinds: (count: number, spent: string, received: string) => {
    const money = [
      spent === "0.00" ? undefined : `${spent} spent`,
      received === "0.00" ? undefined : `${received} received`,
    ].filter((part): part is string => part !== undefined);
    return `These words find ${transactions(count)}${money.length > 0 ? `: ${money.join(" and ")}` : ""}.`;
  },
  testUnnamed: (count: number) =>
    count === 1 ? "1 transaction is not named yet." : `${transactions(count)} are not named yet.`,
  testStays: (count: number) =>
    count === 1
      ? "1 transaction already belongs to this payee."
      : `${transactions(count)} already belong to this payee.`,
  testTaken: (count: number, name: string) =>
    count === 1
      ? `1 transaction belongs to ${name} now and would move to this payee.`
      : `${transactions(count)} belong to ${name} now and would move to this payee.`,
  testAmbiguous: (count: number) =>
    count === 1
      ? "1 transaction matches more than one payee equally now. These words would settle it."
      : `${transactions(count)} match more than one payee equally now. These words would settle them.`,
  testNowhere: (count: number) =>
    count === 1
      ? "1 transaction is an entry with no bank text to tell it apart by."
      : `${transactions(count)} are entries with no bank text to tell them apart by.`,
  testLost: (count: number) =>
    count === 1
      ? "1 transaction that belongs to this payee now would no longer, because the words changed."
      : `${transactions(count)} that belong to this payee now would no longer, because the words changed.`,
  testTied: (count: number, names: string) =>
    count === 1
      ? `1 transaction also matches ${names}, so it goes to none of them. Add a word to tell them apart.`
      : `${transactions(count)} also match ${names}, so they go to none of them. Add a word to tell them apart.`,
  testBeaten: (count: number, name: string) =>
    count === 1
      ? `1 transaction contains these words but stays with ${name}, whose words are longer.`
      : `${transactions(count)} contain these words but stay with ${name}, whose words are longer.`,
} as const;
