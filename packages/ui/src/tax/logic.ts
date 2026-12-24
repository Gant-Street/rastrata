/** The small amount of logic the tax screens need that is not presentation: turning what a person typed
 * into what the service takes, and the checks that run before a request is sent. The service checks
 * everything again; these only spare a round trip and say what is wrong next to the field. Pure. */
import { daysInMonth, formatFiguresInText, isDate, moneySum, parseDate } from "../format";
import type {
  TaxCheckStatus,
  TaxCheckView,
  TaxLineChoiceView,
  TaxSalesPeriodView,
  TaxVendorFormErrors,
  TaxVendorFormValues,
  TaxVendorView,
  TaxWorksheetData,
  TaxWorksheetLineView,
  TaxWorksheetPartView,
  TaxUnmappedView,
} from "./types";
import { words } from "./words";

// ---- The checks, by what they ask of the person -------------------------------------------------

/** What a check asks of the person.
 *
 * - `attention` (orange): acting would change the figures on the page. Transactions still waiting for
 *   review are not in the figures; an account with no tax line is not on any line. Orange is rationed
 *   to this, so a book that is simply new, or a year that is simply not over, shows none.
 * - `calm` (grey): good practice a person can ignore: the months are closed, the accounts are
 *   reconciled, the 1099 vendors are decided. Doing it protects the books and changes no figure.
 * - `note` (plain text): a fact about the figures that nobody can act on: the form is an early
 *   release, the year is not over, the books start part-way through it. */
export type TaxCheckSeverity = "attention" | "calm" | "note";

/** The facts about the figures. They are the same on any day and any book that has them, so they are
 * notes whatever the service's status says. */
const NOTES: ReadonlySet<string> = new Set(["draft", "books_start", "year_not_ended"]);

/** The checks whose being undone changes a figure: orange when the service says they need a look. A
 * check that could not be made is never orange: it says what is not known and offers a way to find out. */
const CHANGES_FIGURES: ReadonlySet<string> = new Set(["inbox", "unmapped", "sales"]);

/** Which of the three kinds a check is. A check this screen has not heard of keeps what the service said:
 * orange when it needs a look, grey otherwise, so a new check is never silently hidden. */
export function severityOf(check: Pick<TaxCheckView, "key" | "status">): TaxCheckSeverity {
  if (NOTES.has(check.key)) return "note";
  if (check.status !== "attention") return "calm";
  if (CHANGES_FIGURES.has(check.key)) return "attention";
  // Good practice: closing the months, reconciling, the 1099 list. A check this screen does not know is
  // the service's word.
  return KNOWN_GOOD_PRACTICE.has(check.key) ? "calm" : "attention";
}
const KNOWN_GOOD_PRACTICE: ReadonlySet<string> = new Set(["periods", "reconcile", "vendors"]);

/** One check as the screen shows it: the words, the kind and what its link names. */
export interface TaxCheckItem {
  readonly key: string;
  readonly status: TaxCheckStatus;
  readonly severity: TaxCheckSeverity;
  readonly title: string;
  readonly detail: string;
  /** Where it is fixed, as a path. Never set for a check that passed. */
  readonly href?: string | undefined;
  /** What the link fixes: "Review 4 transactions", "Close the books". Set with `href`. */
  readonly fix?: string | undefined;
}

/** What a link names, from the check, its state and what it counted. */
function fixLabel(check: TaxCheckView): string {
  switch (check.key) {
    case "periods":
      return words.fixClose;
    case "inbox":
      return words.fixReview(check.count);
    case "reconcile":
      return words.fixReconcile(check.count);
    case "unmapped":
      return words.fixTaxLines(check.count);
    case "vendors":
      return check.status === "unknown" ? words.fixMarkVendorAccounts : words.fixVendors;
    case "sales":
      return check.status === "unknown" ? words.fixTagSalesTax : words.fixSalesTax;
    default:
      return words.fixOther(check.title);
  }
}

/** What the check about the transactions waiting for review says, in the app's own words: the service
 * writes "lines" and "the Inbox", which are its words, and the app calls them transactions and For
 * review. The other checks are said as the service said them. */
