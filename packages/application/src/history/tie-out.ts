import { ApplicationError } from "../errors.ts";
import type { ApplicationService } from "../service.ts";
import { datesIn, titleLines } from "../shadow/xero/report.ts";
import { ingestFor } from "../slices/statements/ports.ts";
import { parseAmount } from "../statements/amounts.ts";
import { type CsvTable, sniffDelimiter, tokenizeCsv } from "../statements/csv.ts";
import { decodeText } from "../statements/text.ts";
import { isZip, sheetTable } from "../statements/xlsx.ts";
import { MAX_PROBLEMS } from "./parse.ts";
import { accountResolver } from "./plan.ts";
import { planBook } from "./run.ts";

/** Tying the book to the old books: the balance of every account at a date, from the book, against the trial
 * balance the old system gave for that date. History is proved year by year, so this is asked for each year
 * end: a trial balance at the last day of 2024, of 2025, and so on. The file is a CSV or Excel workbook
 * (.xlsx) with an account (a code, a name or both) and a debit and a credit (preferring YTD Debit / YTD
 * Credit over period Debit / Credit when both appear, as in Xero's Trial Balance), or one signed balance
 * (a debit is positive). When `asOf` is omitted, the date is read from the report's title lines ("As at 31
 * December 2025"). Reading it changes nothing. */

export interface TieOutInput {
  readonly file: string;
  readonly asOf?: string;
  readonly map?: readonly { readonly account: string; readonly to: string }[];
}

export interface TieOutRow {
  readonly account: string;
  readonly name: string;
  readonly file: string;
  readonly book: string;
  readonly difference: string;
}

export interface TieOutResult {
  readonly asOf: string | null;
  readonly tied: boolean;
  readonly accounts: readonly TieOutRow[];
  readonly differing: number;
  /** Accounts of the file the book has no account for, and the balance the file gives them. */
  readonly unmapped: readonly string[];
  /** What the file's own balances add up to: 0.00 when the old books' trial balance balanced. */
  readonly fileTotal: string;
  readonly problems: readonly {
    readonly row: number;
    readonly code: string;
    readonly message: string;
  }[];
  readonly problemCount: number;
}

const ACCOUNT = ["account", "accountname", "acct", "name", "accounts"];
const CODE = ["accountcode", "code", "acctcode", "accountnumber", "acctnumber", "accountno"];
const DEBIT = ["debit", "debits", "dr", "debitamount"];
const CREDIT = ["credit", "credits", "cr", "creditamount"];
const YTD_DEBIT = ["ytddebit", "ytddebits", "yeartodatedebit", "yeartodatedebits"];
const YTD_CREDIT = ["ytdcredit", "ytdcredits", "yeartodatecredit", "yeartodatecredits"];
const BALANCE = ["balance", "amount", "net", "netbalance", "endingbalance", "ytdbalance"];

