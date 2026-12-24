import { describe, expect, test } from "bun:test";
import { plainProblem } from "../src/problem-words";
import { calendarProblem, taxProblemWords } from "../src/tax/problems";

/** The service's refusal for a year the book's calendar does not cover, as the client hands it on (its
 * dates written for a person, its note left as the service wrote it). */
const outside = (asked: string, first: string, last: string, noted?: string) => ({
  code: "calendar_not_configured",
  message: `${asked} is outside the book's fiscal calendar. The book's calendar covers ${first} to ${last}. Extend the calendar to report on that date.`,
  details: noted
    ? [{ path: "input.taxYear", message: `${noted} is not covered by a fiscal period` }]
    : [],
});

describe("a year the books do not cover is said in one sentence, with the year they do", () => {
  test("a year before the books start names the first year, and offers it", () => {
    expect(
      calendarProblem(outside("Jan 1, 2025", "Jan 1, 2026", "Dec 31, 2026", "2025-01-01")),
    ).toEqual({ text: "Your books start in 2026.", show: 2026 });
  });

  test("a year after the last entry says nothing is recorded in it yet, and offers the last year", () => {
    expect(calendarProblem(outside("Jan 1, 2027", "Jan 1, 2025", "Dec 31, 2026"), 2027)).toEqual({
      text: "Nothing is recorded in 2027 yet.",
      show: 2026,
    });
  });

  test("books that start part way through the year name the day, and offer no year they do not cover whole", () => {
    expect(calendarProblem(outside("2026-01-01", "2026-07-01", "2027-06-30"), 2026)).toEqual({
      text: "Your books start on Jul 1, 2026.",
    });
  });

  test("words that cannot be read say only what is known, and name no service text", () => {
    expect(calendarProblem({ code: "calendar_not_configured", message: "?" }, 2025)).toEqual({
      text: "Your books do not cover 2025.",
    });
    expect(calendarProblem({ code: "calendar_not_configured", message: "?" })).toEqual({
      text: "Your books do not cover this year.",
    });
  });

  test("an export refused for its year names the year, and keeps no service text", () => {
    expect(
      plainProblem(outside("Jan 1, 2025", "Jan 1, 2026", "Dec 31, 2026", "2025-01-01"), {
        words: taxProblemWords,
        fallback: "The CPA packet could not be built.",
      }),
    ).toEqual({ text: "Your books do not cover 2025." });
  });
});
