import type { ApplicationInputs, ApplicationOutputs } from "@rastrata/application/client-contracts";
import {
  type FiscalYearSpan,
  MAX_MONTH_COLUMNS,
  MAX_QUARTER_COLUMNS,
  monthWindows,
  quarterWindows,
} from "@rastrata/ui/reports/period";
import type { MonthColumn, MonthlyReports } from "@rastrata/ui/reports/data";

type Core = ApplicationOutputs["reports.get"];
type CoreInput = ApplicationInputs["reports.get"];

/** The dates a by-month or by-quarter report covers, and the book revision a link asked for, if one did. */
export interface MonthlyInput {
  readonly from: string;
  readonly asOf: string;
  readonly revision?: string | undefined;
  readonly granularity?: "month" | "quarter" | undefined;
  readonly years?: readonly FiscalYearSpan[] | undefined;
}

/** One read of the service's `reports.get`. The screen passes the browser client's; a test passes a
 * stand-in. */
export type ReadCore = (input: CoreInput) => Promise<Core>;

/** How many periods are asked for at once. The service answers one read at a time against one view of
 * the book, so more at once would only queue; a few at once keeps the first columns coming. */
const AT_ONCE = 4;

interface PeriodSlot {
  readonly month: string;
  readonly label?: string | undefined;
  readonly from: string;
  readonly to: string;
  readonly partial: boolean;
  readonly endsMonth: boolean;
}

function periodSlots(input: MonthlyInput): {
  granularity: "month" | "quarter";
  limit: number;
  slots: PeriodSlot[];
} {
  const granularity = input.granularity ?? "month";
  if (granularity === "quarter") {
    const windows = quarterWindows({ from: input.from, to: input.asOf }, input.years ?? []);
    return {
      granularity,
      limit: MAX_QUARTER_COLUMNS,
      slots: windows.map((window) => ({
        month: window.key,
        label: window.label,
        from: window.from,
        to: window.to,
        partial: window.partial,
        endsMonth: window.endsQuarter,
      })),
    };
  }
  const windows = monthWindows({ from: input.from, to: input.asOf });
  return {
    granularity,
    limit: MAX_MONTH_COLUMNS,
    slots: windows.map((window) => ({
      month: window.month,
      from: window.from,
      to: window.to,
      partial: window.partial,
      endsMonth: window.endsMonth,
    })),
  };
}

/** A report by month or by quarter: the whole range once, then each period of it, every read at the
 * book revision the whole range was read at. That is the point of reading the total first. Periods
 * are separate reads that could otherwise straddle a posting made in another window, and then a
 * column would be of a different book from the next. Pinned to one revision they cannot be, and the
 * screen still checks that the columns add up to the total instead of assuming it. */
export async function readMonthly(
  read: ReadCore,
  input: MonthlyInput,
): Promise<MonthlyReports<Core>> {
  const { granularity, limit, slots } = periodSlots(input);
  if (slots.length === 0 || slots.length > limit) {
    const noun = granularity === "quarter" ? "quarters" : "months";
    throw new RangeError(`A report by ${granularity} covers 1 to ${limit} ${noun}.`);
  }
  const total = await read({
    asOf: input.asOf,
    from: input.from,
    ...(input.revision !== undefined ? { revision: input.revision } : {}),
  });
  const revision = total.bookRevision;
  const months: MonthColumn<Core>[] = [];
  for (let start = 0; start < slots.length; start += AT_ONCE) {
    const batch = slots.slice(start, start + AT_ONCE);
    const reads = await Promise.all(
      batch.map((slot) => read({ asOf: slot.to, from: slot.from, revision })),
    );
    for (const [index, slot] of batch.entries())
      months.push({
        month: slot.month,
        ...(slot.label !== undefined ? { label: slot.label } : {}),
        from: slot.from,
        to: slot.to,
        partial: slot.partial,
        endsMonth: slot.endsMonth,
        data: reads[index] as Core,
      });
  }
  return { total, months, granularity };
}

/** Synchronously assembles a by-month or by-quarter report from `reports.get` answers already held in
 * memory (pinned to the total's `bookRevision`), so switching back paints on Frame 0. */
export function peekMonthly(
  peek: (input: CoreInput) => Core | undefined,
  input: MonthlyInput,
): MonthlyReports<Core> | undefined {
  const { granularity, limit, slots } = periodSlots(input);
  if (slots.length === 0 || slots.length > limit) return undefined;
  const total = peek({
    asOf: input.asOf,
    from: input.from,
    ...(input.revision !== undefined ? { revision: input.revision } : {}),
  });
  if (!total) return undefined;
  const revision = total.bookRevision;
  const months: MonthColumn<Core>[] = [];
  for (const slot of slots) {
    const data = peek({ asOf: slot.to, from: slot.from, revision });
    if (!data) return undefined;
    months.push({
      month: slot.month,
      ...(slot.label !== undefined ? { label: slot.label } : {}),
      from: slot.from,
      to: slot.to,
      partial: slot.partial,
      endsMonth: slot.endsMonth,
      data,
    });
  }
  return { total, months, granularity };
}
