import { afterEach, expect, test } from "bun:test";
import { clear, currentEpoch, heldGiven, holds, keyOf, peekValue, put } from "../../src/held";

afterEach(clear);

test("every read Home makes on navigation is held so returning to Home does not block on the network", () => {
  const homeReads = [
    "book.get",
    "accounts.list",
    "inbox.summary",
    "inbox.balanceChecks",
    "reconcile.status",
    "import.history",
    "periods.list",
    "stripe.status",
    "bankfeed.status",
    "banks.status",
    "tokens.list",
    "changes.list",
    "cutover.checklist",
    "reports.calendar",
    "reports.get",
  ];
  for (const op of homeReads) {
    expect(holds(op, {}), op).toBe(true);
  }
});

test("peekValue synchronously reads held data without counting a hit and clears on writes", () => {
  const before = heldGiven();
  expect(peekValue("local-book", "book.get", {})).toBeUndefined();
  const payload = { enabled: true, bookId: "local-book" };
  put(keyOf("local-book", "book.get", {}), JSON.stringify(payload), currentEpoch());
  expect(peekValue<typeof payload>("local-book", "book.get", {})).toEqual(payload);
  expect(heldGiven()).toBe(before);
  clear();
  expect(peekValue("local-book", "book.get", {})).toBeUndefined();
});
