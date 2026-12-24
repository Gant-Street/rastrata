/** Every word the Close the books page says, in the product's vocabulary. Data (dates, month names,
 * account names, amounts) is never in this file.
 *
 * A book's periods are months or quarters. The sentences that name the kind of period take it (`unit`, a
 * month unless it is told otherwise), so a quarterly book never reads "month". */

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** What a book's periods are called: "month" or "quarter". */
export type PeriodUnit = "month" | "quarter";
export const unitOf = (model: "monthly" | "quarterly" | undefined): PeriodUnit =>
  model === "quarterly" ? "quarter" : "month";

export const closeWords = {
  title: "Close the books",
  closedThrough: (date: string) => `Books are closed through ${date}.`,
  /** Every completed period is closed: the page's quiet moment of work done. */
  doneTitle: (date: string) => `Books are closed through ${date}`,
  doneBody: (unit: PeriodUnit = "month") => `Every finished ${unit} is closed and up to date.`,

  /** The three views of the sheet. */
  tabs: {
    label: "Close the books",
    now: "Close now",
    /** Its count is set after it as a small figure, as every tab's is: "Closed months 9". */
    closed: (unit: PeriodUnit = "month") => `Closed ${unit}s`,
    year: "Fiscal years",
  },
  /** Said while nothing is closed, with what closing is: the one time a person needs telling. */
  nothingClosed: "Nothing is closed yet.",
  nothingToClose: "Nothing to close yet.",
  explanation: (unit: PeriodUnit = "month") =>
    `Closing a ${unit} stops new entries dated in it. You can reopen it.`,
  checking: "Checking…",
  checkFailed: (unit: PeriodUnit = "month") =>
    `This ${unit} could not be checked, so nothing here is current. Your books have not been changed.`,
  retry: "Try again",
  loading: (unit: PeriodUnit = "month") => `Loading the ${unit}s…`,
  noBookTitle: "No book connected",
  noBookBody: "Set up a book first.",
  failedTitle: "Closing the books is unavailable",
  failedBody: (unit: PeriodUnit = "month") =>
    `The ${unit}s could not be read, so nothing here is current. Your books have not been changed. Try again.`,

  /** The card's heading: the months that can be closed now, named by the last of them. How far the books are
   * closed is said in grey under it. */
  heading: (label: string) => `Close ${label}`,
  closeThrough: (label: string) => `Close through ${label}`,
  /** When the latest month cannot close yet and the card is about an earlier one: why that one. */
  inOrder: (period: string, unit: PeriodUnit = "month") =>
    `${unit === "quarter" ? "Quarters" : "Months"} close in order. Finish ${period} first.`,
  /** Over what is left, right above the button it keeps waiting. */
  before: (label: string) => `Before ${label} can close`,
  /** Beside the button while a change the page made is not confirmed yet. */
  lastChange: "Check whether your last change saved, then close.",
  /** The scheduled entries that are due, said as one line of the card with its own quiet button: posting them
   * is housekeeping beside the close, never the main thing on the page. The amount sits between the two parts. */
  dueLead: (count: number) =>
    count === 1 ? "1 scheduled entry is due," : `${count} scheduled entries are due,`,
  dueTail: (count: number) => (count === 1 ? "." : " in all."),
  postDue: "Post them",
  postingDue: "Posting…",
  openSchedules: "Open schedules",
  /** For a person who may not close: said in place of the button. */
  ownerCloses: "An owner or an administrator of the business closes the books.",
  /** What does not stand in the way and is worth a look before closing: notes on the month and what the books
   * say deserves a look, under one heading that says once that none of it stops the close. */
  worth: "Worth a look",
  worthLead: (unit: PeriodUnit = "month") => `None of this stops you closing the ${unit}.`,

  /** Period-over-period variances and missing recurring payees folded into the close card. */
  variance: {
    since: (count: number, priorLabel: string) =>
      `${count} unusual ${plural(count, "change", "changes")} since ${priorLabel}`,
    unusualOnly: (count: number) =>
      `${count} unusual ${plural(count, "balance", "balances")} to check`,
    newSince: (priorLabel: string) => `New since ${priorLabel}`,
    droppedFrom: (prior: string, priorLabel: string) => `Was ${prior} in ${priorLabel}`,
    flippedFrom: (prior: string, priorLabel: string) => `Was ${prior} in ${priorLabel}`,
    upFrom: (change: string, prior: string, percent?: string) =>
      percent ? `Up ${change} (${percent}) from ${prior}` : `Up ${change} from ${prior}`,
    downFrom: (change: string, prior: string, percent?: string) =>
      percent ? `Down ${change} (${percent}) from ${prior}` : `Down ${change} from ${prior}`,
    missingPayeeSpent: (average: string) => `Averaged ${average} over the prior 2 months`,
    missingPayeeReceived: (average: string) =>
      `Averaged ${average} received over the prior 2 months`,
    clearingBalance: "Open balance at period end",
    unusualSide: "Balance on the unusual side",
    seeTransactions: "See transactions",
    seeTransactionsIn: (account: string) => `See transactions in ${account}`,
    seePayees: "See payees",
    seePayeesFor: (payee: string) => `See ${payee} by payee`,
    compareReport: "Compare profit and loss",
    /** Opens the variances in a sheet at the side. */
    review: "Review variances",
    close: "Close",
  },

  /** What is left before the books can be closed through a month: one sentence a line, in the words Home
   * uses, each with the one place that deals with it. */
  left: {
    review: (count: number) =>
      `${count} ${plural(count, "transaction", "transactions")} to review.`,
    reviewAction: "Review",
    reviewName: "Review transactions",
    reconcile: (account: string, date: string) => `${account} is not reconciled through ${date}.`,
    reconcileAction: "Reconcile",
    reconcileName: (account: string) => `Reconcile ${account}`,
    /** An account whose transactions come only from files, with none since the month ended. */
    notImported: (account: string, date: string) =>
      `${account} is not connected, and its last imported transaction is dated ${date}.`,
    importAction: "Import statement",
    importName: (account: string) => `Import a statement for ${account}`,
    /** Nothing in it at its last statement and nothing since: most often closed at the bank. */
    empty: (account: string, since: string) =>
      `${account} has been empty since ${since}. Did you close it at the bank?`,
    emptyAction: "Open account",
    emptyName: (account: string) => `Open ${account}`,
    opening: "Your opening balances are not posted.",
    openingAction: "Post opening balances",
    stripeNotCompared: "Stripe's balance has not been compared with your books.",
    stripeDiffers: "Stripe holds money that is not in your books.",
    stripeAction: "Open Stripe",
    payouts: (count: number) =>
      `${count} ${plural(count, "Stripe payout does", "Stripe payouts do")} not add up.`,
    payoutsAction: "Look at payouts",
    /** A month that has not ended yet: what a year waits for when its last month is still under way. */
    notEnded: (label: string, date: string) => `${label} has not ended yet. It ends on ${date}.`,
  },

  /** Closing and reopening (the reason is kept with each month, for you and your accountant). */
  closing: {
    working: (label: string) => `Closing through ${label}…`,
    reasonPrefill: (label: string) => `${label} reviewed`,
    done: (label: string) => `${label} is closed.`,
    /** A run closed together: "January to September 2026 are closed." */
    doneRun: (range: string) => `${range} are closed.`,
    /** A run that stopped: which month would not close, and that the ones before it stayed closed. */
    stoppedAt: (label: string, closed: string | null) =>
      closed ? `${label} was not closed. ${closed} stayed closed.` : `${label} was not closed.`,
    reopened: (label: string) => `${label} is open again.`,
  },

  /** Periods that are closed. */
  closedMonths: {
    title: (count: number, unit: PeriodUnit = "month") => `Closed ${unit}s (${count})`,
    /** At the head of the list, when a close needs making again: what happened and the one way to fix it, once. */
    stale: (count: number, unit: PeriodUnit = "month") =>
      `${count} ${plural(count, unit, `${unit}s`)} changed after ${plural(count, "it was", "they were")} closed. Close the year again to fix ${plural(count, "it", "them")}.`,
    reopen: "Reopen",
    reopenNamed: (label: string) => `Reopen ${label}`,
    /** The ⋯ menu of a closed month, named for it. */
    actions: (label: string) => `Actions for ${label}`,
    /** The grey line under a month: when it was closed ("Closed Nov 18, 2028"), or that its close no longer matches. */
    closedWord: "Closed",
    superseded: "Changed after it closed",
    /** The month's name opens the report its close recorded: its name for assistive technology. */
    report: (label: string) => `${label} closing report`,
  },

  /** The fiscal year. */
  year: {
    title: "Close the year",
    ends: (year: number, date: string) => `Fiscal year ${year} ends ${date}`,
    ended: (year: number) => `Fiscal year ${year} has ended`,
    closed: (year: number) => `Fiscal year ${year} is closed`,
  },

  /** The calendar and what changed. */
  calendar: {
    title: "Calendar and history",
    /** Opens the list of changes with only the closes and reopenings, each with who made it. */
    who: "See who made each change",
  },
};
