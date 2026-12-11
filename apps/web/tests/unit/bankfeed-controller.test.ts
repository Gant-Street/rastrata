import { expect, test } from "bun:test";
import { shown } from "../support/shown";
import type {
  AccountRow,
  BankfeedAccount,
  BankfeedRun,
  BankfeedStatus,
} from "@rastrata/application/client-contracts";
import {
  accountView,
  attentionView,
  cardSummary,
  chartOptions,
  createKey,
  linkKey,
  messageOf,
  newAccountFor,
  overlapsOf,
  pauseFromStatus,
  runView,
  sameAccountCandidates,
  suggestionOf,
  syncBlocked,
  takenAccounts,
  unlinkKey,
} from "../../src/routes/bankfeed/controller";

// The rules of the Bank feed screen that need no browser: which chart accounts may take a feed, how
// the service's accounts and runs are shown, why syncing is blocked, and what the Home line says.

const NOW = new Date("2026-10-04T13:00:00.000Z");

const chartAccount = (
  over: Partial<AccountRow> & Pick<AccountRow, "id" | "code" | "role">,
): AccountRow => ({
  name: `Account ${over.code}`,
  parentId: null,
  openedOn: "2026-01-01",
  closedOn: null,
  balance: "0.00",
  ...over,
});

const bridgeAccount = (over: Partial<BankfeedAccount> = {}): BankfeedAccount => ({
  id: "ACT-1",
  name: "Business Checking",
  bank: "Example Bank",
  currency: "USD",
  isoCurrency: "USD",
  foreignCurrency: false,
  balance: "100.00",
  balanceOn: "2026-10-04",
  support: "ok",
  state: "unlinked",
  skipped: false,
  match: null,
  link: null,
  ...over,
});

const feedLink = (
  over: Partial<NonNullable<BankfeedAccount["link"]>> = {},
): NonNullable<BankfeedAccount["link"]> => ({
  ledgerAccountId: "a",
  ledgerAccount: "1000 Business Checking",
  startOn: "2026-09-01",
  sourceStartOn: "2026-09-01",
  linkedAt: "2026-10-01T00:00:00.000Z",
  through: "2026-10-04",
  lastSyncAt: "2026-10-04T12:00:05.000Z",
  lastOkAt: "2026-10-04T12:00:05.000Z",
  lastError: null,
  feedBalance: null,
  overlap: null,
  ...over,
});

const run = (over: Partial<BankfeedRun> = {}): BankfeedRun => ({
  id: "run-1",
  startedAt: "2026-10-04T12:00:00.000Z",
  finishedAt: "2026-10-04T12:00:05.000Z",
  disposition: "complete",
  trigger: "manual",
  requests: 2,
  accounts: 1,
  windows: 1,
  newLines: 3,
  duplicateLines: 0,
  pendingSkipped: 0,
  heldLines: 0,
  errorCode: null,
  errorMessage: null,
  notes: [],
  ...over,
});

const status = (over: Partial<BankfeedStatus> = {}): BankfeedStatus => ({
  connected: true,
  credential: { present: true, host: "beta-bridge.simplefin.org", problem: null },
  bookCurrency: "USD",
  accounts: [],
  linked: 1,
  unlinked: 0,
  attention: [],
  problems: [],
  messages: [],
  requests: { used: 3, limit: 24, budget: 20, freesAt: null, pausedUntil: null },
  settings: { dailySync: false, dailyAt: "06:17" },
  lastSync: null,
  history: [],
  held: [],
  heldCount: 0,
  scheduler: true,
  ...over,
});

test("only an open asset or liability that is not a Stripe account may take a feed", () => {
  const options = chartOptions([
    chartAccount({ id: "a", code: "1000", role: "asset", name: "Business Checking" }),
    chartAccount({ id: "b", code: "2000", role: "liability", name: "Company Card" }),
    chartAccount({ id: "c", code: "3000", role: "equity" }),
    chartAccount({ id: "d", code: "4000", role: "income" }),
    chartAccount({ id: "e", code: "1900", role: "asset", closedOn: "2026-06-30" }),
    chartAccount({ id: "f", code: "1300", role: "asset", tags: { roleKey: "stripe.balance" } }),
    chartAccount({ id: "g", code: "1310", role: "asset", tags: { roleKey: "payouts.in-transit" } }),
    chartAccount({ id: "h", code: "1100", role: "asset", tags: { roleKey: "cash" } }),
  ]);
  expect(options).toEqual([
    { value: "a", label: "1000 Business Checking" },
    { value: "b", label: "2000 Company Card" },
    { value: "h", label: "1100 Account 1100" },
  ]);
});

