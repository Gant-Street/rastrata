import { afterEach, describe, expect, test } from "bun:test";
import { ApplicationError } from "../src/errors.ts";
import { ApplicationHttp } from "../src/http.ts";
import { buildBackupStatus } from "../src/safety/status.ts";
import { APPLICATION_API_VERSION, BUSINESS_PERMISSIONS, validateSchema } from "../src/schema.ts";
import { ref } from "../src/schema-kit.ts";
import { compileCashFlow } from "../src/reports/cash-flow.ts";
import { readAccountTags } from "../src/account-tags.ts";
import { baseSetup, fixture } from "./calendar-support.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const work of cleanup.splice(0)) work();
});

const uuid = () => crypto.randomUUID();
const open = (now?: () => Date) =>
  fixture({ cleanup: (work) => cleanup.push(work), ...(now ? { now } : {}) });

describe("output contract validation", () => {
  test("returns non-retryable 500 internal_contract_error and logs operation + schema path for reads and writes", async () => {
    const f = await open();
    await f.setup(baseSetup);
    const logged: unknown[][] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args);
    };
    try {
      // 1. Failing read output contract
      const realAccounts = f.service.accounts.bind(f.service);
      f.service.accounts = async () => ({ unexpected: "secret-value" }) as never;
      const readReply = await f.call("accounts.list", {});
      f.service.accounts = realAccounts;
      expect(readReply.status).toBe(500);
      expect(readReply.body.ok).toBe(false);
      expect(readReply.body.error).toMatchObject({
        code: "internal_contract_error",
        retryable: false,
      });
      expect(readReply.body.error.message).toContain("Refresh to check your changes");

      // 2. Failing write output contract MUST NOT return 503 operation_unresolved (retryable: true)
      const realCreate = f.service.createDraft.bind(f.service);
      f.service.createDraft = () => ({ badField: "sensitive-payload-123" }) as never;
      const writeReply = await f.call(
        "drafts.create",
        {
          data: {
            date: "2026-01-15",
            reference: "R1",
            narration: "Test",
            lines: [
              { accountId: "1000", debit: "10.00", credit: "" },
              { accountId: "4000", debit: "", credit: "10.00" },
            ],
          },
        },
        uuid(),
      );
      f.service.createDraft = realCreate;
      expect(writeReply.status).toBe(500);
      expect(writeReply.body.error).toMatchObject({
        code: "internal_contract_error",
        retryable: false,
      });

      const logText = logged.map((args) => args.map(String).join(" ")).join("\n");
      expect(logText).toContain("accounts.list");
      expect(logText).toContain("drafts.create");
      expect(logText).toContain("output");
      expect(logText).not.toContain("secret-value");
      expect(logText).not.toContain("sensitive-payload-123");
    } finally {
      console.error = originalError;
    }
  });
});

describe("retainAsyncRequest 4xx cleanup", () => {
  test("deletes empty app_requests placeholder row on deterministic 4xx refusal, while preserving unresolved on 5xx", async () => {
    const f = await open(() => new Date(2027, 1, 10, 12, 0, 0));
    await f.setup(baseSetup);

    const refusedId = uuid();
    const refused = await f.call(
      "periods.commitYearEnd",
      { planId: uuid(), planHash: "0".repeat(64) },
      refusedId,
    );
    expect(refused.status).toBe(404);
    expect(refused.body.error.code).toBe("year_end_plan_not_found");
    // No ghost row in app_requests; operations.get reports 404, not permanently stuck "unresolved".
    expect(
      f.service.store.query("SELECT id FROM app_requests WHERE id=?").get(refusedId),
    ).toBeNull();
    const lookup = await f.call("operations.get", { operationId: refusedId });
    expect(lookup.status).toBe(404);
    expect(lookup.body.error.code).toBe("operation_not_found");

    // A transient/unexpected 5xx inside retainAsyncRequest MUST keep the unresolved placeholder.
    const crashId = uuid();
    const realRead = f.service.readAggregate.bind(f.service);
    f.service.readAggregate = async () => {
      throw new Error("storage offline");
    };
    const crashed = await f.call(
      "periods.yearEnd",
      { fiscalYear: 2026, reason: "Close 2026" },
      crashId,
    );
    f.service.readAggregate = realRead;
    expect(crashed.status).toBe(503);
    expect(crashed.body.error.code).toBe("operation_unresolved");
    const unresolved = await f.call("operations.get", { operationId: crashId });
    expect(unresolved.status).toBe(200);
    expect(unresolved.body.data.disposition).toBe("unresolved");
  });
});

