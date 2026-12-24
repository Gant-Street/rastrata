/** The entries the books make on their own, in the report by payee: a schedule's monthly entries are listed
 * under the schedule that made them, by its name, never as bank text to name a payee from, and never found
 * by a payee's words. The report still adds up to the profit and loss. */
import { afterEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApplicationHttp } from "../src/http.ts";
import { LocalBookService } from "../src/local.ts";
import { APPLICATION_API_VERSION, BUSINESS_PERMISSIONS } from "../src/schema.ts";

// biome-ignore lint/suspicious/noExplicitAny: the wire is read as JSON.
type Json = any;

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

const RANGE = { from: "2026-01-01", asOf: "2026-02-28" };

/** A book with two schedules, each with January and February posted. */
async function bookWithSchedules() {
  const dir = mkdtempSync(join(tmpdir(), "rastrata-payees-made-"));
  const service = await LocalBookService.open(join(dir, "book.sqlite"), {
    now: () => new Date("2026-02-20T12:00:00Z"),
  });
  const http = new ApplicationHttp(service, {
    bookId: service.bookId,
    permissions: BUSINESS_PERMISSIONS,
  });
  cleanups.push(() => {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const call = async (operation: string, input: Record<string, unknown>, write = false) => {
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
    return { status: res.status, body: (await res.json()) as Json };
  };
  const ok = async (operation: string, input: Record<string, unknown>, write = false) => {
    const reply = await call(operation, input, write);
    if (reply.status !== 200) throw new Error(`${operation}: ${JSON.stringify(reply.body)}`);
    return reply.body.data as Json;
  };
  await ok(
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
        { code: "3000", name: "Owner Equity", role: "equity" },
        { code: "6100", name: "Insurance Expense", role: "expense" },
        { code: "6400", name: "Depreciation Expense", role: "expense" },
      ],
    },
    true,
  );
  const accounts = await ok("accounts.list", {});
  const idOf = (code: string): string =>
    accounts.accounts.find((account: Json) => account.code === code).id;
  const insurance = await ok(
    "schedules.create",
    {
      name: "Business insurance",
      kind: "prepaid",
      allocationAccountId: idOf("6100"),
      contraAccountId: idOf("1300"),
      counterpartyAccountId: idOf("1000"),
      sourceBasis: "1200.00",
      startsOn: "2026-01-01",
      endsOn: "2026-12-31",
      purchaseDate: "2026-01-02",
    },
    true,
  );
  const laptop = await ok(
    "schedules.create",
    {
      name: "Laptop",
      kind: "depreciation",
      allocationAccountId: idOf("6400"),
      contraAccountId: idOf("1510"),
      basisAccountId: idOf("1500"),
      counterpartyAccountId: idOf("1000"),
      sourceBasis: "3600.00",
      startsOn: "2026-01-01",
      endsOn: "2028-12-31",
      purchaseDate: "2026-01-02",
    },
    true,
  );
  const recognized = await ok("schedules.recognize", { throughOn: "2026-02-28" }, true);
  expect(recognized.postedCount).toBe(4);
  return {
    call,
    ok,
    insurance: insurance.schedule.id as string,
    laptop: laptop.schedule.id as string,
  };
}

describe("the entries the books make, by payee", () => {
  test("are listed under the schedule that made them, never as text to name, and the report adds up", async () => {
    const { ok, insurance, laptop } = await bookWithSchedules();
    const report = await ok("payees.totals", RANGE);
    expect(report.unnamed).toEqual([]);
    expect(report.unnamedCount).toBe(0);
    expect(report.noPayee.byHand.transactions).toBe(0);
    expect(report.noPayee.madeByBooks).toEqual([
      {
        scheduleId: insurance,
        name: "Business insurance",
        kind: "prepaid",
        received: "0.00",
        spent: "200.00",
        transactions: 2,
      },
      {
        scheduleId: laptop,
        name: "Laptop",
        kind: "depreciation",
        received: "0.00",
        spent: "200.00",
        transactions: 2,
      },
    ]);
    expect(report.noPayee.madeByBooksRest).toEqual({
      groups: 0,
      received: "0.00",
      spent: "0.00",
      transactions: 0,
    });
    expect(report.tieOut).toMatchObject({
      profitLossExpenses: "400.00",
      expenses: "400.00",
      matches: true,
    });
    expect(report.tieOut.places.noPayee).toEqual({
      received: "0.00",
      spent: "400.00",
      transactions: 4,
    });
  });

  test("one schedule's entries are read by its id, each shown by its name and which instalment it is", async () => {
    const { ok, call, laptop } = await bookWithSchedules();
    const detail = await ok("payees.get", {
      ...RANGE,
      noPayee: "made_by_books",
      scheduleId: laptop,
    });
    expect(detail.subject).toEqual({
      kind: "no_payee",
      why: "made_by_books",
      scheduleId: laptop,
    });
    expect(detail.count).toBe(2);
    expect(detail.totals).toEqual({ received: "0.00", spent: "200.00", transactions: 2 });
    expect(detail.transactions.map((row: Json) => [row.date, row.text, row.textFrom])).toEqual([
      ["2026-02-01", "Laptop, 2 of 36", "schedule"],
      ["2026-01-01", "Laptop, 1 of 36", "schedule"],
    ]);
    expect(detail.transactions.every((row: Json) => row.payee === null)).toBe(true);
    // The entries made some other way: none in this book.
    const rest = await ok("payees.get", { ...RANGE, noPayee: "made_by_books" });
    expect(rest.subject).toEqual({ kind: "no_payee", why: "made_by_books", scheduleId: null });
    expect(rest.count).toBe(0);
    // A schedule goes only with the entries the books made.
    const refused = await call("payees.get", { ...RANGE, noPayee: "by_hand", scheduleId: laptop });
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe("invalid_input");
  });

  test("a payee's words never take them: the books' own description is not bank text", async () => {
    const { ok } = await bookWithSchedules();
    const tried = await ok("payees.test", {
      ...RANGE,
      words: ["scheduled allocation recognition"],
    });
    expect(tried.matches).toEqual({ received: "0.00", spent: "0.00", transactions: 0 });
    await ok("payees.save", { name: "Allocations", words: ["scheduled allocation"] }, true);
    const report = await ok("payees.totals", RANGE);
    expect(report.rows).toEqual([]);
    expect(report.noPayee.madeByBooks.map((row: Json) => row.transactions)).toEqual([2, 2]);
    // The file says the same, by the schedule's name.
    const file = await ok("payees.export", RANGE);
    expect(file.content).toContain("no payee,Business insurance,,0.00,200.00,-200.00,2,,");
    expect(file.content).toContain("no payee,Laptop,,0.00,200.00,-200.00,2,,");
  });
});
