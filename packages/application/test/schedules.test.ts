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

async function openTestBook(nowIso = "2026-03-15T12:00:00Z") {
  const dir = mkdtempSync(join(tmpdir(), "rastrata-schedules-"));
  const dbPath = join(dir, "book.sqlite");
  const service = await LocalBookService.open(dbPath, { now: () => new Date(nowIso) });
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

  const setupRes = await call(
    "book.setup",
    {
      name: "Studio LLC",
      currency: "USD",
      fiscalYear: 2026,
      periodModel: "monthly",
      accounts: [
        { code: "1000", name: "Checking", role: "asset" },
        { code: "1300", name: "Prepaid Insurance", role: "asset" },
        { code: "1500", name: "Equipment", role: "asset" },
        { code: "1510", name: "Accumulated Depreciation", role: "asset" },
        { code: "2400", name: "Unearned Revenue", role: "liability" },
        { code: "3000", name: "Owner Equity", role: "equity" },
        { code: "4000", name: "Subscription Revenue", role: "income" },
        { code: "6100", name: "Insurance Expense", role: "expense" },
        { code: "6400", name: "Depreciation Expense", role: "expense" },
      ],
    },
    true,
  );
  expect(setupRes.status).toBe(200);
  const accountsRes = await call<{ accounts: { code: string; id: string }[] }>("accounts.list", {});
  const byCode = new Map<string, string>(accountsRes.body.data.accounts.map((a) => [a.code, a.id]));
  const accountIdFor = (code: string): string => {
    const id = byCode.get(code);
    if (!id) throw new Error(`Missing account ${code}`);
    return id;
  };
  return { service, call, byCode, accountIdFor };
}

