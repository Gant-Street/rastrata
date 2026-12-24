import { describe, expect, test } from "bun:test";
import type { AccountTagMap } from "../src/account-tags.ts";
import { buildTagMap, SETUP_EFFECTIVE_ON, type TagRecord } from "../src/chart/tags.ts";
import type { BalanceSheet, CashFlow } from "../src/client-contracts.gen.ts";
import { compileReports } from "../src/reports.ts";
import { compileCashFlow } from "../src/reports/cash-flow.ts";
import { detailPlaces, placeDetailRows } from "../src/reports/details.ts";
import { exportStatement } from "../src/reports/export.ts";
import { KernelBook, type AccountSpec } from "./support/kernel-book.ts";

/** Stripe reads as one place (ruling of 2026-12-11). The books keep two accounts, the Stripe balance and Stripe's
 * payouts on their way to the bank, and a statement lists the second under the first: right after it, marked
 * `detailOf`, each with its own figure. Every figure is the one the statement showed before, to the cent: the
 * same book read with and without the marks says so. */

/** The payouts account has the lower code, so listing it under Stripe moves it, which chart order alone would not. */
const CHART: readonly AccountSpec[] = [
  { code: "1000", role: "asset", name: "Checking" },
  { code: "1050", role: "asset", name: "Stripe payouts on the way" },
  { code: "1100", role: "asset", name: "Stripe" },
  { code: "1500", role: "asset", name: "Equipment" },
  { code: "3000", role: "equity", name: "Owner's investment" },
  { code: "4000", role: "income", name: "Stripe sales" },
  { code: "6025", role: "expense", name: "Stripe fees" },
];

function tags(entries: readonly (readonly [string, "roleKey" | "cashFlowClass", string])[]) {
  const records: TagRecord[] = entries.map(([accountId, tag, value], index) => ({
    seq: index + 1,
    accountId,
    tag,
    effectiveOn: SETUP_EFFECTIVE_ON,
    value,
  }));
  return buildTagMap(records, records.length);
}

const CASH = [
  ["1000", "cashFlowClass", "cash"],
  ["1050", "cashFlowClass", "cash"],
  ["1100", "cashFlowClass", "cash"],
  ["1500", "cashFlowClass", "investing"],
  ["3000", "cashFlowClass", "financing"],
] as const;
const STRIPE = tags([
  ...CASH,
  ["1100", "roleKey", "stripe.balance"],
  ["1050", "roleKey", "payouts.in-transit"],
  ["4000", "roleKey", "revenue.sales"],
  ["6025", "roleKey", "stripe.fees"],
]);
const PLAIN = tags(CASH);

/** A studio's first quarter of 2026, in cents, debit positive: Stripe pays out on the 28th, and the March payout
 * reaches the bank in April. */
function studio(): KernelBook {
  const book = new KernelBook({ firstYear: 2026, years: 1, accounts: CHART });
  book.post("2026-01-02", [
    ["1000", 20_000_00n],
    ["3000", -20_000_00n],
  ]);
  book.post("2026-01-20", [
    ["1500", 2_400_00n],
    ["1000", -2_400_00n],
  ]);
  const payout = (sent: string, arrives: string | null, sales: bigint, fees: bigint) => {
    book.post(sent, [
      ["1050", sales - fees],
      ["6025", fees],
      ["4000", -sales],
    ]);
    if (arrives)
      book.post(arrives, [
        ["1000", sales - fees],
        ["1050", -(sales - fees)],
      ]);
  };
  payout("2026-01-28", "2026-01-30", 3_000_00n, 87_30n);
  payout("2026-02-27", "2026-03-03", 4_100_00n, 119_20n);
  payout("2026-03-30", null, 1_290_00n, 40_00n);
  return book;
}

/** The balance sheet at the end of March, with February's beside it when compared. */
const sheet = (map: AccountTagMap, compare?: "previousPeriod") =>
  compileReports(studio().state, "2026-03-31", {
    from: "2026-03-01",
    tags: map,
    ...(compare ? { compare } : {}),
  }).balanceSheet;

const lines = (statement: BalanceSheet) =>
  statement.rows.map((row) => [row.code, row.detailOf ?? null, row.amount]);

