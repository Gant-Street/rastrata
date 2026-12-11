import { describe, expect, test } from "bun:test";
import { ruleNote, ruleNotes } from "../src/rules/words";

// The service's notes, word for word as packages/application writes them (rules/testing.ts,
// slices/rules/handlers.ts, rules/suggest.ts and slices/rules/classifier-ops.ts).

describe("the service's notes are said in the app's words", () => {
  test("a rule check says what is counted, with no screen named and no API word", () => {
    expect(
      ruleNote("Nothing is waiting in the Inbox, so the counts below are posted history only."),
    ).toBe("Nothing is waiting for review, so this counts posted transactions only.");
    expect(
      ruleNote(
        "The rule's action is not finished (see the problems above), so the counts show what its conditions match.",
      ),
    ).toBe("Choose an account to see the full result.");
    expect(ruleNote("Fix the problems above to see what the rule matches.")).toBe(
      "Finish the rule to see what it matches.",
    );
    expect(ruleNote("1200 lines have an unreadable date or amount and were skipped.")).toBe(
      "1,200 transactions have a date or amount that cannot be read, so they were left out.",
    );
    expect(
      ruleNote(
        "No posted history falls in this window, so there is nothing to compare the rule with.",
        { days: 90 },
      ),
    ).toBe("Nothing was posted in the last 90 days, so there is nothing to compare the rule with.");
  });

  test("what the screen already says from the response's fields is not said twice", () => {
    expect(
      ruleNote("The Inbox has more lines than one test reads; the counts cover the first ones."),
    ).toBeNull();
    expect(ruleNote("The classifier is switched off, so it proposes nothing.")).toBeNull();
    expect(
      ruleNote(
        "It has 12400 transactions to learn from, more than it learns from on its own at once. Train it to learn from all of them.",
      ),
    ).toBeNull();
  });

  test("a suggested rule says what the books did before, with counts grouped", () => {
    expect(
      ruleNote(
        "1200 of the 1400 earlier lines like this were booked to 6100 Software, so the rule books to it. Check that it is right.",
      ),
    ).toBe(
      "1,200 of 1,400 similar transactions were booked to 6100 Software, so the rule suggests it. Check that it is right.",
    );
    expect(
      ruleNote(
        "3 of the 5 earlier lines like this were booked to 6100 Software; the others went elsewhere, most often to 6200 Hosting.",
      ),
    ).toBe(
      "3 of 5 similar transactions were booked to 6100 Software. Most of the others went to 6200 Hosting.",
    );
    expect(
      ruleNote("No earlier line looks like this one, so choose the account to book it to."),
    ).toBe("No earlier transaction looks like this one, so choose the account.");
  });

  test("a note not known is shown as written, unless it speaks the API's words", () => {
    expect(ruleNote("Applies to every account.")).toBe("Applies to every account.");
    expect(ruleNote("Only the newest 500 posted lines are read.")).toBeNull();
    expect(ruleNotes(["Applies to every account.", "Applies to every account."])).toEqual([
      "Applies to every account.",
    ]);
  });
});