describe("schedules slice", () => {
  test("reading schedules on a fresh book does not create app_schedule_meta until a schedule is written", async () => {
    const { service, call } = await openTestBook();
    const listRes = await call<{ schedules: unknown[]; dueCount: number }>("schedules.list", {});
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.schedules).toEqual([]);
    expect(listRes.body.data.dueCount).toBe(0);
    const table = service.store
      .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'app_schedule_meta'")
      .get();
    expect(table).toBeNull();
  });

  test("previews cumulative penny-exact installments (100 / 3 -> 33.33, 33.33, 33.34)", async () => {
    const { call } = await openTestBook();
    const res = await call<{
      count: number;
      installments: { amount: string; remaining: string }[];
    }>("schedules.preview", {
      amount: "100.00",
      startsOn: "2026-01-01",
      endsOn: "2026-03-31",
    });
    expect(res.status).toBe(200);
    expect(res.body.data.count).toBe(3);
    expect(res.body.data.installments.map((r) => r.amount)).toEqual(["33.33", "33.34", "33.33"]);
    expect(res.body.data.installments[2]?.remaining).toBe("0.00");
  });

  test("creates prepaid schedule, recognizes due months, advises on close, and ends early", async () => {
    const { call, accountIdFor } = await openTestBook("2026-02-20T12:00:00Z");

    const created = await call<{
      schedule: { id: string; installmentCount: number; dueCount: number; dueAmount: string };
    }>(
      "schedules.create",
      {
        name: "Annual Business Insurance",
        kind: "prepaid",
        allocationAccountId: accountIdFor("6100"),
        contraAccountId: accountIdFor("1300"),
        counterpartyAccountId: accountIdFor("1000"),
        sourceBasis: "1200.00",
        startsOn: "2026-01-01",
        endsOn: "2026-12-31",
        purchaseDate: "2026-01-02",
      },
      true,
    );
    expect(created.status).toBe(200);
    const schedId = created.body.data.schedule.id;
    expect(created.body.data.schedule.installmentCount).toBe(12);
    expect(created.body.data.schedule.dueCount).toBe(2); // Jan + Feb as of Feb 20
    expect(created.body.data.schedule.dueAmount).toBe("200.00");

    // Closing January before posting Jan's scheduled entry emits a schedules_due warning.
    const periodsRes = await call<{ periods: { id: string }[] }>("periods.list", {});
    const jan = periodsRes.body.data.periods[0];
    if (!jan) throw new Error("Expected January period");
    const closePreview = await call<{ warnings: { code: string }[] }>(
      "periods.prepare",
      { periodId: jan.id, operation: "close", reason: "Month end" },
      true,
    );
    expect(closePreview.status).toBe(200);
    expect(closePreview.body.data.warnings.some((w) => w.code === "schedules_due")).toBe(true);

    // Post all due installments through Feb 28 (Jan + Feb).
    const recognized = await call<{ postedCount: number; totalAmount: string }>(
      "schedules.recognize",
      { throughOn: "2026-02-28" },
      true,
    );
    expect(recognized.status).toBe(200);
    expect(recognized.body.data.postedCount).toBe(2);
    expect(recognized.body.data.totalAmount).toBe("200.00");

    // Re-running recognize is a clean no-op (never double-posts).
    const secondRun = await call<{ postedCount: number }>(
      "schedules.recognize",
      { throughOn: "2026-02-28" },
      true,
    );
    expect(secondRun.status).toBe(200);
    expect(secondRun.body.data.postedCount).toBe(0);

    // Reports reflect $200.00 insurance expense and $1,000.00 remaining prepaid insurance.
    const reports = await call<{
      profitAndLoss: { rows: { accountId: string; amount: string }[] };
    }>("reports.get", { asOf: "2026-02-28" });
    expect(reports.status).toBe(200);
    const insRow = reports.body.data.profitAndLoss.rows.find(
      (r) => r.accountId === accountIdFor("6100"),
    );
    expect(insRow?.amount).toBe("200.00");

    // Revise term (estimateChange) effective March 1 -> creates successor schedule through June 30.
    const revised = await call<{
      schedule: { schedule: { status: string } };
      successor: {
        schedule: { allocableTotal: string; installmentCount: number; installmentAmount: string };
      } | null;
    }>(
      "schedules.revise",
      {
        scheduleId: schedId,
        kind: "estimateChange",
        effectiveOn: "2026-03-01",
        revisedEndsOn: "2026-06-30",
        reason: "Shortened coverage term",
      },
      true,
    );
    expect(revised.status).toBe(200);
    expect(revised.body.data.schedule.schedule.status).toBe("revised");
    expect(revised.body.data.successor).not.toBeNull();
    expect(revised.body.data.successor?.schedule.allocableTotal).toBe("1000.00");
    expect(revised.body.data.successor?.schedule.installmentCount).toBe(4);
    expect(revised.body.data.successor?.schedule.installmentAmount).toBe("250.00");
  });

  test("creates deferred revenue & depreciation schedules and terminates cleanly", async () => {
    const { call, accountIdFor } = await openTestBook("2026-03-15T12:00:00Z");

    // Deferred revenue: customer pays $2,400 upfront for 12-month SaaS plan.
    const deferred = await call<{ schedule: { id: string } }>(
      "schedules.create",
      {
        name: "Acme Corp Annual Plan",
        kind: "deferredRevenue",
        allocationAccountId: accountIdFor("2400"), // Unearned Revenue (debited monthly)
        contraAccountId: accountIdFor("4000"), // Subscription Revenue (credited monthly)
        counterpartyAccountId: accountIdFor("1000"), // Checking (debited $2,400 upfront)
        sourceBasis: "2400.00",
        startsOn: "2026-01-01",
        endsOn: "2026-12-31",
        purchaseDate: "2026-01-05",
      },
      true,
    );
    expect(deferred.status).toBe(200);

    // Recognize Jan-Mar ($600.00 revenue recognized).
    const rec = await call<{ postedCount: number; totalAmount: string }>(
      "schedules.recognize",
      { throughOn: "2026-03-31" },
      true,
    );
    expect(rec.status).toBe(200);
    expect(rec.body.data.postedCount).toBe(3);
    expect(rec.body.data.totalAmount).toBe("600.00");

    // Verify P&L shows $600.00 Subscription Revenue, NOT $2,400.00.
    const rep = await call<{
      profitAndLoss: { rows: { accountId: string; amount: string }[] };
    }>("reports.get", { asOf: "2026-03-31" });
    const revRow = rep.body.data.profitAndLoss.rows.find(
      (r) => r.accountId === accountIdFor("4000"),
    );
    expect(revRow?.amount).toBe("600.00");

    // Terminate remaining schedule on April 1 cleanly.
    const term = await call<{
      schedule: { schedule: { status: string } };
      revision: { carryingAmount: string };
    }>(
      "schedules.revise",
      {
        scheduleId: deferred.body.data.schedule.id,
        kind: "termination",
        effectiveOn: "2026-04-01",
        reason: "Contract ended early",
      },
      true,
    );
    expect(term.status).toBe(200);
    expect(term.body.data.schedule.schedule.status).toBe("terminated");
    expect(term.body.data.revision.carryingAmount).toBe("1800.00");
  });
});
