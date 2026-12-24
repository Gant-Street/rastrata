/** The chart editor's rules, with no UI in them: building and merging rows, picking codes, and
 * checking a chart before it is sent. Pure functions of their arguments, so they are easy to test
 * and behave the same in a story, the app and a test. */
import type {
  AccountView,
  ChartAccount,
  ChartProblem,
  ChartRole,
  ChartTags,
  ClosedPeriod,
  SetupChoices,
  SetupDocument,
  SlotKind,
  TaxFormChoice,
} from "./chart-types";
import { monthName } from "../format";
import type { ChartMessages } from "./messages";

export const ROLE_ORDER: readonly ChartRole[] = [
  "asset",
  "liability",
  "equity",
  "income",
  "expense",
];

/** The first fiscal year of every book made in the browser, the earliest the application accepts. A
 * calendar only grows forward, so the books begin on a day of their own (this year's start) and the
 * years before it stay in the calendar for whoever later brings an earlier history in. */
export const CALENDAR_FIRST_YEAR = 2000;

/** What `book.setup` accepts for an account code. */
export const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{1,19}$/;
export const MAX_ACCOUNTS = 200;
export const MAX_NAME = 120;
export const BALANCE_SHEET: readonly ChartRole[] = ["asset", "liability", "equity"];

/** Codes in the order a person reads them: "1000" before "1010" before "2000", and "9" before "10". */
export const compareCodes = (a: string, b: string): number =>
  a.localeCompare(b, "en", { numeric: true });

let counter = 0;
/** A fresh row identity. Rows keep their key while their code and name change. */
export const newKey = (): string => `row-${++counter}`;

export const isBalanceSheet = (role: ChartRole): boolean => BALANCE_SHEET.includes(role);

const bases: Readonly<Record<SlotKind, number>> = { bank: 1000, card: 2000 };

/** The first free code in a bank's or card's range: 1000, 1010, ... for banks and 2000, 2010, ... for cards,
 * then the codes between. Empty when the range is full. */
export function nextSlotCode(accounts: readonly { code: string }[], kind: SlotKind): string {
  const used = new Set(accounts.map((account) => account.code.trim().toLowerCase()));
  const base = bases[kind];
  for (const step of [10, 1])
    for (let code = base; code < base + 100; code += step)
      if (!used.has(String(code))) return String(code);
  return "";
}

/** Rows grouped for display in the order a chart is read. */
export function groupByRole(
  accounts: readonly ChartAccount[],
): { role: ChartRole; accounts: ChartAccount[] }[] {
  return ROLE_ORDER.map((role) => ({
    role,
    accounts: accounts.filter((account) => account.role === role),
  }));
}

export interface TaxLineOption {
  readonly value: string;
  readonly label: string;
  readonly group: string;
  readonly note?: string | undefined;
}

/** A form as people say it ("Schedule C", "Form 1120-S"), not its full title on the IRS's page. */
const FORM_SHORT: Readonly<Record<string, string>> = {
  scheduleC: "Schedule C",
  form1120S: "Form 1120-S",
  form1065: "Form 1065",
  form1125A: "Form 1125-A",
};
export const formShortName = (form: { id: string; name: string }): string =>
  FORM_SHORT[form.id] ?? form.name;

/** Format a raw tax line identifier (e.g. `scheduleC.line1`) into readable form ("Schedule C line 1"). */
export function formatTaxLineId(id: string): string {
  const match = /^([a-zA-Z0-9]+)\.line([0-9a-zA-Z]+)$/.exec(id);
  if (match) {
    const id = match[1] as string;
    // A form the chart does not list by name ("form8829") is still said the way the form is printed.
    const form =
      FORM_SHORT[id] ??
      id.replace(
        /^form(\d+)([A-Z-]*)$/,
        (_, number: string, suffix: string) =>
          `Form ${number}${suffix ? `-${suffix.replace(/^-/, "")}` : ""}`,
      );
    return `${form} line ${match[2]}`;
  }
  return id;
}

/** The tax lines an account of this type may carry, as options grouped by form. */
export function taxLineOptions(forms: readonly TaxFormChoice[], role: string): TaxLineOption[] {
  return forms.flatMap((form) =>
    form.lines
      .filter((line) => line.roles.includes(role))
      .map((line) => ({
        value: line.id,
        label: `Line ${line.number}: ${line.label}`,
        group: form.name,
        note: line.note,
      })),
  );
}

