# Financial statements

Open **Reports** to view live financial statements built directly from your posted entries, compare periods, inspect underlying transactions, and export CSV or PDF copies.

## Available statements

- **Profit and loss:** Income, cost of goods sold, expenses, and net profit for any date range.
- **Balance sheet:** Assets, liabilities, and equity as of the end date, including live calculated retained earnings and current-year net income.
- **Cash flow:** Indirect cash flow statement grouped into operating, investing, and financing activities based on each account's cash-flow tag.
- **Trial balance:** Debit and credit balance of every account as of the end date, verified to balance.
- **General ledger:** Opening balance, every posting, running balance, and closing balance per account.

## Choose dates, compare, and customize

Every statement opens on **This fiscal year to date** with one toolbar across the top:

- **Date range:** Pick this month, last month, this quarter, last quarter, fiscal year to date, last fiscal year, or a custom range.
- **Compare:** Add a **Previous period** or **Previous year** column alongside a **Change** column (available on Profit and loss, Balance sheet, and Cash flow).
- **View:**
  - **By month** breaks Profit and loss or Balance sheet into monthly columns (up to 24 months) plus a total.
  - **% of income** adds each line's share of total income on the Profit and loss.
  - **Accounts with no activity** shows zero-balance accounts.

Your selected dates and view options stay in the URL, so you can bookmark or share any report view.

## Drill into any figure

Click any account amount on a report to open its **Account activity** for those exact dates, with opening balance, every posting, and closing balance. Click any posting to open the full journal entry.

## Export or print

Open **Export** in the report toolbar:

- **Download CSV:** Exports the current view (including monthly columns or period comparisons) ready for Excel, Google Sheets, or your CPA.
- **Print or save as PDF:** Formats the statement cleanly in black ink on white paper without menus or buttons.

## Cash basis vs accrual basis

Statements always follow the accounting method chosen when the book was created. Cash-basis books reflect money when it moves; accrual-basis books reflect income when earned and expenses when owed.

## From the command line

```sh
rastrata reports profit-loss --as-of 2026-12-31
rastrata reports profit-loss --from 2026-01-01 --as-of 2026-12-31 --compare previous-year
rastrata reports profit-loss --as-of 2026-12-31 --share income --format csv > pnl.csv
rastrata reports balance-sheet --as-of 2026-12-31
rastrata reports cash-flow --as-of 2026-12-31
rastrata reports trial-balance --as-of 2026-12-31
```
