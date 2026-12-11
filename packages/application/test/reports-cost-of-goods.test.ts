import { describe, expect, test } from "bun:test";
import type { BookState } from "@rastrata/kernel";
import type { AccountTagMap } from "../src/account-tags.ts";
import { buildTagMap, SETUP_EFFECTIVE_ON, type TagRecord } from "../src/chart/tags.ts";
import type { CoreReports, ProfitLoss } from "../src/client-contracts.gen.ts";
import { parseMoney } from "../src/money.ts";
import { compileReports, reportingWindow } from "../src/reports.ts";
import { addMonths, endOfMonth } from "../src/reports/dates.ts";
import { exportStatement } from "../src/reports/export.ts";
import { KernelBook, type AccountSpec } from "./support/kernel-book.ts";
import { playRandomBook } from "./support/random-book.ts";
import { generate } from "./support/scenario.ts";

/** Cost of goods sold and gross profit on the profit and loss (decision reports-08).
 *
 * An expense account whose tax line, on the report's end date, is a cost of goods sold line is shown
 * under Cost of goods sold, with Gross profit under it, but only when the group has an amount in the
 * period or the comparison period. Regrouping moves lines; it never changes a figure. The hand-worked
 * book below says what the statement reads, every figure written down before the code ran; the
 * fixtures after it say that net income and every account's amount are the same to the cent with the
 * group or without it, on every book the report tests already use. */

/** A tag map from tax lines, as the chart lane records them: [account, line, from]. */
function taxLines(entries: readonly (readonly [string, string, string?])[]): AccountTagMap {
  const records: TagRecord[] = entries.map(([accountId, line, from], index) => ({
    seq: index + 1,
    accountId,
    tag: "taxLine",
    effectiveOn: from ?? SETUP_EFFECTIVE_ON,
    value: line,
  }));
  return buildTagMap(records, records.length);
}

const NONE = buildTagMap([], 0);

const CHART: readonly AccountSpec[] = [
  { code: "1000", role: "asset", name: "Checking" },
  { code: "3000", role: "equity", name: "Owner's investment" },
  { code: "4000", role: "income", name: "Sales" },
  { code: "4100", role: "income", name: "Returns and allowances" },
  { code: "4900", role: "gain", name: "Gain on sale of equipment" },
  { code: "5000", role: "expense", name: "Cost of goods sold: Purchases" },
  { code: "5100", role: "expense", name: "Cost of goods sold: Cost of labor" },
  { code: "6000", role: "expense", name: "Advertising and marketing" },
  { code: "6100", role: "expense", name: "Rent" },
];

/** The Schedule C template's lines: Part III for the two cost accounts, Part II for advertising, and none
 * for rent (an account without a tax line is never guessed to be cost of goods sold). */
const SCHEDULE_C = taxLines([
  ["4000", "scheduleC.line1"],
  ["4100", "scheduleC.line2"],
  ["5000", "scheduleC.line36"],
  ["5100", "scheduleC.line37"],
  ["6000", "scheduleC.line8"],
]);

/** A shop's first months of 2026, in cents, debit positive. */
function shop(): KernelBook {
  const book = new KernelBook({ firstYear: 2026, years: 1, accounts: CHART });
  const spend = (date: string, code: string, cents: bigint) =>
    book.post(date, [
      [code, cents],
      ["1000", -cents],
    ]);
  book.post("2026-01-02", [
    ["1000", 50_000_00n],
    ["3000", -50_000_00n],
  ]);
  // February: a sale and an advert, and nothing bought to sell.
  book.post("2026-02-10", [
    ["1000", 2_000_00n],
    ["4000", -2_000_00n],
  ]);
  spend("2026-02-12", "6000", 500_00n);
  // March: sales less a return, goods and labour to make them, an advert, rent, and a gain on a sale.
  book.post("2026-03-02", [
    ["1000", 10_000_00n],
    ["4000", -10_000_00n],
  ]);
  spend("2026-03-03", "4100", 250_00n);
  spend("2026-03-05", "5000", 3_200_50n);
  spend("2026-03-06", "5100", 1_099_50n);
  spend("2026-03-10", "6000", 1_208_00n);
  spend("2026-03-15", "6100", 1_500_00n);
  book.post("2026-03-20", [
    ["1000", 300_00n],
    ["4900", -300_00n],
  ]);
  // April: one sale, nothing else.
  book.post("2026-04-02", [
    ["1000", 1_000_00n],
    ["4000", -1_000_00n],
  ]);
  return book;
}

