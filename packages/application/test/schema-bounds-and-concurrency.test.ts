import { afterEach, expect, test } from "bun:test";
import { ApplicationError } from "../src/errors.ts";
import { definitions, validateSchema } from "../src/schema.ts";
import {
  evaluateChecklist,
  type ChecklistFacts,
  type PeriodFacts,
} from "../src/shadow/checklist.ts";
import { tieOut, type AccountInput, type PeriodInput } from "../src/shadow/xero/tie-out.ts";
import { failed, skipped } from "../src/slices/ingest/selection.ts";
import { load as loadPayees } from "../src/slices/payees/read.ts";
import { testWire } from "../src/slices/payees/report.ts";
import { ingestFor } from "../src/slices/statements/ports.ts";
import { baseSetup, fixture as calendarFixture } from "./calendar-support.ts";
import { book as rulesBookTemplate, rulesBook } from "./fixtures/rules-book.ts";
import { batchOf, closeFixtures, ingestFixture } from "./support/ingest-fixture.ts";
import { act as taxAct, cleanUpTax, postBankLines, taxFixture } from "./tax-support.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  closeFixtures();
  cleanUpTax();
  for (const work of cleanup.splice(0).reverse()) work();
});

const uuid = () => crypto.randomUUID();

test("cutover.checklist bounds a 1500-char Stripe explanation and long arrays within ChecklistReason/output schema limits", () => {
  // 130 closed months after cutover + 1 open month -> shadowRun.months must be capped at 120.
  const periods: PeriodFacts[] = [];
  for (let i = 0; i < 131; i += 1) {
    const year = 2016 + Math.floor(i / 12);
    const month = (i % 12) + 1;
    const mm = String(month).padStart(2, "0");
    const last = new Date(year, month, 0).getDate();
    periods.push({
      id: `period-${year}-${mm}`,
      label: `Month ${year}-${mm}`,
      startsOn: `${year}-${mm}-01`,
      endsOn: `${year}-${mm}-${String(last).padStart(2, "0")}`,
      status: i < 130 ? "closed" : "open",
      ended: true,
    });
  }
  const period = periods[periods.length - 1];
  if (!period) throw new Error("expected at least one period");
  const longExplanation =
    "Stripe reports 45.00 more than the book holds across 12 recent payouts. " +
    Array.from(
      { length: 30 },
      (_, i) => `Payout batch ${i + 1} included card charges, fees, and adjustments.`,
    ).join(" ");
  expect(longExplanation.length).toBeGreaterThan(1500);

  const facts: ChecklistFacts = {
    today: "2026-12-05",
    cutover: { date: "2016-01-01", basis: "recorded" },
    periods,
    period,
    opening: "posted",
    accounts: [
      {
        id: "1000",
        code: "1000",
        name: "Business checking " + "A".repeat(250),
        role: "asset",
        kind: "bank",
        reason: "imported",
        bookBalance: "1000.00",
        lastReconciliation: { date: period.endsOn, balance: "1000.00" },
        draft: null,
        uncleared: { count: 0, total: "0.00", oldestOn: null },
        waiting: { count: 0, oldestOn: null },
      },
    ],
    otherAccounts: Array.from({ length: 120 }, (_, i) => ({
      id: `acct-${i}`,
      code: `9${String(i).padStart(3, "0")}`,
      name: `Other Account ${i}`,
      role: "asset",
      balance: "0.00",
    })),
    inbox: { available: true, waiting: 0, oldestOn: null, toReview: 0 },
    stripe: {
      compared: true,
      ties: false,
      difference: "45.00",
      unpaid: "45.00",
      inTransit: "0.00",
      readAt: "2026-12-05T10:00:00.000Z",
      stale: false,
      explanation: longExplanation,
      payouts: { known: 6, booked: 6, waiting: 0, mismatched: 0, held: 0, unmatched: 0 },
    },
    backups: {
      available: false,
      verifiedAt: null,
      ageHours: null,
      limitHours: 48,
      drill: null,
      reason: "Backup storage check failed: " + "R".repeat(600),
    },
    unavailable: Array.from({ length: 15 }, (_, i) => ({
      section: "accounts" as const,
      reason: `Unavailable reason ${i}: ` + "U".repeat(500),
    })),
  };

  const result = evaluateChecklist(facts);
  const stripeReason = result.verdict.blocking.find((r) => r.code === "stripe_differs");
  if (!stripeReason) throw new Error("expected stripe_differs reason");
  expect(stripeReason.message.length).toBeLessThanOrEqual(600);
  expect(stripeReason.message).toContain("Stripe holds 45.00 that has not been imported.");
  const checklistReasonSchema = definitions.ChecklistReason;
  if (!checklistReasonSchema) throw new Error("missing ChecklistReason schema");
  for (const reason of [...result.verdict.blocking, ...result.verdict.attention]) {
    expect(reason.message.length).toBeLessThanOrEqual(600);
    expect(() => validateSchema(reason, checklistReasonSchema, "reason")).not.toThrow();
  }
});