/** Problems a person can fix before a chart is sent, each pointing at the field that has it. */
export function validateChart(
  accounts: readonly ChartAccount[],
  messages: ChartMessages["editor"],
): ChartProblem[] {
  const problems: ChartProblem[] = [];
  if (accounts.length > MAX_ACCOUNTS)
    problems.push({ id: "chart-editor", message: messages.tooMany });
  const seen = new Map<string, string>();
  for (const account of accounts) {
    const code = account.code.trim();
    const codeId = `chart-code-${account.key}`;
    if (code === "")
      problems.push({ id: codeId, message: messages.codeMissing, short: messages.shortRequired });
    else if (!CODE_PATTERN.test(code))
      problems.push({
        id: codeId,
        message: messages.codeInvalid(code),
        short: messages.shortInvalid,
      });
    else if (seen.has(code.toLowerCase()))
      problems.push({
        id: codeId,
        message: messages.codeDuplicate(code),
        short: messages.shortDuplicate,
      });
    else seen.set(code.toLowerCase(), account.key);
    const label = code || messages.newAccount;
    const name = account.name.trim();
    if (name === "")
      problems.push({
        id: `chart-name-${account.key}`,
        message: messages.nameMissing(label),
        short: messages.shortRequired,
      });
    else if (account.name.length > MAX_NAME)
      problems.push({
        id: `chart-name-${account.key}`,
        message: messages.nameTooLong(label),
        short: messages.shortTooLong,
      });
  }
  if (!accounts.some((account) => account.role === "asset"))
    problems.push({ id: "chart-editor", message: messages.needAsset });
  return problems;
}

/** The `book.setup` input for a finished chart. A tag the person cleared is left out. */
export function toSetupDocument(
  choices: SetupChoices,
  accounts: readonly ChartAccount[],
): SetupDocument {
  return {
    name: choices.name.trim(),
    currency: choices.currency,
    fiscalYear: CALENDAR_FIRST_YEAR,
    fiscalYearStartMonth: choices.startMonth,
    booksStartOn: `${String(choices.firstYear).padStart(4, "0")}-${String(choices.startMonth).padStart(2, "0")}-01`,
    periodModel: choices.periodModel,
    basis: choices.basis,
    // In code order, so a line added last (a second card, a third bank) sits with its neighbours.
    accounts: [...accounts]
      .sort((a, b) => compareCodes(a.code.trim(), b.code.trim()))
      .map((account) => {
        const tags: {
          cashFlowClass?: NonNullable<ChartTags["cashFlowClass"]>;
          taxLine?: string;
          roleKey?: string;
          kind?: SlotKind;
        } = {};
        if (account.tags.cashFlowClass) tags.cashFlowClass = account.tags.cashFlowClass;
        if (account.tags.taxLine) tags.taxLine = account.tags.taxLine;
        if (account.tags.roleKey) tags.roleKey = account.tags.roleKey;
        if (account.tags.kind) tags.kind = account.tags.kind;
        return {
          code: account.code.trim(),
          name: account.name.trim(),
          role: account.role,
          ...(Object.keys(tags).length > 0 ? { tags } : {}),
        };
      }),
  };
}

/** Two charts for the same choices have the same key; a different key means rebuild. */
export const chartKey = (choices: SetupChoices, taxYear: number): string =>
  JSON.stringify([choices.templateId, choices.basis, taxYear, [...choices.addOns].sort()]);

/** The tax year to ask for: the book's first year, kept inside the years the catalog covers. */
export function clampTaxYear(year: number, covered: readonly number[]): number {
  const first = Math.min(...covered);
  const last = Math.max(...covered);
  return Math.min(Math.max(year, first), last);
}

/** "January 2026 to December 2026", "October 2026 to September 2027". */
export function fiscalYearSpan(
  firstYear: number,
  startMonth: number,
  locale = "en-US",
): { from: string; to: string } {
  const lastMonth = startMonth === 1 ? 12 : startMonth - 1;
  const lastYear = startMonth === 1 ? firstYear : firstYear + 1;
  return {
    from: `${monthName(startMonth, locale)} ${firstYear}`,
    to: `${monthName(lastMonth, locale)} ${lastYear}`,
  };
}

/** True for the account types that sit on the balance sheet; every other type is income or cost. */
export const isBalanceSheetType = (role: string): boolean =>
  (BALANCE_SHEET as readonly string[]).includes(role);