const MARCH = { from: "2026-03-01", asOf: "2026-03-31" } as const;
const FEBRUARY = { from: "2026-02-01", asOf: "2026-02-28" } as const;
const APRIL = { from: "2026-04-01", asOf: "2026-04-30" } as const;

const pl = (state: BookState, range: { from: string; asOf: string }, options = {}) =>
  compileReports(state, range.asOf, { from: range.from, tags: SCHEDULE_C, ...options });

/** The statement as lines a person reads: code or label, and the amount. */
const lines = (statement: ProfitLoss) => ({
  rows: statement.rows.map((row) => [row.code, row.group ?? row.role, row.amount]),
  totals: statement.totals.map((total) => [total.key, total.label, total.amount]),
});

describe("the profit and loss of a business that sells goods", () => {
  test("March reads Income, Cost of goods sold, Gross profit, gains, Expenses, Net income", () => {
    const report = pl(shop().state, MARCH);
    expect(lines(report.profitAndLoss)).toEqual({
      rows: [
        // Income: 10,000.00 of sales less 250.00 returned is 9,750.00.
        ["4000", "income", "10000.00"],
        ["4100", "income", "-250.00"],
        // Cost of goods sold: 3,200.50 + 1,099.50 = 4,300.00.
        ["5000", "costOfGoodsSold", "3200.50"],
        ["5100", "costOfGoodsSold", "1099.50"],
        ["4900", "gain", "300.00"],
        // Expenses after gross profit: 1,208.00 + 1,500.00 = 2,708.00.
        ["6000", "expense", "1208.00"],
        ["6100", "expense", "1500.00"],
      ],
      totals: [
        ["income", "Total income", "9750.00"],
        ["costOfGoodsSold", "Total cost of goods sold", "4300.00"],
        // 9,750.00 - 4,300.00.
        ["grossProfit", "Gross profit", "5450.00"],
        ["gain", "Total gains", "300.00"],
        ["operatingExpenses", "Total expenses", "2708.00"],
        // Every expense account, as the "expense" total always was: 4,300.00 + 2,708.00.
        ["expense", "Total cost of goods sold and expenses", "7008.00"],
        // 9,750.00 + 300.00.
        ["revenue", "Total income and gains", "10050.00"],
        // 5,450.00 + 300.00 - 2,708.00 = 3,042.00 = 10,050.00 - 7,008.00.
        ["netIncome", "Net income", "3042.00"],
      ],
    });
    // The figures every caller already reads keep their meaning.
    expect(report.profitAndLoss.revenue).toBe("10050.00");
    expect(report.profitAndLoss.expenses).toBe("7008.00");
    expect(report.profitAndLoss.netIncome).toBe("3042.00");
    expect(report.tagsRevision).toBe("5");
  });

  test("a month with no cost of goods sold reads exactly as it always did", () => {
    const state = shop().state;
    const grouped = pl(state, FEBRUARY);
    const plain = compileReports(state, FEBRUARY.asOf, { from: FEBRUARY.from });
    expect(grouped.profitAndLoss).toEqual(plain.profitAndLoss);
    expect(lines(grouped.profitAndLoss).totals).toEqual([
      ["income", "Total income", "2000.00"],
      ["gain", "Total gains", "0.00"],
      ["expense", "Total expenses", "500.00"],
      ["revenue", "Total income and gains", "2000.00"],
      ["netIncome", "Net income", "1500.00"],
    ]);
    expect(grouped.profitAndLoss.rows.some((row) => row.group !== undefined)).toBe(false);
  });

  test("without the tags (a close, the year-end checks) every expense stays under Expenses", () => {
    const report = compileReports(shop().state, MARCH.asOf, { from: MARCH.from });
    expect(report.profitAndLoss.rows.some((row) => row.group !== undefined)).toBe(false);
    expect(report.profitAndLoss.totals.map((total) => total.key)).toEqual([
      "income",
      "gain",
      "expense",
      "revenue",
      "netIncome",
    ]);
    expect(report.profitAndLoss.netIncome).toBe("3042.00");
    expect(report.tagsRevision).toBeUndefined();
  });

  test("a comparison groups both columns when either period has cost of goods sold", () => {
    const state = shop().state;
    // March against February: February bought nothing to sell, so its cost of goods sold is 0.00 and its
    // gross profit is its income, 2,000.00.
    const march = pl(state, MARCH, { compare: "previousPeriod" });
    const total = (key: string) =>
      march.profitAndLoss.totals.find((item) => item.key === key) ?? {};
    expect(total("costOfGoodsSold")).toMatchObject({
      amount: "4300.00",
      comparative: "0.00",
      change: "4300.00",
    });
    expect(total("grossProfit")).toMatchObject({
      amount: "5450.00",
      comparative: "2000.00",
      change: "3450.00",
    });
    expect(total("operatingExpenses")).toMatchObject({ amount: "2708.00", comparative: "500.00" });
    expect(total("netIncome")).toMatchObject({ amount: "3042.00", comparative: "1500.00" });
    // April against March: April has none, March has some, so April is grouped too.
    const april = pl(state, APRIL, { compare: "previousPeriod" });
    expect(april.profitAndLoss.totals.find((item) => item.key === "grossProfit")).toMatchObject({
      amount: "1000.00",
      comparative: "5450.00",
    });
    // April on its own has nothing to show under cost of goods sold.
    const alone = pl(state, APRIL);
    expect(alone.profitAndLoss.totals.some((item) => item.key === "grossProfit")).toBe(false);
  });

  test("each line's share of income includes the cost of goods sold and the gross profit", () => {
    const report = pl(shop().state, MARCH, { share: "income" });
    const share = (key: string) =>
      report.profitAndLoss.totals.find((item) => item.key === key)?.share;
    // 4,300.00 of 9,750.00: 430,000 x 1,000 / 975,000 = 441.03 tenths = 44.1%.
    expect(share("costOfGoodsSold")).toBe("44.1");
    // 5,450.00 of 9,750.00: 545,000 x 1,000 / 975,000 = 558.97 tenths = 55.9%.
    expect(share("grossProfit")).toBe("55.9");
    // 2,708.00 of 9,750.00: 277.74 tenths = 27.8%.
    expect(share("operatingExpenses")).toBe("27.8");
    // 3,042.00 of 9,750.00: 312.0 tenths = 31.2%.
    expect(share("netIncome")).toBe("31.2");
    // 3,200.50 of 9,750.00: 328.26 tenths = 32.8%.
    expect(report.profitAndLoss.rows.find((row) => row.code === "5000")?.share).toBe("32.8");
  });

  test("the tax line in force on the end date decides, so a past report reads as the book did then", () => {
    // Cost of labor goes on line 37 from April: in March it is an ordinary expense.
    const tags = taxLines([
      ["5000", "scheduleC.line36"],
      ["5100", "scheduleC.line37", "2026-04-01"],
    ]);
    const march = compileReports(shop().state, MARCH.asOf, { from: MARCH.from, tags });
    const group = (code: string) =>
      march.profitAndLoss.rows.find((row) => row.code === code)?.group ?? "expense";
    expect(group("5000")).toBe("costOfGoodsSold");
    expect(group("5100")).toBe("expense");
    const total = (key: string) =>
      march.profitAndLoss.totals.find((item) => item.key === key)?.amount;
    expect(total("costOfGoodsSold")).toBe("3200.50");
    // 9,750.00 - 3,200.50.
    expect(total("grossProfit")).toBe("6549.50");
    // 1,099.50 + 1,208.00 + 1,500.00.
    expect(total("operatingExpenses")).toBe("3807.50");
    expect(total("netIncome")).toBe("3042.00");
    // From April it is cost of goods sold, for the whole range the report covers.
    const quarter = compileReports(shop().state, APRIL.asOf, { from: MARCH.from, tags });
    expect(quarter.profitAndLoss.rows.find((row) => row.code === "5100")?.group).toBe(
      "costOfGoodsSold",
    );
  });

  test("a Form 1125-A or Form 1120-S cost of goods sold line counts, and an expense line does not", () => {
    const tags = taxLines([
      ["5000", "form1125A.line2"],
      ["5100", "form1120S.line2"],
      ["6000", "form1120S.line16"],
      ["6100", "form1120S.line11"],
    ]);
    const report = compileReports(shop().state, MARCH.asOf, { from: MARCH.from, tags });
    expect(report.profitAndLoss.rows.filter((row) => row.group).map((row) => row.code)).toEqual([
      "5000",
      "5100",
    ]);
  });

  test("the file lists cost of goods sold rows with their own type and every total in order", () => {
    const content = exportStatement(shop().state, {
      statement: "profit-loss",
      asOf: MARCH.asOf,
      from: MARCH.from,
      bookName: "J. Smith Goods",
      tags: SCHEDULE_C,
    }).content;
    const rows = content.split("\r\n").map((line) => line.split(","));
    const accounts = rows.filter((row) => /^\d{4}$/.test(row[1] ?? ""));
    expect(accounts.map((row) => [row[1], row[3], row[4]])).toEqual([
      ["4000", "income", "10000.00"],
      ["4100", "income", "-250.00"],
      ["5000", "costOfGoodsSold", "3200.50"],
      ["5100", "costOfGoodsSold", "1099.50"],
      ["4900", "gain", "300.00"],
      ["6000", "expense", "1208.00"],
      ["6100", "expense", "1500.00"],
    ]);
    const totals = rows.filter((row) => row[0] === "" && row[1] === "" && row[2]);
    expect(totals.map((row) => [row[2], row[4]])).toEqual([
      ["Total income", "9750.00"],
      ["Total cost of goods sold", "4300.00"],
      ["Gross profit", "5450.00"],
      ["Total gains", "300.00"],
      ["Total expenses", "2708.00"],
      ["Total cost of goods sold and expenses", "7008.00"],
      ["Total income and gains", "10050.00"],
      ["Net income", "3042.00"],
    ]);
  });
});

