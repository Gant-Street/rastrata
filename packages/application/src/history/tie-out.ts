import { ApplicationError } from "../errors.ts";
import { sanitizeText } from "../ingest/text.ts";
import { isProfitLossRole } from "../reports/chart.ts";
import type { ApplicationService } from "../service.ts";
import { datesIn, titleLines } from "../shadow/xero/report.ts";
import { historyStore } from "../slices/history/store.ts";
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
const YTD_DEBIT = [
  "ytddebit",
  "ytddebits",
  "yeartodatedebit",
  "yeartodatedebits",
  "debityeartodate",
  "debitsyeartodate",
  "debitytd",
  "debitsytd",
];
const YTD_CREDIT = [
  "ytdcredit",
  "ytdcredits",
  "yeartodatecredit",
  "yeartodatecredits",
  "credityeartodate",
  "creditsyeartodate",
  "creditytd",
  "creditsytd",
];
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
      "That file has not been uploaded to this book yet. Upload it first, then try again.",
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
    if (problems.length < MAX_PROBLEMS)
      problems.push({ row, code: code.slice(0, 40), message: sanitizeText(message, 600) });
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
  const remembered = historyStore(service).savedMappings();
  const resolve = accountResolver(
    book.accounts,
    {
      ...remembered,
      ...Object.fromEntries((input.map ?? []).map((pair) => [pair.account, pair.to])),
    },
    book.xero?.mapping,
  );
  const equityAccounts = state.admissionSnapshot.accounts.filter(
    (account) => account.role === "equity",
  );
  const retainedAccount =
    equityAccounts.find(
      (account) => !account.closedOn && /retained\s+earnings/i.test(account.name),
    ) ?? equityAccounts.find((account) => /retained\s+earnings/i.test(account.name));
  const usedYtdColumns = columns.ytdDebit !== undefined && columns.ytdCredit !== undefined;
  const SYNTHETIC_RETAINED = "Retained earnings";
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
  let fileHasRetained = false;
  for (const record of table.records.slice(headerAt + 1)) {
    const fields = record.fields;
    if (fields.every((field) => field.trim() === "")) continue;
    let code = cell(fields, columns.code);
    let name = cell(fields, columns.account);
    if ((code === "" && name === "") || /^(grand\s+)?totals?\b/i.test(name || code)) continue;
    // "Sales (4000)" in one column, as Xero's trial balance writes an account, is a name and a code, unless the
    // whole is the name of one of the book's accounts ("Cash (Operating)").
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
    if (account) {
      if (retainedAccount && account.code === retainedAccount.code) fileHasRetained = true;
      expected.set(account.code, (expected.get(account.code) ?? 0n) + balance);
    } else if (!retainedAccount && /\bretained\s+earnings\b/i.test(name)) {
      // Sole-proprietor / single-member LLC charts roll prior-year earnings into a calculated
      // Retained earnings line without a dedicated chart account: match the old books' Retained Earnings row to it.
      fileHasRetained = true;
      expected.set(SYNTHETIC_RETAINED, (expected.get(SYNTHETIC_RETAINED) ?? 0n) + balance);
    } else {
      const label = sanitizeText(`${code} ${name}`.trim(), 220);
      unmapped.set(label, (unmapped.get(label) ?? 0n) + balance);
    }
  }

  // What the book holds, to the end of the day asked for. When the file is a fiscal-year trial balance
  // (explicit YTD columns such as Xero's "Debit - Year to date", or carrying a Retained Earnings line),
  // match buildTrialBalance: balance-sheet accounts carry cumulative balances, income and expense carry
  // fiscal-year-to-date balances, and earlier years' earnings roll forward into Retained earnings.
  const names = new Map(
    state.admissionSnapshot.accounts.map((account) => [account.id as string, account]),
  );
  const retained =
    equityAccounts.find(
      (account) => expected.has(account.code) && /retained\s+earnings/i.test(account.name),
    ) ?? retainedAccount;
  const rolloverProfitLoss = usedYtdColumns || fileHasRetained;
  const fiscalYear = rolloverProfitLoss
    ? book.fiscalYears.find((year) => year.startsOn <= asOf && asOf <= year.endsOn)
    : undefined;
  const held = new Map<string, bigint>();
  let priorEarnings = 0n;
  for (const booked of state.journals) {
    const date = booked.journal.accountingDate as string;
    if (date > asOf) continue;
    for (const posting of booked.journal.postings) {
      const account = names.get(posting.accountId as string);
      if (!account) continue;
      const amount = hundredths(posting.bookValue.amount);
      if (fiscalYear && isProfitLossRole(account.role) && date < fiscalYear.startsOn) {
        priorEarnings += amount;
      } else {
        held.set(account.code, (held.get(account.code) ?? 0n) + amount);
      }
    }
  }
  if (priorEarnings !== 0n) {
    const code = retained?.code ?? SYNTHETIC_RETAINED;
    held.set(code, (held.get(code) ?? 0n) + priorEarnings);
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
    unmapped: [...unmapped.entries()].slice(0, 100).map(([label, balance]) => {
      const suffix = `: ${signed(balance)}`;
      return `${sanitizeText(label, Math.max(0, 260 - suffix.length))}${suffix}`.slice(0, 260);
    }),
    fileTotal: signed(fileTotal),
    problems,
    problemCount,
  };
}