describe("the balance sheet lists Stripe's payouts on the way under Stripe", () => {
  test("Stripe reads as one place, each line with its own figure, and every total as it was", () => {
    const grouped = sheet(STRIPE);
    expect(lines(grouped)).toEqual([
      // 20,000.00 put in, 2,400.00 of equipment, and two payouts in the bank: 2,912.70 and 3,980.80.
      ["1000", null, "24493.50"],
      ["1100", null, "0.00"],
      // 1,290.00 of sales less 40.00 of fees, sent on March 30 and not in the bank by March 31.
      ["1050", "1100", "1250.00"],
      ["1500", null, "2400.00"],
      ["3000", null, "20000.00"],
    ]);
    const plain = sheet(PLAIN);
    // Without the role keys, the same rows in chart order and nothing marked.
    expect(lines(plain).map(([code]) => code)).toEqual(["1000", "1050", "1100", "1500", "3000"]);
    expect(plain.rows.some((row) => row.detailOf !== undefined)).toBe(false);
    // Grouping moves a line and changes no figure: every account's amount, and every total.
    const amounts = (statement: BalanceSheet) =>
      Object.fromEntries(statement.rows.map((row) => [row.accountId, row.amount]));
    expect(amounts(grouped)).toEqual(amounts(plain));
    expect(grouped.totals).toEqual(plain.totals);
    expect(grouped.assets).toBe("28143.50");
    expect(grouped.assets).toBe(plain.assets);
    expect([grouped.liabilities, grouped.equity]).toEqual([plain.liabilities, plain.equity]);
    expect(grouped.balanced).toBe(true);
  });

  test("compared with the period before, each line keeps its own comparison", () => {
    const grouped = sheet(STRIPE, "previousPeriod");
    const plain = sheet(PLAIN, "previousPeriod");
    expect(grouped.rows.find((row) => row.code === "1050")).toMatchObject({
      detailOf: "1100",
      amount: "1250.00",
      comparative: "3980.80",
      change: "-2730.80",
    });
    expect(grouped.totals).toEqual(plain.totals);
  });

  test("the file a person downloads lists the payouts right after Stripe, with the names and ids as they are", () => {
    const content = exportStatement(studio().state, {
      statement: "balance-sheet",
      asOf: "2026-03-31",
      bookName: "J. Smith Studio",
      tags: STRIPE,
    }).content;
    const rows = content.split("\r\n").map((line) => line.split(","));
    const accounts = rows.filter((row) => /^\d{4}$/.test(row[1] ?? ""));
    expect(accounts.map((row) => row.slice(0, 5))).toEqual([
      ["1000", "1000", "Checking", "asset", "24493.50"],
      ["1100", "1100", "Stripe", "asset", "0.00"],
      ["1050", "1050", "Stripe payouts on the way", "asset", "1250.00"],
      ["1500", "1500", "Equipment", "asset", "2400.00"],
      ["3000", "3000", "Owner's investment", "equity", "20000.00"],
    ]);
    const plain = exportStatement(studio().state, {
      statement: "balance-sheet",
      asOf: "2026-03-31",
      bookName: "J. Smith Studio",
      tags: PLAIN,
    }).content;
    const totals = (file: string) => file.split("\r\n").filter((line) => line.startsWith(",,"));
    expect(totals(content)).toEqual(totals(plain));
  });
});

describe("the cash flow's cash accounts list the payouts under Stripe", () => {
  const flow = (map: AccountTagMap): CashFlow =>
    compileCashFlow(studio().state, "2026-03-31", { from: "2026-03-01", tags: map });

  test("each cash account keeps its own opening, closing and change, and the statement still ties", () => {
    const grouped = flow(STRIPE);
    expect(
      grouped.cashAccounts.map((row) => [
        row.code,
        row.detailOf ?? null,
        row.opening,
        row.closing,
        row.change,
      ]),
    ).toEqual([
      ["1000", null, "20512.70", "24493.50", "3980.80"],
      ["1100", null, "0.00", "0.00", "0.00"],
      ["1050", "1100", "3980.80", "1250.00", "-2730.80"],
    ]);
    const plain = flow(PLAIN);
    expect(plain.cashAccounts.map((row) => row.code)).toEqual(["1000", "1050", "1100"]);
    expect(grouped.ties).toBe(true);
    expect([grouped.openingCash, grouped.closingCash, grouped.netChange]).toEqual([
      plain.openingCash,
      plain.closingCash,
      plain.netChange,
    ]);
    expect(grouped.totals).toEqual(plain.totals);
    expect(grouped.sections).toEqual(plain.sections);
  });
});

describe("which account a detail is listed under", () => {
  test("only a pair where one account reads each role key, and never an account under itself", () => {
    const ids = ["1000", "1050", "1100", "1200"];
    expect([...detailPlaces(ids, STRIPE, "2026-03-31")]).toEqual([["1050", "1100"]]);
    expect(detailPlaces(ids, undefined, "2026-03-31").size).toBe(0);
    expect(detailPlaces(ids, PLAIN, "2026-03-31").size).toBe(0);
    // Nothing for the payouts to be listed under.
    const alone = tags([["1050", "roleKey", "payouts.in-transit"]]);
    expect(detailPlaces(ids, alone, "2026-03-31").size).toBe(0);
    // Two accounts read as Stripe: nothing is guessed.
    const two = tags([
      ["1050", "roleKey", "payouts.in-transit"],
      ["1100", "roleKey", "stripe.balance"],
      ["1200", "roleKey", "stripe.balance"],
    ]);
    expect(detailPlaces(ids, two, "2026-03-31").size).toBe(0);
    // A role key is read on the statement's date: tagged later, the account is not a detail yet.
    const later = buildTagMap(
      [
        {
          seq: 1,
          accountId: "1050",
          tag: "roleKey",
          effectiveOn: "2026-04-01",
          value: "payouts.in-transit",
        },
        {
          seq: 2,
          accountId: "1100",
          tag: "roleKey",
          effectiveOn: SETUP_EFFECTIVE_ON,
          value: "stripe.balance",
        },
      ],
      2,
    );
    expect(detailPlaces(ids, later, "2026-03-31").size).toBe(0);
    expect([...detailPlaces(ids, later, "2026-04-30")]).toEqual([["1050", "1100"]]);
  });

  test("a detail goes right after its place; one whose place is missing or is a detail stays where it is", () => {
    const rows = [
      { id: "a" },
      { id: "d", under: "p" },
      { id: "b" },
      { id: "p" },
      { id: "e", under: "gone" },
      { id: "f", under: "d" },
    ];
    expect(
      placeDetailRows(
        rows,
        (row) => row.id,
        (row) => row.under,
      ).map((row) => row.id),
    ).toEqual(["a", "b", "p", "d", "e", "f"]);
  });
});