// ---- Every book the report tests use: the same figures, grouped or not -------------------------------

/** The scenario chart's cost of goods sold account, on the Schedule C purchases line. */
const SCENARIO_TAGS = taxLines([["5000", "scheduleC.line36"]]);

const cents = (value: string | undefined) => parseMoney(value ?? "0.00");

/** Grouping is a matter of where the lines sit: the figures are the same, and the group's totals add up. */
function sameFigures(plain: CoreReports, grouped: CoreReports, label: string): boolean {
  const a = plain.profitAndLoss;
  const b = grouped.profitAndLoss;
  expect(b.revenue, label).toBe(a.revenue);
  expect(b.expenses, label).toBe(a.expenses);
  expect(b.netIncome, label).toBe(a.netIncome);
  const strip = ({ group: _group, ...row }: ProfitLoss["rows"][number]) => row;
  const byId = (rows: ProfitLoss["rows"]) =>
    new Map(rows.map((row) => [row.accountId, strip(row)]));
  expect(byId(b.rows), label).toEqual(byId(a.rows));
  // The other statements do not read tax lines at all.
  expect(grouped.trialBalance, label).toEqual(plain.trialBalance);
  expect(grouped.balanceSheet, label).toEqual(plain.balanceSheet);
  expect(grouped.populationHash, label).toBe(plain.populationHash);
  const before = new Map(a.totals.map((total) => [total.key, total]));
  const after = new Map(b.totals.map((total) => [total.key, total]));
  const active = after.has("grossProfit");
  if (!active) {
    expect(b, label).toEqual(a);
    return false;
  }
  // Every total that was there still is, with the same figures (the expense total under a new label).
  for (const [key, total] of before) {
    const { label: _was, ...figures } = total;
    const { label: _now, ...again } = after.get(key) ?? { label: "" };
    expect(again, `${label} ${key}`).toEqual(figures);
  }
  for (const column of ["amount", "comparative"] as const) {
    if (column === "comparative" && plain.comparison === null) continue;
    const of = (key: string) => cents(after.get(key)?.[column]);
    const grouped = b.rows
      .filter((row) => row.group === "costOfGoodsSold")
      .reduce((sum, row) => sum + cents(row[column]), 0n);
    expect(of("costOfGoodsSold"), label).toBe(grouped);
    expect(of("grossProfit"), label).toBe(of("income") - of("costOfGoodsSold"));
    expect(of("operatingExpenses"), label).toBe(of("expense") - of("costOfGoodsSold"));
    expect(
      of("grossProfit") + of("gain") + of("unrealizedGain") - of("operatingExpenses"),
      label,
    ).toBe(of("netIncome"));
  }
  return true;
}

