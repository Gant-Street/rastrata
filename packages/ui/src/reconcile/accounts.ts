import { type AccountOption, type AccountRowLike, accountOptions } from "../kit/accounts";

/** The accounts a reconciliation can be started for, as the start form's picker takes them: the bank and card
 * accounts and any other account already reconciled or brought in from a statement (`tracked` in
 * `reconcile.status`), as QuickBooks leads with bank and card accounts and Xero offers bank accounts only. The
 * account the form opens on is kept whatever it is, and a book that has none of those offers every account it
 * was given, so the form is never a dead end. */
export function reconcilableAccounts(
  rows: readonly { readonly account: AccountRowLike; readonly tracked: boolean }[],
  chosen?: string | undefined,
): AccountOption[] {
  const kept = rows.filter((row) => row.tracked || row.account.id === chosen);
  const offered = kept.some((row) => row.tracked) ? kept : rows;
  return accountOptions(offered.map((row) => row.account));
}
