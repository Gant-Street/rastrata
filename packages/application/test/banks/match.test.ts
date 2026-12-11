// Which account in the books a connected bank account is (src/slices/banks/match.ts): from evidence, never a guess.
import { expect, test } from "bun:test";
import type { AccountList } from "../../src/client-contracts.gen.ts";
import { matchesFor } from "../../src/slices/banks/match.ts";
import type { BankAccountRow } from "../../src/slices/banks/store.ts";
import { at, checkingOffer, tx, world } from "./support.ts";

const row = (overrides: Partial<BankAccountRow> = {}): BankAccountRow => ({
  accountId: "fca_checking",
  institution: "Test Bank",
  name: "Checking Account",
  last4: "0730",
  kind: "checking",
  state: "active",
  ledgerAccountId: null,
  startOn: null,
  bookedAt: null,
  bookedBy: null,
  firstSeenAt: "2026-10-18T12:00:00.000Z",
  seenAt: "2026-10-18T12:00:00.000Z",
  lastReceivedAt: null,
  refreshId: null,
  queuedLines: 0,
  ...overrides,
});

const bookedRow = (overrides: Partial<BankAccountRow> = {}): BankAccountRow =>
  row({
    ledgerAccountId: "acc_checking",
    startOn: "2026-01-01",
    bookedAt: "2026-10-18T12:00:00.000Z",
    queuedLines: 23,
    ...overrides,
  });

type ChartRow = AccountList["accounts"][number];
const account = (
  id: string,
  code: string,
  name: string,
  role: string,
  extra: Partial<ChartRow> = {},
): ChartRow => ({ id, code, name, role, closedOn: null, ...extra }) as unknown as ChartRow;

/** A chart like a small business's after moving in: an old bank account, the current one, two cards, Stripe's own. */
const CHART = {
  accounts: [
    account("acc_checking", "1000", "Checking Account 0730", "asset"),
    account("acc_old_bank", "1020", "BUS COMPLETE CHK", "asset"),
    account("acc_stripe", "1100", "Stripe balance", "asset", {
      tags: { roleKey: "stripe.balance" },
    } as never),
    account("acc_united", "2000", "United Club Business 5134", "liability"),
    account("acc_owner_card", "2010", "A. OWNER", "liability"),
    account("acc_payroll", "2200", "Payroll liabilities", "liability"),
  ],
} as unknown as AccountList;

const matchOf = (rows: BankAccountRow[], id: string) => matchesFor(rows, CHART).get(id) ?? null;

test("the same bank account connected again is the account its earlier connection is booked to, never an old account that merely fits", () => {
  const rows = [bookedRow(), row({ accountId: "fca_again" })];
  expect(matchOf(rows, "fca_again")).toEqual({
    ledgerAccountId: "acc_checking",
    ledgerAccount: "1000 Checking Account 0730",
    reason: "same_account",
    sameAs: "fca_checking",
  });
});

test("other last digits, another kind or another bank is not the same bank account", () => {
  expect(matchOf([bookedRow(), row({ accountId: "fca_b", last4: "0960" })], "fca_b")).toBeNull();
  expect(
    matchOf([bookedRow(), row({ accountId: "fca_b", kind: "savings" })], "fca_b")?.reason,
  ).not.toBe("same_account");
  expect(
    matchOf([bookedRow(), row({ accountId: "fca_b", institution: "Other Bank" })], "fca_b"),
  ).toBeNull();
});

test("two cards the bank names after the cardholder: the one whose digits a chart account carries goes there, and the other to the account named as the bank names it", () => {
  const rows = [
    row({
      accountId: "fca_3441",
      institution: "Card Bank",
      name: "A. OWNER",
      last4: "3441",
      kind: "credit_card",
    }),
    row({
      accountId: "fca_5134",
      institution: "Card Bank",
      name: "A. OWNER",
      last4: "5134",
      kind: "credit_card",
    }),
  ];
  expect(matchOf(rows, "fca_5134")).toMatchObject({
    ledgerAccountId: "acc_united",
    reason: "last4",
  });
  expect(matchOf(rows, "fca_3441")).toMatchObject({
    ledgerAccountId: "acc_owner_card",
    reason: "name",
  });
});

