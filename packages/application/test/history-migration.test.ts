import { afterEach, expect, test } from "bun:test";
import { crc32, deflateRawSync } from "node:zlib";
import { TOKEN_PRESETS } from "../src/agent/token.ts";
import { inspectFile } from "../src/intake/inspect.ts";
import { ingestFor } from "../src/slices/statements/ports.ts";
import { baseSetup, fixture } from "./calendar-support.ts";

function zip(files: readonly { name: string; text: string; deflate?: boolean }[]): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (value: number) => [value & 0xff, (value >> 8) & 0xff];
  const u32 = (value: number) => [...u16(value & 0xffff), ...u16((value >>> 16) & 0xffff)];
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.text);
    const packed = file.deflate ? new Uint8Array(deflateRawSync(data)) : data;
    const method = file.deflate ? 8 : 0;
    const sum = crc32(data);
    const local = new Uint8Array([
      ...u32(0x04034b50),
      ...u16(20),
      ...u16(0),
      ...u16(method),
      ...u16(0),
      ...u16(0),
      ...u32(sum),
      ...u32(packed.length),
      ...u32(data.length),
      ...u16(name.length),
      ...u16(0),
      ...name,
    ]);
    central.push(
      new Uint8Array([
        ...u32(0x02014b50),
        ...u16(20),
        ...u16(20),
        ...u16(0),
        ...u16(method),
        ...u16(0),
        ...u16(0),
        ...u32(sum),
        ...u32(packed.length),
        ...u32(data.length),
        ...u16(name.length),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u32(0),
        ...u32(offset),
        ...name,
      ]),
    );
    parts.push(local, packed);
    offset += local.length + packed.length;
  }
  const directory = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array([
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(files.length),
    ...u16(files.length),
    ...u32(directory),
    ...u32(offset),
    ...u16(0),
  ]);
  const whole = new Uint8Array(offset + directory + end.length);
  let at = 0;
  for (const part of [...parts, ...central, end]) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