/** Normalize a column header: drop Xero's leading `*` and trailing currency tags such as `(USD)`. */
const key = (cell: string) =>
  cell
    .replace(/^\*/, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const signed = (cents: bigint): string => {
  const magnitude = cents < 0n ? -cents : cents;
  return `${cents < 0n ? "-" : ""}${magnitude / 100n}.${(magnitude % 100n).toString().padStart(2, "0")}`;
};

/** Hundredths of the book's currency from an amount with its own scale. */
const hundredths = (amount: { readonly coefficient: bigint; readonly scale: bigint }): bigint =>
  amount.scale === 2n
    ? amount.coefficient
    : amount.scale < 2n
      ? amount.coefficient * 10n ** (2n - amount.scale)
      : amount.coefficient / 10n ** (amount.scale - 2n);

/** Extract the `As at` / `As of` date from the title lines above a trial balance header. */
export function extractTrialBalanceDate(table: CsvTable, headerAt: number): string | null {
  const lines = titleLines(table.records, headerAt);
  const asAtLine = lines.find((line) => /\bas\s+(at|of)\b/i.test(line));
  const candidate =
    asAtLine ??
    lines.find((line) => datesIn(line, "mdy").length > 0 || datesIn(line, "dmy").length > 0);
  if (!candidate) return null;
  const found = datesIn(candidate, "dmy");
  if (found.length > 0) return found[found.length - 1] ?? null;
  const mdy = datesIn(candidate, "mdy");
  return mdy.length > 0 ? (mdy[mdy.length - 1] ?? null) : null;
}

export async function tieOut(
  service: ApplicationService,
  input: TieOutInput,
): Promise<TieOutResult> {
  const archived = ingestFor(service).readArchive(input.file);
  if (!archived)
    throw new ApplicationError(
      "file_not_found",
      "That file has not been uploaded. Upload it first (POST /v1/uploads, or the command line), then name it by its SHA-256.",
      404,
    );
  let table: CsvTable;
  if (isZip(archived.bytes)) {
    try {
      table = sheetTable(archived.bytes);
    } catch {
      table = { delimiter: ",", records: [], truncated: false, fieldsCut: 0 };
    }
  } else {
    const text = decodeText(archived.bytes).text;
    table = tokenizeCsv(text, sniffDelimiter(text));
  }
  const problems: { row: number; code: string; message: string }[] = [];
  let problemCount = 0;
  const problem = (row: number, code: string, message: string) => {
    problemCount += 1;
    if (problems.length < MAX_PROBLEMS) problems.push({ row, code, message });
  };

  // The header: the first row that names an account and amounts. When both period and YTD columns
  // exist (as in Xero's Trial Balance: Debit, Credit, YTD Debit, YTD Credit — or Debit, Credit,
  // Debit, Credit under group headings), always prefer the YTD pair.
  interface Columns {
    account?: number;
    code?: number;
    debit?: number;
    credit?: number;
    ytdDebit?: number;
    ytdCredit?: number;
    balance?: number;
  }
  let at: Columns | null = null;
  let headerAt = -1;
  for (let position = 0; position < Math.min(table.records.length, 40) && !at; position += 1) {
    const fields = table.records[position]?.fields ?? [];
    const found: Columns = {};
    fields.forEach((cell, index) => {
      const name = key(cell);
      if (name === "") return;
      if (found.code === undefined && CODE.includes(name)) found.code = index;
      else if (found.account === undefined && ACCOUNT.includes(name)) found.account = index;
      else if (YTD_DEBIT.includes(name)) {
        if (found.ytdDebit === undefined) found.ytdDebit = index;
      } else if (YTD_CREDIT.includes(name)) {
        if (found.ytdCredit === undefined) found.ytdCredit = index;
      } else if (DEBIT.includes(name)) {
        if (found.debit === undefined) found.debit = index;
        else if (found.ytdDebit === undefined) found.ytdDebit = index;
      } else if (CREDIT.includes(name)) {
        if (found.credit === undefined) found.credit = index;
        else if (found.ytdCredit === undefined) found.ytdCredit = index;
      } else if (found.balance === undefined && BALANCE.includes(name)) found.balance = index;
    });
    const hasAccount = found.account !== undefined || found.code !== undefined;
    const hasYtd = found.ytdDebit !== undefined && found.ytdCredit !== undefined;
    const hasPeriod = found.debit !== undefined && found.credit !== undefined;
    if (hasAccount && (hasYtd || hasPeriod || found.balance !== undefined)) {
      at = found;
      headerAt = position;
    }
  }
  if (!at)
    return {
      asOf: input.asOf ?? null,
      tied: false,
      accounts: [],
      differing: 0,
      unmapped: [],
      fileTotal: "0.00",
      problems: [
        {
          row: 1,
          code: "no_header",
          message:
            "No row names an account and a debit and credit (or a balance). The file needs columns such as Account, Debit and Credit.",
        },
      ],
      problemCount: 1,
    };
  const asOf = input.asOf ?? extractTrialBalanceDate(table, headerAt);
  if (asOf === null)
    return {
      asOf: null,
      tied: false,
      accounts: [],
      differing: 0,
      unmapped: [],
      fileTotal: "0.00",
      problems: [
        {
          row: 1,
          code: "no_date",
          message:
            "The file does not say what date the trial balance is as at. Give the date it is as at.",
        },
      ],
      problemCount: 1,
    };

  const columns = at;
  const debitColumn =
    columns.ytdDebit !== undefined && columns.ytdCredit !== undefined
      ? columns.ytdDebit
      : columns.debit;
  const creditColumn =
    columns.ytdDebit !== undefined && columns.ytdCredit !== undefined
      ? columns.ytdCredit
      : columns.credit;

  const { aggregate } = await service.readAggregate();
  const state = aggregate.state;
  const book = planBook(service, state);
  const resolve = accountResolver(
    book.accounts,
    Object.fromEntries((input.map ?? []).map((pair) => [pair.account, pair.to])),
  );
  const cell = (fields: readonly string[], position: number | undefined) =>
    position === undefined ? "" : (fields[position] ?? "").trim();
  const money = (row: number, label: string, value: string): bigint => {
    if (value === "" || value === "-" || value === "\u2013") return 0n;
    const parsed = parseAmount(value);
    if (!parsed.ok) {
      problem(row, "amount", `"${value.slice(0, 30)}" in ${label} is not an amount.`);
      return 0n;
    }
    return parsed.cents;
  };

  const expected = new Map<string, bigint>();
  const unmapped = new Map<string, bigint>();
  let fileTotal = 0n;
  for (const record of table.records.slice(headerAt + 1)) {
    const fields = record.fields;
    if (fields.every((field) => field.trim() === "")) continue;
    let code = cell(fields, columns.code);
    let name = cell(fields, columns.account);
    if ((code === "" && name === "") || /^(grand\s+)?totals?\b/i.test(name || code)) continue;
    // "Sales (4000)" in one column, as Xero's trial balance writes an account, is a name and a code, unless the
    // whole is the name of one of the book's accounts ("Cash (Checking)").
    const bracketed =
      code === "" && resolve("", name) === null
        ? /^(.*\S)\s*\(([A-Z0-9][A-Z0-9._-]{0,19})\)$/.exec(name)
        : null;
    if (bracketed) {
      name = bracketed[1] as string;
      code = bracketed[2] as string;
    }
    const balance =
      debitColumn !== undefined && creditColumn !== undefined
        ? money(record.number, "Debit", cell(fields, debitColumn)) -
          money(record.number, "Credit", cell(fields, creditColumn))
        : money(record.number, "Balance", cell(fields, columns.balance));
    if (balance === 0n) continue;
    fileTotal += balance;
    const account = resolve(code, name);
    if (account) expected.set(account.code, (expected.get(account.code) ?? 0n) + balance);
    else {
      const label = `${code} ${name}`.trim();
      unmapped.set(label, (unmapped.get(label) ?? 0n) + balance);
    }
  }

  // What the book holds, to the end of the day asked for.
  const names = new Map(
    state.admissionSnapshot.accounts.map((account) => [account.id as string, account]),
  );
  const held = new Map<string, bigint>();
  for (const booked of state.journals) {
    if ((booked.journal.accountingDate as string) > asOf) continue;
    for (const posting of booked.journal.postings) {
      const account = names.get(posting.accountId as string);
      if (!account) continue;
      held.set(account.code, (held.get(account.code) ?? 0n) + hundredths(posting.bookValue.amount));
    }
  }

  const codes = new Set([...expected.keys(), ...held.keys()]);
  const rows: (TieOutRow & { readonly gap: bigint })[] = [];
  for (const code of codes) {
    const file = expected.get(code) ?? 0n;
    const bookAmount = held.get(code) ?? 0n;
    if (file === 0n && bookAmount === 0n) continue;
    const gap = bookAmount - file;
    const account = state.admissionSnapshot.accounts.find((item) => item.code === code);
    rows.push({
      account: code,
      name: account?.name ?? "",
      file: signed(file),
      book: signed(bookAmount),
      difference: signed(gap),
      gap,
    });
  }
  rows.sort(
    (a, b) =>
      Number(b.gap !== 0n) - Number(a.gap !== 0n) ||
      a.account.localeCompare(b.account, "en", { numeric: true }),
  );
  const differing = rows.filter((row) => row.gap !== 0n).length;
  return {
    asOf,
    tied: differing === 0 && unmapped.size === 0 && problemCount === 0,
    accounts: rows.slice(0, 500).map(({ gap: _gap, ...row }) => row),
    differing,
    unmapped: [...unmapped.entries()]
      .slice(0, 100)
      .map(([label, balance]) => `${label}: ${signed(balance)}`),
    fileTotal: signed(fileTotal),
    problems,
    problemCount,
  };
}
