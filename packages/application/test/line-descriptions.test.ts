import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApplicationHttp } from "../src/http.ts";
import { LocalBookService } from "../src/local.ts";
import { APPLICATION_API_VERSION, BUSINESS_PERMISSIONS } from "../src/schema.ts";

/** A description on each line of an entry, and receipts kept with a draft before it posts. Both are kept
 * beside the posted journal, as its reference and supporting note are: the ledger, its hashes and its
 * figures are the same with or without them, and nothing changes them once the entry has posted. */

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const work of cleanup.splice(0)) work();
});

const setup = {
  name: "Harbor Studio",
  currency: "USD",
  fiscalYear: 2026,
  fiscalYearStartMonth: 1,
  basis: "cash",
  periodModel: "monthly",
  accounts: [
    { code: "1000", name: "Business checking", role: "asset", tags: { cashFlowClass: "cash" } },
    {
      code: "2100",
      name: "Payroll liabilities",
      role: "liability",
      tags: { cashFlowClass: "operating" },
    },
    { code: "3000", name: "Owner capital", role: "equity", tags: { cashFlowClass: "financing" } },
    { code: "6100", name: "Wages and salaries", role: "expense" },
    { code: "6110", name: "Payroll taxes", role: "expense" },
  ],
};

const SAMPLE_PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\n");