describe("TypeError is not misclassified as 400 invalid_input", () => {
  test("real JS TypeError surfaces as 503 instead of 400 invalid_input, while domain errors return typed 4xx codes", async () => {
    const f = await open();
    await f.setup(baseSetup);

    const realAccounts = f.service.accounts.bind(f.service);
    f.service.accounts = async () => {
      throw new TypeError("Cannot read properties of undefined (reading 'code')");
    };
    const bugReply = await f.call("accounts.list", {});
    f.service.accounts = realAccounts;
    expect(bugReply.status).toBe(503);
    expect(bugReply.body.error.code).toBe("service_unavailable");

    const dup = await f.call(
      "accounts.prepareCreate",
      { code: "1000", name: "Duplicate", role: "asset", effectiveOn: "2026-01-01" },
      uuid(),
    );
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("account_code_exists");

    const missingAccount = await f.call(
      "accounts.prepareChange",
      { accountId: "no-such-account", name: "X", close: false, effectiveOn: "2026-01-01" },
      uuid(),
    );
    expect(missingAccount.status).toBe(404);
    expect(missingAccount.body.error.code).toBe("account_not_found");

    const missingPeriod = await f.call(
      "periods.prepare",
      { periodId: "period-99", operation: "close", reason: "Check" },
      uuid(),
    );
    expect(missingPeriod.status).toBe(404);
    expect(missingPeriod.body.error.code).toBe("period_not_found");

    await expect(f.service.postDraft("missing-draft")).rejects.toMatchObject({
      code: "draft_not_found",
      status: 404,
    });
  });

  test("book.get reports local or hosted mode, never local-development", async () => {
    const f = await open();
    const localReply = await f.call("book.get", {});
    expect(localReply.status).toBe(200);
    expect(localReply.body.data.mode).toBe("local");

    const hostedHttp = new ApplicationHttp(
      f.service,
      { bookId: f.service.bookId, permissions: BUSINESS_PERMISSIONS },
      { mode: "hosted" },
    );
    const hostedRes = await hostedHttp.fetch(
      new Request("http://127.0.0.1:4010/v1/book.get", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: APPLICATION_API_VERSION,
          bookId: f.service.bookId,
          input: {},
        }),
      }),
    );
    const hostedBody = await hostedRes.json();
    expect(hostedRes.status).toBe(200);
    expect(hostedBody.data.mode).toBe("hosted");
  });
});

