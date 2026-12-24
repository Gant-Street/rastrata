import { expect, test } from "bun:test";
import type {
  StripePayoutRow,
  StripeRoleStatus,
  StripeStatus,
} from "@rastrata/application/client-contracts";
import {
  cardSummary,
  fiscalYearStart,
  mappingWith,
  payoutView,
  roleView,
  stripeToReview,
} from "../../src/routes/stripe/controller";
import { keyRefusal } from "../../src/routes/stripe/key";

const role = (
  over: Partial<StripeRoleStatus> & Pick<StripeRoleStatus, "role">,
): StripeRoleStatus => ({
  label: over.role,
  required: true,
  state: "tagged",
  accountId: "1100",
  code: "1100",
  problem: null,
  ...over,
});

const status = (over: Partial<StripeStatus> = {}): StripeStatus => ({
  configured: true,
  bookCurrency: "USD",
  key: {
    present: true,
    source: "environment",
    mode: "live",
    restricted: true,
    problem: null,
    warning: null,
  },
  settings: {
    mapping: [{ role: "stripe.fees", accountId: "6025" }],
    syncFrom: "2026-01-01",
    timeZone: "America/Denver",
    salesTax: "stripe",
    overlapDays: 3,
    matchWindowDays: 2,
    accountKey: "stripe:acct_1",
  },
  roles: [role({ role: "stripe.balance" })],
  account: { id: "acct_1", defaultCurrency: "USD", timeZone: "America/Denver" },
  lastSync: null,
  history: [],
  through: null,
  balance: {
    snapshot: null,
    unpaid: null,
    unpaidCount: 0,
    difference: null,
    inTransit: null,
    ties: false,
    stale: true,
    explanation: "",
  },
  payouts: {
    known: 6,
    booked: 5,
    waiting: 1,
    mismatched: 2,
    held: 3,
    reversed: 1,
    unmatched: 4,
    overdue: 0,
    oldestOverdueOn: null,
  },
  held: {
    lines: 0,
    otherCurrency: 0,
    manualPayouts: 0,
    adjustments: 0,
    taxNotReported: 0,
    refundsWithoutTaxSplit: 0,
  },
  ...over,
});

test("a change sends every chosen account with the one moved, since the mapping replaces them in full", () => {
  expect(mappingWith(status(), "revenue.sales", "4110")).toEqual([
    { role: "stripe.fees", accountId: "6025" },
    { role: "revenue.sales", accountId: "4110" },
  ]);
  // Moving one already chosen replaces it, and nothing else.
  expect(mappingWith(status(), "stripe.fees", "6050")).toEqual([
    { role: "stripe.fees", accountId: "6050" },
  ]);
  // Before anything is saved, only the change is sent.
  expect(mappingWith(status({ settings: null }), "refunds", "4100")).toEqual([
    { role: "refunds", accountId: "4100" },
  ]);
});

test("what waits for review is counted across every Stripe source, and nothing else", () => {
  const counts = (toReview: number) => ({
    total: toReview,
    toReview,
    covered: 0,
    posted: 0,
    drafted: 0,
  });
  const source = (provider: string, toReview: number) =>
    ({
      provider,
      accountKey: `${provider}:x`,
      ledgerAccountId: null,
      startOn: null,
      counts: counts(toReview),
      firstLineOn: null,
      lastLineOn: null,
      batches: 1,
      lastSubmittedAt: null,
    }) as never;
  expect(stripeToReview(undefined)).toBeNull();
  expect(
    stripeToReview({
      sources: [source("stripe", 2), source("stripe", 1), source("csv", 9)],
    } as never),
  ).toBe(3);
});

test("a key that was not kept is said in a sentence a person can act on, never in Stripe's own words", () => {
  expect(keyRefusal({ code: "stripe_key_rejected" })).toBe(
    "Stripe did not accept this key. Check that you copied all of it.",
  );
  expect(keyRefusal({ code: "stripe_account_changed" })).toContain("different Stripe account");
  expect(keyRefusal({ code: "stripe_mode_changed" })).toContain("live or test mode");
  expect(keyRefusal({ code: "stripe_permission_denied" })).toContain("cannot read your account");
  expect(keyRefusal({ code: "stripe_key_invalid" })).toContain("not a Stripe key");
  expect(keyRefusal({ code: "operation_unresolved", uncertain: true })).toContain(
    "could not confirm",
  );
  expect(keyRefusal({ code: "stripe_unavailable" })).toContain("Nothing was saved");
  for (const code of ["stripe_key_rejected", "stripe_key_invalid", "anything"])
    expect(keyRefusal({ code })).not.toMatch(/rk_|sk_|stripe_/);
});

test("the first day of the fiscal year, for the default", () => {
  expect(fiscalYearStart({ fiscalYear: 2026 })).toBe("2026-01-01");
  expect(fiscalYearStart({ fiscalYear: 2026, fiscalYearStartMonth: 7 })).toBe("2026-07-01");
});

test("the home card says which stage the connection is at and counts what needs a look", () => {
  expect(cardSummary(status()).stage).toBe("ready");
  expect(cardSummary(status({ configured: false })).stage).toBe("unconfigured");
  expect(
    cardSummary(status({ key: { ...status().key, present: false, source: null, mode: null } }))
      .stage,
  ).toBe("no-key");
  const synced = cardSummary(
    status({
      lastSync: {
        id: "r",
        startedAt: "2026-03-20T12:00:00.000Z",
        finishedAt: "2026-03-20T12:00:03.000Z",
        disposition: "complete",
        requests: 3,
        pages: 1,
        transactions: 9,
        newLines: 9,
        duplicateLines: 0,
        heldLines: 0,
        payouts: 4,
        through: "2026-03-20",
        errorCode: null,
        errorMessage: null,
        notes: [],
      },
    }),
  );
  expect(synced).toEqual({
    stage: "ready",
    lastSync: { at: "2026-03-20T12:00:03.000Z", ok: true, payouts: 4 },
    held: 3,
    mismatched: 2,
    waiting: 1,
    unmatched: 4,
  });
});

test("a payout and a role keep the service's own words", () => {
  const row: StripePayoutRow = {
    id: "po_1",
    amount: "93.31",
    currency: "USD",
    createdOn: "2026-03-06",
    arrivalOn: "2026-03-09",
    status: "paid",
    automatic: true,
    itemised: "completed",
    booking: "booked",
    memberCount: 6,
    memberNet: "93.31",
    difference: "0.00",
    deposit: "matched",
    reason: "Booked as one entry in the Inbox.",
  };
  expect(payoutView(row)).toMatchObject({
    id: "po_1",
    booking: "booked",
    memberCount: 6,
    deposit: "matched",
    reason: "Booked as one entry in the Inbox.",
  });
  expect(roleView(role({ role: "refunds", problem: "nothing" }))).toEqual({
    role: "refunds",
    required: true,
    state: "tagged",
    accountId: "1100",
    code: "1100",
    problem: "nothing",
    removed: false,
  });
  // Refunds booked against sales, and an account that is gone, keep what the service said of them.
  expect(roleView(role({ role: "refunds", state: "default", accountId: "4000" }))).toMatchObject({
    state: "default",
    accountId: "4000",
    removed: false,
  });
  expect(
    roleView(role({ role: "stripe.fees", state: "unusable", accountId: null, removed: true })),
  ).toMatchObject({ state: "unusable", removed: true });
});