async function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "rastrata-line-descriptions-"));
  const service = await LocalBookService.open(join(directory, "book.sqlite"));
  cleanup.push(() => {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const http = new ApplicationHttp(service, {
    bookId: service.bookId,
    permissions: BUSINESS_PERMISSIONS,
  });
  const call = async (name: string, input: unknown = {}, write = false) => {
    const response = await http.fetch(
      new Request(`http://127.0.0.1:4010/v1/${name}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: APPLICATION_API_VERSION,
          bookId: "local-book",
          input,
          ...(write ? { operationId: crypto.randomUUID() } : {}),
        }),
      }),
    );
    const text = await response.text();
    return { status: response.status, body: JSON.parse(text), text };
  };
  const upload = async (bytes: Uint8Array, name: string) => {
    const response = await http.fetch(
      new Request("http://127.0.0.1:4010/v1/uploads", {
        method: "POST",
        headers: {
          "content-type": "application/pdf",
          "x-upload-for": "evidence",
          "x-upload-name": name,
        },
        body: bytes as BodyInit,
      }),
    );
    const body = JSON.parse(await response.text());
    expect(response.status, JSON.stringify(body)).toBe(200);
    return body.data.sha256 as string;
  };
  const download = (sha256: string) =>
    http.fetch(new Request(`http://127.0.0.1:4010/v1/evidence/${sha256}`, { method: "GET" }));
  /** Save a draft, prepare it and commit it, as the entry form does. */
  const post = async (draft: { id: string; version: number }) => {
    const prepared = await call(
      "journal.prepare",
      { draftId: draft.id, expectedVersion: draft.version },
      true,
    );
    expect(prepared.status, prepared.text).toBe(200);
    expect(prepared.body.data.valid, prepared.text).toBe(true);
    const committed = await call(
      "operations.commit",
      { planId: prepared.body.data.planId, planHash: prepared.body.data.planHash },
      true,
    );
    expect(committed.body.data.disposition, committed.text).toBe("committed");
    return prepared.body.data.effects.journals[0].id as string;
  };
  expect((await call("book.setup", setup, true)).body.ok).toBe(true);
  return { service, call, upload, download, post };
}

const payroll = {
  date: "2026-03-31",
  reference: "PAY-03",
  narration: "March payroll",
  lines: [
    { accountId: "6100", debit: "8000.00", credit: "", description: "   " },
    {
      accountId: "6110",
      debit: "612.00",
      credit: "",
      description: "  Employer Social Security\nand Medicare  ",
    },
    {
      accountId: "2100",
      debit: "",
      credit: "2148.00",
      description: "Withholding and employer taxes due April 15",
    },
    { accountId: "1000", debit: "", credit: "6464.00" },
  ],
};

test("a line keeps only the description typed for it, and the entry, the ledger and its file say it", async () => {
  const f = await fixture();
  const created = await f.call("drafts.create", { data: payroll }, true);
  expect(created.status, created.text).toBe(200);
  // Only what was typed is kept: a blank description is no description, and the text is one plain line.
  expect(
    created.body.data.data.lines.map((line: { description?: string }) => line.description),
  ).toEqual([
    undefined,
    "Employer Social Security and Medicare",
    "Withholding and employer taxes due April 15",
    undefined,
  ]);

  const journalId = await f.post(created.body.data);
  const entry = (await f.call("journal.get", { journalId })).body.data;
  expect(entry.narration).toBe("March payroll");
  expect(entry.lines.map((line: { description?: string }) => line.description ?? null)).toEqual([
    null,
    "Employer Social Security and Medicare",
    "Withholding and employer taxes due April 15",
    null,
  ]);

  // The general ledger says a line's own description beside the entry's; its figures and fingerprint are the
  // ledger's alone.
  const ledger = (await f.call("reports.generalLedger", { asOf: "2026-03-31" })).body.data;
  const byAccount = new Map(
    ledger.lines.map((line: { accountId: string; description?: string; narration: string }) => [
      line.accountId,
      line,
    ]),
  );
  expect(byAccount.get("6110")).toMatchObject({
    narration: "March payroll",
    description: "Employer Social Security and Medicare",
  });
  expect(byAccount.get("6100")).not.toHaveProperty("description");

  // Its file puts the line's own description in a last column of its own, after the columns it always had.
  const file = (await f.call("reports.export", { statement: "general-ledger", asOf: "2026-03-31" }))
    .body.data;
  const rows = (file.content as string).split(/\r?\n/);
  const head = rows.find((row) => row.startsWith("Row,"));
  expect(head).toBe(
    "Row,Code,Account,Date,Journal ID,Description,Debit,Credit,Balance,Line description",
  );
  expect(rows.find((row) => row.includes("612.00"))).toEndWith(
    ",Employer Social Security and Medicare",
  );
  // An opening balance and a line without a description of its own leave the last column empty.
  expect(rows.find((row) => row.startsWith("opening,"))).toEndWith(",");
  expect(rows.find((row) => row.includes("8000.00") && row.startsWith("line,"))).toEndWith(",");
});

test("a line's description is kept beside the journal, never in it, and cannot change once the entry posts", async () => {
  const f = await fixture();
  const created = (await f.call("drafts.create", { data: payroll }, true)).body.data;
  const journalId = await f.post(created);

  // What the ledger sealed and hashed is the same command whatever the lines say of themselves.
  const sealed = f.service.store
    .query("SELECT sealed_command FROM app_actions WHERE kind = 'postDraft'")
    .all() as { sealed_command: string }[];
  expect(sealed).toHaveLength(1);
  expect(sealed[0]?.sealed_command).not.toContain("Employer");
  expect(sealed[0]?.sealed_command).not.toContain("Withholding");

  const before = (await f.call("journal.get", { journalId })).body.data;
  // The draft it posted from is not a draft any more: it cannot be edited, reopened or thrown away.
  const posted = (await f.call("drafts.get", { draftId: created.id })).body.data;
  expect(posted.status).toBe("posted");
  const edited = await f.call(
    "drafts.save",
    {
      draftId: created.id,
      expectedVersion: posted.version,
      data: {
        ...payroll,
        lines: payroll.lines.map((line) => ({ ...line, description: "Changed afterwards" })),
      },
    },
    true,
  );
  expect(edited.status).not.toBe(200);
  const discarded = await f.call(
    "drafts.discard",
    { draftId: created.id, expectedVersion: posted.version },
    true,
  );
  expect(discarded.status).not.toBe(200);
  const recovered = await f.call(
    "drafts.recover",
    {
      draftId: created.id,
      expectedVersion: posted.version,
      postingOperationId: posted.postingOperationId,
    },
    true,
  );
  expect(recovered.status).not.toBe(200);
  // Notes and receipts can be added to a posted entry; its lines are not among the things they can say.
  const annotated = await f.call(
    "entries.annotate",
    { journalId, lines: [{ description: "Changed afterwards" }] },
    true,
  );
  expect(annotated.status).toBe(400);

  const after = (await f.call("journal.get", { journalId })).body.data;
  expect(after.lines).toEqual(before.lines);
  expect(after.narration).toBe(before.narration);
});

test("a description longer than a line can hold is refused, and the draft is not kept", async () => {
  const f = await fixture();
  const long = await f.call(
    "drafts.create",
    {
      data: {
        ...payroll,
        lines: payroll.lines.map((line, index) =>
          index === 0 ? { ...line, description: "x".repeat(1001) } : line,
        ),
      },
    },
    true,
  );
  expect(long.status).toBe(400);
  expect(long.body.error.code).toBe("invalid_input");
});

test("receipts are kept with a draft, can be looked at while it is written, and become the entry's when it posts", async () => {
  const f = await fixture();
  const sha256 = await f.upload(SAMPLE_PDF, "payroll-register-march.pdf");

  // A file that was never uploaded to this book is refused by its place in the list.
  const unknown = await f.call(
    "drafts.create",
    { data: { ...payroll, attachments: [{ sha256: "f".repeat(64), kind: "receipt" }] } },
    true,
  );
  expect(unknown.status).toBe(400);
  expect(unknown.body.error.code).toBe("evidence_not_uploaded");

  // The books fill in what the file is; what a caller said of its type and size is not kept.
  const created = await f.call(
    "drafts.create",
    {
      data: {
        ...payroll,
        attachments: [
          { sha256, kind: "invoice", mediaType: "text/html", size: 1 },
          { sha256, kind: "receipt" },
        ],
      },
    },
    true,
  );
  expect(created.status, created.text).toBe(200);
  expect(created.body.data.data.attachments).toEqual([
    {
      sha256,
      kind: "invoice",
      filename: "payroll-register-march.pdf",
      mediaType: "application/pdf",
      size: SAMPLE_PDF.byteLength,
    },
  ]);
  // While the entry is being written, the people writing it can open the file.
  expect((await f.download(sha256)).status).toBe(200);

  const journalId = await f.post(created.body.data);
  const entry = (await f.call("journal.get", { journalId })).body.data;
  expect(entry.annotation.attachments).toHaveLength(1);
  expect(entry.annotation.attachments[0]).toMatchObject({
    sha256,
    kind: "invoice",
    filename: "payroll-register-march.pdf",
    mediaType: "application/pdf",
  });
  expect((await f.download(sha256)).status).toBe(200);
});

test("discarding a draft takes its receipts with it, and the uploaded file stays in the book's files", async () => {
  const f = await fixture();
  const sha256 = await f.upload(SAMPLE_PDF, "lunch-receipt.pdf");
  const created = (
    await f.call(
      "drafts.create",
      { data: { ...payroll, attachments: [{ sha256, kind: "receipt" }] } },
      true,
    )
  ).body.data;
  expect((await f.download(sha256)).status).toBe(200);
  const discarded = await f.call(
    "drafts.discard",
    { draftId: created.id, expectedVersion: created.version },
    true,
  );
  expect(discarded.status, discarded.text).toBe(200);
  // Nothing names the file any more, so it is not served; the bytes are still in the archive, which never
  // deletes, and the same file can be attached again.
  expect((await f.download(sha256)).status).toBe(404);
  const again = await f.call(
    "drafts.create",
    { data: { ...payroll, attachments: [{ sha256, kind: "receipt" }] } },
    true,
  );
  expect(again.status, again.text).toBe(200);
});
