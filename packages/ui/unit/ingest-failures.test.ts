import { describe, expect, test } from "bun:test";
import {
  failureGroups,
  failureSummary,
  type InboxFailure,
  postRefusal,
} from "../src/ingest/failures";
import { plainCause, plainProblem, problemWords } from "../src/problem-words";

const times = (count: number, failure: Omit<InboxFailure, "itemId">, from = 0): InboxFailure[] =>
  Array.from({ length: count }, (_, index) => ({ itemId: `it_${from + index}`, ...failure }));

describe("why transactions could not be done, said by reason", () => {
  test("a closed month is named from the rows, never by the period's id", () => {
    const failures = times(2, {
      code: "posting_rejected",
      message: "The ledger refused this entry: Fiscal period period-2026-03 is closed",
    });
    const groups = failureGroups(failures, () => ({ date: "2026-03-03" }));
    expect(groups.map((group) => group.text)).toEqual([
      "2 are dated in March 2026, which is closed. Reopen March or change their dates.",
    ]);
    expect(JSON.stringify(groups)).not.toContain("period-2026-03");
  });

  test("the month comes from the service's text when the page did not hold the row", () => {
    const [group] = failureGroups(
      times(1, {
        code: "fiscal_period_admission",
        message: "March is closed. Reopen it before posting an entry dated Mar 3, 2026.",
      }),
    );
    expect(group?.text).toBe(
      "1 is dated in March 2026, which is closed. Reopen March or change its date.",
    );
  });

  test("several closed months are listed, and an unknown month is said plainly", () => {
    const failures = [
      ...times(1, { code: "fiscal_period_admission", message: "February is closed." }),
      ...times(2, { code: "fiscal_period_admission", message: "March is closed." }, 1),
    ];
    const dates = new Map([
      ["it_0", "2026-02-10"],
      ["it_1", "2026-03-03"],
      ["it_2", "2026-03-04"],
    ]);
    expect(failureGroups(failures, (id) => ({ date: dates.get(id) }))[0]?.text).toBe(
      "3 are dated in February and March 2026, which are closed. Reopen them or change their dates.",
    );
    expect(failureGroups(times(2, { code: "fiscal_period_admission", message: "" }))[0]?.text).toBe(
      "2 are dated in a month that is closed. Reopen the month or change their dates.",
    );
  });

  test("a date past the last year the books can hold names the date once", () => {
    const [group] = failureGroups(
      times(2, {
        code: "calendar_not_configured",
        message:
          "2101-02-03 is past the last fiscal year Rastrata supports. The book's fiscal calendar covers 2026-01-01 to 2100-12-31.",
      }),
    );
    expect(group?.text).toBe(
      "2 are dated Feb 3, 2101, past the last day your books can hold. Check the date.",
    );
  });

  test("currencies and accounts that are not in the books yet", () => {
    const failures = [
      ...times(14, {
        code: "foreign_currency",
        message:
          "This line is in EUR and the book is in USD. Rastrata does not convert currencies. Exclude it, or book it by hand.",
      }),
      ...times(
        9,
        {
          code: "source_unmapped",
          message: "Choose which chart account this source belongs to first.",
        },
        14,
      ),
    ];
    const summary = failureSummary(failures);
    expect(summary.lines).toEqual([
      "14 are in euros. Rastrata does not convert currencies, so book them by hand or exclude them.",
      "9 come from an account that is not in your books yet. Choose where it goes first.",
    ]);
    expect(summary.ids).toHaveLength(23);
    expect(summary.raw).toEqual([]);
  });

  test("the largest reasons come first, the rest are counted, and nothing shows a bare code", () => {
    const failures = [
      ...times(5, { code: "zero_amount", message: "A line of 0.00 cannot be posted. Exclude it." }),
      ...times(4, { code: "match_exists", message: "…" }, 5),
      ...times(3, { code: "proposal_stale", message: "…" }, 9),
      ...times(2, { code: "same_account", message: "…" }, 12),
      ...times(1, { code: "split_mismatch", message: "…" }, 14),
      ...times(1, { code: "something_new" }, 15),
    ];
    const summary = failureSummary(failures);
    expect(summary.lines).toHaveLength(5);
    expect(summary.lines[0]).toBe("5 are for 0.00. Exclude them.");
    expect(summary.lines.at(-1)).toBe("And 2 more reasons.");
    expect(summary.lines.join(" ")).not.toContain("something_new");
    expect(summary.ids).toHaveLength(16);
  });

  test("a reason the app has no words for is said plainly, its text kept for Details", () => {
    const summary = failureSummary(
      times(2, { code: "posting_invalid", message: "Journal has a line without an amount." }),
    );
    expect(summary.lines).toEqual(["2 could not be done for another reason."]);
    expect(summary.raw).toEqual(["Journal has a line without an amount."]);
  });
});

describe("a transaction's own refusal", () => {
  test("a closed month is named from its date", () => {
    expect(
      postRefusal(
        "The ledger refused this entry: Fiscal period period-2026-03 is closed",
        "2026-03-03",
      ),
    ).toEqual({ text: "March is closed. Reopen it or change the date." });
  });
  test("an account closed on a day is not a closed month", () => {
    expect(
      postRefusal("Account 5900 Old equipment was closed on 2025-12-31, before this line.").text,
    ).toBe("Its account cannot take it on this date. Choose another category.");
  });
  test("what it cannot read keeps the service's text for Details", () => {
    expect(postRefusal("Something new.")).toEqual({
      text: "It could not be posted. Try again.",
      raw: "Something new.",
    });
  });
});

describe("a service failure in the app's words", () => {
  test("known codes get the shared words, an area's words win", () => {
    expect(plainProblem({ code: "service_unavailable", message: "x" })).toEqual({
      text: problemWords.unreachable,
    });
    expect(
      plainProblem(
        { code: "fiscal_period_admission", message: "Fiscal period period-2027-06 is closed" },
        { words: { fiscal_period_admission: "June 2027 is already closed." } },
      ),
    ).toEqual({ text: "June 2027 is already closed." });
  });
  test("an unknown code falls back to one sentence and keeps the text for support", () => {
    expect(
      plainProblem({ code: "new_thing", message: "Engine words." }, { fallback: "Not saved." }),
    ).toEqual({
      text: "Not saved.",
      raw: "Engine words.",
    });
  });
  test("a program's own error is said with the fallback alone", () => {
    expect(plainCause(new TypeError("x is undefined"), "Not saved.")).toEqual({
      text: "Not saved.",
    });
  });
});
