import {
  BANKFEED_NEW_ACCOUNT,
  type BankfeedAccountView,
  type BankfeedAttentionView,
  type BankfeedChartOption,
  type BankfeedRunView,
  type BankfeedSettingsView,
} from "../../src";

/** Fictional: a business with a checking account, a savings account and an account in euros. Nothing
 * here is a real bank, account or business. */

export const chart: readonly BankfeedChartOption[] = [
  { value: "acc-1000", label: "1000 Business Checking" },
  { value: "acc-1100", label: "1100 Business Savings" },
  { value: "acc-2000", label: "2000 Company Card" },
  { value: "acc-2010", label: "2010 Travel Card" },
];

export const linkedChecking: BankfeedAccountView = {
  id: "ACT-checking-0001",
  name: "Business Checking",
  bank: "Example Bank",
  currency: "USD",
  foreignCurrency: false,
  balance: "6878.18",
  balanceOn: "2026-10-04",
  state: "linked",
  unsupported: null,
  link: {
    ledgerAccountId: "acc-1000",
    ledgerAccount: "1000 Business Checking",
    startOn: "2026-09-01",
    through: "2026-10-04",
    lastSyncAt: "2026-10-04T13:01:00.000Z",
    lastError: null,
    feedBalance: {
      asOf: "2026-10-04",
      reported: "6878.18",
      ledger: "0.00",
      waiting: "5878.18",
      excluded: "0.00",
      difference: "1000.00",
    },
  },
  bookBalance: "0.00",
  review: { count: 11, href: "#review" },
};

const checkingLink = linkedChecking.link as NonNullable<BankfeedAccountView["link"]>;

export const linkedTied: BankfeedAccountView = {
  ...linkedChecking,
  bookBalance: "6878.18",
  review: { count: 0, href: "#review" },
  link: {
    ...checkingLink,
    feedBalance: {
      asOf: "2026-10-04",
      reported: "6878.18",
      ledger: "6878.18",
      waiting: "0.00",
      excluded: "0.00",
      difference: "0.00",
    },
  },
};

export const unlinkedSavings: BankfeedAccountView = {
  id: "ACT-savings-0002",
  name: "Business Savings",
  bank: "Example Bank",
  currency: "USD",
  foreignCurrency: false,
  balance: "10001.20",
  balanceOn: "2026-10-04",
  state: "unlinked",
  unsupported: null,
  link: null,
  // Its name is an account's name in the books: that account is chosen, from the day the books begin.
  suggested: "acc-1100",
  startsOn: "2026-01-01",
};

export const unlinkedEuro: BankfeedAccountView = {
  id: "ACT-euro-0003",
  name: "Euro Account",
  bank: "Example Euro Bank",
  currency: "EUR",
  foreignCurrency: true,
  balance: "250.00",
  balanceOn: "2026-10-04",
  state: "unlinked",
  unsupported: null,
  link: null,
  // Nothing in the books could be it: a new account, named as the bank names it.
  suggested: BANKFEED_NEW_ACCOUNT,
  startsOn: "2026-10-05",
};

export const unsupportedCustom: BankfeedAccountView = {
  id: "ACT-points-0004",
  name: "Rewards Points",
  bank: "Example Bank",
  currency: "https://example.invalid/points",
  foreignCurrency: false,
  balance: "1200.00",
  balanceOn: "2026-10-04",
  state: "unsupported",
  unsupported:
    "This account is in a custom currency (an address, not a national currency), which Rastrata cannot book.",
  link: null,
};

export const goneAccount: BankfeedAccountView = {
  ...linkedChecking,
  id: "ACT-old-0005",
  name: "Old Checking",
  state: "gone",
  balance: null,
  balanceOn: null,
  bookBalance: "0.00",
  review: { count: 0, href: "#review" },
  link: {
    ...checkingLink,
    ledgerAccountId: "acc-1010",
    ledgerAccount: "1010 Old Checking",
    through: "2026-07-31",
    lastSyncAt: "2026-08-01T13:01:00.000Z",
    feedBalance: null,
  },
};

/** Just connected: the checking account the books already hold, whose statement files end on Sep 15. */
export const waitingChecking: BankfeedAccountView = {
  ...linkedChecking,
  state: "unlinked",
  link: null,
  bookBalance: null,
  review: null,
  suggested: "acc-1000",
  startsOn: "2026-09-16",
};

/** A card the evidence says nothing about, while the books hold two cards it could be. */
export const waitingCard: BankfeedAccountView = {
  id: "ACT-card-0006",
  name: "Visa Signature",
  bank: "Example Bank",
  currency: "USD",
  foreignCurrency: false,
  balance: "-412.90",
  balanceOn: "2026-10-04",
  state: "unlinked",
  unsupported: null,
  link: null,
  suggested: "",
  startsOn: null,
};

