import type { CoreReportsData, MonthlyReports, StatementRowData } from "./data";
import { periodTotals, placeDetails, unionRows } from "./view-model";

/** A report by month as a CSV file for a spreadsheet or an accountant: the same figures as the screen,
 * a column for each month, headed by the facts that identify it (the book revision every column was
 * read at, the fingerprint of the whole range, and the dates and fingerprint of each column). The
 * service writes the CSV of a single period; this is the same file for the months laid side by side, and
 * it follows the service's rules for a spreadsheet:
 *
 * - An account name, a book name and every other text cell is attacker-controlled text, and a
 *   spreadsheet runs a cell that begins `=`, `+`, `-` or `@` as a formula, so a text cell that does is
 *   given a single quote in front, which a spreadsheet shows as nothing and treats as text.
 * - A money cell is never text: it is checked to be a plain decimal with two places and written as it
 *   is, so a negative figure stays a number.
 * - Lines end with CRLF, and a cell with a comma, a quote or a line break is quoted.
 *
 * Every account is in the file, whether or not the screen shows the ones with no activity: a file is
 * the whole report, not a view of it. A profit and loss row the service shows under cost of goods sold
 * has the Type `costOfGoodsSold` and comes after the income, as on screen. Pure and exact: amounts are
 * the wire strings the service made. */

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

const render = (rows: readonly (readonly string[])[]): string =>
  `${rows.map((row) => row.join(",")).join("\r\n")}\r\n`;

export interface MonthlyCsv {
  readonly filename: string;
  readonly mediaType: string;
  readonly content: string;
}

type Statement = "profit-loss" | "balance-sheet";

const TITLE: Readonly<Record<"month" | "quarter", Readonly<Record<Statement, string>>>> = {
  month: {
    "profit-loss": "Profit and loss by month",
    "balance-sheet": "Balance sheet by month",
  },
  quarter: {
    "profit-loss": "Profit and loss by quarter",
    "balance-sheet": "Balance sheet by quarter",
  },
};

/** One column of the file: what to call it, the dates it covers and the report it was read from. */
interface Column {
  readonly label: string;
  readonly from: string;
  readonly to: string;
  readonly data: CoreReportsData;
}

const rowsOf = (statement: Statement, data: CoreReportsData): readonly StatementRowData[] =>
  statement === "profit-loss" ? data.profitAndLoss.rows : data.balanceSheet.rows;

export function monthlyCsv(input: {
  statement: Statement;
  bookName: string;
  reports: MonthlyReports<CoreReportsData>;
}): MonthlyCsv {
  const { statement, reports } = input;
  const granularity = reports.granularity ?? "month";
  const total = reports.total;
  // A profit and loss has a column for the whole range after the periods; a balance sheet is a position
  // on the last day of each period and has none.
  const columns: Column[] = [
    ...reports.months.map((column) => ({
      label: column.label ?? column.month,
      from: column.from,
      to: column.to,
      data: column.data,
    })),
    ...(statement === "profit-loss"
      ? [{ label: "Total", from: total.periodStart, to: total.asOf, data: total }]
      : []),
  ];
  const everyRow = unionRows(columns.map((column) => rowsOf(statement, column.data)));
  // The whole range says which rows are cost of goods sold: a period with none in it was read without the
  // group, as the screen lays it out.
  const costOfGoods =
    statement === "profit-loss"
      ? total.profitAndLoss.rows.filter((row) => row.group === "costOfGoodsSold")
      : [];
  const grouped = new Set(costOfGoods.map((row) => row.accountId));
  const totalsOf = (data: CoreReportsData) =>
    statement === "balance-sheet"
      ? data.balanceSheet.totals
      : costOfGoods.length > 0
        ? periodTotals(data, costOfGoods)
        : data.profitAndLoss.totals;
  const maps = columns.map(
    (column) => new Map(rowsOf(statement, column.data).map((row) => [row.accountId, row])),
  );
  const figures = (accountId: string): string[] =>
    maps.map((map) => amount(map.get(accountId)?.amount ?? "0.00"));
  const typeOf = (row: StatementRowData) =>
    grouped.has(row.accountId) ? "costOfGoodsSold" : row.role;
  const roleOrder = (role: string): number => {
    const order =
      statement === "profit-loss"
        ? ["income", "costOfGoodsSold", "gain", "unrealizedGain", "expense"]
        : ["asset", "liability", "equity"];
    const at = order.indexOf(role);
    return at < 0 ? order.length : at;
  };
  // Stripe's payouts on the way right after Stripe, as the screen lists them; the names and ids are as they are.
  const accountRows = placeDetails(
    [...everyRow].sort((left, right) => roleOrder(typeOf(left)) - roleOrder(typeOf(right))),
  )
    .map(({ row }) => row)
    .map((row) => [
      text(row.accountId),
      text(row.code),
      text(row.name),
      text(typeOf(row)),
      ...figures(row.accountId),
    ]);
  // The totals, with the service's own labels, in the order the service lists them for the whole range
  // (the last column of a profit and loss), then any only a period has.
  const totalKeys = [
    ...new Set([...columns].reverse().flatMap((c) => totalsOf(c.data).map((t) => t.key))),
  ];
  const totalRows = totalKeys.map((key) => {
    const found = columns.map((column) => totalsOf(column.data).find((t) => t.key === key));
    const label = found.findLast((entry) => entry !== undefined)?.label ?? key;
    // A period that has no figure for a total (cost of goods sold, in a month the service read without the
    // group and that cannot be filled in) leaves the cell empty rather than say 0.00.
    return ["", "", text(label), "", ...found.map((entry) => (entry ? amount(entry.amount) : ""))];
  });
  const rows: string[][] = [
    [text("Report"), text(TITLE[granularity][statement])],
    [text("Book"), text(input.bookName)],
    [text("Currency"), text(total.currency)],
    [text("Basis"), text(total.basis)],
    [text("Period start"), text(total.periodStart)],
    [text("Period end"), text(total.asOf)],
    [text("Book revision"), text(total.bookRevision)],
    [text("Population hash"), text(total.populationHash)],
    [],
    ["Column", "From", "To", "Population hash"].map(text),
    ...columns.map((column) => [
      text(column.label),
      text(column.from),
      text(column.to),
      text(column.data.populationHash),
    ]),
    [],
    ["Account ID", "Code", "Account", "Type", ...columns.map((column) => column.label)].map(text),
    ...accountRows,
    [],
    ...totalRows,
  ];
  // A file is data: its cells and its name keep the dates in the form the service sent them.
  const { periodStart, asOf } = total;
  return {
    filename: `${statement}-by-${granularity}-${periodStart}-to-${asOf}.csv`,
    mediaType: "text/csv; charset=utf-8",
    content: render(rows),
  };
}