test("a chart account whose name carries other digits is never suggested by name", () => {
  const chart = {
    accounts: [account("acc_named", "2000", "A. OWNER 9999", "liability")],
  } as unknown as AccountList;
  const rows = [
    row({ accountId: "fca_card", name: "A. OWNER", last4: "3441", kind: "credit_card" }),
  ];
  expect(matchesFor(rows, chart).get("fca_card")).toBeUndefined();
});

test("nothing is suggested without evidence, nor for an account that two connected accounts could each be", () => {
  // A new checking account with digits no chart account carries: the owner chooses; BUS COMPLETE CHK is not offered.
  expect(matchOf([row({ accountId: "fca_new", last4: "1234" })], "fca_new")).toBeNull();
  // Two cards with the same name and no digits to tell them apart: neither gets the one chart account of that name.
  const chart = {
    accounts: [account("acc_owner_card", "2010", "A. OWNER", "liability")],
  } as unknown as AccountList;
  const rows = [
    row({ accountId: "fca_a", name: "A. OWNER", last4: "1111", kind: "credit_card" }),
    row({ accountId: "fca_b", name: "A. OWNER", last4: "2222", kind: "credit_card" }),
  ];
  expect([...matchesFor(rows, chart).keys()]).toEqual([]);
});

test("a match is never a closed account, Stripe's own, one another connection feeds, or one on the wrong side", () => {
  const chart = {
    accounts: [
      account("acc_closed", "1900", "Checking 0730", "asset", { closedOn: "2026-01-01" }),
      account("acc_stripe", "1100", "Stripe 0730", "asset", {
        tags: { roleKey: "stripe.balance" },
      } as never),
      account("acc_card", "2000", "Card 0730", "liability"),
    ],
  } as unknown as AccountList;
  expect(matchesFor([row()], chart).get("fca_checking")).toBeUndefined();
  // Fed by another connection (of another bank account): not offered by digits either.
  const fed = { accounts: [account("acc_checking", "1000", "Checking 0730", "asset")] } as never;
  const rows = [bookedRow({ accountId: "fca_other", last4: "9999" }), row()];
  expect(matchesFor(rows, fed).get("fca_checking")).toBeUndefined();
});

test("the status says the match, and asks nothing about the same bank account connected again while the earlier connection still works", async () => {
  const w = await world();
  try {
    await w.receive(checkingOffer(), []);
    await w.book("fca_checking", "1000", "2026-10-01");
    await w.ok("banks.offer", { accounts: [checkingOffer({ id: "fca_again" })] }, w.control);
    let status = await w.ok("banks.status", {});
    let again = status.accounts.find((a: { id: string }) => a.id === "fca_again");
    expect(again.match).toMatchObject({ reason: "same_account", sameAs: "fca_checking" });
    expect(again.attention).toBeNull();
    // The earlier connection stops: now the owner is told to book the new one where the old one was.
    await w.ok("banks.offer", { accounts: [checkingOffer({ state: "inactive" })] }, w.control);
    status = await w.ok("banks.status", {});
    again = status.accounts.find((a: { id: string }) => a.id === "fca_again");
    expect(again.attention).toContain("connected again");
    const booked = await w.book("fca_again", "1000");
    expect(booked.account.match).toBeNull();
    expect(booked.notes.join(" ")).toContain("replaces the earlier connection");
  } finally {
    w.close();
  }
});

test("the status says the first day a match starts on: the day after the last line already there, so the owner sees it before saving", async () => {
  const w = await world();
  try {
    await w.receive(checkingOffer(), []);
    await w.book("fca_checking", "1000", "2026-10-01");
    await w.receive(checkingOffer(), [
      tx({ id: "fctxn_a", amount: -1250, postedAt: at(4) }),
      tx({ id: "fctxn_b", amount: 5000, postedAt: at(9) }),
    ]);
    await w.ok("banks.offer", { accounts: [checkingOffer({ id: "fca_again" })] }, w.control);
    const status = await w.ok("banks.status", {});
    const again = status.accounts.find((a: { id: string }) => a.id === "fca_again");
    expect(again.match).toMatchObject({ after: "2026-10-09", startOn: "2026-10-10" });
    // The booking starts there too when no first day is named.
    await w.ok("banks.offer", { accounts: [checkingOffer({ state: "inactive" })] }, w.control);
    const booked = await w.book("fca_again", "1000");
    expect(booked.account.booking.startOn).toBe("2026-10-10");
  } finally {
    w.close();
  }
});
