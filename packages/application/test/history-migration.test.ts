import { afterEach, expect, test } from "bun:test";
import { crc32, deflateRawSync } from "node:zlib";
import { readAccountTags } from "../src/account-tags.ts";
import { TOKEN_PRESETS } from "../src/agent/token.ts";
import { inspectFile } from "../src/intake/inspect.ts";
import { ingestFor } from "../src/slices/statements/ports.ts";
import { firstDay as stripeDefaultFirstDay } from "../src/slices/stripe/defaults.ts";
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

test("real Xero exports: chart CSV with Balance, formula-total YTD trial balance across years, and multi-sheet bank rec", async () => {
  // 1. Xero Chart of Accounts CSV with optional Balance column classifies as chart_of_accounts.
  const xeroChartCsv = new TextEncoder().encode(
    [
      "*Code,*Name,*Type,*Tax Code,Description,Dashboard,Expense Claims,Enable Payments,Balance",
      ",Business Checking,Bank,Tax Exempt,,Yes,No,No,0.00",
      "4000,Sales,Revenue,Tax Exempt,,No,No,No,0.00",
      "6000,Software,Expense,Tax Exempt,,No,No,No,0.00",
    ].join("\n"),
  );
  const chartFacts = inspectFile(xeroChartCsv, {
    name: "ChartOfAccounts.csv",
    today: "2026-06-01",
  });
  expect(chartFacts.role).toBe("chart_of_accounts");
  expect(chartFacts.problems.errors).toBe(0);

  // 2. Xero Trial Balance .xlsx with "Debit - Year to date", comparative date header, and <f ca="1">SUM(...)</f><v>0</v>.
  const f = await fixture({
    cleanup: (work) => cleanups.push(work),
    now: () => new Date(2026, 5, 1, 12, 0, 0),
  });
  await f.call(
    "book.configure",
    {
      ...baseSetup,
      accounts: [
        ...baseSetup.accounts,
        { code: "3200", name: "Retained earnings", role: "equity" },
      ],
      fiscalYear: 2000,
      booksStartOn: "2026-01-01",
    },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  const j2024 = workbook([
    ["Journal Report"],
    ["Acme LLC"],
    ["Date", "Account Code", "Account", "Description", "Debit", "Credit"],
    ["2024-06-15", "1000", "Cash", "Sale", 1000, 0],
    ["2024-06-15", "4000", "Sales", "Sale", 0, 1000],
    ["2024-07-01", "6000", "Software", "Hosting", 150, 0],
    ["2024-07-01", "1000", "Cash", "Hosting", 0, 150],
  ]);
  const j2025 = workbook([
    ["Journal Report"],
    ["Acme LLC"],
    ["Date", "Account Code", "Account", "Description", "Debit", "Credit"],
    ["2025-02-10", "1000", "Cash", "Sale", 400, 0],
    ["2025-02-10", "4000", "Sales", "Sale", 0, 400],
  ]);
  for (const [name, bytes] of [
    ["2024.xlsx", j2024],
    ["2025.xlsx", j2025],
  ] as const) {
    const up = ingestFor(f.service).archive(
      bytes,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      name,
    );
    const imp = await f.call(
      "history.import",
      { file: up.sha256, map: [{ account: "6000 Software", add: "expense" }] },
      crypto.randomUUID(),
      TOKEN_PRESETS.auto,
    );
    expect(imp.status, JSON.stringify(imp.body)).toBe(200);
    expect(imp.body.data?.done).toBe(true);
  }

  // Build 2025 YTD trial balance with comparative "Dec 31, 2024" header and Xero's stale-zero SUM formula row.
  const strings = [
    "Trial Balance",
    "Acme LLC",
    "As of February 28, 2025",
    "Account Code",
    "Account",
    "Account Type",
    "Debit - Year to date",
    "Credit - Year to date",
    "Dec 31, 2024",
    "1000",
    "Cash",
    "Bank",
    "3900",
    "Retained Earnings",
    "Equity",
    "4000",
    "Sales",
    "Sales",
    "Total",
  ];
  const s = (label: string) => strings.indexOf(label);
  const tb2025Xlsx = zip([
    {
      name: "xl/workbook.xml",
      text: '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Trial Balance" sheetId="1" r:id="rId1"/></sheets></workbook>',
      deflate: true,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      text: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      deflate: true,
    },
    {
      name: "xl/sharedStrings.xml",
      text: `<sst>${strings.map((t) => `<si><t>${t}</t></si>`).join("")}</sst>`,
      deflate: true,
    },
    {
      name: "xl/worksheets/sheet1.xml",
      text: `<worksheet><sheetData>
        <row r="1"><c r="A1" t="s"><v>${s("Trial Balance")}</v></c></row>
        <row r="2"><c r="A2" t="s"><v>${s("Acme LLC")}</v></c></row>
        <row r="3"><c r="A3" t="s"><v>${s("As of February 28, 2025")}</v></c></row>
        <row r="4">
          <c r="A4" t="s"><v>${s("Account Code")}</v></c>
          <c r="B4" t="s"><v>${s("Account")}</v></c>
          <c r="C4" t="s"><v>${s("Account Type")}</v></c>
          <c r="D4" t="s"><v>${s("Debit - Year to date")}</v></c>
          <c r="E4" t="s"><v>${s("Credit - Year to date")}</v></c>
          <c r="F4" t="s"><v>${s("Dec 31, 2024")}</v></c>
        </row>
        <row r="6">
          <c r="A6" t="s"><v>${s("1000")}</v></c>
          <c r="B6" t="s"><v>${s("Cash")}</v></c>
          <c r="C6" t="s"><v>${s("Bank")}</v></c>
          <c r="D6"><v>1250</v></c>
          <c r="F6"><v>850</v></c>
        </row>
        <row r="7">
          <c r="A7" t="s"><v>${s("3900")}</v></c>
          <c r="B7" t="s"><v>${s("Retained Earnings")}</v></c>
          <c r="C7" t="s"><v>${s("Equity")}</v></c>
          <c r="E7"><v>850</v></c>
          <c r="F7"><v>0</v></c>
        </row>
        <row r="8">
          <c r="A8" t="s"><v>${s("4000")}</v></c>
          <c r="B8" t="s"><v>${s("Sales")}</v></c>
          <c r="C8" t="s"><v>${s("Sales")}</v></c>
          <c r="E8"><v>400</v></c>
          <c r="F8"><v>-1000</v></c>
        </row>
        <row r="9">
          <c r="A9" t="s"><v>${s("Total")}</v></c>
          <c r="D9"><f ca="1">SUM(D6:D8)</f><v>0</v></c>
          <c r="E9"><f ca="1">SUM(E6:E8)</f><v>0</v></c>
        </row>
      </sheetData></worksheet>`,
      deflate: true,
    },
  ]);

  const tb2025Facts = inspectFile(tb2025Xlsx, { name: "tb-2025.xlsx", today: "2026-06-01" });
  expect(tb2025Facts.role).toBe("trial_balance");
  expect(tb2025Facts.trialBalance?.asOf).toBe("2025-02-28");
  expect(tb2025Facts.trialBalance?.balanced).toBe(true);
  expect(tb2025Facts.problems.errors).toBe(0);

  const tb2025Up = ingestFor(f.service).archive(
    tb2025Xlsx,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "tb-2025.xlsx",
  );
  const tied2025 = await f.call(
    "history.recordTieOut",
    { file: tb2025Up.sha256 },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(tied2025.status, JSON.stringify(tied2025.body)).toBe(200);
  expect(tied2025.body.data).toMatchObject({
    asOf: "2025-02-28",
    tied: true,
    differing: 0,
    unmapped: [],
    problemCount: 0,
  });

  // 3. Multi-sheet Xero Bank Reconciliation pack prefers Sheet 2 ("Bank Statement") over Sheet 1 summary.
  const bankRecXlsx = zip([
    {
      name: "xl/workbook.xml",
      text: '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Checking Reconciliation Summary" sheetId="1" r:id="rId1"/><sheet name="Bank Statement" sheetId="2" r:id="rId2"/></sheets></workbook>',
      deflate: true,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      text: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
      deflate: true,
    },
    {
      name: "xl/worksheets/sheet1.xml",
      text: '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Bank Reconciliation Summary</t></is></c></row></sheetData></worksheet>',
      deflate: true,
    },
    {
      name: "xl/worksheets/sheet2.xml",
      text: `<worksheet><sheetData>
        <row r="1">
          <c r="A1" t="inlineStr"><is><t>Date</t></is></c>
          <c r="B1" t="inlineStr"><is><t>Description</t></is></c>
          <c r="C1" t="inlineStr"><is><t>Date imported into Xero</t></is></c>
          <c r="D1" t="inlineStr"><is><t>Reference</t></is></c>
          <c r="E1" t="inlineStr"><is><t>Reconciled</t></is></c>
          <c r="F1" t="inlineStr"><is><t>Source</t></is></c>
          <c r="G1" t="inlineStr"><is><t>Amount</t></is></c>
          <c r="H1" t="inlineStr"><is><t>Balance</t></is></c>
        </row>
        <row r="2"><c r="A2" t="inlineStr"><is><t>Opening Balance</t></is></c></row>
        <row r="3"><c r="A3" t="inlineStr"><is><t>2026-02-24</t></is></c><c r="G3"><v>0</v></c><c r="H3"><v>1000</v></c></row>
        <row r="4"><c r="A4" t="inlineStr"><is><t>2026-03-01</t></is></c><c r="B4" t="inlineStr"><is><t>ACME VENDOR</t></is></c><c r="C4" t="inlineStr"><is><t>2026-03-02</t></is></c><c r="D4" t="inlineStr"><is><t>INV-1</t></is></c><c r="E4" t="inlineStr"><is><t>No</t></is></c><c r="F4" t="inlineStr"><is><t>Bank Feed</t></is></c><c r="G4"><v>-25</v></c><c r="H4"><v>975</v></c></row>
      </sheetData></worksheet>`,
      deflate: true,
    },
  ]);
  const bankFacts = inspectFile(bankRecXlsx, { name: "Bank_Rec.xlsx", today: "2026-06-01" });
  expect(bankFacts.role).toBe("bank_statement");
  expect(bankFacts.statement?.presetId).toBe("xero-bank-statement");
  expect(bankFacts.statement?.lines).toBe(1);
  expect(bankFacts.statement?.opening).toBe("1000.00");
  expect(bankFacts.statement?.closing).toEqual({ asOf: "2026-03-01", amount: "975.00" });
  expect(bankFacts.problems.errors).toBe(0);
});

test("sole-prop synthetic Retained earnings tie-out, bank/card auto-tagging, and fuzzy matcher precision", async () => {
  // Sole-prop chart with NO Retained earnings GL account (3900 is Opening balance equity).
  const f = await fixture({
    cleanup: (work) => cleanups.push(work),
    now: () => new Date(2026, 5, 1, 12, 0, 0),
  });
  await f.call(
    "book.configure",
    {
      ...baseSetup,
      accounts: [
        { code: "1500", name: "Equipment and computers", role: "asset" },
        { code: "3000", name: "Owner's investment", role: "equity" },
        { code: "3100", name: "Owner's draw", role: "equity" },
        { code: "3900", name: "Opening balance equity", role: "equity" },
        { code: "4000", name: "Sales", role: "income" },
        { code: "4100", name: "Returns and allowances", role: "income" },
        { code: "4900", name: "Other income", role: "income" },
        { code: "6020", name: "Commissions and fees", role: "expense" },
        { code: "6080", name: "Legal and professional services", role: "expense" },
        { code: "6150", name: "Taxes and licenses", role: "expense" },
        { code: "6200", name: "Software and subscriptions", role: "expense" },
      ],
      fiscalYear: 2000,
      booksStartOn: "2026-01-01",
    },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );

  // Import Xero chart with codeless Bank accounts (one checking, one card) and real expense/income accounts.
  const chartCsv = new TextEncoder().encode(
    [
      "*Code,*Name,*Type,*Tax Code",
      ",BUSINESS PLUS CHK,Bank,Tax Exempt",
      ",D. REYES,Bank,Tax Exempt",
      "1520,Computer & Office Equipment,Fixed Asset,Tax Exempt",
      "3110,Owner's Capital: Owner's Investment,Equity,Tax Exempt",
      "4010,Subscription Income,Sales,Tax Exempt",
      "REFUND,Sales Returns and Allowances,Revenue,Tax Exempt",
      "6140,Business License & Fees,Expense,Tax Exempt",
      "6330,Professional Fees,Expense,Tax Exempt",
    ].join("\n"),
  );
  const chartUp = ingestFor(f.service).archive(chartCsv, "text/csv", "chart.csv");
  const chartRes = await f.call(
    "xero.chart.import",
    { file: chartUp.sha256, accept: "likely", skipUnreadable: true },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(chartRes.status, JSON.stringify(chartRes.body)).toBe(200);

  const j2025 = workbook([
    ["Journal Report"],
    ["Acme LLC"],
    ["Date", "Account Code", "Account", "Description", "Debit", "Credit"],
    ["2025-05-01", "", "BUSINESS PLUS CHK", "Owner deposit", 500, 0],
    ["2025-05-01", "3110", "Owner's Capital: Owner's Investment", "Owner deposit", 0, 500],
    ["2025-06-01", "6330", "Professional Fees", "Lawyer", 100, 0],
    ["2025-06-01", "", "D. REYES", "Lawyer", 0, 100],
    ["2025-07-01", "", "BUSINESS PLUS CHK", "Sub", 250, 0],
    ["2025-07-01", "4010", "Subscription Income", "Sub", 0, 250],
    ["2025-08-01", "1520", "Computer & Office Equipment", "Laptop", 200, 0],
    ["2025-08-01", "", "BUSINESS PLUS CHK", "Laptop", 0, 200],
    ["2025-09-01", "6140", "Business License & Fees", "State fee", 50, 0],
    ["2025-09-01", "", "BUSINESS PLUS CHK", "State fee", 0, 50],
    ["2025-10-01", "REFUND", "Sales Returns and Allowances", "Refund", 25, 0],
    ["2025-10-01", "", "BUSINESS PLUS CHK", "Refund", 0, 25],
  ]);
  const j2025Up = ingestFor(f.service).archive(
    j2025,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "j2025.xlsx",
  );
  const preview = await f.call(
    "history.preview",
    { file: j2025Up.sha256 },
    undefined,
    TOKEN_PRESETS.auto,
  );
  expect(preview.status).toBe(200);
  const byLabel = new Map<
    string,
    { suggestedAccount: string | null; suggestedRole: string | null }
  >(
    (preview.body.data?.accounts ?? []).map(
      (r: { label: string; suggestedAccount: string | null; suggestedRole: string | null }) => [
        r.label,
        { suggestedAccount: r.suggestedAccount, suggestedRole: r.suggestedRole },
      ],
    ),
  );
  expect(byLabel.get("1520 Computer & Office Equipment")?.suggestedAccount).toBe("1500");
  expect(byLabel.get("3110 Owner's Capital: Owner's Investment")?.suggestedAccount).toBe("3000");
  expect(byLabel.get("6330 Professional Fees")?.suggestedAccount).toBe("6080");
  expect(byLabel.get("6140 Business License & Fees")?.suggestedAccount).toBe("6150");
  expect(byLabel.get("REFUND Sales Returns and Allowances")?.suggestedAccount).toBe("4100");
  // Subscription Income must NOT match Other income (4900) or Software and subscriptions (6200).
  expect(byLabel.get("4010 Subscription Income")?.suggestedAccount).toBeNull();
  expect(byLabel.get("4010 Subscription Income")?.suggestedRole).toBe("income");

  // Import FY 2025 adding BUSINESS PLUS CHK as asset (bank), D. REYES as liability (card), and 4010 as income.
  const imp = await f.call(
    "history.import",
    {
      file: j2025Up.sha256,
      map: [
        { account: "BUSINESS PLUS CHK", add: "asset" },
        { account: "D. REYES", add: "liability" },
        { account: "4010 Subscription Income", add: "income" },
        { account: "1520 Computer & Office Equipment", to: "1500" },
        { account: "3110 Owner's Capital: Owner's Investment", to: "3000" },
        { account: "6330 Professional Fees", to: "6080" },
        { account: "6140 Business License & Fees", to: "6150" },
        { account: "REFUND Sales Returns and Allowances", to: "4100" },
      ],
    },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(imp.status, JSON.stringify(imp.body)).toBe(200);
  expect(imp.body.data?.done).toBe(true);

  // Verify Xero Bank accounts were auto-tagged: checking -> bank+cash, credit card -> card!
  const listed = await f.call("accounts.list", {}, undefined, TOKEN_PRESETS.auto);
  const chk = (listed.body.data?.accounts ?? []).find(
    (a: { name: string }) => a.name === "BUSINESS PLUS CHK",
  );
  const card = (listed.body.data?.accounts ?? []).find(
    (a: { name: string }) => a.name === "D. REYES",
  );
  expect(chk).toBeDefined();
  expect(card).toBeDefined();
  const tags = readAccountTags(f.service.store);
  expect(tags.tagsFor(chk.id, "2026-01-01")).toMatchObject({
    kind: "bank",
    cashFlowClass: "cash",
  });
  expect(tags.tagsFor(card.id, "2026-01-01")).toMatchObject({ kind: "card" });

  // FY 2026 YTD trial balance on a sole-prop chart (NO Retained earnings GL account):
  // 2025 Net income = 250 (4010) - 25 (REFUND) - 100 (6330) - 50 (6140) = +75 credit in Retained Earnings!
  const tb2026 = workbook([
    ["Trial Balance"],
    ["Acme LLC"],
    ["As of February 28, 2026"],
    ["Account Code", "Account", "Account Type", "Debit - Year to date", "Credit - Year to date"],
    ["", "BUSINESS PLUS CHK", "Bank", 475, 0],
    ["", "D. REYES", "Bank", 0, 100],
    ["1520", "Computer & Office Equipment", "Fixed Asset", 200, 0],
    ["3110", "Owner's Capital: Owner's Investment", "Equity", 0, 500],
    ["3900", "Retained Earnings", "Equity", 0, 75],
    ["Total", "", "", 675, 675],
  ]);
  const tb2026Up = ingestFor(f.service).archive(
    tb2026,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "tb2026.xlsx",
  );
  // Omit `map` completely (simulating a browser reload or later year tie-out): saved mappings from import
  // must resolve 1520 -> 1500 and 3110 -> 3000 automatically!
  const tied = await f.call(
    "history.recordTieOut",
    { file: tb2026Up.sha256 },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(tied.status, JSON.stringify(tied.body)).toBe(200);
  expect(tied.body.data).toMatchObject({
    asOf: "2026-02-28",
    tied: true,
    differing: 0,
    unmapped: [],
    problemCount: 0,
  });

  // Later year journal using the same Xero accounts auto-resolves without re-prompting.
  const j2026 = workbook([
    ["Journal Report"],
    ["Acme LLC"],
    ["Date", "Account Code", "Account", "Description", "Debit", "Credit"],
    ["2026-01-15", "6330", "Professional Fees", "CPA", 50, 0],
    ["2026-01-15", "", "BUSINESS PLUS CHK", "CPA", 0, 50],
  ]);
  const j2026Up = ingestFor(f.service).archive(
    j2026,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "j2026.xlsx",
  );
  const nextYearPreview = await f.call(
    "history.preview",
    { file: j2026Up.sha256 },
    undefined,
    TOKEN_PRESETS.auto,
  );
  expect(nextYearPreview.status).toBe(200);
  expect(nextYearPreview.body.data).toMatchObject({
    unmapped: 0,
    ready: true,
  });

  // Stripe default first day automatically advances to the day after imported history (2025-10-02),
  // never falling back to booksFirstDay (2025-05-01).
  const setup = f.service.setupState();
  if (!setup) throw new Error("expected setup state");
  expect(stripeDefaultFirstDay(f.service, setup, "2026-06-01")).toBe("2025-10-02");
});

test("history.import sets aside overlapping unposted For review items per account without hiding non-history accounts", async () => {
  const f = await fixture({
    cleanup: (work) => cleanups.push(work),
    now: () => new Date(2026, 5, 1, 12, 0, 0),
  });
  await f.call(
    "book.configure",
    {
      ...baseSetup,
      fiscalYear: 2000,
      booksStartOn: "2026-01-01",
      accounts: [
        ...baseSetup.accounts,
        { code: "1010", name: "Savings", role: "asset" },
        { code: "2010", name: "Separate Card", role: "liability" },
      ],
    },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  // Queue lines BEFORE importing history across three accounts:
  // - 1000 (Checking): in history through Feb 19 -> Jan 15 excluded, Apr 10 kept.
  // - 1010 (Savings): in history only through Jan 31 -> Jan 20 excluded, Feb 5 kept.
  // - 2010 (Separate Card): NOT in history at all -> Jan 18 kept.
  const commitCsv = async (ledgerAccountId: string, name: string, rows: string[]) => {
    const csv = new TextEncoder().encode(["Date,Description,Amount", ...rows].join("\n"));
    const up = ingestFor(f.service).archive(csv, "text/csv", name);
    const res = await f.call(
      "import.commit",
      { sha256: up.sha256, ledgerAccountId },
      crypto.randomUUID(),
      TOKEN_PRESETS.auto,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  await commitCsv("1000", "checking.csv", [
    "2026-01-15,STRIPE PAYOUT,100.00",
    "2026-04-10,STRIPE PAYOUT,250.00",
  ]);
  await commitCsv("1010", "savings.csv", ["2026-01-20,INTEREST,5.00", "2026-02-05,INTEREST,6.00"]);
  await commitCsv("2010", "card.csv", ["2026-01-18,SOFTWARE,-42.00"]);

  // Bring in history: Savings (1010) through Jan 31, Checking (1000) through Feb 19, Card (2010) absent.
  const hist = workbook([
    ["Journal Report"],
    ["Acme LLC"],
    ["Date", "Account Code", "Account", "Description", "Debit", "Credit"],
    ["2026-01-31", "1010", "Savings", "Interest", 5, 0],
    ["2026-01-31", "4000", "Sales", "Interest", 0, 5],
    ["2026-02-19", "1000", "Cash", "Sale", 100, 0],
    ["2026-02-19", "4000", "Sales", "Sale", 0, 100],
  ]);
  const histUp = ingestFor(f.service).archive(
    hist,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "hist.xlsx",
  );
  const histImp = await f.call(
    "history.import",
    { file: histUp.sha256 },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(histImp.status, JSON.stringify(histImp.body)).toBe(200);
  expect(histImp.body.data?.done).toBe(true);

  const active = await f.call(
    "inbox.list",
    { filter: { status: ["new", "proposed"] } },
    undefined,
    TOKEN_PRESETS.auto,
  );
  const excluded = await f.call(
    "inbox.list",
    { filter: { status: ["excluded"] } },
    undefined,
    TOKEN_PRESETS.auto,
  );
  const activeItems = (active.body.data?.items ?? []) as {
    ledgerAccountId: string;
    line: { date: string };
  }[];
  const excludedItems = (excluded.body.data?.items ?? []) as {
    ledgerAccountId: string;
    line: { date: string };
    exclusion?: { code: string; reason: string };
  }[];
  expect(activeItems.map((i) => `${i.ledgerAccountId}:${i.line.date}`).sort()).toEqual([
    "1000:2026-04-10",
    "1010:2026-02-05",
    "2010:2026-01-18",
  ]);
  expect(
    excludedItems
      .map((i) => ({
        account: i.ledgerAccountId,
        date: i.line.date,
        code: i.exclusion?.code,
        mentionsHistory: i.exclusion?.reason.includes("imported history") ?? false,
      }))
      .sort((a, b) => a.account.localeCompare(b.account)),
  ).toEqual([
    { account: "1000", date: "2026-01-15", code: "before_cutover", mentionsHistory: true },
    { account: "1010", date: "2026-01-20", code: "before_cutover", mentionsHistory: true },
  ]);
  const setup = f.service.setupState();
  if (!setup) throw new Error("expected setup state");
  expect(stripeDefaultFirstDay(f.service, setup, "2026-06-01")).toBe("2026-02-20");
});

test("history.preview never fuzzy-suggests a live bank-connected account for an unrecognized historical account", async () => {
  const f = await fixture({
    cleanup: (work) => cleanups.push(work),
    now: () => new Date(2026, 5, 1, 12, 0, 0),
  });
  await f.call(
    "book.configure",
    {
      ...baseSetup,
      fiscalYear: 2025,
      accounts: [
        { code: "1000", name: "Checking Account 4417", role: "asset" },
        { code: "3000", name: "Owner Equity", role: "equity" },
      ],
    },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  const hist = workbook([
    ["Journal Report"],
    ["Acme LLC"],
    ["Date", "Account Code", "Account", "Description", "Debit", "Credit"],
    ["2025-05-01", "090", "Everyday (Checking)", "Opening deposit", 500, 0],
    ["2025-05-01", "3000", "Owner Equity", "Opening deposit", 0, 500],
  ]);
  const up = ingestFor(f.service).archive(
    hist,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "old.xlsx",
  );
  // Before linking 1000 to a live bank feed, "Everyday (Checking)" fuzzy-suggests 1000.
  const before = await f.call(
    "history.preview",
    { file: up.sha256 },
    undefined,
    TOKEN_PRESETS.auto,
  );
  expect(before.status, JSON.stringify(before.body)).toBe(200);
  const beforeRow = (
    (before.body.data?.accounts ?? []) as {
      name: string;
      account: string | null;
      suggestedAccount: string | null;
    }[]
  ).find((row) => row.name === "Everyday (Checking)");
  expect(beforeRow?.suggestedAccount).toBe("1000");

  // Once 1000 is linked to a live bank feed, it is never fuzzy-suggested for another bank's history.
  const linked = await f.call(
    "inbox.configureSource",
    {
      provider: "stripe_fc",
      accountKey: "fca_ramp_4417",
      ledgerAccountId: "1000",
      startOn: "2026-03-01",
    },
    crypto.randomUUID(),
    TOKEN_PRESETS.auto,
  );
  expect(linked.status, JSON.stringify(linked.body)).toBe(200);
  const after = await f.call("history.preview", { file: up.sha256 }, undefined, TOKEN_PRESETS.auto);
  expect(after.status, JSON.stringify(after.body)).toBe(200);
  const cashRow = (
    (after.body.data?.accounts ?? []) as {
      name: string;
      account: string | null;
      suggestedAccount: string | null;
    }[]
  ).find((row) => row.name === "Everyday (Checking)");
  expect(cashRow).toBeDefined();
  expect(cashRow?.account).toBeNull();
  expect(cashRow?.suggestedAccount).toBeNull();
});
