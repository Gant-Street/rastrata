/** The words the bank tiles own. A tile says what the books hold, what the bank says when that is
 * something else, and how many transactions wait; it never says a thing it does not know. Names and
 * balances are data and are never in this file. */

export const tileWords = {
  sectionLabel: "Bank and card accounts",

  notConnected: "Not connected",

  // The one line under the balance: who said the other figure (the figure follows), and what waits.
  bankSays: "Bank says",
  cardSays: "Card says",
  stripeSays: "Stripe says",
  waitingForPayout: "Waiting for payout",
  balanceOwed: "Balance owed",
  toReview: (count: string) => `${count} to review`,
  /** On the Accounts page the other figure says when it was said: "Bank says 5,411.40 as of Oct 29, 2026". */
  asOf: "as of",
  /** A figure from the past is named for what it is, with its day, and never as what the bank says now:
   * "Statement balance 2,483.73 on Sep 8, 2026", "Reconciled to 3,591.85 on Nov 28, 2026". */
  statementBalance: "Statement balance",
  reconciledTo: "Reconciled to",
  on: "on",

  // The one thing to do on a bank or card account's row of the Accounts page.
  reconcile: "Reconcile",
  reconcileLabel: (name: string) => `Reconcile ${name}`,

  // Stripe's ways in, where it is not connected or not set up yet: the tile's one link.
  connectStripe: "Connect Stripe",
  finishStripeSetup: "Finish setting up Stripe",

  connectionAttention: "The connection needs attention",
  /** What a connection that needs attention says on its tile, where the cause is known. */
  connectionStopped: "Reconnect your bank to keep this account up to date.",
  readFailed: (bank: string) => `The last sync from ${bank} did not finish.`,
  stripeKeyProblem: "Reconnect Stripe to keep this account up to date.",
  stripeReadFailed: "The last sync from Stripe did not finish.",

  // Account type labels for grouping, and per-account Show/hide popover on Home.
  groups: {
    bank: "Cash and banks",
    card: "Credit cards",
    stripe: "Payments",
  } as const,
  showHide: "Show/hide",
  showHideLabel: "Show or hide accounts",
  showHideTitle: "Show accounts",
  hiddenCount: (count: string) => `${count} hidden`,
  showHideActiveLabel: (count: string) => `Show or hide accounts, ${count} hidden`,
  showAll: "Show all",

  // Whole-band states.
  loading: "Checking your accounts…",
  stale: "These figures may be out of date: the last read did not finish.",
  failedTitle: "Your accounts could not be read",
  failedBody: "Nothing in your books has changed.",
  retry: "Try again",
} as const;
