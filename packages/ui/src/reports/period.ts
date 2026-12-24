/** The dates a report is read for. A book's fiscal years come from its calendar (its first and last
 * dates, taken from the periods the book was set up with), so a fiscal year that starts in October or a
 * calendar of several years needs no special case. Choosing a period is the kit's `DateRangeField`;
 * this file holds what a report needs once it has the dates: the months they touch, and how a range is
 * said. Dates are `YYYY-MM-DD` local dates: a label on the calendar, never an instant, so nothing here
 * reads a clock or a time zone. */

import {
  daysInMonth,
  formatDate,
  formatDateRange,
  isDate,
  parseDate,
  type DateParts,
} from "../format";

export { daysInMonth, isDate, parseDate };

export interface FiscalYearSpan {
  /** The calendar year in which the fiscal year starts. */
  readonly year: number;
  readonly startsOn: string;
  readonly endsOn: string;
}

export interface DateRange {
  readonly from: string;
  readonly to: string;
}

export type CompareChoice = "none" | "previousPeriod" | "previousYear";

const pad = (value: number, width = 2) => String(value).padStart(width, "0");
const format = (year: number, month: number, day: number) =>
  `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

/** The first day of the month `offset` months after the month of `date`. */
function monthStart(date: string, offset: number): string {
  const parts = parseDate(date) ?? { year: 1970, month: 1, day: 1 };
  const index = parts.year * 12 + (parts.month - 1) + offset;
  return format(Math.floor(index / 12), (index % 12) + 1, 1);
}

/** The last day of the month `offset` months after the month of `date`. */
function monthEnd(date: string, offset: number): string {
  const first = parseDate(monthStart(date, offset)) as DateParts;
  return format(first.year, first.month, daysInMonth(first.year, first.month));
}

/** The first day a comparison would read, worked out as the service works it out (`comparisonRange` in the
 * application): the same dates a year before, or as many whole months (or days) just before. A comparison
 * that would start before the books' first day has nothing to read, so the choice is not offered. */
export function comparisonStart(
  kind: "previousPeriod" | "previousYear",
  range: DateRange,
): string | undefined {
  const from = parseDate(range.from);
  const to = parseDate(range.to);
  if (!from || !to) return undefined;
  if (kind === "previousYear")
    return format(
      from.year - 1,
      from.month,
      Math.min(from.day, daysInMonth(from.year - 1, from.month)),
    );
  if (from.day === 1 && to.day === daysInMonth(to.year, to.month)) {
    const months = to.year * 12 + to.month - (from.year * 12 + from.month) + 1;
    return monthStart(range.from, -months);
  }
  const start = dayNumber(from);
  return dateOfDay(start - (dayNumber(to) - start + 1));
}

/** Days since 1970-01-01 of a calendar date, in whole numbers (H. Hinnant's days_from_civil). */
function dayNumber(date: DateParts): number {
  const year = date.year - (date.month <= 2 ? 1 : 0);
  const era = Math.floor(year / 400);
  const yearOfEra = year - era * 400;
  const dayOfYear =
    Math.floor((153 * (date.month + (date.month > 2 ? -3 : 9)) + 2) / 5) + date.day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
}

/** The calendar date of a day number, the inverse of `dayNumber` (civil_from_days). */
function dateOfDay(day: number): string {
  const shifted = day + 719_468;
  const era = Math.floor(shifted / 146_097);
  const dayOfEra = shifted - era * 146_097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36_524) -
      Math.floor(dayOfEra / 146_096)) /
      365,
  );
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthIndex = Math.floor((5 * dayOfYear + 2) / 153);
  const dayOfMonth = dayOfYear - Math.floor((153 * monthIndex + 2) / 5) + 1;
  const month = monthIndex + (monthIndex < 10 ? 3 : -9);
  return format(yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, dayOfMonth);
}

/** The fiscal year containing a date, or undefined when no year of the calendar does. */
export function yearContaining(
  years: readonly FiscalYearSpan[],
  date: string,
): FiscalYearSpan | undefined {
  return years.find((span) => span.startsOn <= date && date <= span.endsOn);
}

/** The dates an older link's `period` stood for: "month:2026-03", "quarter:2025-Q2" (the second quarter
 * of the fiscal year that starts in 2025, whenever it starts) or "year:2025". A value this calendar does
 * not have is undefined. Links made before the dates were chosen with the kit's field still open. */
export function olderPeriod(
  period: string,
  years: readonly FiscalYearSpan[],
): DateRange | undefined {
  const [kind, value = ""] = period.split(":");
  if (kind === "year") {
    const span = years.find((year) => String(year.year) === value);
    return span && { from: span.startsOn, to: span.endsOn };
  }
  if (kind === "month") {
    const from = `${value}-01`;
    if (!/^\d{4}-\d{2}$/.test(value) || !isDate(from) || !yearContaining(years, from))
      return undefined;
    return { from, to: monthEnd(from, 0) };
  }
  if (kind === "quarter") {
    const match = /^(\d{4})-Q([1-4])$/.exec(value);
    const span = match && years.find((year) => String(year.year) === match[1]);
    if (!match || !span) return undefined;
    const from = monthStart(span.startsOn, (Number(match[2]) - 1) * 3);
    if (from > span.endsOn) return undefined;
    const to = monthEnd(from, 2);
    return { from, to: to > span.endsOn ? span.endsOn : to };
  }
  return undefined;
}

/** One calendar month a range touches, with the part of it the range covers. A month the range covers
 * whole has `partial` false; the first and last months of a range that starts or ends inside one are
 * partial, and their `from` and `to` are the range's own. */
export interface MonthWindow extends DateRange {
  /** "2026-03": the month, whole or part. */
  readonly month: string;
  readonly partial: boolean;
  /** True when the window ends on the month's last day: what a balance sheet column, which is a
   * single day, needs to know to call itself by the month. */
  readonly endsMonth: boolean;
}

/** The most months a by-month report reads. Each month is one read of the service, so the number is
 * held where a person asking for it can be told why it stopped. */
export const MAX_MONTH_COLUMNS = 24;

/** One fiscal quarter a range touches, clipped to the range. A quarter the range covers whole has
 * `partial` false; `endsQuarter` is true when `to` is the quarter's last day, so a balance sheet
 * column calls itself by the quarter rather than a mid-quarter date. */
export interface QuarterWindow extends DateRange {
  /** "2026-Q1": fiscal quarter identifier for keys and CSV headings. */
  readonly key: string;
  /** "Q1 2026": human column heading. */
  readonly label: string;
  readonly partial: boolean;
  readonly endsQuarter: boolean;
}

/** The most quarters a by-quarter report reads. */
export const MAX_QUARTER_COLUMNS = 16;

/** The calendar months a range touches, in order, each clipped to the range. A range that is not two
 * real dates in order has none. The months need not belong to one fiscal year: a column is a month. */
export function monthWindows(range: DateRange): MonthWindow[] {
  if (!isDate(range.from) || !isDate(range.to) || range.from > range.to) return [];
  const windows: MonthWindow[] = [];
  for (let offset = 0; ; offset++) {
    const first = monthStart(range.from, offset);
    if (first > range.to) break;
    const last = monthEnd(range.from, offset);
    const from = first < range.from ? range.from : first;
    const to = last > range.to ? range.to : last;
    windows.push({
      month: first.slice(0, 7),
      from,
      to,
      partial: from !== first || to !== last,
      endsMonth: to === last,
    });
    // A range cannot have more months than this, so a malformed call can never loop for long.
    if (offset > 12_000) break;
  }
  return windows;
}

/** The fiscal quarters a range touches, in order, clipped to the range. Follows the book's own
 * fiscal years when provided (so an October year has Q1 = Oct–Dec), and falls back to calendar
 * quarters when no fiscal years are given. */
export function quarterWindows(
  range: DateRange,
  years: readonly FiscalYearSpan[],
): QuarterWindow[] {
  if (!isDate(range.from) || !isDate(range.to) || range.from > range.to) return [];
  const startYear = (parseDate(range.from) as DateParts).year;
  const endYear = (parseDate(range.to) as DateParts).year;
  const spans: FiscalYearSpan[] =
    years.length > 0
      ? [...years].sort((a, b) => a.startsOn.localeCompare(b.startsOn))
      : Array.from({ length: Math.min(endYear - startYear + 1, 200) }, (_, index) => {
          const year = startYear + index;
          return { year, startsOn: `${pad(year, 4)}-01-01`, endsOn: `${pad(year, 4)}-12-31` };
        });
  const windows: QuarterWindow[] = [];
  for (const span of spans) {
    if (span.endsOn < range.from) continue;
    if (span.startsOn > range.to) break;
    for (let q = 1; q <= 4; q++) {
      const first = monthStart(span.startsOn, (q - 1) * 3);
      if (first > span.endsOn || first > range.to) break;
      const rawLast = monthEnd(first, 2);
      const last = rawLast > span.endsOn ? span.endsOn : rawLast;
      if (last < range.from) continue;
      const from = first < range.from ? range.from : first;
      const to = last > range.to ? range.to : last;
      if (from > to) continue;
      windows.push({
        key: `${span.year}-Q${q}`,
        label: `Q${q} ${span.year}`,
        from,
        to,
        partial: from !== first || to !== last,
        endsQuarter: to === last,
      });
    }
  }
  return windows;
}

/** One date, in the product's one date format: "Jun 30, 2026". */
export function describeDate(date: string): string {
  return formatDate(date);
}

/** A range of dates, the same way: "Mar 1 to Mar 31, 2026". */
export function describeRange(range: DateRange): string {
  return formatDateRange(range.from, range.to);
}
