# Income and expenses by payee

Open **Reports → Money by payee** to see total income and expenses grouped by customer or vendor for any date range. The totals reconcile directly back to your Profit and loss statement.

See also [Read your financial statements](read-financial-statements.md) and [Track your 1099 vendors](track-1099-vendors.md) (1099 vendors and payees share one list).

## Read the report

1. Open **Reports → Money by payee**.
2. Pick a **Date range** and choose whether to show **Received and spent**, **Spent only**, or **Received only**.
3. Review the four groups:
   - **Payees:** Named customers and vendors, largest first. Click any name to inspect its transactions.
   - **Not named yet:** Recurring bank descriptions that do not belong to a named payee yet (varying numbers are grouped together).
   - **Matched by more than one payee:** Ambiguous matches waiting for more specific payee words.
   - **No payee:** Manual journal entries or blank bank descriptions.

Transfers between your own accounts, owner draws, and balance-sheet purchases are excluded since they are not income or expenses.

## Name a payee

1. Click **Name this payee** on any row under **Not named yet**.
2. Enter a display **Name** and the **Words that find them** (whole words in order, at least 3 characters, such as `blue bottle coffee`).
3. Check the live match preview to see which transactions will move, then save.

Naming a payee never changes any posted entry or account balance; it only groups transactions for reporting. Longer matching words win over shorter ones.

## Export or use the command line

Click **Export** to download the payee summary or every underlying transaction as CSV.

```sh
rastrata payees totals --from 2026-01-01 --as-of 2026-12-31
rastrata payees totals --from 2026-01-01 --as-of 2026-12-31 --format csv > money-by-payee.csv
rastrata payees test --words "blue bottle coffee" --from 2026-01-01 --as-of 2026-12-31
rastrata payees save --name "Blue Bottle Coffee" --words "blue bottle coffee"
```
