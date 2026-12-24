import { expect, test } from "bun:test";
import { rampMoney } from "../src/agent/ramp-sender.ts";

/** What a Ramp transaction settled for. Ramp says it in `entity_amount`, in the currency's smallest unit; `amount` and
 * `currency_code` are the deprecated way, in decimal, and are read only when the new one is empty. */

const id = "tx_1";

test("the settled amount is read in the smallest unit, and money spent leaves the account", () => {
  expect(rampMoney({ id, entity_amount: { value: 7950, currency: "USD" } }, "USD")).toEqual({
    amount: "-79.50",
    currency: "USD",
  });
  expect(rampMoney({ id, entity_amount: { value: -2505, currency: "USD" } }, "USD").amount).toBe(
    "25.05",
  );
  expect(rampMoney({ id, entity_amount: { value: 0, currency: "USD" } }, "USD").amount).toBe(
    "0.00",
  );
});

test("both ways of saying it give the same line, so a charge already in the books is not changed", () => {
  for (const [amount, value] of [
    [79.5, 7950],
    [1849.37, 184937],
    [-25, -2500],
    ["0.07", 7],
  ] as const)
    expect(rampMoney({ id, entity_amount: { value, currency: "USD" } }, "USD")).toEqual(
      rampMoney({ id, amount, currency_code: "USD" }, "USD"),
    );
});

test("what it settled for wins over the older field, and its currency goes with it", () => {
  expect(
    rampMoney(
      { id, entity_amount: { value: 1082, currency: "usd" }, amount: 10, currency_code: "EUR" },
      "USD",
    ),
  ).toEqual({ amount: "-10.82", currency: "USD" });
});

test("a currency without cents, or with three decimals, keeps its value", () => {
  expect(rampMoney({ id, entity_amount: { value: 5000, currency: "JPY" } }, "USD")).toEqual({
    amount: "-5000.00",
    currency: "JPY",
  });
  expect(rampMoney({ id, entity_amount: { value: 12_340, currency: "KWD" } }, "USD").amount).toBe(
    "-12.34",
  );
});

test("with no settled amount, or one that cannot be read exactly, the older field is used, and with neither it is refused", () => {
  const older = { id, amount: 12.34, currency_code: "USD" };
  for (const entity_amount of [
    null,
    { value: 12.5, currency: "USD" },
    { value: 1234, currency: "USDC" },
  ])
    expect(rampMoney({ ...older, entity_amount }, "USD")).toEqual({
      amount: "-12.34",
      currency: "USD",
    });
  expect(() => rampMoney({ id, entity_amount: null }, "USD")).toThrow("non-numeric amount");
});
