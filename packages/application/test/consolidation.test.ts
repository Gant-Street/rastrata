import { afterEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApplicationHttp } from "../src/http.ts";
import { LocalBookService } from "../src/local.ts";
import { APPLICATION_API_VERSION, BUSINESS_PERMISSIONS } from "../src/schema.ts";

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

async function openCompany(
  name: string,
  extraAccounts: readonly {
    code: string;
    name: string;
    role: string;
    tags?: { taxLine?: string; roleKey?: string; cashFlowClass?: string };
  }[] = [],
) {
  const dir = mkdtempSync(join(tmpdir(), "rastrata-cons-"));
  const service = await LocalBookService.open(join(dir, "book.sqlite"), {
    now: () => new Date("2026-06-15T12:00:00Z"),
  });
  const http = new ApplicationHttp(service, {
    bookId: service.bookId,
    permissions: BUSINESS_PERMISSIONS,
  });
  cleanups.push(() => {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  });

  async function call<T = Record<string, unknown>>(
    operation: string,
    input: Record<string, unknown>,
    write = false,
  ) {
    const res = await http.fetch(
      new Request(`http://127.0.0.1:4010/v1/${operation}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: APPLICATION_API_VERSION,
          bookId: service.bookId,
          ...(write ? { operationId: randomUUID() } : {}),
          input,
        }),
      }),
    );
    const body = (await res.json()) as { ok: boolean; data: T; error?: unknown };
    return { status: res.status, body };
  }

  const setup = await call(
    "book.setup",
    {
      name,
      currency: "USD",
      fiscalYear: 2026,
      periodModel: "monthly",
      accounts: [
        { code: "1000", name: "Checking", role: "asset" },
        { code: "3000", name: "Owner Equity", role: "equity" },
        { code: "4000", name: "Client Revenue", role: "income" },
        { code: "6000", name: "Operating Expenses", role: "expense" },
        ...extraAccounts,
      ],
    },
    true,
  );
  expect(setup.status).toBe(200);
  const accountsRes = await call<{ accounts: { code: string; id: string }[] }>("accounts.list", {});
  const byCode = new Map<string, string>(accountsRes.body.data.accounts.map((a) => [a.code, a.id]));
  const accountIdFor = (code: string): string => {
    const id = byCode.get(code);
    if (!id) throw new Error(`Missing account ${code}`);
    return id;
  };

  async function post(
    date: string,
    description: string,
    debitCode: string,
    creditCode: string,
    amount: string,
  ) {
    const res = await call(
      "journal.post",
      {
        data: {
          date,
          narration: description,
          reference: "",
          lines: [
            { accountId: accountIdFor(debitCode), debit: amount, credit: "0.00" },
            { accountId: accountIdFor(creditCode), debit: "0.00", credit: amount },
          ],
        },
      },
      true,
    );
    expect(res.status).toBe(200);
  }

  return { service, call, byCode, post };
}

describe("consolidation slice", () => {
  test("reading consolidation groups on a fresh book does not create app_consolidation_groups", async () => {
    const company = await openCompany("Fresh LLC");
    const groupsRes = await company.call<{ groups: unknown[] }>("consolidation.groups", {});
    expect(groupsRes.status).toBe(200);
    expect(groupsRes.body.data.groups).toEqual([]);
    const table = company.service.store
      .query(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'app_consolidation_groups'",
      )
      .get();
    expect(table).toBeNull();
  });

  test("compiles verified Consolidated P&L and Balance Sheet across 3 LLCs with intercompany eliminations", async () => {
    const holding = await openCompany("Holding LLC", [
      { code: "1450", name: "Due from SaaS LLC", role: "asset" },
      { code: "4100", name: "Management Fee Income", role: "income" },
    ]);
    const studio = await openCompany("Studio LLC", [
      { code: "6150", name: "Management Fees", role: "expense" },
    ]);
    const saas = await openCompany("SaaS LLC", [
      { code: "2450", name: "Due to Holding LLC", role: "liability" },
    ]);

    // Holding LLC: $50,000 equity, $10,000 management fee charged to Studio, $15,000 loan to SaaS.
    await holding.post("2026-01-05", "Owner funding", "1000", "3000", "50000.00");
    await holding.post("2026-02-10", "Management fee from Studio LLC", "1000", "4100", "10000.00");
    await holding.post("2026-02-15", "Intercompany loan to SaaS LLC", "1450", "1000", "15000.00");

    // Studio LLC: $40,000 external client revenue, $10,000 management fee to Holding, $5,000 expenses.
    await studio.post("2026-02-01", "Client project", "1000", "4000", "40000.00");
    await studio.post("2026-02-10", "Management fee to Holding LLC", "6150", "1000", "10000.00");
    await studio.post("2026-02-20", "Software", "6000", "1000", "5000.00");

    // SaaS LLC: $15,000 loan from Holding, $25,000 subscription revenue, $4,000 hosting expenses.
    await saas.post("2026-02-15", "Intercompany loan from Holding LLC", "1000", "2450", "15000.00");
    await saas.post("2026-03-01", "SaaS subscriptions", "1000", "4000", "25000.00");
    await saas.post("2026-03-10", "Hosting", "6000", "1000", "4000.00");

    // Export pinned source snapshots from each LLC.
    const sHolding = await holding.call("consolidation.source", {
      from: "2026-01-01",
      asOf: "2026-03-31",
      workspaceId: "wsp-holding",
      name: "Holding LLC",
    });
    const sStudio = await studio.call("consolidation.source", {
      from: "2026-01-01",
      asOf: "2026-03-31",
      workspaceId: "wsp-studio",
      name: "Studio LLC",
    });
    const sSaas = await saas.call("consolidation.source", {
      from: "2026-01-01",
      asOf: "2026-03-31",
      workspaceId: "wsp-saas",
      name: "SaaS LLC",
    });
    expect(sHolding.status).toBe(200);
    expect(sStudio.status).toBe(200);
    expect(sSaas.status).toBe(200);
    expect(sHolding.body.data.trialBalanceZero).toBe(true);
    expect(sStudio.body.data.trialBalanceZero).toBe(true);
    expect(sSaas.body.data.trialBalanceZero).toBe(true);

    // Save group with auto-matched intercompany eliminations.
    const saved = await holding.call<{ eliminations: unknown[] }>(
      "consolidation.saveGroup",
      {
        name: "All LLCs",
        members: [
          { workspaceId: "wsp-holding", name: "Holding LLC" },
          { workspaceId: "wsp-studio", name: "Studio LLC" },
          { workspaceId: "wsp-saas", name: "SaaS LLC" },
        ],
        eliminations: [
          {
            id: "elim-mgmt-fee",
            description: "Eliminate intercompany management fee",
            debitWorkspaceId: "wsp-holding",
            debitAccountCode: "4100",
            creditWorkspaceId: "wsp-studio",
            creditAccountCode: "6150",
            amount: null, // auto-match!
          },
          {
            id: "elim-ic-loan",
            description: "Eliminate intercompany loan",
            debitWorkspaceId: "wsp-saas",
            debitAccountCode: "2450",
            creditWorkspaceId: "wsp-holding",
            creditAccountCode: "1450",
            amount: null, // auto-match!
          },
        ],
      },
      true,
    );
    expect(saved.status).toBe(200);
    const groups = await holding.call<{ groups: unknown[] }>("consolidation.groups", {});
    expect(groups.body.data.groups.length).toBe(1);

    // Compile consolidated statements through the kernel's compileConsolidation().
    const compiled = await holding.call<{
      verified: boolean;
      appliedEliminations: unknown[];
      profitLoss: {
        income: { consolidatedTotal: string };
        expenses: { consolidatedTotal: string };
        netIncomeConsolidated: string;
      };
      balanceSheet: {
        assets: { consolidatedTotal: string };
        liabilities: { consolidatedTotal: string };
        equity: { consolidatedTotal: string };
        balances: boolean;
      };
    }>("consolidation.compile", {
      from: "2026-01-01",
      asOf: "2026-03-31",
      groupName: "All LLCs",
      sources: [sHolding.body.data, sStudio.body.data, sSaas.body.data],
      eliminations: saved.body.data.eliminations,
    });
    expect(compiled.status).toBe(200);
    const out = compiled.body.data;
    expect(out.verified).toBe(true);
    expect(out.appliedEliminations.length).toBe(2);

    // Consolidated revenue = $40k (Studio) + $25k (SaaS) = $65,000.00 (Holding's $10k fee eliminated!).
    expect(out.profitLoss.income.consolidatedTotal).toBe("65000.00");
    // Consolidated expenses = $5k (Studio) + $4k (SaaS) = $9,000.00 (Studio's $10k fee eliminated!).
    expect(out.profitLoss.expenses.consolidatedTotal).toBe("9000.00");
    // Consolidated Net Income = $56,000.00.
    expect(out.profitLoss.netIncomeConsolidated).toBe("56000.00");

    // Consolidated Balance Sheet:
    // Cash = 45k (Holding) + 25k (Studio) + 36k (SaaS) = 106,000.00.
    // Intercompany $15k loan eliminated -> Total Assets = 106,000.00, Total Liabilities = 0.00.
    // Total Equity = 50k Owner Equity + 56k Net Income = 106,000.00.
    expect(out.balanceSheet.assets.consolidatedTotal).toBe("106000.00");
    expect(out.balanceSheet.liabilities.consolidatedTotal).toBe("0.00");
    expect(out.balanceSheet.equity.consolidatedTotal).toBe("106000.00");
    expect(out.balanceSheet.balances).toBe(true);
  });

  test("a business's cost of goods sold gets its own section and gross profit, and net income does not move", async () => {
    // The shop's purchases account is on Schedule C line 36, as the template puts it.
    const shop = await openCompany("Shop LLC", [
      {
        code: "5000",
        name: "Cost of goods sold: Purchases",
        role: "expense",
        tags: { taxLine: "scheduleC.line36" },
      },
    ]);
    const studio = await openCompany("Studio LLC");
    await shop.post("2026-02-01", "Sales", "1000", "4000", "20000.00");
    await shop.post("2026-02-03", "Stock", "5000", "1000", "8000.00");
    await shop.post("2026-02-05", "Rent", "6000", "1000", "2000.00");
    await studio.post("2026-02-01", "Client project", "1000", "4000", "10000.00");
    await studio.post("2026-02-10", "Software", "6000", "1000", "1000.00");
    const range = { from: "2026-01-01", asOf: "2026-03-31" };
    type Source = { accounts: { code: string; costOfGoodsSold?: boolean }[] };
    const sShop = await shop.call<Source>("consolidation.source", {
      ...range,
      workspaceId: "shop",
    });
    const sStudio = await studio.call<Source>("consolidation.source", {
      ...range,
      workspaceId: "studio",
    });
    expect(sShop.body.data.accounts.find((a) => a.code === "5000")?.costOfGoodsSold).toBe(true);
    expect(
      sShop.body.data.accounts.find((a) => a.code === "6000")?.costOfGoodsSold,
    ).toBeUndefined();
    type Section = { consolidatedTotal: string; rows: { code: string }[] };
    type Compiled = {
      compilationHash: string;
      profitLoss: {
        income: Section;
        costOfGoodsSold?: Section;
        grossProfitByEntity?: { workspaceId: string; amount: string }[];
        grossProfitConsolidated?: string;
        expenses: Section;
        netIncomeByEntity: { workspaceId: string; amount: string }[];
        netIncomeConsolidated: string;
      };
      balanceSheet: unknown;
    };
    const compile = (sources: unknown[]) =>
      shop.call<Compiled>("consolidation.compile", { ...range, sources });
    const grouped = (await compile([sShop.body.data, sStudio.body.data])).body.data.profitLoss;
    expect(grouped.income.consolidatedTotal).toBe("30000.00");
    expect(grouped.costOfGoodsSold?.rows.map((row) => row.code)).toEqual(["5000"]);
    expect(grouped.costOfGoodsSold?.consolidatedTotal).toBe("8000.00");
    // 30,000.00 of income less 8,000.00: the shop's 12,000.00 and the studio's 10,000.00.
    expect(grouped.grossProfitConsolidated).toBe("22000.00");
    expect(grouped.grossProfitByEntity?.map((cell) => cell.amount)).toEqual([
      "12000.00",
      "10000.00",
    ]);
    // Rent 2,000.00 and software 1,000.00.
    expect(grouped.expenses.consolidatedTotal).toBe("3000.00");
    expect(grouped.netIncomeConsolidated).toBe("19000.00");
    expect(grouped.netIncomeByEntity.map((cell) => cell.amount)).toEqual(["10000.00", "9000.00"]);

    // The same books read without the mark: every expense under Expenses, and the same net income.
    const strip = (source: Source) => ({
      ...source,
      accounts: source.accounts.map(({ costOfGoodsSold: _mark, ...account }) => account),
    });
    const plain = (await compile([strip(sShop.body.data), sStudio.body.data])).body.data.profitLoss;
    expect(plain.costOfGoodsSold).toBeUndefined();
    expect(plain.expenses.consolidatedTotal).toBe("11000.00");
    expect(plain.netIncomeConsolidated).toBe(grouped.netIncomeConsolidated);
    expect(plain.netIncomeByEntity).toEqual(grouped.netIncomeByEntity);
  });

  test("Stripe's payouts on the way are listed under Stripe for every business, and every figure is as it was", async () => {
    // The connection's accounts, as a book made from the template has them. The payouts account has the lower code,
    // so listing it under Stripe moves it.
    const stripe = [
      {
        code: "1050",
        name: "Stripe payouts on the way",
        role: "asset",
        tags: { roleKey: "payouts.in-transit", cashFlowClass: "cash" },
      },
      { code: "1100", name: "Stripe", role: "asset", tags: { roleKey: "stripe.balance" } },
    ];
    const bakery = await openCompany("Bakery LLC", stripe);
    const catering = await openCompany("Catering LLC", stripe);
    const studio = await openCompany("Studio LLC");
    await bakery.post("2026-02-27", "Payout sent", "1050", "4000", "1250.00");
    await catering.post("2026-02-27", "Payout sent", "1050", "4000", "380.40");
    await catering.post("2026-02-03", "Client project", "1000", "4000", "2000.00");
    await studio.post("2026-02-01", "Client project", "1000", "4000", "10000.00");
    const range = { from: "2026-01-01", asOf: "2026-03-31" };
    type Source = { accounts: { id: string; code: string; detailOf?: string }[] };
    const source = async (company: typeof bakery, workspaceId: string) =>
      (await company.call<Source>("consolidation.source", { ...range, workspaceId })).body.data;
    const sources = [
      await source(bakery, "bakery"),
      await source(catering, "catering"),
      await source(studio, "studio"),
    ];
    // Each business says which of its accounts the payouts are listed under, by its own id.
    const [sBakery] = sources;
    const idOf = (code: string) => sBakery?.accounts.find((a) => a.code === code)?.id;
    expect(sBakery?.accounts.find((a) => a.code === "1050")?.detailOf).toBe(idOf("1100"));
    expect(sBakery?.accounts.filter((a) => a.detailOf !== undefined)).toHaveLength(1);
    type Row = {
      code: string;
      name: string;
      detailOf?: string;
      byEntity: { amount: string }[];
      consolidated: string;
    };
    type Section = { rows: Row[]; byEntityTotal: unknown; consolidatedTotal: string };
    type Compiled = {
      balanceSheet: {
        assets: Section;
        liabilities: Section;
        equity: Section;
        liabilitiesAndEquityConsolidated: string;
        balances: boolean;
      };
    };
    const compile = async (from: unknown[]) =>
      (await bakery.call<Compiled>("consolidation.compile", { ...range, sources: from })).body.data;
    const grouped = (await compile(sources)).balanceSheet;
    expect(
      grouped.assets.rows.map((row) => [
        row.code,
        row.name,
        row.detailOf ?? null,
        ...row.byEntity.map((cell) => cell.amount),
        row.consolidated,
      ]),
    ).toEqual([
      ["1000", "Checking", null, "0.00", "2000.00", "10000.00", "12000.00"],
      // Stripe holds nothing itself and is kept above its payouts, so the detail line never stands alone.
      ["1100", "Stripe", null, "0.00", "0.00", "0.00", "0.00"],
      ["1050", "Stripe payouts on the way", "Stripe", "1250.00", "380.40", "0.00", "1630.40"],
    ]);
    // The same books read without the marks: the payouts in chart order, Stripe left out at 0.00, and every total
    // and every account's figures the same.
    const strip = (from: Source) => ({
      ...from,
      accounts: from.accounts.map(({ detailOf: _mark, ...account }) => account),
    });
    const plain = (await compile(sources.map(strip))).balanceSheet;
    expect(plain.assets.rows.map((row) => [row.code, row.detailOf ?? null])).toEqual([
      ["1000", null],
      ["1050", null],
    ]);
    const figures = (section: Section) =>
      Object.fromEntries(
        section.rows
          .filter((row) => row.consolidated !== "0.00")
          .map((row) => [row.code, row.byEntity.map((cell) => cell.amount)]),
      );
    expect(figures(grouped.assets)).toEqual(figures(plain.assets));
    for (const key of ["assets", "liabilities", "equity"] as const) {
      expect(grouped[key].consolidatedTotal).toBe(plain[key].consolidatedTotal);
      expect(grouped[key].byEntityTotal).toEqual(plain[key].byEntityTotal);
    }
    expect(grouped.assets.consolidatedTotal).toBe("13630.40");
    expect(grouped.liabilitiesAndEquityConsolidated).toBe(plain.liabilitiesAndEquityConsolidated);
    expect(grouped.balances).toBe(true);

    // Once the payouts reach the bank, both lines are empty and neither is listed.
    await bakery.post("2026-03-02", "Payout arrived", "1000", "1050", "1250.00");
    await catering.post("2026-03-02", "Payout arrived", "1000", "1050", "380.40");
    const settled = (
      await compile([
        await source(bakery, "bakery"),
        await source(catering, "catering"),
        await source(studio, "studio"),
      ])
    ).balanceSheet;
    expect(settled.assets.rows.map((row) => row.code)).toEqual(["1000"]);
  });

  test("a cost of goods sold account with nothing in the period leaves the statement as it was, gains in income", async () => {
    const shop = await openCompany("Shop LLC", [
      {
        code: "5000",
        name: "Cost of goods sold: Purchases",
        role: "expense",
        tags: { taxLine: "scheduleC.line36" },
      },
      { code: "4900", name: "Gain on sale of equipment", role: "gain" },
    ]);
    await shop.post("2026-02-01", "Sales", "1000", "4000", "20000.00");
    await shop.post("2026-02-05", "Rent", "6000", "1000", "2000.00");
    await shop.post("2026-02-07", "Sold the old oven", "1000", "4900", "700.00");
    const range = { from: "2026-01-01", asOf: "2026-03-31" };
    const source = (
      await shop.call<{ accounts: { costOfGoodsSold?: boolean }[] }>("consolidation.source", range)
    ).body.data;
    expect(source.accounts.some((account) => account.costOfGoodsSold === true)).toBe(true);
    const stripped = {
      ...source,
      accounts: source.accounts.map(({ costOfGoodsSold: _mark, ...account }) => account),
    };
    const compile = async (sources: unknown[]) => {
      const res = await shop.call<Record<string, unknown>>("consolidation.compile", {
        ...range,
        sources,
      });
      expect(res.status).toBe(200);
      return res.body.data;
    };
    // Byte for byte what it was, the kernel's compilation hash included.
    const compiled = await compile([source]);
    expect(compiled).toEqual(await compile([stripped]));
    // The gain stays in income, where it always was on a statement with no gross profit.
    const profitLoss = compiled.profitLoss as {
      income: { rows: { code: string }[]; consolidatedTotal: string };
      gains?: unknown;
    };
    expect(profitLoss.income.rows.map((row) => row.code)).toEqual(["4000", "4900"]);
    expect(profitLoss.income.consolidatedTotal).toBe("20700.00");
    expect(profitLoss.gains).toBeUndefined();
  });

  test("gains sit after gross profit, apart from income, for each business, the eliminations and the group", async () => {
    const cost = {
      code: "5000",
      name: "Cost of goods sold: Purchases",
      role: "expense",
      tags: { taxLine: "scheduleC.line36" },
    };
    const gain = { code: "4900", name: "Gain on sale of equipment", role: "gain" };
    const shop = await openCompany("Shop LLC", [cost, gain]);
    const kitchen = await openCompany("Kitchen LLC", [cost, gain]);
    // The shop: 20,000.00 of sales, 8,000.00 of stock, a 1,500.00 gain and 2,000.00 of rent.
    await shop.post("2026-02-01", "Sales", "1000", "4000", "20000.00");
    await shop.post("2026-02-03", "Stock", "5000", "1000", "8000.00");
    await shop.post("2026-02-04", "Sold the old van", "1000", "4900", "1500.00");
    await shop.post("2026-02-05", "Rent", "6000", "1000", "2000.00");
    // The kitchen: 12,000.00 of sales, 3,000.00 of food, a 500.00 gain and 1,000.00 of software.
    await kitchen.post("2026-02-01", "Catering", "1000", "4000", "12000.00");
    await kitchen.post("2026-02-03", "Food", "5000", "1000", "3000.00");
    await kitchen.post("2026-02-04", "Sold the old oven", "1000", "4900", "500.00");
    await kitchen.post("2026-02-10", "Software", "6000", "1000", "1000.00");
    const range = { from: "2026-01-01", asOf: "2026-03-31" };
    type Source = { netIncome: string; accounts: { costOfGoodsSold?: boolean }[] };
    const sShop = (
      await shop.call<Source>("consolidation.source", { ...range, workspaceId: "shop" })
    ).body.data;
    const sKitchen = (
      await kitchen.call<Source>("consolidation.source", { ...range, workspaceId: "kitchen" })
    ).body.data;
    type Section = {
      rows: { code: string }[];
      byEntityTotal: { amount: string }[];
      eliminationTotal: string;
      consolidatedTotal: string;
    };
    type ProfitLoss = {
      income: Section;
      costOfGoodsSold?: Section;
      grossProfitByEntity?: { amount: string }[];
      grossProfitElimination?: string;
      grossProfitConsolidated?: string;
      gains?: Section;
      expenses: Section;
      netIncomeByEntity: { amount: string }[];
      netIncomeElimination: string;
      netIncomeConsolidated: string;
    };
    const compile = async (sources: unknown[]) => {
      const res = await shop.call<{ profitLoss: ProfitLoss }>("consolidation.compile", {
        ...range,
        sources,
      });
      expect(res.status).toBe(200);
      return res.body.data.profitLoss;
    };
    const totals = (section: Section | undefined) => [
      ...(section?.byEntityTotal.map((cell) => cell.amount) ?? []),
      section?.eliminationTotal,
      section?.consolidatedTotal,
    ];
    const grouped = await compile([sShop, sKitchen]);
    // Income is sales only: the gains are their own section.
    expect(grouped.income.rows.map((row) => row.code)).toEqual(["4000"]);
    expect(totals(grouped.income)).toEqual(["20000.00", "12000.00", "0.00", "32000.00"]);
    expect(totals(grouped.costOfGoodsSold)).toEqual(["8000.00", "3000.00", "0.00", "11000.00"]);
    // Gross profit is income less cost of goods sold, as on each business's own statement.
    expect([
      ...(grouped.grossProfitByEntity?.map((cell) => cell.amount) ?? []),
      grouped.grossProfitElimination,
      grouped.grossProfitConsolidated,
    ]).toEqual(["12000.00", "9000.00", "0.00", "21000.00"]);
    expect(grouped.gains?.rows.map((row) => row.code)).toEqual(["4900"]);
    expect(totals(grouped.gains)).toEqual(["1500.00", "500.00", "0.00", "2000.00"]);
    expect(totals(grouped.expenses)).toEqual(["2000.00", "1000.00", "0.00", "3000.00"]);
    // 12,000.00 + 1,500.00 - 2,000.00 and 9,000.00 + 500.00 - 1,000.00: each business's own net income.
    expect(grouped.netIncomeByEntity.map((cell) => cell.amount)).toEqual(["11500.00", "8500.00"]);
    expect(grouped.netIncomeByEntity.map((cell) => cell.amount)).toEqual([
      sShop.netIncome,
      sKitchen.netIncome,
    ]);
    expect(grouped.netIncomeConsolidated).toBe("20000.00");

    // Without the cost of goods sold marks the statement is what it always was: the gains inside income and
    // every expense together. Net income is the same to the cent.
    const strip = (source: Source) => ({
      ...source,
      accounts: source.accounts.map(({ costOfGoodsSold: _mark, ...account }) => account),
    });
    const plain = await compile([strip(sShop), strip(sKitchen)]);
    expect(plain.gains).toBeUndefined();
    expect(plain.costOfGoodsSold).toBeUndefined();
    expect(plain.income.rows.map((row) => row.code)).toEqual(["4000", "4900"]);
    expect(totals(plain.income)).toEqual(["21500.00", "12500.00", "0.00", "34000.00"]);
    expect(totals(plain.expenses)).toEqual(["10000.00", "4000.00", "0.00", "14000.00"]);
    expect(plain.netIncomeByEntity).toEqual(grouped.netIncomeByEntity);
    expect(plain.netIncomeElimination).toBe(grouped.netIncomeElimination);
    expect(plain.netIncomeConsolidated).toBe(grouped.netIncomeConsolidated);
  });
});
