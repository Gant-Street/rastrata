import { expect, test } from "bun:test";
import { lineMatches, lineName } from "../src/reconcile/format";

const payout = {
  description: "Stripe payout po_1QZ9ExampleAbCdEf deposited",
  name: "Stripe payout to Checking",
  amount: "227.22",
};

test("a line reads as the name the books give its entry, and as its description without Stripe's ids otherwise", () => {
  expect(lineName(payout)).toBe("Stripe payout to Checking");
  expect(lineName({ description: payout.description })).toBe("Stripe payout deposited");
  expect(lineName({ description: "Office rent, Juniper Lofts" })).toBe(
    "Office rent, Juniper Lofts",
  );
});

test("finding a line matches what it reads as, its stored words, or the start of its amount", () => {
  expect(lineMatches(payout, "to checking")).toBe(true);
  expect(lineMatches(payout, "po_1QZ9")).toBe(true);
  expect(lineMatches(payout, "227.2")).toBe(true);
  expect(lineMatches(payout, "rent")).toBe(false);
});
