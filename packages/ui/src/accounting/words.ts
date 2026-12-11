/** Every word the accounting lane's own components say, in one place and in the product's vocabulary
 * (transactions, Description, Chart of accounts, Close the books). Data (names, dates, amounts, what a
 * person typed) is never in this file. */

export const accountingWords = {
  /** The Transactions page: the list of every entry in the book. */
  transactions: {
    title: "Transactions",
    loading: "Reading your transactions…",
    failedTitle: "Transactions are unavailable",
    failedBody: "The book could not be read. No entries have been changed.",
    retry: "Try again",
    noBookTitle: "Set up your business first",
    noBookBody: "Your transactions show up here once you add your business.",
    draftsTitle: "Saved drafts",
    draftsLabel: "Saved drafts",
    untitledDraft: "Untitled draft",
    draftPosting: "Posting pending",
    draftRejected: "Rejected attempt",
    draftUnposted: "Unposted",
    editDraft: "Edit draft",
    reverseAction: "Reverse",
    reversed: (label: string) =>
      `Reversed ${label}. The original stays in your books, linked to its reversal.`,
    reversedPlain: "Reversal posted. The original stays in your books, linked to its reversal.",
  },

  /** One entry's page. */
  entry: {
    back: "Transactions",
    titleWhileLoading: "Entry",
    loading: "Reading the entry…",
    failedTitle: "This entry could not be opened",
    failedBody: "It may not exist, or the service could not be reached. Nothing was changed.",
    retry: "Try again",
    backToList: "Open Transactions",
    noBookTitle: "Set up your business first",
    noBookBody: "Add your business to see its transactions.",
    reverse: "Reverse",
    spread: "Spread over months",
    reversedBy: "Reversed by",
    reversal: "Reversal of",
    otherEntry: "its other entry",
    reversedToast: "Reversed. The original stays in your books, linked to its reversal.",
    linesLabel: "Entry lines",
    columnAccount: "Account",
    columnDebit: "Debit",
    columnCredit: "Credit",
    total: "Total",
    recorded: "Recorded",
    workpaperTitle: "Supporting note",
  },

  reverse: {
    title: (label: string) => `Reverse ${label}`,
    intro:
      "This posts a new transaction that cancels the original. The original stays in your books, linked to its reversal.",
    date: "Reversal date",
    dateHint: "The day the reversal counts in your books.",
    reason: "Reason",
    reasonHint: "Kept with the reversal, for you and your accountant.",
    reasonRequired: "Enter a reason.",
    dateRequired: "Enter a date.",
    submit: "Reverse transaction",
    working: "Reversing…",
    confirmWarnings: "Reverse anyway",
    cancel: "Cancel",
    checkTitle: "Check before you reverse",
    problemTitle: "This reversal cannot be posted",
    /** Said for a refusal the app has no words of its own for. */
    refused: "This reversal could not be posted. Try again.",
    waitingTitle: "Reversal needs confirmation",
    retained:
      "We could not confirm whether your last reversal saved. Check its status before making another change.",
    resume: "Check status",
    close: "Close",
    action: "Reverse",
  },

  /** What a date field says when the books refused its date, by the service's code. The month is named
   * from the date that was typed, never from the books' own name for the period. */
  dateFault: {
    closed: (month: string) => `${month} is closed. Pick a date in an open month.`,
    beforeBooks: "Your books start after this date. Pick a later date.",
    outside: "Your books cannot hold this date. Check the date.",
  },
};

export type AccountingWords = typeof accountingWords;