/** Every statement a report test reads of one state, with the tax lines and without. */
function checkState(state: BookState, name: string): number {
  const { firstDate, lastDate } = reportingWindow(state);
  const dates = [...new Set([lastDate, endOfMonth(addMonths(firstDate, 8)), firstDate])]
    .filter((date) => date >= firstDate && date <= lastDate)
    .sort();
  let grouped = 0;
  for (const asOf of dates) {
    const monthStart = `${asOf.slice(0, 7)}-01`;
    const quarter = addMonths(monthStart, -2);
    const variants = [
      {},
      { from: monthStart },
      { from: quarter >= firstDate ? quarter : firstDate, compare: "previousPeriod" as const },
      { compare: "previousYear" as const, share: "income" as const },
    ];
    for (const options of variants) {
      let plain: CoreReports;
      try {
        plain = compileReports(state, asOf, options);
      } catch {
        // A date or range the book cannot report on fails the same way with the tags.
        expect(() => compileReports(state, asOf, { ...options, tags: SCENARIO_TAGS })).toThrow();
        continue;
      }
      const label = `${name} ${asOf} ${JSON.stringify(options)}`;
      const tagged = compileReports(state, asOf, { ...options, tags: SCENARIO_TAGS });
      if (sameFigures(plain, tagged, label)) grouped++;
      // Tags that name no cost of goods sold line leave the statement exactly as it was.
      expect(compileReports(state, asOf, { ...options, tags: NONE }).profitAndLoss, label).toEqual(
        plain.profitAndLoss,
      );
    }
  }
  return grouped;
}

