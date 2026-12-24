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

/** Supporting workpaper notes on drafts and posted entries, plus evidence references on journal.get
 * and verified workpapers.csv export in the year-end accountant pack. */

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const work of cleanup.splice(0)) work();
});

const setup = {
  name: "Willow Lane Studio",
  currency: "USD",
  fiscalYear: 2026,
  fiscalYearStartMonth: 1,
  basis: "accrual",
  periodModel: "monthly",
  accounts: [
    { code: "1000", name: "Business checking", role: "asset", tags: { cashFlowClass: "cash" } },
    {
      code: "1300",
      name: "Prepaid insurance",
      role: "asset",
      tags: { cashFlowClass: "operating" },
    },
    { code: "3000", name: "Owner capital", role: "equity", tags: { cashFlowClass: "financing" } },
    { code: "5100", name: "Insurance expense", role: "expense" },
  ],
};

async function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "rastrata-workpapers-"));
  const service = await LocalBookService.open(join(directory, "book.sqlite"));
  cleanup.push(() => {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const json = async (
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
    const text = await response.text();
    return { status: response.status, body: JSON.parse(text), text };
  };
  expect((await json("book.setup", setup, crypto.randomUUID())).body.ok).toBe(true);
  return { json };
}

test("saves, sanitizes, edits and carries workpaper notes and evidenceReference onto posted journal.get", async () => {
  const f = await fixture();
  const rawNote =
    "Annual GL policy #POL-9921: $1,200.00 / 12 months = $100.00/mo.\r\n\u202EJan 2026: 1/12\x07\nRemaining prepaid: $1,100.00";
  const created = await f.json(
    "drafts.create",
    {
      data: {
        date: "2026-01-31",
        reference: "PREPAID-INS-2026-01",
        narration: "January prepaid insurance amortisation",
        workpaper: rawNote,
        source: {
          id: "prepaid-ins-2026-01",
          description: "Monthly amortisation of annual general liability policy",
          evidenceReference: "Policy #POL-9921 (Hartford, paid 2026-01-02)",
        },
        lines: [
          { accountId: "5100", debit: "100.00", credit: "" },
          { accountId: "1300", debit: "", credit: "100.00" },
        ],
      },
    },
    crypto.randomUUID(),
  );
  expect(created.status, created.text).toBe(200);
  // Preserves newlines while stripping bidi overrides (\u202E) and bell control char (\x07)
  expect(created.body.data.data.workpaper).toBe(
    "Annual GL policy #POL-9921: $1,200.00 / 12 months = $100.00/mo.\nJan 2026: 1/12\nRemaining prepaid: $1,100.00",
  );

  // Edit via drafts.save
  const updatedNote = "=SUM(A1:A2) policy schedule\nMonth 1 of 12: $100.00";
  const saved = await f.json(
    "drafts.save",
    {
      draftId: created.body.data.id,
      expectedVersion: created.body.data.version,
      data: {
        ...created.body.data.data,
        workpaper: updatedNote,
      },
    },
    crypto.randomUUID(),
  );
  expect(saved.status, saved.text).toBe(200);
  expect(saved.body.data.data.workpaper).toBe(updatedNote);

  // Prepare and commit
  const planId = crypto.randomUUID();
  const prepared = await f.json(
    "journal.prepare",
    { draftId: saved.body.data.id, expectedVersion: saved.body.data.version },
    planId,
  );
  expect(prepared.body.data.valid, prepared.text).toBe(true);
  const committed = await f.json("operations.commit", {
    planId,
    planHash: prepared.body.data.planHash,
  });
  expect(committed.body.data.disposition, committed.text).toBe("committed");

  const journalId = prepared.body.data.effects.journals[0].id as string;
  const entry = await f.json("journal.get", { journalId });
  expect(entry.status, entry.text).toBe(200);
  expect(entry.body.data.workpaper).toBe(updatedNote);
  expect(entry.body.data.evidenceReference).toBe("Policy #POL-9921 (Hartford, paid 2026-01-02)");

  // Accountant pack includes workpapers.csv with spreadsheet formula injection neutralized
  const pack = await f.json("taxAccountant.build", { taxYear: 2026 });
  expect(pack.status, pack.text).toBe(200);
  const files = pack.body.data.files as { path: string; content: string }[];
  const wpFile = files.find((file) => file.path === "workpapers.csv");
  expect(wpFile).toBeDefined();
  expect(wpFile?.content).toContain("'=SUM(A1:A2) policy schedule");
  expect(wpFile?.content).toContain(journalId);
  const readme = files.find((file) => file.path === "README.md");
  expect(readme?.content).toContain("workpapers.csv");
});

test("omits blank workpapers, omits workpapers.csv when none exist, and enforces 16,000-char limit", async () => {
  const f = await fixture();
  const blank = await f.json(
    "drafts.create",
    {
      data: {
        date: "2026-01-10",
        reference: "FUND-1",
        narration: "Owner funding",
        workpaper: "   \n\t  ",
        lines: [
          { accountId: "1000", debit: "5000.00", credit: "" },
          { accountId: "3000", debit: "", credit: "5000.00" },
        ],
      },
    },
    crypto.randomUUID(),
  );
  expect(blank.status, blank.text).toBe(200);
  expect(blank.body.data.data.workpaper).toBeUndefined();

  // Post and confirm pack does not include workpapers.csv when no entries have workpapers
  const planId = crypto.randomUUID();
  const prepared = await f.json(
    "journal.prepare",
    { draftId: blank.body.data.id, expectedVersion: 1 },
    planId,
  );
  await f.json("operations.commit", { planId, planHash: prepared.body.data.planHash });
  const entry = await f.json("journal.get", { journalId: blank.body.data.id });
  expect(entry.body.data.workpaper).toBeUndefined();

  const pack = await f.json("taxAccountant.build", { taxYear: 2026 });
  expect(pack.status, pack.text).toBe(200);
  const files = pack.body.data.files as { path: string }[];
  expect(files.some((file) => file.path === "workpapers.csv")).toBe(false);

  // Oversized workpaper (> 16,000 chars) is rejected cleanly by schema validation
  const oversized = await f.json(
    "drafts.create",
    {
      data: {
        date: "2026-01-15",
        reference: "BIG",
        narration: "Too large",
        workpaper: "a".repeat(16_001),
        lines: [
          { accountId: "1000", debit: "10.00", credit: "" },
          { accountId: "3000", debit: "", credit: "10.00" },
        ],
      },
    },
    crypto.randomUUID(),
  );
  expect(oversized.status).toBe(400);
  expect(oversized.body.error.code).toBe("invalid_input");
});