/** An account the owner chose not to read. */
export const skippedPersonal: BankfeedAccountView = {
  id: "ACT-personal-0007",
  name: "J. SMITH Personal",
  bank: "Example Bank",
  currency: "USD",
  foreignCurrency: false,
  balance: "2210.00",
  balanceOn: "2026-10-04",
  state: "unlinked",
  unsupported: null,
  link: null,
  skipped: true,
};

/** After Save: each account read from its first day, and the card left for later. */
export const savedChecking: BankfeedAccountView = {
  ...linkedTied,
  bookBalance: null,
  review: null,
  link: {
    ...checkingLink,
    startOn: "2026-09-16",
    through: null,
    lastSyncAt: null,
    feedBalance: null,
  },
};
export const savedSavings: BankfeedAccountView = {
  ...unlinkedSavings,
  state: "linked",
  suggested: undefined,
  link: {
    ledgerAccountId: "acc-1100",
    ledgerAccount: "1100 Business Savings",
    startOn: "2026-01-01",
    through: null,
    lastSyncAt: null,
    lastError: null,
    feedBalance: null,
  },
};
export const savedEuro: BankfeedAccountView = {
  ...unlinkedEuro,
  state: "linked",
  suggested: undefined,
  link: {
    ledgerAccountId: "acc-1020",
    ledgerAccount: "1020 Euro Account",
    startOn: "2026-10-05",
    through: null,
    lastSyncAt: null,
    lastError: null,
    feedBalance: null,
  },
};

/** A week later: everything read, and what waits for review. */
export const workingSavings: BankfeedAccountView = {
  ...savedSavings,
  bookBalance: "10001.20",
  review: { count: 2, href: "#review" },
  link: {
    ...(savedSavings.link as NonNullable<BankfeedAccountView["link"]>),
    through: "2026-10-11",
    lastSyncAt: "2026-10-11T13:42:00.000Z",
  },
};
export const workingChecking: BankfeedAccountView = {
  ...linkedTied,
  review: { count: 9, href: "#review" },
  link: {
    ...(linkedTied.link as NonNullable<BankfeedAccountView["link"]>),
    through: "2026-10-11",
    lastSyncAt: "2026-10-11T13:42:00.000Z",
  },
};
export const workingCard: BankfeedAccountView = {
  ...waitingCard,
  state: "linked",
  suggested: undefined,
  bookBalance: "-412.90",
  review: { count: 4, href: "#review" },
  link: {
    ledgerAccountId: "acc-2000",
    ledgerAccount: "2000 Company Card",
    startOn: "2026-10-05",
    through: "2026-10-11",
    lastSyncAt: "2026-10-11T13:42:00.000Z",
    lastError: null,
    feedBalance: null,
  },
};

export const run: BankfeedRunView = {
  id: "run-1",
  startedAt: "2026-10-04T13:00:55.000Z",
  finishedAt: "2026-10-04T13:01:00.000Z",
  disposition: "complete",
  trigger: "manual",
  requests: 2,
  newLines: 11,
  duplicateLines: 0,
  pendingSkipped: 0,
  heldLines: 0,
  errorCode: null,
  errorMessage: null,
  notes: ["11 transactions are waiting for review."],
};

export const failedRun: BankfeedRunView = {
  ...run,
  id: "run-2",
  disposition: "failed",
  newLines: 0,
  requests: 1,
  errorCode: "bankfeed_unavailable",
  errorMessage: "SimpleFIN Bridge could not be reached. Nothing was read.",
  notes: [],
};

export const scheduledRun: BankfeedRunView = {
  ...run,
  id: "run-3",
  trigger: "scheduled",
  startedAt: "2026-10-03T06:17:02.000Z",
  finishedAt: "2026-10-03T06:17:07.000Z",
  newLines: 3,
  notes: [],
};

/** The service's sentences, as it is asked to say them: which bank, and what to do. */
export const attention: readonly BankfeedAttentionView[] = [
  {
    code: "bridge_connection",
    severity: "error",
    message: "Sign in to Example Bank again at SimpleFIN Bridge, and it is read again.",
  },
  {
    code: "transactions_held",
    severity: "warning",
    message:
      "1 transaction from Oct 3 could not be read exactly. Import that day from a statement file, or add it yourself.",
  },
  {
    code: "unlinked_accounts",
    severity: "info",
    message: "2 accounts are not read yet.",
  },
];

export const dailyOff: BankfeedSettingsView = { dailySync: false, dailyAt: "06:17" };
export const dailyOn: BankfeedSettingsView = { dailySync: true, dailyAt: "07:42" };

/** The new screens offer a new account and skipping, which the service does once phase 2 wires them. */
export const offers = { newAccount: true, skip: true } as const;