test("cutover.checklist HTTP endpoint slices shadowRun.months and openPeriods at 120 on a 12-year book", async () => {
  const f = await calendarFixture({
    cleanup: (work) => cleanup.push(work),
    now: () => new Date(2026, 11, 5, 12, 0, 0),
  });
  const setup = await f.call(
    "book.setup",
    {
      ...baseSetup,
      accounts: [...baseSetup.accounts],
      fiscalYear: 2015,
    },
    uuid(),
  );
  expect(setup.body.ok, JSON.stringify(setup.body)).toBe(true);
  const cut = await f.call("cutover.set", { cutoverDate: "2015-01-01" }, uuid());
  expect(cut.body.ok, JSON.stringify(cut.body)).toBe(true);

  const res = await f.call("cutover.checklist", {});
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body.ok).toBe(true);
  expect(res.body.data.openPeriods.length).toBeLessThanOrEqual(120);
  expect(res.body.data.shadowRun.months.length).toBeLessThanOrEqual(120);
  expect(res.body.data.verdict.blocking.length).toBeLessThanOrEqual(80);
  expect(res.body.data.verdict.attention.length).toBeLessThanOrEqual(80);
  expect(res.body.data.unavailable.length).toBeLessThanOrEqual(10);
});

test("tieout.report summarizes more than 3 bank accounts and bounds TieoutReason messages to 700 chars", () => {
  const xeroBanks = Array.from({ length: 6 }, (_, i) => ({
    code: `09${i}`,
    name: `Operating Xero Bank Account Number ${i + 1} ` + "X".repeat(220),
    bank: true,
  }));
  const bank: AccountInput = {
    accountId: "a1000",
    code: "1000",
    name: "Consolidated Checking",
    role: "asset",
    xero: xeroBanks,
  };
  const expense: AccountInput = {
    accountId: "a6000",
    code: "6000",
    name: "Software",
    role: "expense",
    xero: [{ code: "400", name: "Software", bank: false }],
  };
  const period: PeriodInput = {
    from: "2026-07-01",
    to: "2026-07-31",
    rastrataClosing: new Map([
      ["a1000", 10_000n],
      ["a6000", 5_000n],
    ]),
    rastrataMovement: new Map([
      ["a1000", 10_000n],
      ["a6000", 5_000n],
    ]),
    rastrataLines: new Map(),
    xeroClosing: new Map([
      ...xeroBanks.map((b): [string, bigint] => [b.code, 20_000n]),
      ["400", 9_000n],
    ]),
    xeroOpening: new Map(),
    sameFiscalYear: true,
    xeroLines: new Map(),
  };

  const [result] = tieOut({
    cutoverDate: "2026-07-01",
    accounts: [bank, expense],
    xeroUnmapped: new Map(),
    reconciledThrough: new Map(),
    periods: [period],
  });
  if (!result) throw new Error("expected tie-out result");
  const tieoutReasonSchema = definitions.TieoutReason;
  if (!tieoutReasonSchema) throw new Error("missing TieoutReason schema");
  for (const account of result.accounts) {
    expect(account.status).toBe("not_comparable");
    if (!account.reason) throw new Error("expected account reason");
    expect(account.reason.code).toBe("xero_not_reconciled");
    expect(account.reason.message.length).toBeLessThanOrEqual(700);
    expect(() => validateSchema(account.reason, tieoutReasonSchema, "reason")).not.toThrow();
  }
  const bankReason = result.accounts.find((a) => a.accountId === "a1000")?.reason?.message ?? "";
  expect(bankReason).toContain("Operating Xero Bank Account Number 1");
  expect(bankReason).not.toContain("Operating Xero Bank Account Number 4");
});

