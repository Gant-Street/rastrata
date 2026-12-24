# Reconcile a bank or card account

A reconciliation checks one account in your books against a statement your bank or card issuer sent you. You enter the statement end date and ending balance, check off the transactions that appear on the statement, and finish once the difference is exactly **0.00**.

A finished reconciliation cannot be changed. To redo one, void it, say why, and reconcile again.

## What you need

- Your bank or credit card statement: the **statement end date** and **ending balance**.
- Transactions for that account posted through the statement date.

## Reconcile in the web app

1. Open **Accounts** and click **Reconcile** on the bank or card account row.
2. Enter the **statement end date** and **statement ending balance** exactly as printed on your statement (credit card balances owed are positive; overdrawn bank accounts are negative). Click **Start reconciling**.
3. Check off every transaction that appears on your statement. Use `/` to search by amount or description, `Space` or `x` to toggle a row, or **Select all transactions** if everything matches.
4. Leave uncleared items (such as a check still in transit) unchecked; they stay listed under **Uncleared transactions** and carry over automatically to the next statement.
5. Once **Difference** reaches **0.00**, click **Finish reconciliation**.

Your progress saves automatically as you check off lines, so you can leave and resume anytime from **Accounts → Reconcile** (which shows each account's last reconciled date and any **Unreconciled** items).

Once you reconcile an account, its own page has a **Reconciled** column with a check mark on each transaction of a finished reconciliation. Its **Account** column shows where each transaction was booked, or **Split** when it went to several accounts.

## If the difference is not 0.00

- **Missing transaction:** A charge or deposit is on your bank statement but not in your books. Post it, then click **Refresh transactions**.
- **Amount mismatch:** Compare the entry in Rastrata against the bank statement and correct any difference with a reversal or new entry.
- **Wrong statement details:** Click **Edit statement** only to fix a typo in the date or ending balance.

Rastrata requires an exact **0.00** difference before completing a reconciliation.

## Download a reconciliation report

Open any completed reconciliation under **Earlier reconciliations** to review its **Uncleared transactions**. Click **Export**, then **Download CSV** for a file showing cleared transactions, uncleared items, and the tie-out between your statement balance and book balance, or **Print or save as PDF** for a copy to keep. All reconciliations for a tax year are also included in the [CPA packet](work-with-your-accountant.md).

## Voiding a reconciliation

Only the most recent reconciliation on an account can be voided (void newer ones first). If its month is closed, reopen the month first. A statement that arrives after you close a month can still be reconciled. Voiding records your reason in the audit trail and returns those transactions to unreconciled status without deleting any entries.

## From the command line

```sh
rastrata reconcile status
rastrata reconcile start --account 1000 --date 2026-03-31 --balance 12450.00
rastrata reconcile show ID
rastrata reconcile select ID --all
rastrata reconcile complete ID
rastrata reconcile report ID --format csv > reconciliation.csv
```
