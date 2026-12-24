import { expect, test } from "bun:test";
import { exclusionSaid } from "../src/ingest/category";
import { partFault, splitSaid } from "../src/ingest/split-check";

// What the review screen says in its own words: why a transaction was set aside, what is wrong with a
// split, and what an entry already in the books is called.

const at = "2026-10-03T19:02:11.000Z";

test("a transaction set aside before the books start says so with the date written out, never the service's sentence", () => {
  const said = exclusionSaid({
    code: "before_cutover",
    reason:
      "Before the cutover date (2026-01-01): kept for the record and not queued. Restore it if it belongs in the books.",
    at,
  });
  expect(said.row).toBe("Before your start date (Jan 1, 2026)");
  expect(said.note).toBe(
    "This is from before Jan 1, 2026, the day your books start. It is kept, not booked. Return it if it belongs in your books.",
  );
  for (const text of [said.row, said.note ?? ""]) {
    expect(text).not.toMatch(/cutover|queued|Restore|2026-01-01/);
  }
});

test("one already in the imported history says through when", () => {
  const said = exclusionSaid({
    code: "before_cutover",
    reason:
      "Already covered by imported history (through 2025-12-31): kept for the record and not queued. Restore it if it was missing from your old books.",
    at,
  });
  expect(said.row).toBe("In your imported history (through Dec 31, 2025)");
  expect(said.note).toBe(
    "Your imported history already covers this (through Dec 31, 2025). Return it if your old books missed it.",
  );
});

test("one a person set aside keeps the reason they gave, and one with no exclusion says only that", () => {
  expect(exclusionSaid({ code: "manual", reason: "Personal expense", at })).toEqual({
    row: "Personal expense",
  });
  expect(exclusionSaid(undefined)).toEqual({ row: "Excluded" });
  expect(
    exclusionSaid({ code: "catch_up", reason: "Caught up: adopted as history.", at }).row,
  ).toBe("Kept as history");
});

test("a split says nothing before anything is typed, and marks only the amount that cannot be read", () => {
  const empty = [
    { accountId: "", amount: "" },
    { accountId: "", amount: "" },
  ];
  expect(splitSaid("100.00", empty)).toBeUndefined();
  expect(partFault("")).toBeUndefined();
  expect(partFault("60.005")).toBe("Use two decimals, like 60.01.");
  expect(partFault("0")).toBe("Use two decimals, like 60.01.");
  expect(partFault("60.01")).toBeUndefined();
  // The wrong amount is marked on its field, so the sentence under the parts waits for it.
  expect(
    splitSaid("100.00", [
      { accountId: "5400", amount: "60.005" },
      { accountId: "5100", amount: "39.99" },
    ]),
  ).toBeUndefined();
  expect(
    splitSaid("100.00", [
      { accountId: "5400", amount: "60.01" },
      { accountId: "5100", amount: "39.98" },
    ]),
  ).toBe("0.01 is not assigned yet.");
  expect(
    splitSaid("100.00", [
      { accountId: "5400", amount: "60.01" },
      { accountId: "5100", amount: "39.99" },
    ]),
  ).toBeUndefined();
});