/** The accounts a person is looking for: every word of the search must appear somewhere in the
 * account's code, name, type, role key or tax line (and its name), ignoring case. `taxLineText`
 * turns a tax line id into the words shown for it, so a search for "advertising" finds line 8. An
 * empty search finds every account. */
export function searchAccounts(
  accounts: readonly AccountView[],
  query: string,
  taxLineText: (id: string) => string | undefined,
): AccountView[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...accounts];
  return accounts.filter((account) => {
    const haystack = [
      account.code,
      account.name,
      account.role,
      account.tags.roleKey,
      account.tags.taxLine,
      account.tags.taxLine ? taxLineText(account.tags.taxLine) : undefined,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/** A real calendar date in `YYYY-MM-DD` form, checked without going through a time zone. */
export function isRealDate(value: string): boolean {
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const length = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  return day <= length;
}

/** The closed periods a change from `effectiveOn` would reach: every period that ends on or after it. */
export function reachedPeriods(
  periods: readonly ClosedPeriod[],
  effectiveOn: string,
): ClosedPeriod[] {
  return isRealDate(effectiveOn) ? periods.filter((period) => period.endsOn >= effectiveOn) : [];
}

/** A role key as the service accepts it: lower-case words joined by dots or hyphens. */
export const ROLE_KEY_PATTERN = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
export const ROLE_KEY_MAX = 40;

/** The chart's five kinds, in the order a chart is read, and where each account type belongs. Gains and
 * losses are income for this purpose: they are where a statement puts them. */
export const CHART_GROUPS = ["asset", "liability", "equity", "income", "expense"] as const;
export type ChartGroupId = (typeof CHART_GROUPS)[number];

const GROUP_OF: Readonly<Record<string, ChartGroupId>> = {
  asset: "asset",
  liability: "liability",
  equity: "equity",
  income: "income",
  gain: "income",
  unrealizedGain: "income",
  expense: "expense",
};

/** The kind an account type is listed under. */
export const chartGroupOf = (role: string): ChartGroupId => GROUP_OF[role] ?? "asset";

const isZeroBalance = (balance: string): boolean => /^-?0+(\.0+)?$/.test(balance);

/** Present an account's raw ledger balance (debit minus credit) in its normal-balance sign so
 * Liabilities, Equity, and Income display as positive figures in normal standing (matching Profit &
 * Loss, Balance Sheet, Xero, and QuickBooks) rather than raw negative credit balances. Zero stays
 * unsigned "0.00". */
export function normalBalance(balance: string, group: ChartGroupId): string {
  const trimmed = balance.trim();
  if (isZeroBalance(trimmed)) return trimmed.replace(/^-/, "");
  if (group === "liability" || group === "equity" || group === "income") {
    return trimmed.startsWith("-") ? trimmed.slice(1) : `-${trimmed}`;
  }
  return trimmed;
}

/** One account row ordered for display inside its type group, with nesting depth under its parent. */
export interface OrderedChartRow {
  readonly account: AccountView;
  /** Nesting level under a parent account present in the same list (0 = top-level, capped at 3). */
  readonly depth: number;
}

/** Accounts a person sees as a detail of another place, by role key: Stripe's payouts on their way to the bank are
 * Stripe's, so they are listed under the Stripe balance as a sub-account is, though the books keep them apart (the
 * founder's ruling of 2026-12-11: Stripe is one place on screen). The key is the detail's role, the value its
 * place's. */
export const DETAIL_ROLE_KEYS: Readonly<Record<string, string>> = {
  "payouts.in-transit": "stripe.balance",
};

/** Rows of one kind as a list without parents reads them (the chart before the books are made): each detail
 * (`DETAIL_ROLE_KEYS`, Stripe's payouts on the way) right after the one row that holds its place's role key, marked
 * as a detail, and every other row where it is. */
export function placeChartDetails<
  T extends { readonly tags: { readonly roleKey?: string | undefined } },
>(rows: readonly T[]): { readonly row: T; readonly detail: boolean }[] {
  const placeOf = (row: T): T | undefined => {
    const key = row.tags.roleKey ? DETAIL_ROLE_KEYS[row.tags.roleKey] : undefined;
    if (!key) return undefined;
    const holders = rows.filter((candidate) => candidate.tags.roleKey === key);
    return holders.length === 1 && holders[0] !== row ? holders[0] : undefined;
  };
  const placed: { row: T; detail: boolean }[] = [];
  for (const row of rows) {
    if (placeOf(row)) continue;
    placed.push({ row, detail: false });
    for (const detail of rows.filter((candidate) => placeOf(candidate) === row))
      placed.push({ row: detail, detail: true });
  }
  return placed;
}

/** The code an account is listed under: its parent's, or for a detail (Stripe's payouts on the way) the code of the
 * one open account in the list that holds its place's role key. A real parent always wins. */
function listedUnder(
  account: AccountView,
  byCode: ReadonlyMap<string, AccountView>,
  byRoleKey: ReadonlyMap<string, AccountView>,
): string | null {
  const parent = account.parentCode;
  if (parent && parent !== account.code && byCode.has(parent)) return parent;
  if (account.closedOn !== null) return null;
  const placeKey = account.tags.roleKey ? DETAIL_ROLE_KEYS[account.tags.roleKey] : undefined;
  const place = placeKey ? byRoleKey.get(placeKey) : undefined;
  return place?.code && place.code !== account.code && place.parentCode !== account.code
    ? place.code
    : null;
}

/** Order accounts in natural code order while placing sub-accounts directly beneath their parent
 * (matching `parentCode`), and a detail (`DETAIL_ROLE_KEYS`) beneath its place. Orphans whose parent is
 * absent from this slice sit at depth 0, and cycles are broken deterministically so every account
 * appears exactly once. Each row keeps its own balance. */
export function orderChartRows(accounts: readonly AccountView[]): OrderedChartRow[] {
  const byCode = new Map<string, AccountView>();
  for (const account of accounts) {
    if (account.code) byCode.set(account.code, account);
  }
  // The place a detail is listed under is found only when exactly one open account holds its role key.
  const holders = new Map<string, AccountView[]>();
  for (const account of accounts) {
    const key = account.tags.roleKey;
    if (!key || account.closedOn !== null) continue;
    holders.set(key, [...(holders.get(key) ?? []), account]);
  }
  const byRoleKey = new Map<string, AccountView>();
  for (const [key, list] of holders) if (list.length === 1 && list[0]) byRoleKey.set(key, list[0]);
  const children = new Map<string, AccountView[]>();
  const roots: AccountView[] = [];
  const sorted = [...accounts].sort(
    (left, right) =>
      compareCodes(left.code, right.code) || left.name.localeCompare(right.name, "en"),
  );
  for (const account of sorted) {
    const parent = listedUnder(account, byCode, byRoleKey);
    if (parent) {
      const list = children.get(parent) ?? [];
      list.push(account);
      children.set(parent, list);
    } else {
      roots.push(account);
    }
  }
  const visited = new Set<string>();
  const ordered: OrderedChartRow[] = [];
  const visit = (account: AccountView, depth: number) => {
    if (visited.has(account.id)) return;
    visited.add(account.id);
    ordered.push({ account, depth: Math.min(depth, 3) });
    for (const child of children.get(account.code) ?? []) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  // Cycle fallback: any account caught in a parent cycle still appears at depth 0.
  for (const account of sorted) visit(account, 0);
  return ordered;
}

/** Active tab in the Chart of accounts: all open accounts, one account type, or closed accounts. */
export type ChartTabId = "all" | ChartGroupId | "closed";

/** One kind of account in the Chart of accounts. */
export interface ChartGroup {
  readonly id: ChartGroupId;
  /** Every account of the kind that the search admits, in hierarchical code order. */
  readonly accounts: readonly AccountView[];
  /** Open (active) accounts of this kind, ordered with sub-accounts indented beneath parents. */
  readonly active: readonly OrderedChartRow[];
  /** Closed accounts of this kind, kept out of active tabs and shown in the Closed tab or search. */
  readonly closed: readonly AccountView[];
}

/** Group the chart by kind (`Assets`, `Liabilities`, `Equity`, `Income`, `Expenses`). All active
 * accounts — including zero-balance ones — are listed directly inside their group with sub-accounts
 * nested beneath parents; only closed accounts are separated into `closed`. */
export function groupAccounts(accounts: readonly AccountView[]): ChartGroup[] {
  return CHART_GROUPS.flatMap((id) => {
    const own = accounts.filter((account) => chartGroupOf(account.role) === id);
    if (own.length === 0) return [];
    const activeAccounts = own.filter((account) => account.closedOn === null);
    const closed = own
      .filter((account) => account.closedOn !== null)
      .sort((left, right) => compareCodes(left.code, right.code));
    return [
      {
        id,
        accounts: orderChartRows(own).map((row) => row.account),
        active: orderChartRows(activeAccounts),
        closed,
      },
    ];
  });
}
