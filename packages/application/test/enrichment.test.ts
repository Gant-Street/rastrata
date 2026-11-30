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

/** Universal entry enrichment, content-addressed receipt/evidence uploads, safe attachment
 * downloads, Payees & 1099 explicit payee overrides, and Accountant Pack workpapers/evidence
 * manifest exports. */

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const work of cleanup.splice(0)) work();
});

const setup = {
  name: "Creekside Design LLC",
  currency: "USD",
  fiscalYear: 2026,
  fiscalYearStartMonth: 1,
  basis: "cash",
  periodModel: "monthly",
  accounts: [
    { code: "1000", name: "Business checking", role: "asset", tags: { cashFlowClass: "cash" } },
    { code: "3000", name: "Owner capital", role: "equity", tags: { cashFlowClass: "financing" } },
    { code: "3100", name: "Owner draw", role: "equity", tags: { cashFlowClass: "financing" } },
    { code: "4000", name: "Client services", role: "income" },
    { code: "6090", name: "Office expense", role: "expense" },
    { code: "6100", name: "Contract labor", role: "expense" },
  ],
};

// Minimal valid magic-byte payloads for each supported evidence media type.
const SAMPLE_PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\n");
const SAMPLE_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const SAMPLE_JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const SAMPLE_WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

async function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "rastrata-enrichment-"));
  const service = await LocalBookService.open(join(directory, "book.sqlite"));
  cleanup.push(() => {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const http = (
    permissions: readonly BusinessPermission[] = BUSINESS_PERMISSIONS,
    ownerKey?: string,
  ) =>
    new ApplicationHttp(
      service,
      { bookId: service.bookId, permissions },
      ownerKey ? { ownerKey } : {},
    );

  const json = async (
    name: string,
    input: unknown = {},
    operationId?: string,
    options: {
      permissions?: readonly BusinessPermission[];
      token?: string;
      ownerKey?: string;
    } = {},
  ) => {
    const server = http(options.permissions ?? BUSINESS_PERMISSIONS, options.ownerKey);
    const response = await server.fetch(
      new Request(`http://127.0.0.1:4010/v1/${name}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        },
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

  const upload = async (
    bytes: Uint8Array | string,
    headers: Record<string, string>,
    options: {
      permissions?: readonly BusinessPermission[];
      token?: string;
      ownerKey?: string;
    } = {},
  ) => {
    const server = http(options.permissions ?? BUSINESS_PERMISSIONS, options.ownerKey);
    const body =
      typeof bytes === "string" ? new TextEncoder().encode(bytes) : new Uint8Array(bytes);
    const response = await server.fetch(
      new Request("http://127.0.0.1:4010/v1/uploads", {
        method: "POST",
        headers: {
          ...headers,
          ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        },
        body,
      }),
    );
    const text = await response.text();
    return { status: response.status, body: JSON.parse(text), text };
  };

  const downloadEvidence = async (
    sha256: string,
    options: {
      method?: string;
      query?: string;
      permissions?: readonly BusinessPermission[];
      token?: string;
      ownerKey?: string;
    } = {},
  ) => {
    const server = http(options.permissions ?? BUSINESS_PERMISSIONS, options.ownerKey);
    return server.fetch(
      new Request(`http://127.0.0.1:4010/v1/evidence/${sha256}${options.query ?? ""}`, {
        method: options.method ?? "GET",
        headers: options.token ? { authorization: `Bearer ${options.token}` } : {},
      }),
    );
  };

  const postManual = async (params: {
    date: string;
    reference: string;
    narration: string;
    workpaper?: string;
    lines: { accountId: string; debit: string; credit: string }[];
  }) => {
    const posted = await json(
      "journal.post",
      {
        data: {
          date: params.date,
          reference: params.reference,
          narration: params.narration,
          ...(params.workpaper ? { workpaper: params.workpaper } : {}),
          lines: params.lines,
        },
      },
      crypto.randomUUID(),
    );
    expect(posted.status, posted.text).toBe(200);
    expect(posted.body.data.receipt?.disposition, posted.text).toBe("committed");
    return posted.body.data.plan.effects.journals[0].id as string;
  };

  expect((await json("book.setup", setup, crypto.randomUUID())).body.ok).toBe(true);
  return { service, json, upload, downloadEvidence, postManual };
}