test("rules.test summarizes >3 scoped accounts and clips long condition reasons to 300 chars via HTTP", async () => {
  const f = await rulesBook({ clean: (work) => cleanup.push(work) });
  // Set up the book with 10 bank accounts (with long names) so we can scope a rule to many accounts.
  const extraBanks = Array.from({ length: 8 }, (_, i) => ({
    code: String(1200 + i),
    name: `Checking Account Branch ${i + 1} ` + "N".repeat(60),
    role: "asset" as const,
  }));
  const setupRes = await f.call(
    "book.setup",
    {
      ...rulesBookTemplate,
      accounts: [...rulesBookTemplate.accounts, ...extraBanks],
    },
    uuid(),
  );
  expect(setupRes.body.ok, JSON.stringify(setupRes.body)).toBe(true);
  const allBankIds = ["1010", "1020", ...extraBanks.map((b) => b.code)];

  // Post a bank line on account 1010 so rules.test evaluates both held and missed conditions.
  await f.post("2026-02-05", "GITHUB TEAM PLAN MONTHLY CHARGE", "-42.00", "6100", "1010");

  // Rule scoped to 10 accounts with a condition list whose combined wording would exceed 300 chars.
  const longRule = {
    name: "Verbose rule",
    match: "any" as const,
    accountIds: allBankIds,
    conditions: [
      { field: "description" as const, operator: "contains" as const, value: "github" },
      { field: "description" as const, operator: "contains" as const, value: "a".repeat(120) },
      { field: "counterparty" as const, operator: "contains" as const, value: "b".repeat(120) },
      { field: "description" as const, operator: "startsWith" as const, value: "c".repeat(120) },
      { field: "description" as const, operator: "equals" as const, value: "d".repeat(120) },
    ],
    action: { kind: "categorize" as const, accountId: "6100" },
  };

  const sampleLine = {
    accountId: "1010",
    amount: "-42.00",
    description: "GITHUB TEAM PLAN MONTHLY CHARGE",
    counterparty: "GitHub",
  };

  // Call rules.test through ApplicationHttp (which validates the full RulesTest output schema!).
  // 1) Matching line with a long "any" condition group -> held reasons <= 300 chars.
  const matchedRes = await f.call("rules.test", { rule: longRule, lines: [sampleLine] });
  expect(matchedRes.status, JSON.stringify(matchedRes.body)).toBe(200);
  expect(matchedRes.body.ok).toBe(true);
  expect(matchedRes.body.data.lines[0].outcome).toBe("applies");
  for (const reason of [
    ...matchedRes.body.data.lines[0].held,
    ...matchedRes.body.data.lines[0].missed,
  ]) {
    expect(reason.length).toBeLessThanOrEqual(300);
  }

  // 2) Non-matching "any" rule with 5 long conditions -> single combined missed reason <= 300 chars.
  const missedRes = await f.call("rules.test", {
    rule: {
      ...longRule,
      conditions: [
        { field: "description" as const, operator: "contains" as const, value: "a".repeat(120) },
        { field: "counterparty" as const, operator: "contains" as const, value: "b".repeat(120) },
        { field: "description" as const, operator: "startsWith" as const, value: "c".repeat(120) },
        { field: "description" as const, operator: "equals" as const, value: "d".repeat(120) },
      ],
    },
    lines: [sampleLine],
  });
  expect(missedRes.status, JSON.stringify(missedRes.body)).toBe(200);
  expect(missedRes.body.ok).toBe(true);
  expect(missedRes.body.data.lines[0].outcome).toBe("no_match");
  expect(missedRes.body.data.lines[0].missed.length).toBeGreaterThan(0);
  for (const reason of missedRes.body.data.lines[0].missed) {
    expect(reason.length).toBeLessThanOrEqual(300);
  }

  // 3) Exclude "1010" from accountIds (leaving 9 accounts) -> scoped-account miss reason summarized past 3 and <= 300 chars.
  const scopedRes = await f.call("rules.test", {
    rule: { ...longRule, accountIds: allBankIds.slice(1) },
    lines: [sampleLine],
  });
  expect(scopedRes.status, JSON.stringify(scopedRes.body)).toBe(200);
  expect(scopedRes.body.ok).toBe(true);
  expect(scopedRes.body.data.lines[0].outcome).toBe("no_match");
  const scopeMsg: string = scopedRes.body.data.lines[0].missed[0];
  expect(scopeMsg).toContain("this rule applies only to");
  expect(scopeMsg).toContain("and 6 more accounts");
  expect(scopeMsg.length).toBeLessThanOrEqual(300);
});

