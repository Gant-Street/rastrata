import { describe, expect, test } from "bun:test";
import {
  normalizePolicyLines,
  policiesFromText,
  policiesProblem,
  samePolicies,
} from "../src/entries/policies";

describe("business policies helpers", () => {
  test("normalizes, deduplicates, compares and validates standing accounting policies", () => {
    expect(samePolicies(undefined, [])).toBe(true);
    expect(samePolicies([], ["   "])).toBe(true);
    expect(
      normalizePolicyLines([
        "  Expense equipment under $2,500  ",
        "",
        "Home office internet is 50% business",
        "Expense equipment under $2,500",
      ]),
    ).toEqual(["Expense equipment under $2,500", "Home office internet is 50% business"]);

    expect(
      policiesFromText("Expense equipment under $2,500\r\n\r\nHome office internet is 50%\n"),
    ).toEqual(["Expense equipment under $2,500", "Home office internet is 50%"]);

    expect(policiesProblem("Rule 1\nRule 2")).toBeUndefined();
    expect(policiesProblem(Array.from({ length: 26 }, (_, i) => `Rule ${i + 1}`).join("\n"))).toBe(
      "Use at most 25 policies.",
    );
    expect(policiesProblem("a".repeat(401))).toBe("Keep each policy under 400 characters.");
    expect(
      policiesProblem(Array.from({ length: 11 }, (_, i) => `${i}: ${"x".repeat(380)}`).join("\n")),
    ).toBe("Keep policies under 4,000 characters total.");
  });
});