test("evidence uploads accept valid magic-byte formats and reject spoofed or active HTML/SVG payloads", async () => {
  const f = await fixture();

  const pdf = await f.upload(SAMPLE_PDF, {
    "content-type": "application/pdf",
    "x-upload-for": "evidence",
    "x-upload-name": "apple-invoice-123.pdf",
  });
  expect(pdf.status, pdf.text).toBe(200);
  expect(pdf.body.data.mediaType).toBe("application/pdf");
  expect(pdf.body.data.sha256).toMatch(/^[0-9a-f]{64}$/);

  // Content-addressed dedup returns exact same sha256
  const pdfAgain = await f.upload(SAMPLE_PDF, {
    "content-type": "application/pdf",
    "x-upload-for": "evidence",
    "x-upload-name": "apple-invoice-123.pdf",
  });
  expect(pdfAgain.status).toBe(200);
  expect(pdfAgain.body.data.sha256).toBe(pdf.body.data.sha256);

  // Valid PNG, JPEG, WebP, plain text, JSON
  for (const [bytes, contentType] of [
    [SAMPLE_PNG, "image/png"],
    [SAMPLE_JPG, "image/jpeg"],
    [SAMPLE_WEBP, "image/webp"],
    ["Receipt #100\nTotal: $244.78", "text/plain; charset=utf-8"],
    ['{"vendor":"Apple","total":"2181.91"}', "application/json"],
  ] as const) {
    const res = await f.upload(bytes, {
      "content-type": contentType,
      "x-upload-for": "evidence",
    });
    expect(res.status, `${contentType}: ${res.text}`).toBe(200);
  }

  // Spoofed PDF magic bytes rejected
  const fakePdf = await f.upload("not a pdf at all", {
    "content-type": "application/pdf",
    "x-upload-for": "evidence",
  });
  expect(fakePdf.status).toBe(415);
  expect(fakePdf.body.error.code).toBe("media_type_unsupported");

  // Spoofed PNG magic bytes rejected
  const fakePng = await f.upload(SAMPLE_JPG, {
    "content-type": "image/png",
    "x-upload-for": "evidence",
  });
  expect(fakePng.status).toBe(415);

  // Active HTML and SVG rejected both directly and smuggled as text/plain
  const html = await f.upload("<html><script>alert(1)</script></html>", {
    "content-type": "text/html",
    "x-upload-for": "evidence",
  });
  expect(html.status).toBe(415);

  const svg = await f.upload("<svg onload=alert(1)></svg>", {
    "content-type": "image/svg+xml",
    "x-upload-for": "evidence",
  });
  expect(svg.status).toBe(415);

  const smuggledHtml = await f.upload("<!doctype html><html><script>alert(1)</script></html>", {
    "content-type": "text/plain",
    "x-upload-for": "evidence",
  });
  expect(smuggledHtml.status).toBe(415);

  const smuggledSvg = await f.upload('<svg xmlns="http://www.w3.org/2000/svg"></svg>', {
    "content-type": "text/plain",
    "x-upload-for": "evidence",
  });
  expect(smuggledSvg.status).toBe(415);

  // Malformed JSON rejected
  const badJson = await f.upload("{not valid json", {
    "content-type": "application/json",
    "x-upload-for": "evidence",
  });
  expect(badJson.status).toBe(415);
});