test("an account is shown as SimpleFIN Bridge lists it, with the reason one cannot be linked", () => {
  expect(accountView(bridgeAccount()).unsupported).toBeNull();
  for (const support of ["custom_currency", "bad_id", "ambiguous"] as const) {
    const reason = accountView(bridgeAccount({ support, state: "unsupported" })).unsupported;
    expect(reason, support).toBeTruthy();
    expect(reason, support).toMatch(/cannot|will not/i);
  }
  const linked = accountView(
    bridgeAccount({
      state: "linked",
      link: feedLink({
        lastError: { code: "bankfeed_account_gone", message: "It is no longer listed." },
        feedBalance: {
          asOf: "2026-10-04",
          reported: "100.00",
          ledger: "0.00",
          waiting: "100.00",
          excluded: "0.00",
          difference: "0.00",
        },
      }),
    }),
    [],
    new Set(),
    (id) => (id === "a" ? { bookBalance: "1250.00", toReview: 3 } : null),
  );
  expect(linked.link).toMatchObject({
    ledgerAccount: "1000 Business Checking",
    startOn: "2026-09-01",
    through: "2026-10-04",
    lastError: "It is no longer listed.",
    feedBalance: { reported: "100.00", difference: "0.00" },
  });
  // What the books hold and what waits for review come from the account's tile, exactly as given.
  expect(linked.bookBalance).toBe("1250.00");
  expect(linked.review).toEqual({ count: 3, href: "/inbox?account=a" });
  expect(linked.suggested).toBeUndefined();
});

test("a waiting account's answer is the evidence's, a new account when the books hold none it could be, else the owner's", () => {
  const bank = chartAccount({
    id: "a",
    code: "1000",
    role: "asset",
    name: "Business Checking",
    tags: { kind: "bank" },
  });
  const card = chartAccount({
    id: "b",
    code: "2000",
    role: "liability",
    name: "Company Card",
    tags: { kind: "card" },
  });
  const cash = chartAccount({
    id: "c",
    code: "1010",
    role: "asset",
    tags: { cashFlowClass: "cash" },
  });
  const receivable = chartAccount({ id: "r", code: "1200", role: "asset" });
  const stripe = chartAccount({
    id: "s",
    code: "1300",
    role: "asset",
    tags: { kind: "bank", roleKey: "stripe.balance" },
  });
  // Only accounts the chart marks as a bank, a card or cash count; Stripe's and taken ones do not.
  expect(
    sameAccountCandidates([bank, card, cash, receivable, stripe], new Set(["b"])).map((a) => a.id),
  ).toEqual(["a", "c"]);
  const matched = bridgeAccount({
    match: {
      ledgerAccountId: "a",
      ledgerAccount: "1000 Business Checking",
      reason: "name",
      startOn: "2026-09-21",
      after: "2026-09-20",
    },
  });
  expect(suggestionOf(matched, [bank], new Set())).toBe("a");
  const view = accountView(matched, [bank], new Set());
  expect(view).toMatchObject({ suggested: "a", startsOn: "2026-09-21", skipped: false });
  const none = bridgeAccount({
    match: {
      ledgerAccountId: null,
      ledgerAccount: null,
      reason: null,
      startOn: "2026-01-01",
      after: null,
    },
  });
  // With no evidence: two accounts that could be it are not guessed between; none at all makes a new one.
  expect(suggestionOf(none, [bank, card], new Set())).toBe("");
  expect(suggestionOf(none, [receivable], new Set())).toBe("new");
  expect(suggestionOf(none, [bank], new Set(["a"]))).toBe("new");
  // An account that is read already, or that the owner skipped, is asked nothing.
  expect(suggestionOf(bridgeAccount({ skipped: true }), [], new Set())).toBeUndefined();
  expect(
    suggestionOf(bridgeAccount({ state: "linked", link: feedLink() }), [], new Set()),
  ).toBeUndefined();
  expect(takenAccounts([bridgeAccount({ state: "linked", link: feedLink() })])).toEqual(
    new Set(["a"]),
  );
});

test("a new account is named as the bank names it, and is a card when its name or balance says so", () => {
  expect(newAccountFor({ name: " Business Checking ", balance: "100.00" })).toEqual({
    name: "Business Checking",
    kind: "bank",
  });
  expect(newAccountFor({ name: "Visa Signature 5134", balance: "-20.00" }).kind).toBe("card");
  expect(newAccountFor({ name: "Operating", balance: "-20.00" }).kind).toBe("card");
  expect(newAccountFor({ name: "Business Credit Card", balance: null }).kind).toBe("card");
});

