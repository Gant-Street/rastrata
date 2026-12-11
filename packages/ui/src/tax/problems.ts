import { formatDate } from "../format";
import type { ProblemWording, ServiceProblem } from "../problem-words";
import { words } from "./words";

/** The years and days the service names when a date is outside the book's calendar. The service says it
 * for programs ("2025-01-01 is outside the book's fiscal calendar. The book's calendar covers 2026-01-01 to
 * 2026-12-31."), and the client writes its dates as a person reads them ("Jan 1, 2026"), so either form is
 * read. Nothing is guessed: a part that cannot be read is left out. */
export interface CalendarFacts {
  /** The year that was asked for and is not covered. */
  readonly asked?: number;
  /** The first and last day the calendar covers, as the service wrote them. */
  readonly first?: string;
  readonly last?: string;
  /** The first and last whole calendar years the calendar covers. */
  readonly firstYear?: number;
  readonly lastYear?: number;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const yearIn = (text: string): number | undefined => {
  const found = /\b(\d{4})\b/.exec(text);
  return found ? Number(found[1]) : undefined;
};
const isFirstDay = (text: string) => /^\d{4}-01-01$/.test(text) || /^Jan 1, \d{4}$/.test(text);
const isLastDay = (text: string) => /^\d{4}-12-31$/.test(text) || /^Dec 31, \d{4}$/.test(text);

export function calendarFacts(problem: ServiceProblem): CalendarFacts {
  // The service's note names the uncovered date exactly ("2025-01-01 is not covered by a fiscal period").
  const noted = (problem.details ?? [])
    .map((detail) => /^(\d{4})-\d{2}-\d{2}\b/.exec(detail.message)?.[1])
    .find((year) => year !== undefined);
  const asked =
    noted !== undefined ? Number(noted) : yearIn(problem.message.split(" is ")[0] ?? "");
  const range = /covers (.+?) to (.+?)\.(?:\s|$)/.exec(problem.message);
  const first = range?.[1]?.trim();
  const last = range?.[2]?.trim();
  const startYear = first !== undefined ? yearIn(first) : undefined;
  const endYear = last !== undefined ? yearIn(last) : undefined;
  const firstYear =
    first !== undefined && startYear !== undefined
      ? isFirstDay(first)
        ? startYear
        : startYear + 1
      : undefined;
  const lastYear =
    last !== undefined && endYear !== undefined
      ? isLastDay(last)
        ? endYear
        : endYear - 1
      : undefined;
  return {
    ...(asked !== undefined ? { asked } : {}),
    ...(first !== undefined ? { first } : {}),
    ...(last !== undefined ? { last } : {}),
    ...(firstYear !== undefined && lastYear !== undefined && firstYear <= lastYear
      ? { firstYear, lastYear }
      : {}),
  };
}

/** What the Tax screen says when the books do not cover a year, and the year it offers instead (when it
 * can name one). `asked` is the year the screen asked for, when it knows it better than the service's
 * words do. */
export function calendarProblem(
  problem: ServiceProblem,
  asked?: number,
): { readonly text: string; readonly show?: number } {
  const facts = calendarFacts(problem);
  const year = asked ?? facts.asked;
  const start = facts.first !== undefined ? yearIn(facts.first) : undefined;
  const end = facts.last !== undefined ? yearIn(facts.last) : undefined;
  if (year === undefined || start === undefined || end === undefined)
    return { text: words.calendarOutside(year) };
  const show =
    facts.firstYear !== undefined && facts.lastYear !== undefined
      ? year < facts.firstYear
        ? facts.firstYear
        : year > facts.lastYear
          ? facts.lastYear
          : undefined
      : undefined;
  const offer = show !== undefined ? { show } : {};
  if (year < start) return { text: words.calendarStarts(start), ...offer };
  if (year === start && facts.first !== undefined)
    return {
      text: words.calendarStartsOn(ISO.test(facts.first) ? formatDate(facts.first) : facts.first),
      ...offer,
    };
  if (year > end) return { text: words.calendarNothingYet(year), ...offer };
  return { text: words.calendarOutside(year), ...offer };
}

/** The Tax screen's words for the service's codes, for `plainProblem`. */
export const taxProblemWords: Readonly<Record<string, ProblemWording>> = {
  calendar_not_configured: (problem) => words.calendarOutside(calendarFacts(problem).asked),
  tax_year_unsupported: words.yearUnsupported,
  book_not_configured: words.noBook,
};