test("entries.annotate is append-only, idempotent, non-mutating, and enforces safe evidence downloads", async () => {
  const f = await fixture();
  const journalId = await f.postManual({
    date: "2026-11-17",
    reference: "APPLE-2026-11",
    narration: "Apple Store iPhone 50/50 split",
    lines: [
      { accountId: "6090", debit: "1090.96", credit: "" },
      { accountId: "3100", debit: "1090.95", credit: "" },
      { accountId: "1000", debit: "", credit: "2181.91" },
    ],
  });
  const secondJournalId = await f.postManual({
    date: "2026-11-18",
    reference: "OTHER-1",
    narration: "Office supplies",
    lines: [
      { accountId: "6090", debit: "42.00", credit: "" },
      { accountId: "1000", debit: "", credit: "42.00" },
    ],
  });

  const beforeBook = await f.json("book.get");
  const revisionBefore = beforeBook.body.data.head.revision as string;

  // Upload evidence receipt; before attachment, download MUST be 404
  const uploaded = await f.upload(SAMPLE_PDF, {
    "content-type": "application/pdf",
    "x-upload-for": "evidence",
    "x-upload-name": 'apple "receipt";1.pdf',
  });
  const sha = uploaded.body.data.sha256 as string;
  const unattachedDownload = await f.downloadEvidence(sha);
  expect(unattachedDownload.status).toBe(404);

  // Upload a statement CSV (omitted X-Upload-For) and verify it cannot be attached as evidence
  const csvUpload = await f.upload("Date,Description,Amount\n2026-11-17,Test,-10.00\n", {
    "content-type": "text/csv",
  });
  expect(csvUpload.status).toBe(200);
  const attachCsv = await f.json(
    "entries.annotate",
    {
      journalId,
      attachments: [{ sha256: csvUpload.body.data.sha256, kind: "receipt" }],
    },
    crypto.randomUUID(),
  );
  expect(attachCsv.status).toBe(415);

  // Annotate posted entry with full CPA substantiation
  const op1 = crypto.randomUUID();
  const annotated = await f.json(
    "entries.annotate",
    {
      journalId,
      workpaper:
        "50% business use phone (IRS de minimis safe harbor)\r\n\u202ETotal: $2,181.91\x07",
      externalRef: "APPLE-INV-99881",
      taxTag: "mixed_use",
      businessPct: 50,
      attachments: [
        {
          sha256: sha,
          kind: "invoice",
          summary: "iPhone Pro + Case\nTotal $2,181.91",
        },
      ],
    },
    op1,
  );
  expect(annotated.status, annotated.text).toBe(200);
  expect(annotated.body.data.workpaper).toBe(
    "50% business use phone (IRS de minimis safe harbor)\nTotal: $2,181.91",
  );
  expect(annotated.body.data.externalRef).toBe("APPLE-INV-99881");
  expect(annotated.body.data.taxTag).toBe("mixed_use");
  expect(annotated.body.data.businessPct).toBe(50);
  expect(annotated.body.data.attachments).toHaveLength(1);
  expect(annotated.body.data.attachments[0].sha256).toBe(sha);

  // Idempotent retry with same operationId succeeds without duplicating attachments
  const retry = await f.json(
    "entries.annotate",
    {
      journalId,
      workpaper:
        "50% business use phone (IRS de minimis safe harbor)\r\n\u202ETotal: $2,181.91\x07",
      externalRef: "APPLE-INV-99881",
      taxTag: "mixed_use",
      businessPct: 50,
      attachments: [{ sha256: sha, kind: "invoice" }],
    },
    op1,
  );
  expect(retry.status).toBe(200);
  expect(retry.body.data.attachments).toHaveLength(1);

  // Reusing same operationId against a different journalId fails with 409 conflict
  const conflict = await f.json(
    "entries.annotate",
    { journalId: secondJournalId, externalRef: "WRONG" },
    op1,
  );
  expect(conflict.status).toBe(409);
  expect(conflict.body.error.code).toBe("operation_conflict");

  // Book revision NEVER changes on annotation
  const afterBook = await f.json("book.get");
  expect(afterBook.body.data.head.revision).toBe(revisionBefore);

  // journal.get projects both top-level workpaper and full annotation object
  const fetched = await f.json("journal.get", { journalId });
  expect(fetched.status, fetched.text).toBe(200);
  expect(fetched.body.data.workpaper).toBe(
    "50% business use phone (IRS de minimis safe harbor)\nTotal: $2,181.91",
  );
  expect(fetched.body.data.annotation.externalRef).toBe("APPLE-INV-99881");
  expect(fetched.body.data.annotation.taxTag).toBe("mixed_use");
  expect(fetched.body.data.annotation.businessPct).toBe(50);
  expect(fetched.body.data.annotation.attachments).toHaveLength(1);

  // Subsequent annotation updates one field without clobbering existing fields or attachments
  const patched = await f.json(
    "entries.annotate",
    { journalId, taxTag: "de_minimis_safe_harbor" },
    crypto.randomUUID(),
  );
  expect(patched.status).toBe(200);
  expect(patched.body.data.taxTag).toBe("de_minimis_safe_harbor");
  expect(patched.body.data.businessPct).toBe(50);
  expect(patched.body.data.externalRef).toBe("APPLE-INV-99881");
  expect(patched.body.data.attachments).toHaveLength(1);

  // Clearing a field with null works without touching other fields
  const cleared = await f.json(
    "entries.annotate",
    { journalId, businessPct: null },
    crypto.randomUUID(),
  );
  expect(cleared.status).toBe(200);
  expect(cleared.body.data.businessPct).toBeNull();
  expect(cleared.body.data.taxTag).toBe("de_minimis_safe_harbor");

  // GET /v1/evidence/:sha256 now serves bytes with strict security headers and sanitized filename
  const download = await f.downloadEvidence(sha);
  expect(download.status).toBe(200);
  expect(download.headers.get("content-type")).toBe("application/pdf");
  expect(download.headers.get("x-content-type-options")).toBe("nosniff");
  expect(download.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  expect(download.headers.get("content-disposition")).toBe(
    'attachment; filename="apple _receipt__1.pdf"',
  );
  expect(new Uint8Array(await download.arrayBuffer())).toEqual(SAMPLE_PDF);

  // Non-GET and query params refused
  expect((await f.downloadEvidence(sha, { method: "POST" })).status).toBe(405);
  expect((await f.downloadEvidence(sha, { query: "?inline=1" })).status).toBe(404);

  // Unattached evidence uploaded to a different book cannot be read from that book
  const other = await fixture();
  expect((await other.downloadEvidence(sha)).status).toBe(404);
});

test("explicit payeeId annotation overrides Money by payee and 1099 vendor totals while preserving exact P&L tie-out", async () => {
  const f = await fixture();

  // Create a contractor vendor/payee whose words do NOT appear in the bank narration
  const vendor = await f.json(
    "taxVendors.save",
    {
      name: "Rivera Architecture LLC",
      payeeKeys: ["rivera architecture"],
      reporting: "yes",
      paidBy: "bank",
    },
    crypto.randomUUID(),
  );
  expect(vendor.status, vendor.text).toBe(200);
  const payeeId = vendor.body.data.vendor.id as string;

  // Mark 6100 Contract labor as 1099-reportable
  expect(
    (await f.json("taxVendors.setAccounts", { add: ["6100"] }, crypto.randomUUID())).status,
  ).toBe(200);

  // Post a manual check payment whose narration has no vendor name
  const checkJournalId = await f.postManual({
    date: "2026-06-15",
    reference: "CHK-104",
    narration: "Check #104",
    lines: [
      { accountId: "6100", debit: "2500.00", credit: "" },
      { accountId: "1000", debit: "", credit: "2500.00" },
    ],
  });

  // Before annotation: sits in noPayee.byHand, 0 under Rivera in both Payees and 1099
  const beforePayees = await f.json("payees.totals", { from: "2026-01-01", asOf: "2026-12-31" });
  expect(beforePayees.status, beforePayees.text).toBe(200);
  expect(beforePayees.body.data.tieOut.matches).toBe(true);
  expect(beforePayees.body.data.rows).toHaveLength(0);
  expect(beforePayees.body.data.noPayee.byHand.spent).toBe("2500.00");
  const popBefore = beforePayees.body.data.populationHash as string;

  const before1099 = await f.json("taxVendors.list", { taxYear: 2026 });
  expect(before1099.status, before1099.text).toBe(200);
  expect(before1099.body.data.vendors[0].counted).toBe("0.00");

  // Annotate entry with explicit canonical payeeId + check image + workpaper
  const checkImg = await f.upload(SAMPLE_PNG, {
    "content-type": "image/png",
    "x-upload-for": "evidence",
    "x-upload-name": "check-104.png",
  });
  const ann = await f.json(
    "entries.annotate",
    {
      journalId: checkJournalId,
      payeeId,
      externalRef: "CHK-104 / INV-2026-06",
      taxTag: "reportable_1099",
      workpaper: "=HYPERLINK(check) Architectural drawings retainer — W-9 on file",
      attachments: [
        {
          sha256: checkImg.body.data.sha256,
          kind: "check_image",
          summary: "Check #104 payable to Rivera Architecture LLC $2,500.00",
        },
      ],
    },
    crypto.randomUUID(),
  );
  expect(ann.status, ann.text).toBe(200);

  // After annotation: moves into Rivera's row, exact P&L tie-out holds, populationHash updates
  const afterPayees = await f.json("payees.totals", { from: "2026-01-01", asOf: "2026-12-31" });
  expect(afterPayees.status, afterPayees.text).toBe(200);
  expect(afterPayees.body.data.tieOut.matches).toBe(true);
  expect(afterPayees.body.data.populationHash).not.toBe(popBefore);
  expect(afterPayees.body.data.rows).toHaveLength(1);
  expect(afterPayees.body.data.rows[0].payeeId).toBe(payeeId);
  expect(afterPayees.body.data.rows[0].spent).toBe("2500.00");
  expect(afterPayees.body.data.noPayee.byHand.spent).toBe("0.00");

  // payees.get shows the transaction with payee populated and matched-word key null
  const payeeDetail = await f.json("payees.get", {
    payeeId,
    from: "2026-01-01",
    asOf: "2026-12-31",
  });
  expect(payeeDetail.status, payeeDetail.text).toBe(200);
  expect(payeeDetail.body.data.transactions).toHaveLength(1);
  expect(payeeDetail.body.data.transactions[0].payee.id).toBe(payeeId);
  expect(payeeDetail.body.data.transactions[0].key).toBeNull();

  // 1099 vendor totals automatically attribute the $2,500 check to Rivera Architecture LLC
  const after1099 = await f.json("taxVendors.list", { taxYear: 2026 });
  expect(after1099.status, after1099.text).toBe(200);
  expect(after1099.body.data.vendors[0].counted).toBe("2500.00");
  expect(after1099.body.data.vendors[0].meetsThreshold).toBe(true);

  // Accountant pack emits both workpapers.csv and evidence.csv with formula neutralization
  const pack = await f.json("taxAccountant.build", { taxYear: 2026 });
  expect(pack.status, pack.text).toBe(200);
  const files = pack.body.data.files as { path: string; content: string }[];
  const wp = files.find((file) => file.path === "workpapers.csv");
  const ev = files.find((file) => file.path === "evidence.csv");
  const readme = files.find((file) => file.path === "README.md");
  expect(wp).toBeDefined();
  expect(ev).toBeDefined();
  expect(wp?.content).toContain("CHK-104 / INV-2026-06");
  expect(wp?.content).toContain("Rivera Architecture LLC");
  expect(wp?.content).toContain("reportable_1099");
  expect(wp?.content).toContain("'=HYPERLINK(check)");
  expect(ev?.content).toContain(checkImg.body.data.sha256);
  expect(ev?.content).toContain("check_image");
  expect(ev?.content).toContain("check-104.png");
  expect(readme?.content).toContain("workpapers.csv");
  expect(readme?.content).toContain("evidence.csv");
});

test("plugin tokens may upload evidence blobs but cannot download book evidence or call entries.annotate", async () => {
  const f = await fixture();
  const ownerKey = `rso_${"A".repeat(43)}`;

  // Install a plugin token via owner
  const installed = await f.json(
    "plugins.install",
    {
      manifest: {
        id: "test-ramp",
        name: "Test Card Connector",
        version: "0.1.0",
        description: "Test connector for evidence upload permissions",
        domains: ["api.ramp.com"],
        authKind: "oauth2",
      },
    },
    crypto.randomUUID(),
    { ownerKey, token: ownerKey },
  );
  expect(installed.status, installed.text).toBe(200);
  const minted = await f.json(
    "plugins.createToken",
    { pluginId: "test-ramp", label: "Ramp connector test" },
    crypto.randomUUID(),
    { ownerKey, token: ownerKey },
  );
  expect(minted.status, minted.text).toBe(200);
  const pluginToken = minted.body.data.token as string;
  expect(pluginToken.startsWith("rsp_")).toBe(true);

  // Plugin token CAN upload X-Upload-For: evidence
  const evUpload = await f.upload(
    SAMPLE_PDF,
    {
      "content-type": "application/pdf",
      "x-upload-for": "evidence",
      "x-upload-name": "ramp-receipt.pdf",
    },
    { ownerKey, token: pluginToken },
  );
  expect(evUpload.status, evUpload.text).toBe(200);

  // Plugin token CANNOT upload a statement (omitted X-Upload-For)
  const stmtUpload = await f.upload(
    "Date,Description,Amount\n2026-01-01,X,-1.00\n",
    {
      "content-type": "text/csv",
    },
    { ownerKey, token: pluginToken },
  );
  expect(stmtUpload.status).toBe(403);

  // Attach that uploaded evidence as owner
  const jId = await f.postManual({
    date: "2026-07-01",
    reference: "RAMP-1",
    narration: "Software purchase",
    lines: [
      { accountId: "6090", debit: "99.00", credit: "" },
      { accountId: "1000", debit: "", credit: "99.00" },
    ],
  });
  expect(
    (
      await f.json(
        "entries.annotate",
        {
          journalId: jId,
          attachments: [{ sha256: evUpload.body.data.sha256, kind: "receipt" }],
        },
        crypto.randomUUID(),
        { ownerKey, token: ownerKey },
      )
    ).status,
  ).toBe(200);

  // Plugin token CANNOT download evidence or call entries.annotate
  const dl = await f.downloadEvidence(evUpload.body.data.sha256, { ownerKey, token: pluginToken });
  expect(dl.status).toBe(403);
  const callAnnotate = await f.json(
    "entries.annotate",
    { journalId: jId, externalRef: "SNEAKY" },
    crypto.randomUUID(),
    { ownerKey, token: pluginToken },
  );
  expect(callAnnotate.status).toBe(403);
});

test("plugin bankLine receipts and memos plus inbox.categorize enrichment carry automatically onto posted entries", async () => {
  const f = await fixture();

  // Create a payee for explicit attribution during categorization
  const payee = await f.json(
    "payees.save",
    { name: "Apple Inc.", words: ["apple store"] },
    crypto.randomUUID(),
  );
  expect(payee.status, payee.text).toBe(200);
  const payeeId = payee.body.data.payee.id as string;

  // Install a card connector plugin mapped to 1000 checking
  const installed = await f.json(
    "plugins.install",
    {
      manifest: {
        id: "card-sync",
        name: "Card Connector",
        version: "0.1.0",
        description: "Test card feed with receipts",
        domains: ["api.example.com"],
        authKind: "oauth2",
      },
      accountMap: [{ accountKey: "card-sync:main", ledgerAccountId: "1000" }],
    },
    crypto.randomUUID(),
  );
  expect(installed.status, installed.text).toBe(200);

  // Archive raw plugin payload + connector receipt PDF via X-Upload-For: evidence
  const rawPayload = await f.upload('{"txs":[{"id":"tx_1"}]}', {
    "content-type": "application/json",
    "x-upload-for": "plugin",
    "x-upload-name": "card-sync-page-1.json",
  });
  expect(rawPayload.status, rawPayload.text).toBe(200);

  const connectorReceipt = await f.upload(SAMPLE_PDF, {
    "content-type": "application/pdf",
    "x-upload-for": "evidence",
    "x-upload-name": "ramp-receipt-tx1.pdf",
  });
  expect(connectorReceipt.status, connectorReceipt.text).toBe(200);

  // Push two bank lines with connector memo, reference, and receipt attachment
  const pushed = await f.json(
    "plugins.push",
    {
      pluginId: "card-sync",
      sourceKey: "card-sync:main",
      rawSha256: rawPayload.body.data.sha256,
      bankLines: [
        {
          accountKey: "card-sync:main",
          providerId: "tx_1",
          rawIndex: 0,
          postedOn: "2026-10-05",
          amount: "-2181.91",
          currency: "USD",
          description: "CARD PURCHASE 9910",
          reference: "RAMP-TX-1",
          memo: "Cardholder memo: iPhone for business testing",
          attachments: [
            {
              sha256: connectorReceipt.body.data.sha256,
              kind: "receipt",
              filename: "ramp-receipt-tx1.pdf",
              summary: "OCR: Apple Store — $2,181.91",
            },
          ],
        },
        {
          accountKey: "card-sync:main",
          providerId: "tx_2",
          rawIndex: 1,
          postedOn: "2026-10-06",
          amount: "-75.00",
          currency: "USD",
          description: "FIGMA SUBSCRIPTION",
          reference: "RAMP-TX-2",
          memo: "Design tool monthly renewal",
          attachments: [
            {
              sha256: connectorReceipt.body.data.sha256,
              kind: "receipt",
            },
          ],
        },
      ],
    },
    crypto.randomUUID(),
  );
  expect(pushed.status, pushed.text).toBe(200);
  expect(pushed.body.data.newCount).toBe(2);

  // Inbox surfaces connector memo and attachments right in For review
  const listed = await f.json("inbox.list", { filter: { status: ["new", "proposed"] } });
  expect(listed.status, listed.text).toBe(200);
  const tx1 = (
    listed.body.data.items as {
      id: string;
      line: { providerId?: string; memo?: string; attachments?: unknown[] };
    }[]
  ).find((item) => item.line.providerId === "tx_1");
  const tx2 = (listed.body.data.items as { id: string; line: { providerId?: string } }[]).find(
    (item) => item.line.providerId === "tx_2",
  );
  expect(tx1?.line.memo).toBe("Cardholder memo: iPhone for business testing");
  expect(tx1?.line.attachments).toHaveLength(1);

  // Categorize tx1 with manual 50/50 split + extra receipt + explicit payee + tax tag + businessPct
  const manualPhoto = await f.upload(SAMPLE_PNG, {
    "content-type": "image/png",
    "x-upload-for": "evidence",
    "x-upload-name": "manual-split-note.png",
  });
  const cat1 = await f.json(
    "inbox.categorize",
    {
      itemIds: [tx1?.id],
      splits: [
        { accountId: "6090", amount: "1090.96" },
        { accountId: "3100", amount: "1090.95" },
      ],
      workpaper: "50% business / 50% owner draw under de minimis safe harbor",
      payeeId,
      taxTag: "mixed_use",
      businessPct: 50,
      attachments: [
        { sha256: manualPhoto.body.data.sha256, kind: "invoice", summary: "Apple PDF invoice" },
      ],
    },
    crypto.randomUUID(),
  );
  expect(cat1.status, cat1.text).toBe(200);
  expect(cat1.body.data.applied).toBe(1);

  // Categorize tx2 with NO manual enrichment — connector memo, reference & receipt must still carry!
  const cat2 = await f.json(
    "inbox.categorize",
    { itemIds: [tx2?.id], accountId: "6090" },
    crypto.randomUUID(),
  );
  expect(cat2.status, cat2.text).toBe(200);

  // Post both items
  const posted = await f.json("inbox.post", { itemIds: [tx1?.id, tx2?.id] }, crypto.randomUUID());
  expect(posted.status, posted.text).toBe(200);
  expect(posted.body.data.applied).toBe(2);

  const tx1JournalId = (posted.body.data.results as { itemId: string; journalId: string }[]).find(
    (r) => r.itemId === tx1?.id,
  )?.journalId as string;
  const tx2JournalId = (posted.body.data.results as { itemId: string; journalId: string }[]).find(
    (r) => r.itemId === tx2?.id,
  )?.journalId as string;

  // tx1 carries merged connector + manual enrichment (both attachments + manual workpaper + payee + taxTag + fallback reference!)
  const entry1 = await f.json("journal.get", { journalId: tx1JournalId });
  expect(entry1.status, entry1.text).toBe(200);
  expect(entry1.body.data.workpaper).toBe(
    "50% business / 50% owner draw under de minimis safe harbor",
  );
  expect(entry1.body.data.annotation.externalRef).toBe("RAMP-TX-1");
  expect(entry1.body.data.annotation.payeeId).toBe(payeeId);
  expect(entry1.body.data.annotation.taxTag).toBe("mixed_use");
  expect(entry1.body.data.annotation.businessPct).toBe(50);
  expect(entry1.body.data.annotation.attachments).toHaveLength(2);

  // tx2 automatically carries connector memo, reference, and receipt without any manual annotation call!
  const entry2 = await f.json("journal.get", { journalId: tx2JournalId });
  expect(entry2.status, entry2.text).toBe(200);
  expect(entry2.body.data.workpaper).toBe("Design tool monthly renewal");
  expect(entry2.body.data.annotation.externalRef).toBe("RAMP-TX-2");
  expect(entry2.body.data.annotation.attachments).toHaveLength(1);
  expect(entry2.body.data.annotation.attachments[0].sha256).toBe(connectorReceipt.body.data.sha256);

  // Payees totals ties out and attributes tx1's $1,090.96 expense directly to Apple Inc. despite generic description
  const payeesTotals = await f.json("payees.totals", { from: "2026-01-01", asOf: "2026-12-31" });
  expect(payeesTotals.status, payeesTotals.text).toBe(200);
  expect(payeesTotals.body.data.tieOut.matches).toBe(true);
  const appleRow = (payeesTotals.body.data.rows as { payeeId: string; spent: string }[]).find(
    (row) => row.payeeId === payeeId,
  );
  expect(appleRow?.spent).toBe("1090.96");
});
