/** The words of the Settings screens the shell owns: Business, Accounting, Connections, Bring in your books
 * and Move from Xero. (Backups and export, Agents, Start date and opening balances and the two connection
 * pages are their own lanes'.) */
export const settingsWords = {
  business: {
    title: "Business",
    name: "Business name",
    yearStart: {
      /** The button at the end of the fiscal year's row; its full name is `change`. */
      changeShort: "Change",
      change: "Change fiscal year",
      /** Said in the dialog, where the person acts: the one permanent thing about this change. */
      untilFirstEntry: "You can change it until you post your first entry.",
      choose: "Fiscal year starts in",
      review: "Review",
      reviewTitle: (month: string) => `Fiscal years will start in ${month}`,
      reviewBody: (from: string, to: string, years: number) =>
        `The calendar will run from ${from} to ${to}, ${years} fiscal ${years === 1 ? "year" : "years"}. Nothing you have recorded changes.`,
      commit: "Change fiscal year",
      cancel: "Cancel",
      done: (month: string) => `Your fiscal year now starts in ${month}.`,
      failed: "The fiscal year was not changed.",
      uncertainTitle: "Could not confirm your last change",
      uncertainBody:
        "We could not confirm whether your change saved. Check its status before making another change.",
      resume: "Check status",
      resuming: "Checking…",
    },
    readOnly: "Only an owner or an administrator changes these",
    readOnlyBody: "To change the name or the legal details, ask an owner or an administrator.",
    readOnlyUnpaidTitle: "Your books are view-only",
    readOnlyUnpaid: "You can still view your business details and export your books.",
    loading: "Reading the book…",
    none: "No book yet",
    noneBody: "Set up your books first.",
    failed: "The book could not be read",
    retry: "Try again",
  },
  accounting: {
    title: "Accounting",
    facts: "Books",
    factsHint: "Set when the books were created.",
    fiscalYear: "Fiscal year starts",
    method: "Accounting method",
    currency: "Currency",
    booksBegan: "Books began",
    periods: "Periods",
    cash: "Cash basis",
    accrual: "Accrual basis",
    quarterly: "Quarterly",
    closing: "Closing",
    closedThrough: (date: string) => `Books are closed through ${date}.`,
    notClosed: "No month is closed yet.",
    close: "Close the books",
  },
  bringIn: {
    title: "Bring in your books",
    groups: {
      move: "Move your books here",
      parallel: "Running Xero in parallel",
    },
    history: {
      label: "Bring in history",
      note: "Bring in past years, check each year end against a trial balance, then close them.",
    },
    opening: {
      label: "Start from a date",
      note: "Pick a start date and enter what each account held on it.",
    },
    xeroImport: {
      label: "Import from Xero",
      note: "Your chart of accounts, trial balance and account transactions.",
    },
    xeroCompare: {
      label: "Compare with Xero",
      note: "Rastrata's reports against Xero's, account by account.",
    },
    xeroCheck: {
      label: "Things to check",
      note: "Everything that does not match yet.",
    },
  },
  connections: {
    title: "Connections",
    description: "Where transactions can come from besides files you import.",
    help: "A connection imports transactions by itself, so you do not download and import a file each time. Nothing is posted by a connection: everything it brings waits for you to review it.",
    bank: "Banks and cards",
    stripe: "Stripe",
    notConnected: "Not connected",
    connected: "Connected",
    checking: "Checking…",
    failed: "Could not be read",
    needsAttention: "Needs attention",
    set: "Set up",
    open: "Open",
    bankBody: "Reads your bank's transactions through SimpleFIN Bridge, on this computer.",
    stripeBody: "Reads every charge, fee, refund and payout from Stripe, on this computer.",
    accountsLinked: (count: number) =>
      count === 1 ? "1 account linked" : `${count} accounts linked`,
    lastRead: (when: string) => `Last read ${when}`,
    neverRead: "Not read yet",
    keyMode: (mode: string) =>
      mode ? `${mode[0]?.toUpperCase() ?? ""}${mode.slice(1)} key` : "Key",
  },
  /** The two role changes Members asks about first (member-role.tsx); every other change is made as it is picked. */
  members: {
    roleOf: (email: string) => `Role of ${email}`,
    cancel: "Cancel",
    makeOwnerTitle: (email: string) => `Make ${email} an owner?`,
    makeOwnerBody:
      "They will be able to do everything you can, including changing anyone's access to these books, yours too.",
    makeOwnerConfirm: "Make owner",
    lowerYoursTitle: (role: "owner" | "admin" | "accountant" | "member") =>
      `Make yourself ${{ owner: "an owner", admin: "an administrator", accountant: "an accountant", member: "a member" }[role]}?`,
    lowerYoursBody: (role: "owner" | "admin" | "accountant" | "member") =>
      `${
        {
          owner: "",
          admin: "You will no longer be able to change who the owners and administrators are.",
          accountant: "You will no longer be able to change who has access to these books.",
          member:
            "You will be able to read and draft, but no longer post, close or change who has access to these books.",
        }[role]
      } Only an owner can change your role back.`.trim(),
    lowerYoursConfirm: "Change my role",
  },
} as const;
