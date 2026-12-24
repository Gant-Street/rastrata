import { monthName } from "../format";
import type { AmountMapping, ColumnInfo, ColumnRef, ImportMapping } from "./types";
import { words } from "./words";

/** The pure half of the column editor: turning a person's choices into the mapping the service
 * reads, and the mapping back into choices. No component state lives here, so the rules are tested
 * on their own. */

export const normalizeHeader = (text: string): string =>
  text.replace(/\s+/g, " ").trim().toLowerCase();

/** A mapping with nothing chosen yet. `headerRow` is where the file's header was found (0: none). */
export function emptyMapping(headerRow: number): ImportMapping {
  return {
    headerRow,
    date: {},
    dateOrder: "auto",
    amount: { kind: "signed" },
    description: [],
  };
}

/** A column named the way a mapping names it: by header when the file has one, and always by
 * position, so a file whose header changes still maps and a headerless file can be mapped at all. */
export function refFor(
  columns: readonly ColumnInfo[],
  index: number,
  headerRow: number,
): ColumnRef {
  const column = columns.find((item) => item.index === index);
  const header = headerRow > 0 && column ? column.header.trim() : "";
  return header ? { header, index } : { index };
}

/** The one-based position of the column a reference names in this file, or 0 when it names none. */
export function indexOf(columns: readonly ColumnInfo[], ref: ColumnRef | undefined): number {
  if (!ref) return 0;
  if (ref.header !== undefined && ref.header !== "") {
    const wanted = normalizeHeader(ref.header);
    const byName = columns.find((item) => normalizeHeader(item.header) === wanted);
    if (byName) return byName.index;
  }
  if (ref.index !== undefined && columns.some((item) => item.index === ref.index)) return ref.index;
  return 0;
}

const named = (ref: ColumnRef | undefined): boolean =>
  ref !== undefined && (ref.index !== undefined || (ref.header ?? "") !== "");

/** Whether the mapping holds everything the service needs. An incomplete one is never sent. */
export function isComplete(mapping: ImportMapping): boolean {
  if (!named(mapping.date)) return false;
  if (mapping.description.length === 0 || !mapping.description.every(named)) return false;
  const amount = mapping.amount;
  if (amount.kind === "signed") return named(amount.amount);
  if (amount.kind === "debitCredit") return named(amount.debit) && named(amount.credit);
  return (
    named(amount.amount) &&
    named(amount.direction) &&
    (amount.outValues ?? []).length > 0 &&
    (amount.inValues ?? []).length > 0
  );
}

/** What is still missing, in words for a person choosing columns. */
export function missingParts(mapping: ImportMapping): string[] {
  const missing: string[] = [];
  if (!named(mapping.date)) missing.push("the date column");
  const amount = mapping.amount;
  if (amount.kind === "signed" && !named(amount.amount)) missing.push("the amount column");
  if (amount.kind === "debitCredit") {
    if (!named(amount.debit)) missing.push("the money out column");
    if (!named(amount.credit)) missing.push("the money in column");
  }
  if (amount.kind === "direction") {
    if (!named(amount.amount)) missing.push("the amount column");
    if (!named(amount.direction)) missing.push("the debit or credit column");
    if ((amount.outValues ?? []).length === 0 || (amount.inValues ?? []).length === 0)
      missing.push("the values that mean money out and money in");
  }
  if (mapping.description.length === 0 || !mapping.description.every(named))
    missing.push("the description column");
  return missing;
}

export const splitValues = (text: string): string[] =>
  text
    .split(",")
    .map((value) => value.trim())
    .filter((value, index, all) => value !== "" && all.indexOf(value) === index)
    .slice(0, 20);

export const joinValues = (values: readonly string[] | undefined): string =>
  (values ?? []).join(", ");

/** Switch how the amounts are written, keeping the choices that still apply. */
export function withAmountKind(amount: AmountMapping, kind: AmountMapping["kind"]): AmountMapping {
  const keep = amount.invert ? { invert: true } : {};
  if (kind === "signed")
    return { kind, ...(amount.amount ? { amount: amount.amount } : {}), ...keep };
  if (kind === "debitCredit")
    return {
      kind,
      ...(amount.debit ? { debit: amount.debit } : {}),
      ...(amount.credit ? { credit: amount.credit } : {}),
      ...keep,
    };
  return {
    kind,
    ...(amount.amount ? { amount: amount.amount } : {}),
    ...(amount.direction ? { direction: amount.direction } : {}),
    outValues: amount.outValues ?? ["Debit"],
    inValues: amount.inValues ?? ["Credit"],
    ...keep,
  };
}

/** The mapping with one optional column set or cleared. */
export function withOptional(
  mapping: ImportMapping,
  field: "counterparty" | "reference" | "balance",
  ref: ColumnRef | undefined,
): ImportMapping {
  const { [field]: _dropped, ...rest } = mapping;
  return ref ? { ...rest, [field]: ref } : rest;
}

/** The amount mapping with one of its columns set or cleared. */
export function withAmountColumn(
  amount: AmountMapping,
  field: "amount" | "debit" | "credit" | "direction",
  ref: ColumnRef | undefined,
): AmountMapping {
  const { [field]: _dropped, ...rest } = amount;
  return (ref ? { ...rest, [field]: ref } : rest) as AmountMapping;
}

/** The most days each month can have, February in a leap year. */
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** How a date like 03/04/2026 reads in each order, from a date in the file: "Month first: 03/04/2026 is March 4". A
 * date that is not written that way, or cannot be read in an order, keeps the order's own name. */
export function dateOrderLabels(sample: string | undefined): { mdy: string; dmy: string } {
  const plain = { mdy: words.dateOrderMdy, dmy: words.dateOrderDmy };
  const parts = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{2}|\d{4})$/.exec((sample ?? "").trim());
  if (!parts) return plain;
  const first = Number(parts[1]);
  const second = Number(parts[3]);
  const read = (month: number, day: number) => {
    // A day the month does not have (31 April) is no reading of the date. February has its 29th, as a leap year does.
    if (month < 1 || month > 12 || day < 1 || day > (DAYS_IN_MONTH[month - 1] ?? 0)) return null;
    return `${monthName(month)} ${day}`;
  };
  const asMdy = read(first, second);
  const asDmy = read(second, first);
  const text = parts[0];
  return {
    mdy: asMdy ? words.monthFirst(text, asMdy) : plain.mdy,
    dmy: asDmy ? words.dayFirst(text, asDmy) : plain.dmy,
  };
}
