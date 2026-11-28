import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApplicationHttp } from "../src/http.ts";
import { LocalBookService } from "../src/local.ts";
import {
  APPLICATION_API_VERSION,
  BUSINESS_PERMISSIONS,
  type BusinessPermission,
} from "../src/schema.ts";

/** Period-over-period variance checks read through the API: account swings, missing recurring payees,
 * unusual balances, threshold filtering, exact integer percentages, and first-period behaviour. */

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const work of cleanup.splice(0)) work();
});

const baseAccounts = [
  { code: "1000", name: "Operating cash", role: "asset", tags: { cashFlowClass: "cash" } },
  {
    code: "1050",
    name: "Stripe payouts in transit",
    role: "asset",
    tags: { roleKey: "payouts.in-transit", cashFlowClass: "operating" },
  },
  { code: "1500", name: "Accumulated depreciation", role: "asset" },
  { code: "2000", name: "Business card", role: "liability", tags: { cashFlowClass: "operating" } },
  { code: "3000", name: "Owner capital", role: "equity", tags: { cashFlowClass: "financing" } },
  { code: "4000", name: "Sales", role: "income" },
  { code: "5000", name: "Rent", role: "expense" },
  { code: "5100", name: "Software", role: "expense" },
  { code: "5200", name: "Contract labor", role: "expense" },
  { code: "5300", name: "Office supplies", role: "expense" },
];

type Line = readonly [account: string, debit: string, credit: string];