describe("schema overflow bounds", () => {
  test("periods.commitYearEnd clips long failure diagnostics to <= 2000 chars and passes output validation", async () => {
    const f = await open(() => new Date(2027, 1, 10, 12, 0, 0));
    await f.setup(baseSetup);
    const planReply = await f.call(
      "periods.yearEnd",
      { fiscalYear: 2026, reason: "Close 2026" },
      uuid(),
    );
    expect(planReply.status).toBe(200);
    const plan = planReply.body.data;

    const realCommit = f.service.commitAction.bind(f.service);
    const hugeDiag = "x".repeat(3000);
    f.service.commitAction = async (actionId) => ({
      disposition: "rejected",
      operationId: actionId,
      outcomeSequence: "1",
      diagnostics: [hugeDiag],
      problems: [{ code: "stale_book_revision", message: "stale" }],
    });
    const receipt = await f.call(
      "periods.commitYearEnd",
      { planId: plan.planId, planHash: plan.planHash },
      uuid(),
    );
    f.service.commitAction = realCommit;

    expect(receipt.status).toBe(200);
    expect(receipt.body.data.disposition).toBe("rejected");
    expect(receipt.body.data.diagnostics[0].length).toBeLessThanOrEqual(2000);
    expect(receipt.body.data.diagnostics[0]).toContain(
      "Review the year again before closing the rest.",
    );
    expect(receipt.body.data.steps[0].diagnostics[0].length).toBeLessThanOrEqual(2000);
  });

  test("journal.post clips refusal code, message, details count, path and detail message to schema bounds", async () => {
    const f = await open();
    await f.setup(baseSetup);

    const realPrepare = f.service.prepareDraft.bind(f.service);
    f.service.prepareDraft = async () => {
      throw new ApplicationError(
        "c".repeat(120),
        "m".repeat(3500),
        409,
        Array.from({ length: 30 }, (_, index) => ({
          path: `p${index}.${"x".repeat(300)}`,
          message: `d${index}:${"y".repeat(800)}`,
        })),
      );
    };
    const reply = await f.call(
      "journal.post",
      {
        data: {
          date: "2026-01-15",
          reference: "REF",
          narration: "Long refusal check",
          lines: [
            { accountId: "1000", debit: "10.00", credit: "" },
            { accountId: "4000", debit: "", credit: "10.00" },
          ],
        },
      },
      uuid(),
    );
    f.service.prepareDraft = realPrepare;

    expect(reply.status).toBe(200);
    const { refusal } = reply.body.data;
    expect(refusal).not.toBeNull();
    expect(refusal.code.length).toBeLessThanOrEqual(80);
    expect(refusal.message.length).toBeLessThanOrEqual(2000);
    expect(refusal.details).toHaveLength(20);
    for (const detail of refusal.details as { path: string; message: string }[]) {
      expect(detail.path.length).toBeLessThanOrEqual(200);
      expect(detail.message.length).toBeLessThanOrEqual(500);
    }
  });

  test("taxChecks.get in an active year with 15 long-named tracked accounts bounds reconcile detail to <= 900 chars", async () => {
    const f = await open(() => new Date(2026, 5, 15, 12, 0, 0));
    const bankAccounts = Array.from({ length: 15 }, (_, index) => ({
      code: String(1000 + index),
      name: `Operating Checking Account Number ${String(index + 1).padStart(2, "0")} Main Treasury Reserve`,
      role: "asset" as const,
      tags: { cashFlowClass: "cash" as const },
    }));
    await f.setup({
      ...baseSetup,
      basis: "cash",
      accounts: [
        ...bankAccounts,
        { code: "3000", name: "Capital", role: "equity" },
        { code: "4000", name: "Sales", role: "income", tags: { taxLine: "scheduleC.line1" } },
        { code: "5000", name: "Supplies", role: "expense", tags: { taxLine: "scheduleC.line22" } },
      ],
    });

    const reply = await f.call("taxChecks.get", { taxYear: 2026 });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const reconcile = reply.body.data.checks.find(
      (item: { key: string }) => item.key === "reconcile",
    );
    expect(reconcile).toBeDefined();
    expect(reconcile.detail.length).toBeLessThanOrEqual(900);
    expect(reconcile.detail).toContain("; and more");
  });

  test("reports.cashFlow bounds notCash and ignored warnings with 20 long-named accounts to <= 1000 chars", async () => {
    const f = await open();
    const badLiabilities = Array.from({ length: 20 }, (_, index) => ({
      code: String(2100 + index),
      name: `Misclassified Liability Payable Account Number ${String(index + 1).padStart(2, "0")} Long Title`,
      role: "liability" as const,
    }));
    const badExpenses = Array.from({ length: 20 }, (_, index) => ({
      code: String(6100 + index),
      name: `Tagged Expense Category Account Number ${String(index + 1).padStart(2, "0")} Long Title`,
      role: "expense" as const,
    }));
    await f.setup({
      ...baseSetup,
      accounts: [
        { code: "1000", name: "Checking", role: "asset", tags: { cashFlowClass: "cash" } },
        { code: "3000", name: "Capital", role: "equity" },
        { code: "4000", name: "Sales", role: "income" },
        ...badLiabilities,
        ...badExpenses,
      ],
    });
    // Ensure chart_tag_log exists, then seed legacy/corrupt tag rows for the 20 liabilities and 20 expenses.
    await f.call("accounts.list", {});
    const now = "2026-01-01T00:00:00.000Z";
    for (const acc of badLiabilities)
      f.service.store
        .query(
          "INSERT INTO chart_tag_log (account_id, tag, effective_on, value, recorded_at, operation_id, principal) VALUES (?, 'cashFlowClass', '2026-01-01', 'cash', ?, ?, 'owner')",
        )
        .run(acc.code, now, uuid());
    for (const acc of badExpenses)
      f.service.store
        .query(
          "INSERT INTO chart_tag_log (account_id, tag, effective_on, value, recorded_at, operation_id, principal) VALUES (?, 'cashFlowClass', '2026-01-01', 'operating', ?, ?, 'owner')",
        )
        .run(acc.code, now, uuid());

    const { aggregate } = await f.service.readAggregate();
    const statement = compileCashFlow(aggregate.state, "2026-03-31", {
      tags: readAccountTags(f.service.store),
    });
    const notCash = statement.warnings.find((w) => w.code === "cash_tag_not_an_asset");
    const ignored = statement.warnings.find((w) => w.code === "tag_ignored");
    expect(notCash).toBeDefined();
    expect(ignored).toBeDefined();
    expect(notCash?.message).toContain(", and more");
    expect(ignored?.message).toContain(", and more");
    expect((notCash?.message ?? "").length).toBeLessThanOrEqual(1000);
    expect((ignored?.message ?? "").length).toBeLessThanOrEqual(1000);

    // Also verify end-to-end through HTTP output schema validation.
    const reply = await f.call("reports.cashFlow", { asOf: "2026-03-31" });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  });

  test("taxSales.get bounds warnings and accounts when 15 non-liability accounts carry tax.sales", async () => {
    const f = await open(() => new Date(2026, 5, 15, 12, 0, 0));
    const expenses = Array.from({ length: 15 }, (_, index) => ({
      code: String(6200 + index),
      name: `Expense ${index + 1}`,
      role: "expense" as const,
    }));
    await f.setup({
      ...baseSetup,
      accounts: [...baseSetup.accounts, ...expenses],
    });
    await f.call("accounts.list", {});
    const now = "2026-01-01T00:00:00.000Z";
    for (const acc of expenses)
      f.service.store
        .query(
          "INSERT INTO chart_tag_log (account_id, tag, effective_on, value, recorded_at, operation_id, principal) VALUES (?, 'roleKey', '2026-01-01', 'tax.sales', ?, ?, 'owner')",
        )
        .run(acc.code, now, uuid());

    const reply = await f.call("taxSales.get", { taxYear: 2026 });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    expect(reply.body.data.warnings.length).toBeLessThanOrEqual(12);
    expect(
      reply.body.data.warnings.some((w: { code: string }) => w.code === "account_not_liability"),
    ).toBe(true);
  });

  test("taxVendors.get slices vendor history to the newest 200 versions and passes output validation", async () => {
    const f = await open(() => new Date(2026, 5, 15, 12, 0, 0));
    await f.setup(baseSetup);
    const created = await f.call(
      "taxVendors.save",
      { name: "Frequent Contractor", payeeKeys: ["frequent"], reporting: "yes" },
      uuid(),
    );
    expect(created.status).toBe(200);
    const vendorId = created.body.data.vendor.id as string;
    let version = created.body.data.vendor.version as number;
    for (let index = 1; index <= 205; index += 1) {
      const saved = await f.call(
        "taxVendors.save",
        {
          vendorId,
          expectedVersion: version,
          notes: `Revision ${index}`,
        },
        uuid(),
      );
      expect(saved.status).toBe(200);
      version = saved.body.data.vendor.version as number;
    }
    const detail = await f.call("taxVendors.get", { vendorId, taxYear: 2026 });
    expect(detail.status, JSON.stringify(detail.body)).toBe(200);
    expect(detail.body.data.history).toHaveLength(200);
    expect(detail.body.data.history[0].version).toBe(7);
    expect(detail.body.data.history.at(-1).version).toBe(206);
  });

  test("readAggregate retries internally when the book changes mid-read and throws structured 503 after 3 attempts", async () => {
    const f = await open();
    await f.setup(baseSetup);
    // Drop cached view so readAggregate replays from genesis.
    await f.restart();
    const realOutcomes = f.service.ledger.outcomes.bind(f.service.ledger);
    let cachedPage: Awaited<ReturnType<typeof realOutcomes>> | null = null;
    let calls = 0;
    f.service.ledger.outcomes = async (...args) => {
      calls += 1;
      if (calls === 1) {
        cachedPage = await realOutcomes(...args);
        // First page claims more pages remain (through.sequence !== observedTip.sequence).
        return {
          ...cachedPage,
          through: { ...cachedPage.through, sequence: "0" },
        };
      }
      if (calls === 2 && cachedPage) {
        // Second page shows a moved tip -> triggers book_changed_during_read -> internal retry!
        return {
          ...cachedPage,
          observedTip: { ...cachedPage.observedTip, sequence: "99999" },
        };
      }
      return realOutcomes(...args);
    };
    const recovered = await f.service.readAggregate();
    f.service.ledger.outcomes = realOutcomes;
    expect(String(recovered.aggregate.state.identity.bookId)).toBe("local-book");
    expect(calls).toBeGreaterThanOrEqual(3);

    // If all 3 attempts see the book move mid-read, fail with a structured retryable 503 ApplicationError.
    await f.restart();
    const realOutcomes2 = f.service.ledger.outcomes.bind(f.service.ledger);
    let step = 0;
    f.service.ledger.outcomes = async (...args) => {
      step += 1;
      if (step === 1) cachedPage = await realOutcomes2(...args);
      if (!cachedPage) throw new Error("expected cached page");
      return step % 2 === 1
        ? { ...cachedPage, through: { ...cachedPage.through, sequence: "0" } }
        : {
            ...cachedPage,
            observedTip: { ...cachedPage.observedTip, sequence: String(1000 + step) },
          };
    };
    await expect(f.service.readAggregate()).rejects.toMatchObject({
      code: "book_changed_during_read",
      status: 503,
      retryable: true,
    });
    expect(step).toBe(6);
    f.service.ledger.outcomes = realOutcomes2;
  });

  test("backup.status clips long automatic lastError and warning messages to <= 600 chars", () => {
    const longError = `Disk write failed: ${"E".repeat(1500)}`;
    const status = buildBackupStatus({
      now: new Date("2026-06-01T12:00:00.000Z"),
      directory: "/tmp/backups",
      settings: {
        enabled: true,
        intervalHours: 24,
        onShutdown: true,
        verifyAfterBackup: true,
        keepDaily: 7,
        keepWeekly: 4,
        keepMonthly: 12,
        warnAfterHours: 48,
      },
      scheduler: { active: true, nextRunAt: "2026-06-02T12:00:00.000Z" },
      automatic: {
        lastRunAt: "2026-06-01T11:30:00.000Z",
        lastRunOk: false,
        lastError: longError,
      },
      activeJob: null,
      liveHead: { sequence: "1", chainHash: "a".repeat(64), bookRevision: "1" },
      backups: [],
      lastDrill: null,
      sameDisk: false,
    });
    expect(status.automatic.lastError).not.toBeNull();
    expect((status.automatic.lastError ?? "").length).toBeLessThanOrEqual(600);
    const failed = status.warnings.find((w) => w.code === "automatic_failed");
    expect(failed).toBeDefined();
    expect((failed?.message ?? "").length).toBeLessThanOrEqual(600);
    expect(() => validateSchema(status, ref("BackupStatus"), "output")).not.toThrow();
  });
});