describe("net income is the same to the cent on every book the report tests use", () => {
  const RANDOM = [
    { seed: 1, steps: 120, every: 15 },
    { seed: 3, steps: 180, every: 20, years: 3 },
    { seed: 4, steps: 150, every: 25, firstYear: 2024 },
    { seed: 5, steps: 200, every: 25 },
    { seed: 8, steps: 30, every: 10, chainHead: false },
    { seed: 10, steps: 160, every: 20 },
  ];
  for (const scenario of RANDOM)
    test(`the random book of seed ${scenario.seed}`, () => {
      let grouped = 0;
      playRandomBook({
        ...scenario,
        onState: ({ state, step }) => {
          if (step % scenario.every === 0 || step === scenario.steps)
            grouped += checkState(state, `seed ${scenario.seed} step ${step}`);
        },
      });
      // The book bought goods to sell, so the group was shown somewhere.
      expect(grouped).toBeGreaterThan(0);
    });

  test("the three-year scenario of the statement tests, month by month", () => {
    const scenario = generate(7, { firstYear: 2024, years: 3 });
    expect(checkState(scenario.book.state, "three years")).toBeGreaterThan(0);
    // And every month end of it, on its own.
    let month = "2024-01-31";
    while (month <= "2026-12-31") {
      const plain = compileReports(scenario.book.state, month, { from: `${month.slice(0, 7)}-01` });
      const tagged = compileReports(scenario.book.state, month, {
        from: `${month.slice(0, 7)}-01`,
        tags: SCENARIO_TAGS,
      });
      sameFigures(plain, tagged, `three years ${month}`);
      month = endOfMonth(addMonths(`${month.slice(0, 7)}-01`, 1));
    }
  });
});
