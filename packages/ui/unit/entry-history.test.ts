import { describe, expect, test } from "bun:test";
import type { EntryHistoryEventView } from "../src/accounting/entry-history-logic";
import { historySaysMore, madeByKnown } from "../src/accounting/entry-history-logic";
import type { MakerView } from "../src/changes/types";

const OWNER: MakerView = { kind: "owner", label: "owner" };
const AGENT: MakerView = { kind: "agent", label: "Agent on MacBook-Pro", id: "tok_1" };
const ACCOUNTANT: MakerView = { kind: "person", label: "accountant", id: "user_3" };
const UNKNOWN: MakerView = { kind: "unknown", label: "not recorded" };
const at = "2026-12-09T15:15:00.000Z";
const event = (kind: EntryHistoryEventView["kind"], by: MakerView): EntryHistoryEventView => ({
  kind,
  at,
  by,
});

describe("the line under an entry's date", () => {
  test("is said only when the books recorded who posted it, and when", () => {
    expect(madeByKnown({ postedBy: OWNER, postedAt: at })).toBe(true);
    expect(madeByKnown({ postedBy: OWNER })).toBe(false);
    expect(madeByKnown({ postedBy: UNKNOWN, postedAt: at })).toBe(false);
    expect(madeByKnown({})).toBe(false);
  });
});

describe("an entry's history", () => {
  test("is left out when it would only repeat the line: decided and posted by the people the line names", () => {
    expect(historySaysMore([event("posted", OWNER)], { postedBy: OWNER })).toBe(false);
    expect(
      historySaysMore([event("created", OWNER), event("posted", OWNER)], { postedBy: OWNER }),
    ).toBe(false);
    expect(
      historySaysMore([event("created", OWNER), event("posted", AGENT)], {
        postedBy: AGENT,
        approvedBy: OWNER,
      }),
    ).toBe(false);
    expect(historySaysMore([], { postedBy: OWNER })).toBe(false);
    expect(historySaysMore(undefined)).toBe(false);
  });

  test("is shown when it says what the line does not", () => {
    // An agent drafted it and the owner posted it.
    expect(
      historySaysMore([event("created", AGENT), event("posted", OWNER)], { postedBy: OWNER }),
    ).toBe(true);
    // Notes, files and a reversal are never in the line.
    expect(
      historySaysMore([event("posted", OWNER), event("noted", ACCOUNTANT)], { postedBy: OWNER }),
    ).toBe(true);
    expect(historySaysMore([event("attached", OWNER)], {})).toBe(true);
    expect(
      historySaysMore([event("posted", OWNER), event("reversed", OWNER)], { postedBy: OWNER }),
    ).toBe(true);
    // With no line (the poster was not recorded), a step the books did record is news.
    expect(historySaysMore([event("created", OWNER)], {})).toBe(true);
  });

  test("never counts a step whose maker was not recorded", () => {
    expect(historySaysMore([event("noted", UNKNOWN)], { postedBy: OWNER })).toBe(false);
  });
});
