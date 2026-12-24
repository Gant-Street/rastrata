import { expect, test } from "bun:test";
import { reconcilableAccounts } from "../src/reconcile/accounts";

// The start form offers the accounts a statement can be for, not every account in the balance sheet.

test("a reconciliation is started for bank and card accounts, not every account", () => {
  const row = (id: string, role: string, tracked: boolean) => ({
    account: { id, code: id, name: id, role, closedOn: null, parentId: null },
    tracked,
  });
  const rows = [
    row("1000", "asset", true),
    row("1500", "asset", false),
    row("2000", "liability", true),
    row("2500", "liability", false),
  ];
  expect(reconcilableAccounts(rows).map((option) => option.value)).toEqual(["1000", "2000"]);
  expect(reconcilableAccounts(rows, "1500").map((option) => option.value)).toEqual([
    "1000",
    "1500",
    "2000",
  ]);
  const none = rows.map((one) => ({ ...one, tracked: false }));
  expect(reconcilableAccounts(none)).toHaveLength(4);
});