function inboxDetail(check: TaxCheckView, year: number): string | undefined {
  if (check.status === "unknown") return words.inboxUnknown(year);
  if (check.status === "ok") return words.inboxClear(year);
  return check.count === undefined ? undefined : words.inboxWaiting(check.count, year);
}

/** The sentence the service ends the sales tax check with, for a file or an agent to carry. A screen says
 * the finding and stops. */
const NOT_KNOWN = /\s*Rastrata does not know your rates or filing dates\.$/;

/** Describe one check for the screen: its kind, its title and sentence in the app's words, and a link
 * that names what it fixes. A check that passed has no link. */
export function describeCheck(check: TaxCheckView, year: number): TaxCheckItem {
  const detail =
    (check.key === "inbox" ? inboxDetail(check, year) : undefined) ??
    formatFiguresInText(check.detail.replace(NOT_KNOWN, ""));
  return {
    key: check.key,
    status: check.status,
    severity: severityOf(check),
    title: words.checkTitles[check.key] ?? check.title,
    detail,
    ...(check.href !== undefined && check.status !== "ok"
      ? { href: check.href, fix: fixLabel(check) }
      : {}),
  };
}

/** The checks sorted into what they ask: what to act on, the facts about the figures, and the good
 * practice with how much of it is done. A good-practice check that is not done comes before one that is,
 * so the open disclosure reads as a list of what is left. */
export function groupChecks(
  checks: readonly TaxCheckView[],
  year: number,
): {
  readonly attention: readonly TaxCheckItem[];
  readonly notes: readonly TaxCheckItem[];
  readonly calm: readonly TaxCheckItem[];
  readonly done: number;
} {
  const items = checks.map((check) => describeCheck(check, year));
  const calm = items
    .filter((item) => item.severity === "calm")
    .sort((left, right) => Number(left.status === "ok") - Number(right.status === "ok"));
  return {
    attention: items.filter((item) => item.severity === "attention"),
    notes: items.filter((item) => item.severity === "note"),
    calm,
    done: calm.filter((item) => item.status === "ok").length,
  };
}

/** How many checks are orange: the number a screen may say "need a look" about. */
export const attentionCount = (checks: readonly TaxCheckView[]): number =>
  checks.filter((check) => severityOf(check) === "attention").length;

/** A fact about the figures that is true of every book on most days and that nobody can act on. */
const NEVER_SAID: ReadonlySet<string> = new Set(["year_not_ended"]);

const ZERO = /^-?0+(?:\.0+)?$/;
const isZero = (amount: string): boolean => ZERO.test(amount.replace(/,/g, ""));

/** The figures the sales tax check states ("collected 0.00 and paid or returned 0.00 ... holds 0.00 at
 * the end"). */
const SALES_FIGURES =
  /collected (-?[\d,]+(?:\.\d+)?) and paid or returned (-?[\d,]+(?:\.\d+)?)\b.*?\bholds (-?[\d,]+(?:\.\d+)?) at the end/;

/** Whether the sales tax check is about an account that collected nothing, paid nothing and holds
 * nothing: a business that charges no sales tax. Whatever Stripe left unsaid about tax on its charges
 * then changes no figure on the worksheet or the 1099 list, so those screens keep it in the checklist
 * and do not count it as something to review. */
export function salesFiguresAreZero(check: Pick<TaxCheckView, "key" | "detail">): boolean {
  if (check.key !== "sales") return false;
  const match = SALES_FIGURES.exec(check.detail);
  return match?.slice(1, 4).every((figure) => isZero(figure ?? "")) ?? false;
}

/** The checks as the readiness strip shows them: what to review (orange and counted), the checklist
 * (everything a person can do, what is left first), and the facts about the figures. */
export interface TaxReadiness {
  readonly attention: readonly TaxCheckItem[];
  /** Good practice still to do, or not known, after the orange items. */
  readonly open: readonly TaxCheckItem[];
  readonly done: readonly TaxCheckItem[];
  readonly notes: readonly TaxCheckItem[];
  /** Everything on the checklist, and how much of it is done. */
  readonly total: number;
  readonly doneCount: number;
}

