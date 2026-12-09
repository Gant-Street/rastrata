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
  extraAccounts: readonly { code: string; name: string; role: string }[] = [],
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
});
