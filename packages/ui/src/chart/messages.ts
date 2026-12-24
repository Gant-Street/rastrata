import { formatDate } from "../format";
/** Every user-facing string the chart components own. Like the core catalogue in ../messages.ts,
 * components read their copy from here and accept partial overrides, so an application can
 * reword or translate without forking. Data (account names, codes, form lines) is never in this
 * file. Copy is plain and specific; it never promises more than the book does. */

export const chartMessages = {
  wizard: {
    title: "Set up your books",
    stepsLabel: "Setup steps",
    stepOf: (step: number, total: number, title: string) => `Step ${step} of ${total}: ${title}`,
    back: "Back",
    continue: "Continue",
    create: "Set up my books",
    creating: "Setting up your books…",
    cannotChange: "You can't change the currency or accounting method later.",
    steps: {
      business: "Your business",
      kind: "Type of business",
      books: "Accounting method",
      review: "Review and create",
    },
  },
  business: {
    name: "Business name",
    nameHint: "Shown on your reports. Use your legal name or the name you trade under.",
    nameRequired: "Enter your business name.",
    nameShort: "Enter at least two characters.",
    nameTooLong: "Use 120 characters or fewer.",
    currency: "Currency",
    currencyHint: "You can't change this later.",
    currencyChoices: {
      USD: "US dollar (USD)",
      EUR: "Euro (EUR)",
      GBP: "British pound (GBP)",
    } as Record<string, string>,
  },
  kind: {
    loading: "Loading the types of business…",
    legend: "What kind of business is this?",
    help: "This chooses your starting chart of accounts.",
    /** Read by a screen reader only: the checkbox under it says the whole question. */
    addOnLegend: "Payments",
    stripe: "I take payments through Stripe",
    required: "Choose the type of business.",
  },
  books: {
    basisLegend: "How do you keep your books?",
    cash: "Cash",
    cashHelp: "Income counts when money arrives and expenses when money leaves.",
    accrual: "Accrual",
    accrualHelp:
      "Income counts when you earn it and expenses when you owe them. You record invoices and bills yourself, as journal entries.",
    basisWarningTitle: "You can't change this later",
    basisWarning: "Not sure which your tax return uses? Ask whoever prepares your taxes.",
    basisRequired: "Choose cash or accrual.",
  },
  review: {
    heading: "Review your chart",
    summaryHeading: "Your choices",
    business: "Business",
    currency: "Currency",
    booksStart: "Books start",
    basis: "Accounting method",
    kind: "Type of business",
    addOns: "Also added",
    stripe: "Stripe payments",
    yes: "Yes",
    no: "No",
    none: "None",
    chartHeading: (count: number) => `Chart of accounts (${count} accounts)`,
    loading: "Building your chart…",
    loadFailedTitle: "The chart could not be built",
    loadFailedBody: "Nothing has been created. Check your connection and try again.",
    retry: "Try again",
    fixFirst: "Fix these before you set up your books.",
    createFailedTitle: "Your books were not set up",
    /** The whole of what the opened chart says: which form the lines are on, and that nothing here is
     * final. The form's year and whether the IRS has finished it are for the Taxes page, where a person
     * can act on them. */
    taxNotice: (form: string) => `Tax lines are from ${form}.`,
    chartChange: "You can change any account later.",
  },
  editor: {
    caption: "Chart of accounts",
    scrollLabel: "Chart of accounts, scroll horizontally on narrow screens",
    columnCode: "Code",
    columnName: "Name",
    columnClass: "Cash flow",
    columnTaxLine: "Tax line",
    columnActions: "Actions",
    code: (name: string) => `Code for ${name}`,
    name: (code: string) => `Name of account ${code}`,
    cashFlow: (name: string) => `Cash flow for ${name}`,
    taxLine: (name: string) => `Tax line for ${name}`,
    noTaxLine: "No tax line",
    notSet: "Not set",
    taxLineHelp:
      "A line of the IRS form for the tax year shown, offered where the line takes this kind of account.",
    remove: (name: string) => `Remove ${name}`,
    add: (group: string) => `Add an account to ${group}`,
    newAccount: "New account",
    groups: {
      asset: "Assets",
      liability: "Liabilities",
      equity: "Equity",
      income: "Income",
      expense: "Expenses",
    } as Record<string, string>,
    classes: {
      cash: "Cash",
      operating: "Operating",
      investing: "Investing",
      financing: "Financing",
      noncash: "Non-cash",
    } as Record<string, string>,
    classHelp:
      "Cash accounts are where money sits. The others say which part of the cash-flow statement an account's changes belong to.",
    empty: "There are no accounts. Add one to each group you need.",
    shortRequired: "Required",
    shortDuplicate: "Already used",
    shortInvalid: "Not a valid code",
    shortTooLong: "Too long",
    noAccounts: "No accounts in this group.",
    codeInvalid: (code: string) =>
      `Code "${code}" must be 2 to 20 letters, digits, hyphens or underscores, starting with a letter or digit.`,
    codeMissing: "Enter a code for every account.",
    codeDuplicate: (code: string) =>
      `Code ${code} is used twice. Every account needs its own code.`,
    nameMissing: (code: string) => `Enter a name for account ${code}.`,
    nameTooLong: (code: string) => `The name of account ${code} is longer than 120 characters.`,
    needAsset: "Keep at least one asset account.",
    tooMany: "A chart can have at most 200 accounts.",
  },
  accounts: {
    caption: "Chart of accounts",
    columnAccount: "Name",
    columnBalance: "Balance",
    closed: (date: string) => `Closed ${formatDate(date)}`,
    types: {
      bank: "Bank",
      card: "Card",
      asset: "Asset",
      liability: "Liability",
      equity: "Equity",
      income: "Income",
      expense: "Expense",
      gain: "Gain",
      unrealizedGain: "Unrealized gain",
    } as Record<string, string>,
    classes: {
      cash: "Cash",
      operating: "Operating",
      investing: "Investing",
      financing: "Financing",
      noncash: "Non-cash",
    } as Record<string, string>,
    /** The chart's five kinds, as the folded chart names them. */
    groups: {
      asset: "Assets",
      liability: "Liabilities",
      equity: "Equity",
      income: "Income",
      expense: "Expenses",
    } as Record<string, string>,
    /** How many accounts a kind has, said after its name to a screen reader ("Expenses, 24 accounts"). */
    groupCount: (count: number) => `, ${count} ${count === 1 ? "account" : "accounts"}`,
    tabsLabel: "Account types",
    tabAll: "All",
    tabClosed: "Closed",
    search: "Search accounts",
    searchHint: "Code, name, type or tax line. Press / to search from anywhere.",
    emptyTitle: "No accounts match",
    emptyBody: "Try another search.",
  },
  tagEditor: {
    types: {
      asset: "Asset",
      liability: "Liability",
      equity: "Equity",
      income: "Income",
      expense: "Expense",
      gain: "Gain",
      unrealizedGain: "Unrealized gain",
    } as Record<string, string>,
    classes: {
      cash: "Cash",
      operating: "Operating",
      investing: "Investing",
      financing: "Financing",
      noncash: "Non-cash",
    } as Record<string, string>,
    tagNames: {
      cashFlowClass: "Cash flow",
      taxLine: "Tax line",
    } as Record<string, string>,
    advancedSummary: "Effective date and history",
    effectiveOn: "Effective from",
    dateInvalid: "Enter a real date from 2000 to 2100.",
    dateBeforeOpened: (date: string) =>
      `This account opened on ${formatDate(date)}. Choose that date or later.`,
    fromOpening: "Account start",
    fromToday: "Today",
    closedSingleTitle: (label: string, range: string) =>
      `Includes closed period ${label} (${range})`,
    closedManyTitle: (
      count: number,
      from: string,
      to: string,
      unit: "month" | "quarter" = "month",
    ) => `Includes ${count} closed ${unit}s (${from} to ${to})`,
    closedBody: (count: number, unit: "month" | "quarter" = "month") =>
      count === 1
        ? `That ${unit} is closed. Its reports will change.`
        : `This changes ${count} ${unit}s you already closed. Their reports will change.`,
    changeEffectiveDate: "Change effective date",
    cashFlow: "Cash flow",
    notSet: "Not set",
    taxLine: "Tax line",
    noForms: "There are no tax lines for this business yet.",
    noTaxLine: "No tax line",
    unknownLine: (line: string) =>
      `The current tag, ${line}, is not a line on the form shown. It is kept unless you choose another.`,
    save: "Save",
    saving: "Saving…",
    cancel: "Cancel",
    savedTitle: "Saved",
    saved: (date: string) => `Applies from ${formatDate(date)}.`,
    unchangedTitle: "Nothing changed",
    unchanged: (date: string) => `The account already has this tag from ${formatDate(date)}.`,
    errorTitle: "Could not save tags",
    uncertainTitle: "Save did not confirm",
    uncertain:
      "We could not confirm whether your last change saved. Check its status before making another change.",
    resume: "Check status",
    historyTitle: "History",
    historyLoading: "Loading history…",
    historyError: "Could not load tag history",
    historyRetry: "Try again",
    historyEmpty: "No tag changes recorded yet.",
    eventSetup: "Set when your books were set up",
    eventRecorded: (date: string) => `Recorded ${formatDate(date)}`,
    eventSet: (name: string, value: string) => `${name} set to ${value}`,
    eventCleared: (name: string) => `${name} cleared`,
    /** Between what a change did and the day it applies from: "Tax line set to Line 8: Advertising from Jan 15, 2026". */
    eventFrom: "from",
  },
};

export type ChartMessages = typeof chartMessages;
export type ChartMessageOverrides = {
  [K in keyof ChartMessages]?: Partial<ChartMessages[K]>;
};

/** Overrides win key by key, so a translation can be partial and fall back to English. */
export function mergeChartMessages(overrides?: ChartMessageOverrides): ChartMessages {
  if (!overrides) return chartMessages;
  const result: Record<string, unknown> = { ...chartMessages };
  for (const [group, patch] of Object.entries(overrides))
    result[group] = { ...(chartMessages as Record<string, object>)[group], ...patch };
  return result as ChartMessages;
}