function workbook(rows: readonly (readonly (string | number | null)[])[]): Uint8Array {
  const strings: string[] = [];
  const index = (text: string) => {
    const found = strings.indexOf(text);
    if (found >= 0) return found;
    strings.push(text);
    return strings.length - 1;
  };
  const column = (position: number) => String.fromCharCode(65 + position);
  const escapeXml = (text: string) =>
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const sheetRows = rows
    .map((cells, rowIndex) => {
      const cellsXml = cells
        .map((cell, position) => {
          const reference = `${column(position)}${rowIndex + 1}`;
          if (cell === null) return "";
          if (typeof cell === "number") return `<c r="${reference}"><v>${cell}</v></c>`;
          return `<c r="${reference}" t="s"><v>${index(cell)}</v></c>`;
        })
        .join("");
      return `<row r="${rowIndex + 1}">${cellsXml}</row>`;
    })
    .join("");
  return zip([
    {
      name: "xl/workbook.xml",
      text: '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
      deflate: true,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      text: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      deflate: true,
    },
    {
      name: "xl/sharedStrings.xml",
      text: `<sst>${strings.map((s) => `<si><t>${escapeXml(s)}</t></si>`).join("")}</sst>`,
      deflate: true,
    },
    {
      name: "xl/worksheets/sheet1.xml",
      text: `<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`,
      deflate: true,
    },
  ]);
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

test("auto preset grants every book permission except provision, and book.configure works once", async () => {
  expect(TOKEN_PRESETS.auto).toEqual(["read", "draft", "post", "configure", "correct", "close"]);
  const f = await fixture({
    cleanup: (work) => cleanups.push(work),
    now: () => new Date(2026, 5, 1, 12, 0, 0),
  });

  // History status works before setup.
  const before = await f.call("history.status", {});
  expect(before.status).toBe(200);
  expect(before.body.data?.configured).toBe(false);

  const setupInput = { ...baseSetup, fiscalYear: 2000, booksStartOn: "2026-01-01" };

  // Draft-only agent cannot run book.configure.
  const denied = await f.call(
    "book.configure",
    setupInput,
    crypto.randomUUID(),
    TOKEN_PRESETS.draft,
  );
  expect(denied.status).toBe(403);
  expect(denied.body.error?.code).toBe("permission_denied");

  // Auto preset still cannot call provision operations (tokens.create, book.setup).
  const noProvision = await f.call(
    "tokens.create",
    { label: "Escalated", permissions: ["read"] },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(noProvision.status).toBe(403);
  const noBookSetup = await f.call(
    "book.setup",
    setupInput,
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(noBookSetup.status).toBe(403);

  // Auto agent configures the unconfigured book once via book.configure.
  const configured = await f.call(
    "book.configure",
    setupInput,
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(configured.status).toBe(200);

  // Calling book.configure a second time on a configured book is refused.
  const second = await f.call(
    "book.configure",
    { ...baseSetup, fiscalYear: 2025 },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(second.status).toBe(409);
  expect(second.body.error?.code).toBe("book_configuration_conflict");
});

test("history.tieOut strips (USD), prefers YTD over period columns, auto-reads As at from xlsx, and records proof for history.status", async () => {
  const f = await fixture({
    cleanup: (work) => cleanups.push(work),
    now: () => new Date(2026, 5, 1, 12, 0, 0),
  });
  const setupReply = await f.call(
    "book.configure",
    { ...baseSetup, fiscalYear: 2000, booksStartOn: "2026-01-01" },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(setupReply.status).toBe(200);

  const journalXlsx = workbook([
    ["Journal Report"],
    ["Acme LLC"],
    ["Journal", "Date", "Account Code", "Account", "Debit (USD)", "Credit (USD)", "Description"],
    ["J1", "2024-03-15", "1000", "Cash", 2500, null, "Client payment"],
    ["J1", "2024-03-15", "4000", "Sales", null, 2500, "Client payment"],
    ["J2", "2024-11-10", "6000", "Software", 300, null, "Tools"],
    ["J2", "2024-11-10", "1000", "Cash", null, 300, "Tools"],
  ]);
  const journalUpload = ingestFor(f.service).archive(
    journalXlsx,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "2024-journals.xlsx",
  );
  const imported = await f.call(
    "history.import",
    { file: journalUpload.sha256, map: [{ account: "6000 Software", add: "expense" }] },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(imported.status, JSON.stringify(imported.body)).toBe(200);
  expect(imported.body.data?.done).toBe(true);

  // Xero-style Trial Balance .xlsx: period Debit/Credit differ from YTD Debit/Credit, and headers carry (USD).
  const tbXlsx = workbook([
    ["Trial Balance"],
    ["Acme LLC"],
    ["As at 31 December 2024"],
    [
      "Account Code",
      "Account",
      "Debit (USD)",
      "Credit (USD)",
      "YTD Debit (USD)",
      "YTD Credit (USD)",
    ],
    ["1000", "Cash", 0, 300, 2200, 0],
    ["4000", "Sales", 0, 0, 0, 2500],
    ["6000", "Software", 300, 0, 300, 0],
    ["Total", "", 300, 300, 2500, 2500],
  ]);
  const tbUpload = ingestFor(f.service).archive(
    tbXlsx,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "2024-tb.xlsx",
  );

  // Omit asOf: auto-extracts 2024-12-31 and prefers YTD columns!
  const recorded = await f.call(
    "history.recordTieOut",
    { file: tbUpload.sha256 },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(recorded.status, JSON.stringify(recorded.body)).toBe(200);
  expect(recorded.body.data).toMatchObject({
    asOf: "2024-12-31",
    tied: true,
    differing: 0,
    unmapped: [],
    problemCount: 0,
  });

  // history.status surfaces the year and its recorded tie-out proof.
  const status = await f.call("history.status", {}, undefined, TOKEN_PRESETS.auto);
  expect(status.status).toBe(200);
  expect(status.body.data?.years).toHaveLength(1);
  expect(status.body.data?.years[0]).toMatchObject({
    fiscalYear: 2024,
    entries: 2,
    closed: false,
    tieOut: { asOf: "2024-12-31", tied: true },
  });

  // intake.scan reads both .xlsx workbooks natively!
  const tbFacts = inspectFile(tbXlsx, { name: "2024-tb.xlsx", today: "2026-06-01" });
  expect(tbFacts.kind).toBe("xlsx");
  expect(tbFacts.parsed).toBe(true);
  expect(tbFacts.role).toBe("trial_balance");
  expect(tbFacts.trialBalance?.asOf).toBe("2024-12-31");
  expect(tbFacts.trialBalance?.balanced).toBe(true);

  const journalFacts = inspectFile(journalXlsx, {
    name: "2024-journals.xlsx",
    today: "2026-06-01",
  });
  expect(journalFacts.kind).toBe("xlsx");
  expect(journalFacts.parsed).toBe(true);
  expect(journalFacts.role).toBe("general_ledger");
  expect(journalFacts.range).toEqual({ from: "2024-03-15", to: "2024-11-10" });

  // xero.chart.import & xero.trialBalance.preview accept uploaded .xlsx files via `file`.
  const chartXlsx = workbook([
    ["*Code", "*Name", "*Type", "*Tax Code"],
    ["1000", "Cash", "Bank", "Tax Exempt"],
    ["4000", "Sales", "Revenue", "Tax Exempt"],
  ]);
  const chartUpload = ingestFor(f.service).archive(
    chartXlsx,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xero-chart.xlsx",
  );
  const chartImport = await f.call(
    "xero.chart.import",
    { file: chartUpload.sha256, accept: "likely" },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(chartImport.status, JSON.stringify(chartImport.body)).toBe(200);
  const tbPreview = await f.call(
    "xero.trialBalance.preview",
    { file: tbUpload.sha256 },
    undefined,
    TOKEN_PRESETS.auto,
  );
  expect(tbPreview.status, JSON.stringify(tbPreview.body)).toBe(200);
  expect(tbPreview.body.data?.asOf).toBe("2024-12-31");
  expect(tbPreview.body.data?.balanced).toBe(true);
});