/** Sort the checks for the strip. `quiet` names checks that are listed but not counted on this screen
 * (the sales tax check on its own screen, or on any screen when the account holds nothing); `omitNotes`
 * the facts said elsewhere on the screen (the draft form is said in the worksheet's caption). */
export function readinessOf(
  checks: readonly TaxCheckView[],
  year: number,
  options: {
    quiet?: readonly string[] | undefined;
    omitNotes?: readonly string[] | undefined;
  } = {},
): TaxReadiness {
  const items = checks.map((check) => {
    const item = describeCheck(check, year);
    return item.severity === "attention" && options.quiet?.includes(item.key)
      ? { ...item, severity: "calm" as const }
      : item;
  });
  const listed = items.filter((item) => item.severity !== "note");
  const attention = listed.filter((item) => item.severity === "attention");
  const open = listed.filter((item) => item.severity === "calm" && item.status !== "ok");
  const done = listed.filter((item) => item.status === "ok");
  return {
    attention,
    open,
    done,
    notes: items.filter(
      (item) =>
        item.severity === "note" &&
        !NEVER_SAID.has(item.key) &&
        !(options.omitNotes ?? []).includes(item.key),
    ),
    total: listed.length,
    doneCount: done.length,
  };
}

// ---- The worksheet ------------------------------------------------------------------------------

/** Whether a worksheet line holds anything: a figure that is not zero, or an account tagged with it. */
export const lineHasActivity = (line: TaxWorksheetLineView): boolean =>
  !isZero(line.amount) || !isZero(line.booked) || line.accounts.length > 0;

/** The parts and lines of a worksheet a person sees. By default a line with nothing on it is left out,
 * so a service business reads a dozen lines, not fifty: a line shows when it has a figure or an
 * account, when it is the net line, or when it is a computed line in a part that has activity (so the
 * arithmetic of the form stays legible). A part with nothing to show is left out whole. `hidden` is how
 * many lines that leaves out. */
export function visibleWorksheet(
  worksheet: Pick<TaxWorksheetData, "parts">,
  showEmpty: boolean,
): {
  readonly parts: readonly { part: TaxWorksheetPartView; lines: readonly TaxWorksheetLineView[] }[];
  readonly hidden: number;
} {
  let hidden = 0;
  const parts: { part: TaxWorksheetPartView; lines: TaxWorksheetLineView[] }[] = [];
  for (const part of worksheet.parts) {
    const active = part.lines.some((line) => line.kind !== "computed" && lineHasActivity(line));
    const lines = part.lines.filter(
      (line) =>
        showEmpty ||
        line.net === true ||
        lineHasActivity(line) ||
        (line.kind === "computed" && active),
    );
    hidden += part.lines.length - lines.length;
    if (lines.length > 0) parts.push({ part, lines });
  }
  return { parts, hidden };
}

/** The three figures over the worksheet: gross (or total) income, the total of the expenses or
 * deductions, and the net line, each as the form's own computed line. A form that has none of one says
 * nothing for it. */
export function worksheetSummary(worksheet: Pick<TaxWorksheetData, "parts">): {
  readonly income?: TaxWorksheetLineView | undefined;
  readonly expenses?: TaxWorksheetLineView | undefined;
  readonly net?: TaxWorksheetLineView | undefined;
} {
  const lines = worksheet.parts.flatMap((part) => part.lines);
  const income = worksheet.parts
    .find((part) => part.key === "income")
    ?.lines.filter((line) => line.kind === "computed" && !line.net)
    .at(-1);
  const costs = worksheet.parts
    .find((part) => part.key === "expenses" || part.key === "deductions")
    ?.lines.filter((line) => line.kind === "computed" && !line.net);
  const expenses = costs?.find((line) => /^total\b/i.test(line.label)) ?? costs?.[0];
  return { income, expenses, net: lines.find((line) => line.net === true) };
}

