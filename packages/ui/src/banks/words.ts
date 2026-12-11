/** The words of Bank accounts. Short, and only what is permanent. A sentence never names a screen or a control (see stripe/words.ts): it says the thing in plain words. */
export const bankWords = {
  title: "Banks and cards",
  lead: "New transactions are imported automatically as they post.",
  connect: "Connect account",
  importStatement: "Import statement",
  empty: "Import your bank and card transactions automatically.",
  emptyMember: "An owner can connect a bank or card.",
  columns: {
    account: "Account",
    books: "In your books",
    review: "To review",
    balance: (currency: string) => `Balance, ${currency}`,
  },
  ending: "ending",
  /** After a count, where the column's heading is not shown (a phone). */
  countWords: "to review",
  waitingForAnswer: "Waiting for your answer",
  toReview: (count: number, name: string) =>
    count === 1
      ? `1 transaction to review in ${name}`
      : `${count} transactions to review in ${name}`,
  choiceLabel: (account: string) => `Account in your books for ${account}`,
  choicePlaceholder: "Choose an account",
  save: "Save",
  actionsFor: (name: string) => `Actions for ${name}`,
  actions: {
    change: "Change account in books",
    disconnect: "Disconnect",
  },
  updated: (when: string) => `Updated ${when}`,
  lastUpdated: (when: string) => `Last updated ${when}`,
  syncNow: "Sync now",
  syncing: "Syncing…",
  waiting: "Waiting for transactions",
  disconnected: "Disconnected",
  signInAgain: "Needs you to sign in again",
  signIn: (bank: string) => `Sign in to ${bank}`,
  newAccount: (name: string) => `New account: ${name}`,
  skip: "Skip",
  /** The review after a bank is connected. */
  review: {
    titleOne: "Where does this account go?",
    title: "Where do these accounts go?",
    later: "Later",
    save: "Save",
  },
  change: {
    title: (name: string) => `Change where ${name} goes`,
    account: "Account in your books",
    from: "Bring in transactions from",
    save: "Save",
    cancel: "Cancel",
  },
};
