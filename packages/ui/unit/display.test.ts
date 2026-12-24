import { afterEach, expect, test } from "bun:test";
import {
  formatTransactionDescription,
  listAccountLabel,
  setShowsAccountNumbers,
  showsAccountNumbers,
  transactionName,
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
  expect(formatTransactionDescription("Stripe payout po_1PlM9oKn8IjB7uHv6YgC5tFx deposited")).toBe(
    "Stripe payout deposited",
  );
  expect(
    formatTransactionDescription("Stripe payout po_1PlM9oKn8IjB7uHv6YgC5tFx (1 transaction)"),
  ).toBe("Stripe payout (1 transaction)");
  expect(formatTransactionDescription("Stripe payout po_1Nxyz to Business checking")).toBe(
    "Stripe payout to Business checking",
  );
  expect(formatTransactionDescription("Stripe payout po_1Nxyz")).toBe("Stripe payout");
  expect(formatTransactionDescription("LINEAR ORBIT")).toBe("LINEAR ORBIT");
});

test("a Stripe line reads as what it is, without Stripe's identifiers or the plugin's own notes", () => {
  expect(formatTransactionDescription("Stripe charge txn_3Q0A1b2c")).toBe("Stripe charge");
  expect(formatTransactionDescription("Stripe refund ch_3Q0A")).toBe("Stripe refund");
  expect(
    formatTransactionDescription("Stripe payout po_1QZ9 held for review: no itemised legs"),
  ).toBe("Stripe payout");
  expect(formatTransactionDescription("Manual Stripe payout po_1QZ9: held for review")).toBe(
    "Manual Stripe payout",
  );
  expect(
    formatTransactionDescription("Stripe payout po_1QZ9 in EUR (book is USD): held for review"),
  ).toBe("Stripe payout in EUR (book is USD)");
  // Text that is not Stripe's keeps words that only look like an identifier.
  expect(formatTransactionDescription("ACME in_store PURCHASE")).toBe("ACME in_store PURCHASE");
});

test("a transaction reads as the name the books give it, and as its own text when they give none", () => {
  expect(
    transactionName(
      "Stripe payout po_1QZ9ExampleAbCdEf (4 transactions)",
      "Stripe payout, 4 sales",
    ),
  ).toBe("Stripe payout, 4 sales");
  expect(transactionName("Stripe payout po_1QZ9ExampleAbCdEf (4 transactions)")).toBe(
    "Stripe payout (4 transactions)",
  );
  expect(transactionName("Stripe payout, 4 sales", undefined)).toBe("Stripe payout, 4 sales");
  expect(transactionName("LINEAR ORBIT", "  ")).toBe("LINEAR ORBIT");
});