/** Whether a wire amount is below zero. */
export const isNegativeAmount = (amount: string): boolean =>
  amount.trim().startsWith("-") && !isZero(amount);

// ---- The vendor form ----------------------------------------------------------------------------

/** The shortest and longest a payee text can be. */
export const PAYEE_MIN = 3;
export const PAYEE_MAX = 120;
export const VENDOR_NOTES_MAX = 500;

/** Payee texts as typed: one per line, or separated by semicolons. Blank pieces are dropped and the same
 * text typed twice (in any case) is kept once. */
export function parsePayees(text: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const piece of text.split(/[\n;]/)) {
    const value = piece.trim();
    const key = value.toLowerCase();
    if (value === "" || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

/** Words a business name keeps in capitals when the rest of a bank's capitals are tidied. */
const KEPT_CAPITALS = new Set(["LLC", "LLP", "LP", "INC", "PC", "PLLC", "CPA", "USA", "US"]);

/** A name to start a vendor from, out of the text a bank wrote: "SOMEONE NEW LLC 0042" is Someone New LLC.
 * Text in capitals is put in ordinary capitals, and a number at the end (a store or reference number) is
 * left off. Text already in mixed case is kept as typed. A person changes it. */
export function vendorNameFromPayee(payee: string): string {
  const words = payee.trim().split(/\s+/).filter(Boolean);
  while (words.length > 1 && /^[#\d-]+$/.test(words[words.length - 1] ?? "")) words.pop();
  const shouting = words.join(" ") === words.join(" ").toUpperCase();
  const tidy = shouting
    ? words.map((word) =>
        KEPT_CAPITALS.has(word.replace(/[.,]/g, ""))
          ? word
          : `${word.charAt(0)}${word.slice(1).toLowerCase()}`,
      )
    : words;
  return tidy.join(" ").slice(0, 120);
}

export const emptyVendorValues = (payee = ""): TaxVendorFormValues => ({
  name: payee ? vendorNameFromPayee(payee) : "",
  payees: payee,
  reporting: "undecided",
  reason: "",
  w9: "not_requested",
  w9On: "",
  classification: "",
  paidBy: "unknown",
  notes: "",
  legalName: "",
  email: "",
  tinStatus: "not_collected",
  addressLine1: "",
  addressLine2: "",
  addressCity: "",
  addressState: "",
  addressPostalCode: "",
});

/** What a vendor's History says of each saved version, oldest first: the first version is the vendor being added,
 * and each later one names what changed since the version before it. A version whose earlier one is not listed
 * says only that the vendor was changed. */
export function vendorHistorySentences(versions: readonly TaxVendorView[]): readonly string[] {
  const parts = words.historyParts;
  const fields: readonly (readonly [string, boolean, (vendor: TaxVendorView) => string])[] = [
    [parts.name, false, (vendor) => vendor.name],
    [parts.payees, true, (vendor) => vendor.payeeKeys.join("\n")],
    [parts.reporting, false, (vendor) => JSON.stringify([vendor.reporting, vendor.reason])],
    [parts.w9, false, (vendor) => JSON.stringify([vendor.w9, vendor.w9On])],
    [
      parts.filing,
      true,
      (vendor) =>
        JSON.stringify([
          vendor.classification,
          vendor.paidBy,
          vendor.legalName ?? null,
          vendor.address ?? null,
          vendor.email ?? null,
          vendor.tinStatus ?? null,
        ]),
    ],
    [parts.notes, false, (vendor) => vendor.notes],
  ];
  return versions.map((version, index) => {
    const before = versions[index - 1];
    if (version.version <= 1) return words.historyAdded(version.name);
    if (!before || before.version !== version.version - 1)
      return words.historyChanged(version.name);
    const changed = fields.filter(([, , read]) => read(before) !== read(version));
    if (changed.length === 0) return words.historyChanged(version.name);
    return words.historyWhat(
      changed.map(([label]) => label),
      changed.length === 1 && (changed[0]?.[1] ?? false),
    );
  });
}

export const vendorValues = (vendor: TaxVendorView): TaxVendorFormValues => ({
  name: vendor.name,
  payees: vendor.payeeKeys.join("\n"),
  reporting: vendor.reporting,
  reason: vendor.reason ?? "",
  w9: vendor.w9,
  w9On: vendor.w9On ?? "",
  classification: vendor.classification ?? "",
  paidBy: vendor.paidBy,
  notes: vendor.notes,
  legalName: vendor.legalName ?? "",
  email: vendor.email ?? "",
  tinStatus: vendor.tinStatus ?? "not_collected",
  addressLine1: vendor.address?.line1 ?? "",
  addressLine2: vendor.address?.line2 ?? "",
  addressCity: vendor.address?.city ?? "",
  addressState: vendor.address?.state ?? "",
  addressPostalCode: vendor.address?.postalCode ?? "",
});

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/;

/** What is wrong with a vendor form, field by field. An empty object means it can be sent. */
export function vendorErrors(values: TaxVendorFormValues): TaxVendorFormErrors {
  const errors: { -readonly [K in keyof TaxVendorFormErrors]: TaxVendorFormErrors[K] } = {};
  if (values.name.trim() === "") errors.name = words.formNameRequired;
  if (parsePayees(values.payees).some((text) => text.length < PAYEE_MIN || text.length > PAYEE_MAX))
    errors.payees = words.formPayeeShort;
  if (values.reporting === "no" && values.reason === "") errors.reason = words.formReasonRequired;
  if (values.w9On.trim() !== "" && !isDate(values.w9On.trim())) errors.w9On = words.formW9OnBad;
  const email = (values.email ?? "").trim();
  if (email !== "" && !EMAIL_SHAPE.test(email)) errors.email = words.formEmailBad;
  return errors;
}

export const hasVendorErrors = (errors: TaxVendorFormErrors): boolean =>
  Object.values(errors).some((message) => message !== undefined);

/** The fields of `taxVendors.save` for a form. A field that can be cleared is null when empty. The reason
 * only goes with "does not need a 1099". Optional filing details are included when populated or when
 * clearing a value already recorded on `existing`. */
export function vendorFields(values: TaxVendorFormValues, existing?: TaxVendorView | null) {
  const legalName = (values.legalName ?? "").trim();
  const email = (values.email ?? "").trim();
  const tinStatus = values.tinStatus ?? "not_collected";
  const line1 = (values.addressLine1 ?? "").trim();
  const line2 = (values.addressLine2 ?? "").trim();
  const city = (values.addressCity ?? "").trim();
  const state = (values.addressState ?? "").trim().toUpperCase();
  const postalCode = (values.addressPostalCode ?? "").trim();
  const hasAddress = Boolean(line1 || line2 || city || state || postalCode);
  const address = hasAddress
    ? {
        ...(line1 ? { line1 } : {}),
        ...(line2 ? { line2 } : {}),
        ...(city ? { city } : {}),
        ...(state ? { state } : {}),
        ...(postalCode ? { postalCode } : {}),
      }
    : null;
  return {
    name: values.name.trim(),
    payeeKeys: parsePayees(values.payees),
    reporting: values.reporting,
    reason: values.reporting === "no" && values.reason !== "" ? values.reason : null,
    w9: values.w9,
    w9On: values.w9On.trim() === "" ? null : values.w9On.trim(),
    classification: values.classification === "" ? null : values.classification,
    paidBy: values.paidBy,
    notes: values.notes.trim(),
    ...(legalName !== "" || existing?.legalName ? { legalName: legalName || null } : {}),
    ...(email !== "" || existing?.email ? { email: email || null } : {}),
    ...(tinStatus !== "not_collected" ||
    (existing?.tinStatus !== undefined && existing.tinStatus !== "not_collected")
      ? { tinStatus }
      : {}),
    ...(hasAddress || existing?.address ? { address } : {}),
  } as const;
}

/** A sales-tax period as a person reads it: a month by name, a quarter as "2026 Q1", the whole range
 * as its dates. */
export function salesPeriodLabel(
  period: Pick<TaxSalesPeriodView, "key" | "from" | "to">,
  formatMonth: (date: string) => string,
  formatDate: (date: string) => string,
): string {
  if (/^\d{4}-\d{2}$/.test(period.key)) return formatMonth(period.from);
  if (/^\d{4}-Q[1-4]$/.test(period.key)) return period.key.replace("-", " ");
  return `${formatDate(period.from)} to ${formatDate(period.to)}`;
}

/** True when a sales-tax period is a whole calendar month or quarter, so its name says its dates and they need
 * not be said again under it. A month or quarter cut short by the range (books that start mid-month) is not. */
export function isWholeSalesPeriod(
  period: Pick<TaxSalesPeriodView, "key" | "from" | "to">,
): boolean {
  const from = parseDate(period.from);
  const to = parseDate(period.to);
  if (!from || !to) return false;
  const covers = (year: number, first: number, last: number): boolean =>
    from.year === year &&
    to.year === year &&
    from.month === first &&
    from.day === 1 &&
    to.month === last &&
    to.day === daysInMonth(year, last);
  const month = /^(\d{4})-(\d{2})$/.exec(period.key);
  if (month) return covers(Number(month[1]), Number(month[2]), Number(month[2]));
  const quarter = /^(\d{4})-Q([1-4])$/.exec(period.key);
  if (quarter) {
    const first = (Number(quarter[2]) - 1) * 3 + 1;
    return covers(Number(quarter[1]), first, first + 2);
  }
  return false;
}

// ---- Tax lines chosen on the worksheet -----------------------------------------------------------

/** The accounts that need a line on this form, once each. The worksheet lists an account once for each stretch of
 * the year its postings sat off the form for one reason (a line the role cannot take until June, then none); its
 * line is asked for once, over all of them. An account on another form's line is there by choice, and is not
 * asked. */
export function accountsNeedingLine(
  unmapped: readonly TaxUnmappedView[],
): readonly TaxUnmappedView[] {
  const byAccount = new Map<string, TaxUnmappedView[]>();
  for (const row of unmapped) {
    if (row.reason === "other_form") continue;
    const rows = byAccount.get(row.accountId);
    if (rows) rows.push(row);
    else byAccount.set(row.accountId, [row]);
  }
  return [...byAccount.values()].map((rows) => {
    const [first] = rows as [TaxUnmappedView, ...TaxUnmappedView[]];
    if (rows.length === 1) return first;
    const suggestedLine = rows.find((row) => row.suggestedLine)?.suggestedLine;
    return {
      ...first,
      amount: moneySum(rows.map((row) => row.amount)),
      from: rows.reduce((at, row) => (row.from < at ? row.from : at), first.from),
      to: rows.reduce((at, row) => (row.to > at ? row.to : at), first.to),
      postings: rows.reduce((count, row) => count + row.postings, 0),
      ...(suggestedLine ? { suggestedLine } : {}),
    };
  });
}

/** What saving the chosen lines asks of the book. An account with no line at all takes the new one from the start
 * of its present stretch without one, which the book works out (the day it opened, when it never had one). An
 * account that has a line this form cannot use is changing it, so the day is said: its first posting off the form
 * in this worksheet, which leaves every earlier year as it was. */
export function taxLinesToSave(
  choices: readonly TaxLineChoiceView[],
  unmapped: readonly TaxUnmappedView[],
): readonly { accountId: string; taxLine: string; effectiveOn?: string }[] {
  return choices.map((choice) => {
    const rows = unmapped.filter((row) => row.accountId === choice.accountId);
    const changing = rows.filter((row) => row.reason !== "no_tax_line");
    if (changing.length === 0) return { accountId: choice.accountId, taxLine: choice.taxLine };
    const effectiveOn = rows.reduce(
      (at, row) => (row.from < at ? row.from : at),
      (rows[0] as TaxUnmappedView).from,
    );
    return { accountId: choice.accountId, taxLine: choice.taxLine, effectiveOn };
  });
}