test("statement files that still cover a link's first days are listed by account", () => {
  expect(
    overlapsOf([
      bridgeAccount({
        id: "ACT-1",
        state: "linked",
        link: feedLink({ overlap: { through: "2026-09-20", startOn: "2026-09-21" } }),
      }),
      bridgeAccount({ id: "ACT-2", state: "linked", link: feedLink({ ledgerAccountId: "b" }) }),
      bridgeAccount({ id: "ACT-3" }),
    ]),
  ).toEqual({ "ACT-1": { through: "2026-09-20", startOn: "2026-09-21" } });
});

test("a run is shown with what it found and why it failed, and nothing is invented", () => {
  expect(runView(run({ disposition: "failed", errorCode: "bankfeed_unavailable" }))).toMatchObject({
    disposition: "failed",
    errorCode: "bankfeed_unavailable",
    newLines: 3,
    trigger: "manual",
  });
  expect(attentionView([{ code: "stale", severity: "warning", message: "Out of date." }])).toEqual([
    { code: "stale", severity: "warning", message: "Out of date." },
  ]);
});

test("syncing is blocked until there is a connection and a link, and while SimpleFIN Bridge asked for peace", () => {
  expect(syncBlocked(status({ connected: false }), NOW)).toBe("Connect your bank first.");
  expect(syncBlocked(status({ linked: 0 }), NOW)).toBe("Choose where an account goes first.");
  expect(syncBlocked(status(), NOW)).toBeNull();
  const paused = status({
    requests: {
      used: 3,
      limit: 24,
      budget: 20,
      freesAt: null,
      pausedUntil: "2026-10-05T13:00:00.000Z",
    },
  });
  expect(syncBlocked(paused, NOW)).toContain(shown.instant("2026-10-05T13:00:00.000Z"));
  // A pause that has ended blocks nothing.
  expect(syncBlocked(paused, new Date("2026-10-05T13:00:01.000Z"))).toBeNull();
  expect(pauseFromStatus(paused, NOW)?.until).toBe("2026-10-05T13:00:00.000Z");
  expect(pauseFromStatus(status(), NOW)).toBeNull();
});

test("the Home line is calm only when something was synced and nothing needs the owner", () => {
  expect(cardSummary(status({ connected: false, linked: 0 }), NOW).stage).toBe("not-connected");
  expect(cardSummary(status({ linked: 0, unlinked: 2 }), NOW)).toMatchObject({
    stage: "no-links",
    unlinked: 2,
  });
  const synced = cardSummary(status({ lastSync: run({ newLines: 11 }) }), NOW);
  expect(synced).toMatchObject({
    stage: "ready",
    needsYou: 0,
    paused: false,
    lastSync: { ok: true, newLines: 11, at: "2026-10-04T12:00:05.000Z" },
  });
  // Good-to-know lines are not things that need the owner; errors and warnings are.
  const noted = cardSummary(
    status({
      lastSync: run(),
      attention: [
        { code: "unlinked_accounts", severity: "info", message: "1 account is not linked." },
        { code: "stale", severity: "warning", message: "Out of date." },
        { code: "access_denied", severity: "error", message: "Refused." },
      ],
    }),
    NOW,
  );
  expect(noted.needsYou).toBe(2);
  expect(cardSummary(status({ lastSync: run({ disposition: "failed" }) }), NOW).lastSync?.ok).toBe(
    false,
  );
  // A run still counts as synced when it stopped part-way or was paused: it did not fail.
  expect(cardSummary(status({ lastSync: run({ disposition: "paused" }) }), NOW).lastSync?.ok).toBe(
    true,
  );
});

test("a failed request says what the service said, or a plain sentence when it was not the service", () => {
  expect(messageOf(new Error("The setup token is spent."), "x")).toBe("The setup token is spent.");
  expect(messageOf(new Error(""), "A plain sentence.")).toBe("A plain sentence.");
  expect(messageOf("not an error", "A plain sentence.")).toBe("A plain sentence.");
});

test("each write is kept under a name of its own, so two accounts never wait on one another", () => {
  expect(linkKey("ACT-1")).not.toBe(linkKey("ACT-2"));
  expect(linkKey("ACT-1")).not.toBe(unlinkKey("ACT-1"));
  expect(createKey("ACT-1")).not.toBe(linkKey("ACT-1"));
});
