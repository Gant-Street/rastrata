import { afterEach, expect, test } from "bun:test";
import {
  formatTransactionDescription,
  listAccountLabel,
  setShowsAccountNumbers,
  showsAccountNumbers,
} from "../src/entries/display";

afterEach(() => setShowsAccountNumbers(false));

test("a list shows the name alone until the owner asks for numbers, and then the number first", () => {
  expect(showsAccountNumbers()).toBe(false);
  expect(listAccountLabel("Business checking", "1000")).toBe("Business checking");
  setShowsAccountNumbers(true);
  expect(showsAccountNumbers()).toBe(true);
  expect(listAccountLabel("Business checking", "1000")).toBe("1000 Business checking");
});

test("an account without a number is just its name, whatever was asked", () => {
  setShowsAccountNumbers(true);
  expect(listAccountLabel("Business checking")).toBe("Business checking");
  expect(listAccountLabel("Business checking", "")).toBe("Business checking");
});

test("Stripe payout IDs are stripped from displayed transaction descriptions", () => {
  expect(formatTransactionDescription("Stripe payout po_1UfTiE2M2jcbH2QTwTrsKHIL deposited")).toBe(
    "Stripe payout deposited",
  );
  expect(
    formatTransactionDescription("Stripe payout po_1UfTiE2M2jcbH2QTwTrsKHIL (1 transaction)"),
  ).toBe("Stripe payout (1 transaction)");
  expect(formatTransactionDescription("Stripe payout po_1Nxyz to Business checking")).toBe(
    "Stripe payout to Business checking",
  );
  expect(formatTransactionDescription("Stripe payout po_1Nxyz")).toBe("Stripe payout");
  expect(formatTransactionDescription("LINEAR ORBIT")).toBe("LINEAR ORBIT");
});
