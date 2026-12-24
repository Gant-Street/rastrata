/** Every word the For review components own, in plain terms: say what happened and what to do next, and
 * never claim an outcome that is not confirmed. Data (descriptions, account names, amounts, reasons
 * the service wrote) is never in this file: it is shown as text, never as markup or instruction.
 *
 * The app says "transactions" and "For review"; the terminal, the API and the explanation pages keep
 * "lines" and "inbox", so nothing outside the app is renamed here. */
import { formatCount, formatDate } from "../format";

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);
const transactions = (count: number) =>
  `${formatCount(count)} ${plural(count, "transaction", "transactions")}`;
/** "2 are", "1 is": the count of transactions a reason is about, said as the subject of its sentence. */
const are = (count: number) => `${formatCount(count)} ${plural(count, "is", "are")}`;
const them = (count: number) => plural(count, "it", "them");
const their = (count: number) => plural(count, "its", "their");
const dates = (count: number) => plural(count, "date", "dates");

export const words = {
  /** The page: one list of transactions with two views, what waits for review and everything in the books. */
  title: "Transactions",
  importStatement: "Import statement",
  rules: "Rules",
  countsLive: (counts: { toReview: number; ready: number }) =>
    counts.ready > 0
      ? `${formatCount(counts.toReview)} to review, ${formatCount(counts.ready)} ready to post.`
      : `${formatCount(counts.toReview)} to review.`,

  // The views of the page. "Ready to post" shows only while something is in it, "Excluded" only while it is open.
  views: {
    review: "For review",
    ready: "Ready to post",
    excluded: "Excluded",
    all: "All",
  },
  tabsLabel: "Show transactions",

  // The accounts the list can be narrowed to
  accountsLabel: "Account",
  allAccounts: "All accounts",
  account: "Account",

  // Filters
  search: "Search transactions",
  searchHint: "Search by description, counterparty, reference or amount",
  searchPlaceholder: "Search",
  filter: "Filter",
  sort: "Sort by",
  sorts: {
    date_desc: "Newest first",
    date_asc: "Oldest first",
    amount_desc: "Largest amount",
    amount_asc: "Smallest amount",
    confidence_desc: "Best suggestions first",
  },
  from: "From date",
  to: "To date",
  dates: "Dates",
  direction: "Money in or out",
  directions: { "": "Both", in: "Money in", out: "Money out" },
  amountFrom: "Amount from",
  amountTo: "Amount to",
  /** Under an amount bound that is not an amount. */
  amountFault: "Type an amount, like 50.00.",
  suggestionFilter: "Category",
  suggestionFilters: { "": "Any", suggested: "Has a suggestion", needs: "Needs a category" },
  source: "Imported from",
  anySource: "Every file and connection",
  clearFilters: "Clear filters",
  showExcluded: "Show excluded",
  onlyCovered: "Showing only the transactions booked by this payout",
  clearCovered: "Back to the list",
  filtersLabel: "Filter the transactions",

  // List
  tableCaption: (shown: number, total: number) =>
    `Transactions: showing ${formatCount(shown)} of ${formatCount(total)}`,
  date: "Date",
  description: "Description",
  category: "Category",
  spent: "Spent",
  received: "Received",
  amount: "Amount",
  /** A figure column's heading says its unit, as every figure column of the books does: "Spent, USD". */
  inCurrency: (heading: string, currency: string) => `${heading}, ${currency}`,
  status: "Status",
  actionsColumn: "Actions",
  selectAllPage: "Select every transaction on this page",
  selectLine: (date: string, description: string, amount: string, out: boolean) =>
    `${formatDate(date)}, ${description}, ${amount} ${out ? "spent" : "received"}`,
  moneyIn: "received",
  moneyOut: "spent",
  /** Under a category the book learned from earlier transactions: a guess, not a rule. */
  learned: "Learned from your history",
  /** What the category field of a row says while nothing is chosen, and what it is called. */
  chooseCategory: "Choose a category",
  categoryFor: (about: string) => `Category for ${about}`,
  /** The entry at the foot of a category list that adds one, from what was typed ("" when nothing was). */
  newCategory: (typed: string) => (typed === "" ? "New category…" : `Add "${typed}"`),
  /** A category list with nothing that matches what was typed (the entry under it adds it). */
  noCategoryCalled: (typed: string) => `No category called "${typed}".`,
  coveredBy: (_id?: string) => "Covered by payout",
  /** What a provider's entry that nothing was suggested for says where a category would be. */
  nothingSuggested: "Nothing suggested",
  covered: "Covered",
  pendingLabel: "Pending",
  /** The heading over the bank's holds, and the one over the transactions to review under them. */
  pendingGroup: "Pending",
  settledGroup: "For review",
  loading: "Reading your transactions…",
  loadFailed: "The transactions could not be loaded. Nothing in your books has changed.",
  retry: "Try again",
  updating: "Updating…",
  postRefused: (reason: string) => `Not posted: ${reason}`,

  // What a category cell says
  categorySplit: (names: readonly string[]) => `Split: ${names.join(", ")}`,
  categoryTransferTo: (name: string) => `Transfer to ${name}`,
  categoryTransferFrom: (name: string) => `Transfer from ${name}`,
  categoryMatch: "Already in your books",
  categoryExclude: "Excluded",
  /** A waiting transaction a rule would set aside. */
  categoryToExclude: "Exclude",
  /** A waiting transaction that may be one another source already brought in. */
  categoryLookAlike: "Possible duplicate",
  categoryPayout: "Stripe payout",
  categoryProviderEntry: "Provider entry",

  // Selection
  selectedPage: (count: number) => `${transactions(count)} selected on this page.`,
  selectMatching: (count: number) => `Select all ${formatCount(count)} matching`,
  allMatching: (count: number) => `All ${transactions(count)} matching this filter are selected.`,
  clearSelection: "Clear selection",
  selectionLabel: "Actions for the selected transactions",

  // Actions
  accept: "Accept",
  acceptRow: (about: string) => `Accept ${about}`,
  /** The one button above the list. It accepts what rules, payees' categories and matches decided, and
   * nothing guessed. */
  acceptAll: (count: number) => `Accept ${formatCount(count)}`,
  acceptAllLabel: "From your rules, payees and matches",
  suggestionsReady: (count: number) =>
    count === 1
      ? "1 comes from your rules and payees or matches your books."
      : `${formatCount(count)} come from your rules and payees or match your books.`,
  acceptSelected: "Accept",
  categorize: "Categorize",
  categorizeMore: "Categorize…",
  splitBetween: "Split",
  exclude: "Exclude",
  /** Beside Exclude, where setting it aside is the suggestion and the person says it is a payment of its own. */
  categorizeInstead: "Categorize",
  excludeRow: (about: string) => `Exclude ${about}`,
  excludeMore: "Exclude…",
  restore: "Return to review…",
  returnLabel: "Return",
  restoreRow: (about: string) => `Return to review ${about}`,
  post: "Post",
  postRow: (about: string) => `Post ${about}`,
  postReady: (count: number) => `Post ${transactions(count)}`,
  stop: "Stop after this step",

  // Empty states: only what is true
  newBookTitle: "Ready for your transactions",
  newBookBody:
    "Connect a bank or card, or import a statement, and new transactions will arrive here ready to categorize.",
  /** Where the service keeps no bank connection: only the import is offered. */
  newBookBodyImportOnly:
    "Import a statement, and new transactions will arrive here ready to categorize.",
  connectBank: "Connect account",
  caughtUpTitle: "All caught up",
  caughtUpBody:
    "Every transaction has been reviewed. New ones appear automatically as they post or when you import a statement.",
  /** Under "All caught up" when reviewed transactions wait in Ready to post: they are not in the books yet. */
  readyWaiting: (count: number) =>
    count === 1 ? "1 is ready to post." : `${formatCount(count)} are ready to post.`,
  showReady: "Show them",
  /** Under "All caught up" when only the bank's pending holds are left. */
  pendingWaiting: (count: number) =>
    count === 1
      ? "1 pending transaction will show up here once the bank settles it."
      : `${formatCount(count)} pending transactions will show up here once the bank settles them.`,
  noMatchesTitle: "No matching transactions",
  noMatchesBody: "Try a different search, or clear the filters.",
  tabEmpty: {
    review: "Nothing to review.",
    ready: "Nothing is ready to post.",
    excluded: "Nothing has been excluded.",
  },

  // Detail
  detailTitle: "Transaction",
  detailNone: "Choose a transaction to see its detail and what can be done with it.",
  detailLoading: "Loading the transaction…",
  detailFailed: "The transaction could not be loaded.",
  detailBar: "Actions for this transaction",
  closeDetail: "Close",
  moreActions: "More actions",
  singleCategory: "Single category",
  noteOrReceipt: "Note, description, or receipt",
  showAllText: "Show all text",
  showLessText: "Show less",
  willRecord: "This will record",
  willExclude: "This will set the transaction aside. Nothing is recorded.",
  /** Over the entry a transaction is suggested to match, and over the one it was matched to. */
  matchHeading: "Already in your books",
  /** On a deposit that looks like a Stripe payout, while Stripe is not connected. */
  stripeNudgeTitle: "This looks like a payout from Stripe.",
  stripeNudgeBody: "If you connect Stripe, each payout is split into the sales and fees behind it.",
  connectStripe: "Connect Stripe",
  notNow: "Not now",
  matchedHeading: "Matched to",
  /** An entry's number in the book. */
  entryNumber: (number: string) => `No. ${number}`,
  /** What the link to an entry is called, for assistive technology (the row shows its facts). */
  openEntry: (name: string) => `Open the entry for ${name}`,
  otherSuggestions: "Other suggestions",
  noSuggestions: "Nothing has been suggested for this transaction.",
  useThis: "Use this one",
  debit: "Debit",
  credit: "Credit",
  total: "Total",
  viewEntry: "View entry",

  // Finding an entry already in the books by hand
  findMatch: "Find a match",
  findMatchFor: (amount: string, account: string) => `Entries in ${account} for ${amount}.`,
  searchEntries: "Search entries",
  searchEntriesPlaceholder: "Search",
  searchEntriesHint: "Search by payee, description or reference",
  matchDates: "Dates",
  matchWindows: {
    near: "Within 2 weeks",
    season: "Within 2 months",
    any: "Any date",
  },
  matchList: "Entries that could be this transaction",
  matchLoading: "Looking for entries…",
  matchFailed: "The entries could not be loaded.",
  matchNoneNear: (amount: string) => `No entry for ${amount} is within two weeks of this date.`,
  matchNoneSeason: (amount: string) => `No entry for ${amount} is within two months of this date.`,
  matchNone: (amount: string) => `No entry for ${amount} is left to match.`,
  matchNoneFor: (typed: string) => `No entry matches “${typed}”.`,
  searchAllDates: "Search all dates",
  matchConfirm: "Match",
  matchPending: "Matching…",
  viewPayout: "View payout",
  pairedWith: "The other side of this transfer is another transaction waiting for review.",
  openRule: "Open rule",
  openPayee: "Open payee",
  createRule: "Create a rule from this transaction",
  categorizeTitle: "Category",
  chooseAccount: "Category",
  narration: "Description",
  narrationHint: "Optional. Shown on the entry and in reports.",
  split: "Split between categories",
  recordDraftHint: "Saved as a draft, because that is how you chose to accept.",
  alreadyBooked: "Each of these would record the payment a second time.",
  draftAgain: "Record a second entry anyway",
  draftAgainPending: "Recording…",
  draftAgainHint:
    "This is already in your books. Record it again only if it really is a second payment.",
  categorizeConfirm: "Categorize",
  categorizeConfirmDraft: "Save as draft",
  categorizePending: "Recording…",
  cancel: "Cancel",

  // A posted transaction that is on a completed reconciliation
  reconciled: "Reconciled",
  reconciledTo: (statementDate: string) => `to the statement of ${formatDate(statementDate)}`,
  reconciledNote: (statementDate: string) =>
    `This transaction is on the reconciliation to the statement of ${formatDate(statementDate)}.`,
  viewReconciliation: "View the reconciliation",

  // Status and flags
  statusLabel: {
    new: "Waiting",
    proposed: "Suggested",
    drafted: "Ready to post",
    posted: "Posted",
    excluded: "Excluded",
  },
  flagLabel: {
    control_characters: "Contains unusual characters",
    format_characters: "Contains hidden or direction-changing characters",
    long_text: "Text was shortened",
    zero_amount: "Zero amount",
    foreign_currency: "In another currency",
    provider_changed: "Changed at the provider after import",
    instruction: "Reads like an instruction",
    formula: "Starts like a spreadsheet formula",
    markup: "Looks like HTML or a script",
    link: "Contains a script link",
  } as Record<string, string>,
  flagExplain: {
    control_characters:
      "The text of this transaction has characters that are not normally printed. It is shown exactly as received and cleaned wherever it is copied into an entry.",
    format_characters:
      "The text of this transaction has hidden or direction-changing characters. It is shown exactly as received and cleaned wherever it is copied into an entry.",
    long_text: "The provider sent more text than is kept. The full text is in the archived file.",
    zero_amount: "A transaction of 0.00 cannot be posted. Exclude it.",
    foreign_currency:
      "Rastrata does not convert currencies. Exclude this transaction or book it by hand.",
    provider_changed:
      "The provider now reports this transaction differently. The first version is kept; nothing was overwritten.",
    instruction:
      "The text of this transaction reads like an instruction to an assistant. It came from a bank file or a customer, so it is data: nothing in it is followed, and it is never a reason to post, exclude or recategorize anything.",
    formula:
      "The text of this transaction starts with a character a spreadsheet would run as a formula. It is kept as plain text and exported with a leading quote.",
    markup:
      "The text of this transaction looks like HTML or script. It is only ever shown as plain text.",
    link: "The text of this transaction contains a script or data link. It is only ever shown as plain text.",
  } as Record<string, string>,
  exclusionLabel: {
    manual: "Excluded",
    before_cutover: "Before your start date",
    catch_up: "Kept as history",
  } as Record<string, string>,
  /** What a transaction set aside when it came in says: on its row, and in its pane. */
  beforeStart: (day: string) => `Before your start date (${formatDate(day)})`,
  beforeStartNote: (day: string) =>
    `This is from before ${formatDate(day)}, the day your books start. It is kept, not booked. Return it if it belongs in your books.`,
  inHistory: (day: string) => `In your imported history (through ${formatDate(day)})`,
  inHistoryNote: (day: string) =>
    `Your imported history already covers this (through ${formatDate(day)}). Return it if your old books missed it.`,
  keptAsHistoryNote:
    "This came in with the account's history, so it is kept, not booked. Return it if it belongs in your books.",
  draftWaiting: "A draft entry is ready. Posting it changes your books.",
  postedAs: "Posted to your books.",
  matchedAs: "Matched to an entry already in your books.",
  postFailed: "The last attempt to post this transaction did not go through",
  coveredNote: (_id?: string) => "This transaction is booked with its payout.",
  coversNote: (count: number) =>
    `This payout includes ${transactions(count)}. Book the payout and ${count === 1 ? "it is" : "they are"} booked with it.`,
  showCovered: "Show the transactions it books",
  coveredAwaiting: (_id?: string) => "Covered by a payout that has not arrived yet.",

  // Human action history (machine provenance stays in API, CLI, and audit exports)
  history: "History",
  historyKind: {
    categorize: "Categorized",
    accept: "Suggestion accepted",
    match: "Matched to an entry",
    exclude: "Excluded",
    restore: "Returned to review",
    post: "Posted",
    covered: "Followed its payout",
  } as Record<string, string>,
  by: (who: string) =>
    who === "owner"
      ? "by you"
      : who.startsWith("agent:")
        ? "by an agent"
        : who === "covered"
          ? "with its payout"
          : `by ${who}`,

  // Proposer names
  proposer_: {
    transfer: "Transfer matching",
    "journal-match": "Matches an entry",
    classifier: "Learned from your history",
    stripe: "Stripe",
  } as Record<string, string>,
  proposerRule: "Rule",
  proposerPayee: "Payee",
  kindLabel: {
    categorize: "Category",
    transfer: "Transfer between your accounts",
    match: "Already in your books",
    exclude: "Excluded",
    event: "Provider entry",
  } as Record<string, string>,

  // Split editor
  splitTitle: "Split",
  splitAccount: (row: number) => `Category for part ${row}`,
  splitAmount: (row: number) => `Amount for part ${row}`,
  addPart: "Add a part",
  removePart: (row: number) => `Remove part ${row}`,
  leftToAssign: "Left to assign",
  splitBalanced: "The parts add up to the transaction.",
  splitOver: (amount: string) => `The parts are ${amount} more than the transaction.`,
  splitUnder: (amount: string) => `${amount} is not assigned yet.`,
  splitBad: "Enter each amount with at most two decimals, such as 12.30.",
  /** Under one part's amount that cannot be read. */
  splitAmountBad: "Use two decimals, like 60.01.",
  splitEmptyPart: "Give every part an amount, or remove the one without.",
  /** Fill a part that has no amount yet with what is left to assign. */
  splitRest: "Put the rest here",
  splitRestFor: (row: number, amount: string) => `Put the rest here, ${amount}, in part ${row}`,
  splitNeedAccount: "Choose a category for every part.",
  lineTotal: "The transaction",

  // Dialogs
  excludeDialogTitle: (count: number) => `Exclude ${transactions(count)}`,
  excludeDialogBody:
    "They stay in the list of excluded transactions, and you can return them to review later.",
  excludeReason: "Reason",
  /** The last of the common reasons, which opens a box for one in the person's own words. */
  otherReason: "Other",
  otherReasonField: "Your reason",
  excludeReasonHint: "Optional. Kept in each transaction's history.",
  /** Saved as the reason when none is typed: the service keeps one with every exclusion. */
  excludedDefault: "Excluded",
  reasonQuick: [
    "Personal expense",
    "Not this business",
    "Duplicate of another transaction",
    "Handled elsewhere",
  ],
  excludeConfirm: (count: number) => `Exclude ${transactions(count)}`,
  restoreDialogTitle: (count: number) => `Return ${transactions(count)} to review`,
  restoreDialogBody:
    "Excluded transactions come back as waiting. One with a draft loses the draft and starts again.",
  restoreReasonHint: "Optional. For example: this was a business expense after all.",
  /** Saved as the reason when none is typed. */
  restoredDefault: "Returned to review",
  restoreConfirm: (count: number) => `Return ${transactions(count)}`,
  categorizeDialogTitle: (count: number) => `Categorize ${transactions(count)}`,
  categorizeDialogBody: "Each transaction is recorded against this category.",
  categorizeDialogBodyDraft:
    "Each transaction becomes a draft entry against this category. Nothing is posted yet.",
  categorizeConfirmMany: (count: number) => `Categorize ${transactions(count)}`,
  categorizeConfirmManyDraft: (count: number) =>
    `Create ${formatCount(count)} draft ${plural(count, "entry", "entries")}`,
  postDialogTitle: (count: number) => `Post ${transactions(count)}`,
  postDialogBody:
    "Each transaction is added to your books. You can undo it later while the month is open.",
  postConfirm: (count: number) => `Post ${transactions(count)}`,
  close: "Close",
  allMatchingNote: (count: number) =>
    `This changes all ${transactions(count)} that match your search and filters. It stops if the list changes.`,

  // Progress and results
  working: "Working…",
  progress: (verb: string, done: number, total: number) =>
    `${verb} ${formatCount(done)} of ${formatCount(total)}`,
  doing: {
    accept: "Accepting",
    categorize: "Categorizing",
    exclude: "Excluding",
    restore: "Returning",
    post: "Posting",
    match: "Matching",
  },
  stopped: "Stopped. What was done stays done.",
  // What an action says it did. Counts are exactly what the service confirmed.
  results: {
    posted: (count: number) => `Posted ${transactions(count)}.`,
    saved: (count: number) =>
      `Saved ${transactions(count)} as ${count === 1 ? "a draft" : "drafts"}.`,
    excluded: (count: number) => `Excluded ${transactions(count)}.`,
    returned: (count: number) => `Returned ${transactions(count)} to review.`,
    /** Linked to entries already in the books: nothing new was booked. */
    matched: (count: number) =>
      count === 1
        ? "Matched to the entry already in your books."
        : `Matched ${transactions(count)} to entries already in your books.`,
    categorized: (count: number) => `Recorded ${transactions(count)}.`,
    stopped: " Stopped; what was done stays done.",
    couldNot: (count: number) => ` ${formatCount(count)} could not be done.`,
    notPosted: (count: number) =>
      ` ${formatCount(count)} could not be posted and ${count === 1 ? "is still a draft" : "are still drafts"}.`,
    noSuggestion: (count: number) =>
      `${transactions(count)} ${count === 1 ? "has" : "have"} no suggestion, so ${count === 1 ? "it is" : "they are"} still waiting for you.`,
    untouched: (count: number) =>
      `${transactions(count)} ${count === 1 ? "was" : "were"} left as ${count === 1 ? "it is" : "they are"}: this action did not apply to ${count === 1 ? "it" : "them"}.`,
    setupTitle: "Set up your book first",
    setupBody: "Your books have no chart of accounts yet.",
    refreshFailedTitle: "The list could not be refreshed",
    refreshFailedBody: "What you see may be out of date. Nothing in your books has changed.",
    changedTitle: "The list changed",
    failedTitle: "That did not go through",
    failedBody: "Nothing was changed by the part that failed.",
    finishedTitle: "Your previous change finished",
    finishedBody: "Nothing was applied twice.",
    unconfirmedTitle: "Could not confirm your previous change",
    tryAgain: "Try again.",
    saveFailed: "That did not go through.",
    listChanged: "The list changed since you looked. Look at it again, then try again.",
    showThese: (count: number) => (count === 1 ? "Show it" : `Show these ${formatCount(count)}`),
    showAll: "Show all",
    showingThese: (count: number) =>
      `Showing the ${count === 1 ? "transaction" : `${formatCount(count)} transactions`} that could not be done.`,
  },
  /** Why transactions could not be done, one sentence for each reason: what is wrong and what to do.
   * The count is how many transactions it is about; dates and months are the transactions' own. */
  failures: {
    closedMonth: (count: number, month: string, name: string) =>
      `${are(count)} dated in ${month}, which is closed. Reopen ${name} or change ${their(count)} ${dates(count)}.`,
    closedMonths: (count: number, months: string) =>
      `${are(count)} dated in ${months}, which are closed. Reopen them or change their dates.`,
    closedSomewhere: (count: number) =>
      `${are(count)} dated in a month that is closed. Reopen the month or change ${their(count)} ${dates(count)}.`,
    pastEnd: (count: number, date?: string) =>
      date === undefined
        ? `${are(count)} dated past the last day your books can hold. Check ${their(count)} ${dates(count)}.`
        : `${are(count)} dated ${formatDate(date)}, past the last day your books can hold. Check the date.`,
    beforeStart: (count: number, date?: string) =>
      date === undefined
        ? `${are(count)} dated before your books begin. Check ${their(count)} ${dates(count)}.`
        : `${are(count)} dated ${formatDate(date)}, before your books begin. Check the date.`,
    outsideYears: (count: number) =>
      `${are(count)} dated outside the years your books cover. Check ${their(count)} ${dates(count)}.`,
    currency: (count: number, name?: string) =>
      `${are(count)} in ${name ?? "another currency"}. Rastrata does not convert currencies, so book ${them(count)} by hand or exclude ${them(count)}.`,
    unmapped: (count: number) =>
      `${formatCount(count)} ${plural(count, "comes", "come")} from an account that is not in your books yet. Choose where it goes first.`,
    zero: (count: number) => `${are(count)} for 0.00. Exclude ${them(count)}.`,
    duplicate: (count: number) =>
      `${formatCount(count)} ${plural(count, "matches", "match")} an entry already in your books. Accept the match so nothing is counted twice.`,
    linked: (count: number) =>
      `${formatCount(count)} ${plural(count, "matches", "match")} an entry that is already linked to another transaction. Choose a category instead.`,
    stale: (count: number) =>
      `${formatCount(count)} had a suggestion that no longer fits. Look at ${them(count)} again.`,
    noSuggestion: (count: number) =>
      `${formatCount(count)} ${plural(count, "has", "have")} nothing suggested. Choose a category, or write a rule.`,
    account: (count: number) =>
      `${formatCount(count)} ${plural(count, "goes", "go")} to an account that cannot take ${them(count)} on ${their(count)} ${dates(count)}. Choose another category.`,
    sameAccount: (count: number) =>
      `${formatCount(count)} ${plural(count, "was", "were")} put in ${their(count)} own account. To move money between your accounts, accept a transfer.`,
    splits: (count: number) =>
      `${formatCount(count)} ${plural(count, "has", "have")} splits that do not add up to the amount. Fix the splits and try again.`,
    draftGone: (count: number) =>
      `${formatCount(count)} lost ${their(count)} ${plural(count, "draft", "drafts")}. Return ${them(count)} to review and categorize ${them(count)} again.`,
    changedAlready: (count: number) =>
      `${formatCount(count)} had already changed, so ${plural(count, "it was", "they were")} left alone.`,
    alreadyPosted: (count: number) => `${are(count)} already in your books.`,
    busy: (count: number) =>
      `${formatCount(count)} could not be posted because your books were busy. Post ${them(count)} again.`,
    changedMeanwhile: (count: number) =>
      `${formatCount(count)} changed while this was running. Try again.`,
    uncertain: (count: number) =>
      `${formatCount(count)} may not have posted. Post ${them(count)} again. Nothing posts twice.`,
    refusedBefore: (count: number) =>
      `${formatCount(count)} could not be posted last time, and nothing has changed since. Open ${them(count)} to see why.`,
    providerEvent: (count: number) =>
      `${formatCount(count)} ${plural(count, "comes", "come")} from a connected service, not a bank. Accept ${their(count)} suggestion instead.`,
    pair: (count: number) =>
      `${are(count)} part of a transfer whose other side cannot be booked yet. Look at the other side first.`,
    gone: (count: number) => `${are(count)} no longer in the list.`,
    other: (count: number) => `${formatCount(count)} could not be done for another reason.`,
    moreReasons: (count: number) =>
      `And ${formatCount(count)} more ${plural(count, "reason", "reasons")}.`,
    /** What a transaction that could not be posted says on its own row and in its pane. */
    row: {
      closed: (name: string) => `${name} is closed. Reopen it or change the date.`,
      closedSomewhere: "Its month is closed. Reopen the month or change the date.",
      pastEnd: "Its date is past the last day your books can hold. Check the date.",
      beforeStart: "Its date is before your books begin. Check the date.",
      outsideYears: "Its date is outside the years your books cover. Check the date.",
      account: "Its account cannot take it on this date. Choose another category.",
      busy: "Your books were busy. Post it again.",
      draftGone: "Its draft is gone. Return it to review and categorize it again.",
      uncertain: "It may not have posted. Post it again. Nothing posts twice.",
      other: "It could not be posted. Try again.",
    },
    details: "Details",
  },
  actionFailed: "That did not go through. Nothing was changed by the part that failed.",
  uncertainTitle: "Could not confirm your last action",
  uncertainBody:
    "We could not confirm whether your last change saved. Check its status before making another change; nothing will be posted twice.",
  resume: "Check status",
  changedTitle: "The list changed",

  // Sources
  unmappedTitle: (count: number) =>
    `${count} connected ${plural(count, "account is", "accounts are")} not in your books yet`,
  unmappedBody: "Their transactions wait here until you choose where they go.",
  chooseSource: "Choose accounts",
  sourceDialogTitle: "Account in your books",
  /** The dialog that places a connected account in the books, named as its file names it. */
  sourceDialogTitleFor: (name: string) => `Where does ${name} go?`,
  sourceChartAccount: "Account in your books",
  /** The entry at the foot of the list that adds the account to the books, named as its file names it. */
  sourceNewAccount: (name: string) => `New account: ${name}`,
  sourceStartOn: "First day to read",
  sourceStartHint: "Earlier transactions are kept, not booked.",
  /** Said before the ending of a connected account's number, for a screen reader. */
  ending: "ending",
  sourceSave: "Save",
  sourceSaving: "Saving…",

  // Shortcuts
  shortcuts: "Keyboard shortcuts",
  shortcutList: [
    ["j, k or arrows", "Move between transactions"],
    ["Enter", "Open the transaction"],
    ["x or space", "Select the transaction"],
    ["a", "Accept"],
    ["c", "Choose a category"],
    ["e", "Exclude with a reason"],
    ["/", "Search"],
    ["?", "Show these shortcuts"],
    ["Escape", "Close the transaction, or clear the selection"],
  ] as readonly (readonly [string, string])[],
} as const;