async function fixture(overrides: Record<string, unknown> = {}) {
  const directory = mkdtempSync(join(tmpdir(), "rastrata-reports-variance-"));
  const service = await LocalBookService.open(join(directory, "book.sqlite"));
  cleanup.push(() => {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const call = async (
    name: string,
    input: unknown = {},
    operationId?: string,
    permissions: readonly BusinessPermission[] = BUSINESS_PERMISSIONS,
  ) => {
    const http = new ApplicationHttp(service, { bookId: service.bookId, permissions });
    const response = await http.fetch(
      new Request(`http://127.0.0.1:4010/v1/${name}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: APPLICATION_API_VERSION,
          bookId: "local-book",
          input,
          ...(operationId ? { operationId } : {}),
        }),
      }),
    );
    return { status: response.status, text: await response.text() };
  };
  const json = async (...args: Parameters<typeof call>) => {
    const reply = await call(...args);
    return { status: reply.status, body: JSON.parse(reply.text), text: reply.text };
  };
  const post = async (date: string, lines: readonly Line[], narration: string) => {
    const draft = await json(
      "drafts.create",
      {
        data: {
          date,
          reference: narration.slice(0, 40),
          narration,
          lines: lines.map(([accountId, debit, credit]) => ({ accountId, debit, credit })),
        },
      },
      crypto.randomUUID(),
    );
    expect(draft.status, draft.text).toBe(200);
    const planId = crypto.randomUUID();
    const prepared = await json(
      "journal.prepare",
      { draftId: draft.body.data.id, expectedVersion: draft.body.data.version },
      planId,
    );
    const committed = await json("operations.commit", {
      planId,
      planHash: prepared.body.data.planHash,
    });
    expect(committed.body.data.disposition, committed.text).toBe("committed");
    return draft.body.data.id as string;
  };
  const savePayee = async (name: string, words: string[], retired = false) => {
    const reply = await json("payees.save", { name, words, retired }, crypto.randomUUID());
    expect(reply.status, reply.text).toBe(200);
    return reply.body.data.payee.id as string;
  };
  const variance = async (input: Record<string, unknown>) => {
    const reply = await json("reports.variance", input);
    expect(reply.status, reply.text).toBe(200);
    return reply.body.data;
  };

  const setup = {
    name: "Willow Lane Studio",
    currency: "USD",
    fiscalYear: 2026,
    fiscalYearStartMonth: 1,
    basis: "cash",
    periodModel: "monthly",
    accounts: baseAccounts,
    ...overrides,
  };
  expect((await json("book.setup", setup, crypto.randomUUID())).body.ok).toBe(true);
  return { call, json, post, savePayee, variance };
}

test("flags material swings with exact integer percentages, skips minor noise, and classifies kinds", async () => {
  const f = await fixture();
  // Seed capital and January activity
  await f.post(
    "2026-01-02",
    [
      ["1000", "20000.00", ""],
      ["3000", "", "20000.00"],
    ],
    "Owner funding",
  );
  // Sales: 2000.00 -> 3000.00 (+50.0%, +1000.00) -> increase
  await f.post(
    "2026-01-10",
    [
      ["1000", "2000.00", ""],
      ["4000", "", "2000.00"],
    ],
    "Client invoice Jan",
  );
  // Rent: 1000.00 -> 1050.00 (+5.0%, +50.00) -> below both thresholds, skipped
  await f.post(
    "2026-01-12",
    [
      ["5000", "1000.00", ""],
      ["1000", "", "1000.00"],
    ],
    "Oak Properties Jan",
  );
  // Software: 800.00 -> 0.00 (-100.0%, -800.00) -> dropped
  await f.post(
    "2026-01-15",
    [
      ["5100", "800.00", ""],
      ["1000", "", "800.00"],
    ],
    "Annual software Jan",
  );
  // Office supplies: 400.00 -> -300.00 (refund) -> sign_flip
  await f.post(
    "2026-01-20",
    [
      ["5300", "400.00", ""],
      ["1000", "", "400.00"],
    ],
    "Monitor purchase",
  );

  // February activity
  await f.post(
    "2026-02-10",
    [
      ["1000", "3000.00", ""],
      ["4000", "", "3000.00"],
    ],
    "Client invoice Feb",
  );
  await f.post(
    "2026-02-12",
    [
      ["5000", "1050.00", ""],
      ["1000", "", "1050.00"],
    ],
    "Oak Properties Feb",
  );
  // Contract labor: 0.00 -> 1250.00 -> new (changePercent null)
  await f.post(
    "2026-02-18",
    [
      ["5200", "1250.00", ""],
      ["1000", "", "1250.00"],
    ],
    "Design contractor",
  );
  // Refund on supplies -> -300.00 (change -700.00, -175.0%) -> sign_flip
  await f.post(
    "2026-02-22",
    [
      ["1000", "300.00", ""],
      ["5300", "", "300.00"],
    ],
    "Monitor return refund",
  );

  // Default from resolves to 2026-02-01 for monthly book
  const report = await f.variance({ asOf: "2026-02-28" });
  expect(report.periodStart).toBe("2026-02-01");
  expect(report.asOf).toBe("2026-02-28");
  expect(report.comparison).toMatchObject({
    kind: "previousPeriod",
    periodStart: "2026-01-01",
    asOf: "2026-01-31",
  });
  expect(report.thresholds).toEqual({ minAmount: "250.00", minPercent: 25 });

  const pl = report.accounts.filter(
    (row: { statement: string }) => row.statement === "profit-loss",
  );
  // Sorted largest |change| first: Contract labor (1250), Sales (1000), Software (-800), Office supplies (-700)
  expect(pl.map((row: { code: string }) => row.code)).toEqual(["5200", "4000", "5100", "5300"]);
  expect(pl[0]).toMatchObject({
    code: "5200",
    current: "1250.00",
    prior: "0.00",
    change: "1250.00",
    changePercent: null,
    kind: "new",
  });
  expect(pl[1]).toMatchObject({
    code: "4000",
    current: "3000.00",
    prior: "2000.00",
    change: "1000.00",
    changePercent: "50.0",
    kind: "increase",
  });
  expect(pl[2]).toMatchObject({
    code: "5100",
    current: "0.00",
    prior: "800.00",
    change: "-800.00",
    changePercent: "-100.0",
    kind: "dropped",
  });
  expect(pl[3]).toMatchObject({
    code: "5300",
    current: "-300.00",
    prior: "400.00",
    change: "-700.00",
    changePercent: "-175.0",
    kind: "sign_flip",
  });
  // Rent moved by only $50 (+5.0%), so it is omitted
  expect(pl.some((row: { code: string }) => row.code === "5000")).toBe(false);

  // Tightening thresholds surfaces Rent with exact 5.0%
  const sensitive = await f.variance({ asOf: "2026-02-28", minAmount: "25.00", minPercent: 5 });
  const rent = sensitive.accounts.find((row: { code: string }) => row.code === "5000");
  expect(rent).toMatchObject({ change: "50.00", changePercent: "5.0", kind: "increase" });
});

test("detects missing recurring payees across the prior two months and ignores retired or one-off payees", async () => {
  const f = await fixture();
  await f.savePayee("Oak Properties", ["oak properties"]);
  await f.savePayee("Northwind Retainer", ["northwind retainer"]);
  await f.savePayee("Small SaaS", ["small saas"]);
  await f.savePayee("Old Vendor", ["old vendor"], true);
  await f.savePayee("One-off Shop", ["one-off shop"]);

  // Capital
  await f.post(
    "2026-01-01",
    [
      ["1000", "25000.00", ""],
      ["3000", "", "25000.00"],
    ],
    "Capital",
  );
  // Jan + Feb recurring rent ($750 and $850 -> average $800.00), missing in March
  for (const [date, amt] of [
    ["2026-01-05", "750.00"],
    ["2026-02-05", "850.00"],
  ] as const) {
    await f.post(
      date,
      [
        ["5000", amt, ""],
        ["1000", "", amt],
      ],
      "Oak Properties rent",
    );
  }
  // Jan + Feb recurring income ($1200 each), missing in March
  for (const date of ["2026-01-10", "2026-02-10"]) {
    await f.post(
      date,
      [
        ["1000", "1200.00", ""],
        ["4000", "", "1200.00"],
      ],
      "Northwind Retainer monthly",
    );
  }
  // Jan + Feb small SaaS ($20 each) -> below default $250 minAmount
  for (const date of ["2026-01-12", "2026-02-12"]) {
    await f.post(
      date,
      [
        ["5100", "20.00", ""],
        ["1000", "", "20.00"],
      ],
      "Small SaaS plan",
    );
  }
  // Retired vendor paid in Jan + Feb -> ignored
  for (const date of ["2026-01-14", "2026-02-14"]) {
    await f.post(
      date,
      [
        ["5200", "500.00", ""],
        ["1000", "", "500.00"],
      ],
      "Old Vendor invoice",
    );
  }
  // One-off shop only in Feb -> ignored (not 2 consecutive prior months)
  await f.post(
    "2026-02-20",
    [
      ["5300", "600.00", ""],
      ["1000", "", "600.00"],
    ],
    "One-off Shop gear",
  );
  // March has unrelated spend so March is active
  await f.post(
    "2026-03-15",
    [
      ["5300", "100.00", ""],
      ["1000", "", "100.00"],
    ],
    "Office pens",
  );

  const report = await f.variance({ asOf: "2026-03-31" });
  expect(report.missingPayees).toHaveLength(2);
  // Sorted by priorAverage descending: Northwind Retainer ($1200) then Oak Properties ($800)
  expect(report.missingPayees[0]).toMatchObject({
    name: "Northwind Retainer",
    direction: "received",
    priorAverage: "1200.00",
    lastAmount: "1200.00",
    lastMonth: "2026-02",
    monthsPresent: 2,
  });
  expect(report.missingPayees[1]).toMatchObject({
    name: "Oak Properties",
    direction: "spent",
    priorAverage: "800.00",
    lastAmount: "850.00",
    lastMonth: "2026-02",
    monthsPresent: 2,
  });
});

test("flags unusual negative balances and open clearing balances while ignoring contra accounts", async () => {
  const f = await fixture();
  // Credit operating cash below zero (-400), leave payouts.in-transit open (150), and post normal contra credit (-600)
  await f.post(
    "2026-01-10",
    [
      ["5000", "400.00", ""],
      ["1000", "", "400.00"],
    ],
    "Overdrawn expense",
  );
  await f.post(
    "2026-01-15",
    [
      ["1050", "150.00", ""],
      ["4000", "", "150.00"],
    ],
    "Pending Stripe payout",
  );
  await f.post(
    "2026-01-20",
    [
      ["5300", "600.00", ""],
      ["1500", "", "600.00"],
    ],
    "Depreciation entry",
  );

  const report = await f.variance({ asOf: "2026-01-31" });
  // January is first month of calendar -> comparison unavailable warning, no swings
  expect(report.comparison).toBeNull();
  expect(report.accounts).toEqual([]);
  expect(report.warnings.some((w: { code: string }) => w.code === "comparison_unavailable")).toBe(
    true,
  );
  // Unusual balances still run in Month 1!
  expect(report.unusualBalances).toHaveLength(2);
  expect(report.unusualBalances[0]).toMatchObject({
    code: "1000",
    balance: "-400.00",
    kind: "unusual_side",
  });
  expect(report.unusualBalances[1]).toMatchObject({
    code: "1050",
    balance: "150.00",
    kind: "clearing_balance",
  });
  // Accumulated depreciation (contra account) is not falsely flagged
  expect(report.unusualBalances.some((row: { code: string }) => row.code === "1500")).toBe(false);
});

test("skips period-over-period swings on first active month and supports quarterly books and prior-year comparisons", async () => {
  const f = await fixture({ periodModel: "quarterly", calendarThrough: 2027 });
  // Nothing posted in Q1 2026 -> first active quarter is Q2 2026
  await f.post(
    "2026-04-10",
    [
      ["1000", "5000.00", ""],
      ["4000", "", "5000.00"],
    ],
    "Q2 2026 sales",
  );
  const firstActive = await f.variance({ asOf: "2026-06-30" });
  expect(firstActive.periodStart).toBe("2026-04-01");
  expect(firstActive.comparison).toBeNull();
  expect(firstActive.accounts).toEqual([]);
  expect(firstActive.warnings.some((w: { code: string }) => w.code === "no_prior_activity")).toBe(
    true,
  );

  // Q2 2027 compared to previousYear (Q2 2026)
  await f.post(
    "2027-04-15",
    [
      ["1000", "8000.00", ""],
      ["4000", "", "8000.00"],
    ],
    "Q2 2027 sales",
  );
  const yoy = await f.variance({ asOf: "2027-06-30", compare: "previousYear" });
  expect(yoy.periodStart).toBe("2027-04-01");
  expect(yoy.comparison).toMatchObject({
    kind: "previousYear",
    periodStart: "2026-04-01",
    asOf: "2026-06-30",
  });
  const sales = yoy.accounts.find((row: { code: string }) => row.code === "4000");
  expect(sales).toMatchObject({
    current: "8000.00",
    prior: "5000.00",
    change: "3000.00",
    changePercent: "60.0",
    kind: "increase",
  });
});

test("respects read permission, basis check, and pinned revisions", async () => {
  const f = await fixture();
  await f.post(
    "2026-01-10",
    [
      ["1000", "1000.00", ""],
      ["4000", "", "1000.00"],
    ],
    "Jan sale",
  );
  await f.post(
    "2026-02-10",
    [
      ["1000", "1500.00", ""],
      ["4000", "", "1500.00"],
    ],
    "Feb sale 1",
  );
  const before = await f.variance({ asOf: "2026-02-28" });
  await f.post(
    "2026-02-20",
    [
      ["1000", "2000.00", ""],
      ["4000", "", "2000.00"],
    ],
    "Feb sale 2",
  );
  const pinned = await f.variance({ asOf: "2026-02-28", revision: before.bookRevision });
  expect(pinned.accounts).toEqual(before.accounts);

  // Read-only token is allowed
  const readOnly = await f.json("reports.variance", { asOf: "2026-02-28" }, undefined, ["read"]);
  expect(readOnly.status).toBe(200);

  // Wrong basis is refused
  const badBasis = await f.json("reports.variance", { asOf: "2026-02-28", basis: "accrual" });
  expect(badBasis.status).toBe(409);
  expect(badBasis.body.error.code).toBe("basis_unavailable");
});