test("history.preview and history.tieOut clip oversized CSV codes, names, labels, and unmapped lines within schema bounds", async () => {
  const f = await calendarFixture({
    cleanup: (work) => cleanup.push(work),
    now: () => new Date(2026, 10, 2, 12, 0, 0),
  });
  const setup = await f.call(
    "book.setup",
    {
      ...baseSetup,
      accounts: [...baseSetup.accounts],
      fiscalYear: 2020,
      booksStartOn: "2026-01-01",
    },
    uuid(),
  );
  expect(setup.body.ok, JSON.stringify(setup.body)).toBe(true);

  const longCode = "CODE-" + "9".repeat(260);
  const longName = "Very Long Vendor Account Name " + "W".repeat(280);
  const csv = [
    "Journal,Date,Reference,Description,Account Code,Account,Debit,Credit",
    `J-1,2025-06-15,REF-1,Big Entry,1000,Cash,100.00,`,
    `J-1,2025-06-15,REF-1,Big Entry,${longCode},${longName},,100.00`,
    // Unbalanced entry generates a problem referencing the oversized account label.
    `J-2,2025-06-16,REF-2,Broken Entry,${longCode},${longName},50.00,`,
  ].join("\n");
  const file = ingestFor(f.service).archive(
    new TextEncoder().encode(csv),
    "text/csv",
    "long.csv",
  ).sha256;

  // history.preview validates output against HistoryPreview schema via ApplicationHttp.
  const preview = await f.call("history.preview", { file });
  expect(preview.status, JSON.stringify(preview.body)).toBe(200);
  expect(preview.body.ok).toBe(true);
  for (const row of preview.body.data.accounts) {
    expect(row.code.length).toBeLessThanOrEqual(80);
    expect(row.name.length).toBeLessThanOrEqual(200);
    expect(row.label.length).toBeLessThanOrEqual(220);
  }
  expect(preview.body.data.problems.length).toBeGreaterThan(0);
  for (const p of preview.body.data.problems) {
    expect(p.code.length).toBeLessThanOrEqual(40);
    expect(p.message.length).toBeLessThanOrEqual(600);
  }

  // history.tieOut with an oversized unmapped trial-balance account label also stays within 260 chars.
  const tbCsv = [
    "Trial Balance",
    "As at 31 December 2025",
    "Account Code,Account,Debit,Credit",
    `1000,Cash,100.00,`,
    `${longCode},${longName},,100.00`,
    `Total,,100.00,100.00`,
  ].join("\n");
  const tbFile = ingestFor(f.service).archive(
    new TextEncoder().encode(tbCsv),
    "text/csv",
    "tb.csv",
  ).sha256;
  const tie = await f.call("history.tieOut", { file: tbFile, asOf: "2025-12-31" });
  expect(tie.status, JSON.stringify(tie.body)).toBe(200);
  expect(tie.body.ok).toBe(true);
  expect(tie.body.data.unmapped.length).toBeGreaterThan(0);
  for (const item of tie.body.data.unmapped) {
    expect(item.length).toBeLessThanOrEqual(260);
  }
});

