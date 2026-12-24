import { compareCodes } from "./chart-logic";
import type { ChartTags } from "./chart-types";

/** The shape needed to write one row of the Chart of accounts CSV. Pure and exact so the
 * browser downloads immediately from already-loaded accounts while matching `accounts.export`
 * column for column. */
export interface ChartCsvRow {
  readonly code: string;
  readonly name: string;
  readonly role: string;
  readonly parentCode: string | null;
  readonly openedOn: string;
  readonly closedOn: string | null;
  readonly balance: string;
  readonly tags?: ChartTags | undefined;
}

export interface ChartCsvFile {
  readonly filename: string;
  readonly mediaType: string;
  readonly content: string;
}

const FORMULA_START = /^[=+\-@\t\r\n]/;
const MONEY = /^-?(?:0|[1-9]\d*)\.\d{2}$/;

const neutralize = (value: string): string => (FORMULA_START.test(value) ? `'${value}` : value);
const quote = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
const text = (value: string): string => quote(neutralize(value));

function amount(value: string): string {
  if (!MONEY.test(value)) throw new TypeError("A money cell must be a decimal with two places");
  return value;
}

const HEADERS = [
  "Code",
  "Name",
  "Type",
  "Parent code",
  "Status",
  "Balance",
  "Opened on",
  "Closed on",
  "Cash flow",
  "Tax line",
  "Role",
] as const;

/** Render the full chart of accounts as an RFC 4180, formula-neutralized CSV file. */
export function chartCsv(accounts: readonly ChartCsvRow[]): ChartCsvFile {
  const ordered = [...accounts].sort((left, right) => compareCodes(left.code, right.code));
  const rows: string[][] = [
    HEADERS.map(text),
    ...ordered.map((account) => [
      text(account.code),
      text(account.name),
      text(account.role),
      text(account.parentCode ?? ""),
      text(account.closedOn ? "Closed" : "Active"),
      amount(account.balance),
      text(account.openedOn),
      text(account.closedOn ?? ""),
      text(account.tags?.cashFlowClass ?? ""),
      text(account.tags?.taxLine ?? ""),
      text(account.tags?.roleKey ?? ""),
    ]),
  ];
  return {
    filename: "chart-of-accounts.csv",
    mediaType: "text/csv; charset=utf-8",
    content: `${rows.map((row) => row.join(",")).join("\r\n")}\r\n`,
  };
}
