/** The words of the Home screen: the start of a new book, "Needs you", "Money in and out" and the accounts. One file, in the
 * plan's vocabulary (transactions, review, Close the books), so a wording change is one edit and the
 * glossary test reads it. Names, figures and dates are data and are never in this file: the callers
 * pass them through the formatter. */

const count = (value: number, one: string, many: string): string =>
  `${value} ${value === 1 ? one : many}`;

export const homeWords = {
  title: "Today",

  /** The page before its book is read: still opening, or it could not be. */
  book: {
    opening: "Opening your book…",
    unavailable: "Book unavailable",
    unreadable: "The book could not be read.",
    retry: "Try again",
    /** A person who may not set the books up (an accountant, a member) comes to a workspace whose books are not set up yet. */
    notSetUp: "Your books are not set up yet",
    notSetUpBody: "The owner sets them up. You will see them here once they do.",
  },

  /** A new book, with nothing in it yet: the one thing to do, and two quiet lines under it. */
  start: {
    /** Where a bank can be connected: connecting is the way in, and a statement file is the other. */
    connect: {
      title: "Connect a bank or card to start",
      text: "Its transactions come in for you to review.",
      action: "Connect account",
      alt: "Import statement",
    },
    /** Where none can: the statement file is the way in. */
    statement: {
      title: "Import a statement to start",
      text: "Its transactions come in for you to review.",
      action: "Import statement",
    },
    /** For a person moving from another system, until their history or their opening balances are in. */
    mover: {
      text: "Moving from another system",
      action: "Bring in your books",
    },
    agent: {
      text: "For the agent you already use",
      action: "Connect an agent",
    },
  },

  /** "Needs you": at most five rows, each one sentence and one verb. */
  needs: {
    heading: "Needs you",
    listLabel: "Things that need you",
    checking: "Checking…",
    /** Every check was read and none found anything: the person's own work is done. */
    noneTitle: "All clear",
    none: "Nothing needs you right now.",
    /** A new book has nothing to check yet, and is not a list of warnings. */
    noneYetTitle: "Ready when you are",
    noneYet: "Connect a bank or card, or import a statement to get started.",
    more: (hidden: number): string => `${count(hidden, "more thing", "more things")} after these.`,
    /** Opens the rows that did not fit, in place; and folds them back. */
    showMore: (hidden: number): string => `Show ${hidden} more`,
    showFewer: "Show fewer",
    moreLabel: "More things that need you",
    /** A check that could not be read says so; it never reads as "nothing". */
    unread: (names: readonly string[]): string => {
      const joined =
        names.length <= 1
          ? (names[0] ?? "")
          : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
      return `${joined.charAt(0).toUpperCase()}${joined.slice(1)} could not be checked.`;
    },
    unreadVerb: "Try again",
    /** What each check is called when it could not be read. */
    sources: {
      all: "what needs you",
      inbox: "transactions to review",
      backup: "backups",
      periods: "the books' calendar",
      checklist: "what stands in the way of closing a month",
      stripe: "Stripe",
      bankfeed: "the bank connection",
      tokens: "the agents",
      changes: "what changed",
    },

    review: {
      text: (toReview: number, readyToPost: number): string => {
        if (toReview === 0)
          return `${count(readyToPost, "transaction is", "transactions are")} ready to post.`;
        const first = `${count(toReview, "transaction", "transactions")} to review.`;
        return readyToPost > 0 ? `${first} ${readyToPost} ready to post.` : first;
      },
      reviewVerb: "Review",
      postVerb: "Post",
    },

    /** An account whose transactions are all decided, and whose month has ended: it can be checked
     * against the bank's statement. A month is named by its own name ("October"); any other period by
     * the day it ends. */
    reconcile: {
      one: (account: string, month: string | null, through: string): string =>
        month === null
          ? `${account} is ready to reconcile through ${through}.`
          : `${account} is ready to check against its ${month} statement.`,
      many: (accounts: number, month: string | null, through: string): string =>
        month === null
          ? `${accounts} accounts are ready to reconcile through ${through}.`
          : `${accounts} accounts are ready to check against their ${month} statements.`,
      verb: "Reconcile",
    },

    close: {
      /** The month is named as the app names it: "March 2026". Said only for what no other row says. */
      blocked: (things: number, month: string): string =>
        `${count(things, "thing stands", "things stand")} in the way of closing ${month}.`,
      blockedVerb: "See what's left",
      ready: (month: string): string => `${month} is ready to close.`,
      readyVerb: (month: string): string => `Close ${month}`,
    },

    /** Said only when something failed: backups run in the background and are otherwise not a thing to do. */
    backup: {
      failed: "Your books are not safely backed up.",
      failedVerb: "See why",
    },

    stripe: {
      syncFailed: "The last Stripe sync did not finish.",
      syncFailedVerb: "Check Stripe",
      mismatched: (payouts: number): string =>
        `${count(payouts, "Stripe payout does", "Stripe payouts do")} not add up.`,
      mismatchedVerb: "Look at payouts",
      overdue: (payouts: number): string =>
        `${count(payouts, "Stripe payout has", "Stripe payouts have")} no matching bank deposit.`,
      overdueVerb: "Look at payouts",
    },

    /** The bank feed a person runs themselves (SimpleFIN Bridge), said by what is wrong and what to do. */
    bankfeed: {
      attention: "Your bank connection needs attention.",
      verb: "Fix it",
      reconnect: "SimpleFIN Bridge needs you to connect again.",
      reconnectVerb: "Reconnect",
      /** A bank asks the owner to sign in again at SimpleFIN Bridge: the settings page says which. */
      signIn: "A bank needs you to sign in again at SimpleFIN Bridge.",
      signInVerb: "See which",
      gone: "SimpleFIN Bridge no longer lists one of your accounts.",
      goneVerb: "See which",
      noLinks: "Your connected accounts have no place in your books yet.",
      noLinksVerb: "Choose accounts",
      held: "Some bank transactions could not be read exactly.",
      heldVerb: "Look at them",
      stale: "Nothing has come in from your bank for a while.",
      failed: "Your last bank sync failed.",
      seeWhy: "See why",
    },

    /** Hosted bank connections: what exactly is waiting, and the one thing to do about it. */
    banks: {
      signIn: (banks: readonly string[]): string =>
        banks.length === 1
          ? `${banks[0]} needs you to sign in again.`
          : `${banks.length} banks need you to sign in again.`,
      signInVerb: "Sign in",
      notBooked: (accounts: readonly string[]): string =>
        accounts.length === 1
          ? `${accounts[0]} is not in your books yet.`
          : `${accounts.length} connected accounts are not in your books yet.`,
      notBookedVerb: (accounts: number): string =>
        accounts === 1 ? "Choose an account" : "Choose accounts",
      held: (lines: number): string =>
        `${count(lines, "bank transaction", "bank transactions")} could not be read exactly.`,
      heldVerb: "Look at them",
    },

    year: {
      toClose: (year: number): string => `${year} has ended and is not closed.`,
      verb: (year: number): string => `Close ${year}`,
    },

    tokens: {
      expiring: (tokens: number, days: number): string =>
        `${count(tokens, "agent stops", "agents stop")} working within ${days} days.`,
      verb: "See agents",
    },

    billing: {
      endingSoon: (date: string): string => `Your free trial ends on ${date}.`,
      lastDays: (days: number): string =>
        days === 1 ? "Your free trial ends tomorrow." : `${days} days left in your free trial.`,
      verb: "Subscribe",
    },

    /** Unreviewed changes made by agents or teammates since the last review. */
    changes: {
      /** One actor: "24 unreviewed changes by Agent on MacBook-Pro." */
      oneMaker: (changes: number, maker: string): string =>
        `${count(changes, "unreviewed change", "unreviewed changes")} by ${maker}.`,
      /** Multiple actors: "7 unreviewed changes: 5 by weekly-run, 2 by Accountant." */
      text: (changes: number, makers: readonly string[]): string =>
        `${count(changes, "unreviewed change", "unreviewed changes")}: ${makers.join(", ")}.`,
      by: (changes: number, maker: string): string => `${changes} by ${maker}`,
      more: (makers: number): string => `and ${count(makers, "other", "others")}`,
      verb: (_changes: number): string => "Review",
    },
  },

  /** The top summary strip across Home: four figures from the book, each linking to its detail. */
  summary: {
    label: "Book summary",
    cashOnHand: "Cash on hand",
    in: (cash: boolean): string => (cash ? "Money in" : "Income"),
    out: (cash: boolean): string => (cash ? "Money out" : "Expenses"),
    netProfit: "Net profit",
    /** The same figure when it is below zero: a loss is said as a loss, never as a negative profit. */
    netLoss: "Net loss",
    yearToDate: "This year",
    cashNote: (accounts: number): string =>
      accounts === 1 ? "1 cash account" : `${accounts} cash accounts`,
    cashNoteInTransit: (accounts: number, amount: string): string =>
      `${accounts === 1 ? "1 cash account" : `${accounts} cash accounts`}, plus ${amount} in transit`,
    cashNoteOther: (accounts: number, other: number): string =>
      `${accounts === 1 ? "1 cash account" : `${accounts} cash accounts`}, plus ${other} other`,
  },

  /** The bank, card and Stripe accounts: Home holds the heading, the tiles say the rest. */
  tiles: {
    heading: "Accounts",
  },

  /** "Money in and out": six months, drawn and as a table. */
  money: {
    heading: (cash: boolean): string => (cash ? "Money in and out" : "Income and expenses"),
    in: (cash: boolean): string => (cash ? "Money in" : "Income"),
    out: (cash: boolean): string => (cash ? "Money out" : "Expenses"),
    /** In less out, for the month a person points at. */
    net: "Net",
    /** The line under the chart: the net of the months it draws, so it never disagrees with the bars. */
    window: (months: number): string => `Last ${months} months`,
    netProfit: "Net profit",
    netLoss: "Net loss",
    /** Under a month whose figures could not be read, so it never reads as a month with no money. */
    notReadShort: "Not read",
    chartLabel: (cash: boolean, months: number): string =>
      `Bar chart of ${cash ? "money in and money out" : "income and expenses"} for each of the last ${months} months. Each month is a button with its figures, and the table after it has them all.`,
    /** A month's button, for assistive technology: "October 2026: Money in 1,628.46, Money out 2,718.00,
     * Net −1,089.54". The figures come formatted. */
    monthLabel: (
      cash: boolean,
      month: string,
      income: string,
      expenses: string,
      net: string,
    ): string =>
      `${month}: ${cash ? "Money in" : "Income"} ${income}, ${cash ? "Money out" : "Expenses"} ${expenses}, Net ${net}`,
    /** A month with no figures (before the books began, or not read) says why. */
    monthNote: (month: string, note: string): string => `${month}: ${note}`,
    tableCaption: (cash: boolean): string =>
      `${cash ? "Money in and out" : "Income and expenses"} by month`,
    month: "Month",
    nothing: "Nothing recorded in these months yet.",
    beforeBooks: "Before your books began",
    notRead: "Could not be read",
    loading: "Reading the last six months…",
    failedTitle: "Money in and out could not be read",
    failedBody: "Nothing in your books has changed.",
    retry: "Try again",
  },
} as const;