test("payees.test caps problems at 20 (fixing off-by-one) and stays within schema limits", async () => {
  const f = await taxFixture({ today: "2027-02-01" });
  await f.setupFromTemplate({ templateId: "sole-proprietor", basis: "cash", taxYear: 2026 });
  await postBankLines(f, "6030", [
    {
      date: "2026-03-01",
      amount: "-50.00",
      description: "SHARED PAYMENT ALPHA BETA GAMMA",
      providerId: "tie-1",
    },
  ]);

  // Save a payee holding 20 distinct words.
  const twentyWords = Array.from(
    { length: 20 },
    (_, i) => `takenword${String(i + 1).padStart(2, "0")}`,
  );
  await taxAct(f, "payees.save", { name: "Holder Co", words: twentyWords });

  // Passing 21 words (20 taken + 1 extra) directly to testWire triggers 1 "too many words" problem
  // plus 20 "payee_key_in_use" problems = 21 raw problems; output must cap cleanly at 20 and pass schema.
  const loaded = await loadPayees({ asOf: "2026-12-31" }, {
    service: f.service,
    access: { principal: "owner", permissions: ["read"] },
    operationId: null,
  } as never);
  const tested = testWire(loaded, { words: [...twentyWords, "extraword21"] });
  expect(tested.problems).toHaveLength(20);
  const payeeTestSchema = definitions.PayeeTest;
  if (!payeeTestSchema) throw new Error("missing PayeeTest schema");
  expect(() => validateSchema(tested, payeeTestSchema, "output")).not.toThrow();

  // Also test through HTTP with 19 taken words + 1 too-short word (20 problems total) -> HTTP 200.
  const httpRes = await f.call("payees.test", {
    words: [...twentyWords.slice(0, 19), "ab"],
    asOf: "2026-12-31",
  });
  expect(httpRes.status, JSON.stringify(httpRes.body)).toBe(200);
  expect(httpRes.body.ok).toBe(true);
  expect(httpRes.body.data.problems).toHaveLength(20);
});

test("inbox skipped/failed helpers and inbox.post clip oversized codes (80) and messages (500)", async () => {
  const row = { id: "in_123", status: "drafted" as const };
  const s = skipped(row, "S".repeat(120), `Skipped detail: ${"M".repeat(700)}`);
  expect(s.code?.length).toBe(80);
  expect(s.message?.length).toBeLessThanOrEqual(500);

  const fl = failed(row, "F".repeat(120), `Failure detail: ${"E".repeat(700)}`, [
    { path: "p".repeat(300), message: `Field problem: ${"D".repeat(700)}` },
  ]);
  expect(fl.code?.length).toBe(80);
  expect(fl.message?.length).toBeLessThanOrEqual(500);
  expect(fl.details?.[0]?.path.length).toBe(200);
  expect(fl.details?.[0]?.message.length).toBeLessThanOrEqual(500);

  // End-to-end inbox.post through ApplicationHttp when posting fails with a >500-char error message.
  const f = await ingestFixture();
  const report = f.port.submit(
    batchOf(f.port, [{ date: "2026-01-10", amount: "-25.00", description: "OFFICE DEPOT" }], {
      ledgerAccountId: "1000",
    }),
  );
  const itemId = report.dispositions[0]?.itemId as string;
  const cat = await f.call("inbox.categorize", { itemIds: [itemId], accountId: "5000" }, uuid());
  expect(cat.body.ok).toBe(true);

  const originalPrepare = f.service.prepareDraft.bind(f.service);
  f.service.prepareDraft = async () => {
    throw new ApplicationError(
      "long_failure_code_" + "x".repeat(100),
      "Posting refused because: " + "z".repeat(700),
      422,
    );
  };
  try {
    const posted = await f.call("inbox.post", { itemIds: [itemId] }, uuid());
    expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    expect(posted.body.ok).toBe(true);
    expect(posted.body.data.failed).toBe(1);
    const result = posted.body.data.results[0];
    expect(result.outcome).toBe("failed");
    expect(result.code.length).toBe(80);
    expect(result.message.length).toBeLessThanOrEqual(500);
  } finally {
    f.service.prepareDraft = originalPrepare;
  }
});

test("concurrent Inbox item change returns typed ApplicationError 409 item_changed instead of 500", async () => {
  const f = await ingestFixture();
  const report = f.port.submit(
    batchOf(f.port, [{ date: "2026-01-12", amount: "-19.99", description: "CLOUDFLARE" }], {
      ledgerAccountId: "1000",
    }),
  );
  const itemId = report.dispositions[0]?.itemId as string;

  // Simulate another writer changing the Inbox item while createDraft runs.
  const originalCreateDraft = f.service.createDraft.bind(f.service);
  f.service.createDraft = (input) => {
    const created = originalCreateDraft(input);
    f.service.store.query("UPDATE app_ingest_items SET status='excluded' WHERE id=?").run(itemId);
    return created;
  };
  try {
    const res = await f.call("inbox.categorize", { itemIds: [itemId], accountId: "5000" }, uuid());
    expect(res.status).toBe(409);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe("item_changed");
  } finally {
    f.service.createDraft = originalCreateDraft;
  }
});
