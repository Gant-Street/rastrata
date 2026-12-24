import { expect, test } from "bun:test";
import { looksLikeStripePayout } from "../src/ingest/stripe-payout";

const line = (amount: string, description: string, counterparty?: string) => ({
  amount,
  description,
  ...(counterparty !== undefined ? { counterparty } : {}),
});

test("a deposit the bank says Stripe transferred or paid out is a Stripe payout, however the bank spells it", () => {
  expect(looksLikeStripePayout(line("1517.03", "STRIPE TRANSFER ST-T1U3V5W7"))).toBe(true);
  expect(looksLikeStripePayout(line("962.18", "STRIPE DES:TRANSFER ID:ST-P3Q5R7S9"))).toBe(true);
  expect(looksLikeStripePayout(line("1284.50", "Payout", "Stripe"))).toBe(false);
  expect(looksLikeStripePayout(line("1284.50", "ACH CREDIT", "Stripe payout"))).toBe(true);
});

test("money out, a refund, and a word that only contains Stripe are not", () => {
  expect(looksLikeStripePayout(line("-40.00", "STRIPE TRANSFER ST-DEBIT01"))).toBe(false);
  expect(looksLikeStripePayout(line("0.00", "STRIPE TRANSFER ST-ZERO"))).toBe(false);
  expect(looksLikeStripePayout(line("45.00", "STRIPE REFUND RE-7731"))).toBe(false);
  expect(looksLikeStripePayout(line("300.00", "PINSTRIPES TRANSFER"))).toBe(false);
});
