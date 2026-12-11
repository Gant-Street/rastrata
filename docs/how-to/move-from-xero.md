# Migrate from Xero

Migrate your books from Xero to Rastrata without modifying anything in Xero or sharing your Xero login. You can import your complete historical journals year by year, or start cleanly from a cutover date using your prior trial balance and bank statements.
<!-- help: skip -->
Rastrata records and reports figures; it does not file taxes or provide tax advice.
<!-- help: end -->

Moving from QuickBooks, Wave, or another system? See [Migrate your books with an agent](move-in-with-your-agent.md).

## Choose a migration approach

| Approach | Best for | What you export from Xero |
| --- | --- | --- |
| **Full history import** | Bringing every historical journal across year by year | Chart of accounts (CSV), yearly Journal Reports (`.xlsx`), and year-end Trial Balances (`.xlsx` or `.csv`) |
| **Start from a cutover date** | Clean start from a chosen month with a parallel tie-out | Chart of accounts (CSV), opening Trial Balance, monthly Trial Balances, and monthly Account Transactions (CSV) |

### Full history import

1. In Xero, export your **Chart of accounts** (**Accounting → Advanced → Chart of accounts → Export**), each year's **Journal Report** (**Reporting → All reports → Journal Report**, exported as Excel `.xlsx`), and each year-end **Trial Balance** (`.xlsx` or `.csv`).
2. In Rastrata, open **Settings → Import** ([Import historical books](bring-in-history.md)).
3. Upload the chart of accounts, oldest year's journal, and year-end trial balance. Confirm any unmatched accounts, import, verify the year ties to `$0.00`, close the year, and repeat chronologically.
4. Import bank statements or enable bank feeds starting the day after each account's last reconciled date in Xero so no transactions are duplicated ([Import a statement](import-a-bank-statement.md)).

### Start from a cutover date

The steps below use the CLI; the same workflow is available in the web app under **Settings → Import** (**Opening balances**, **Import from Xero**, **Compare with Xero**, and **Things to check**).

## Prerequisites

- Your books set up in Rastrata ([Set up your books](set-up-your-books.md)).
- Bank, credit card, and Stripe statements covering the day before your start date and every month after.
- Xero exports saved to a local folder outside any repository (export Account Transactions one month at a time).

Preview every export without `--import` first to verify detected columns, US date order (`--date-order mdy` for `MM/DD/YYYY`), and balanced report totals.

## 1. Set your cutover date

Record your start date (typically the first day of a month) and the bank/card accounts with statements:

```sh
rastrata cutover set --date 2026-08-01 --accounts 1000,1010,2000
```

## 2. Map Xero's chart of accounts

Preview how Xero accounts map to your Rastrata chart:

```sh
rastrata xero chart --file chart.csv --format text
```

Matches are classified as `certain`, `likely`, `check`, or `none`. Import accepted matches and map or skip exceptions explicitly:

```sh
rastrata xero chart --file chart.csv --import --accept likely --map 820=2500 --skip 999
```

Update mappings anytime with `rastrata xero mapping set` and inspect progress with `rastrata xero status`.

## 3. Start the books from opening balances

Read your Xero trial balance as of the day before your cutover date:

```sh
rastrata xero trial-balance --file tb-july.csv --format text
```

By default, Rastrata excludes year-to-date income and expense accounts (pass `--include-profit-loss` if needed) and calculates the retained earnings offset automatically.

Replace Xero's bank, credit card, and Stripe figures with your actual statement ending balances using `--statement`, then review and commit:

In the app, **Use as opening balances** on the trial balance fills the **Opening balances** page. Replace each bank, card and Stripe figure with the balance on its statement, press **Review the entry** to see the exact entry, then press **Post opening balances**.

```sh
BALANCES=$(rastrata xero trial-balance --file tb-july.csv --balances-only --statement 1000=12000.00,2000=523.10)
rastrata opening review --date 2026-08-01 --balances "$BALANCES"
rastrata opening plan   --date 2026-08-01 --balances "$BALANCES"
rastrata operations commit PLAN_ID PLAN_HASH
```
<!-- help: skip -->
Check details: shadow lane record.
<!-- help: end -->

## 4. Import statements and reconcile

From your cutover date forward, import statements ([Import a statement](import-a-bank-statement.md)), categorize entries ([Review and categorize transactions](work-through-the-inbox.md)), and reconcile every bank and card account to `$0.00` ([Reconcile a bank or card account](reconcile-an-account.md)).

Verify month-end close readiness:

```sh
rastrata cutover checklist --format text
```

## 5. Run a parallel tie-out against Xero

For each month where Xero was reconciled, import Xero's monthly Trial Balance and Account Transactions, record Xero's reconciled-through dates, and run the tie-out:

```sh
rastrata xero trial-balance --file tb-august.csv --import
rastrata xero transactions --file at-august.csv --date-order mdy --import
rastrata xero reconciled --set 090=2026-08-31,091=2026-08-31
rastrata xero tie-out --format text
```

Each account reports as **matches**, **differs** (listing unpaired transactions), or **not comparable** (when Xero was not reconciled through period end or uses accrual while Rastrata is cash basis).

## 6. Resolve open discrepancies

Log tie-out differences to your gap list and close each one with a resolution note:

```sh
rastrata xero tie-out --record
rastrata gaps list --format text
rastrata gaps close 7 --resolution "Duplicate fee in Xero; Rastrata matches statement line 14"
```

Your migration is complete once two consecutive months reconcile to `$0.00`, pass `cutover checklist`, and have zero open gaps.

## Troubleshooting

| Error | Resolution |
| --- | --- |
| `No header row was found` | Confirm the file is a standard Xero CSV export. Preview output lists detected headers. |
| `Every date in the file reads both as month-first and as day-first` | Specify `--date-order mdy` (US) or `--date-order dmy`. |
| `The columns do not balance` / `A row is missing` | Re-export the report from Xero without manually editing rows. |
| Unreadable rows rejected | Inspect the preview list, then re-run with `--skip-unreadable` if intentional. |
| Date lag between Xero and bank statement | Increase matching window with `--tolerance N` days. |

## Expected export columns

- **Chart of accounts:** `*Code`, `*Name`, `*Type`, `*Tax Code` (plus optional `Description`, `Dashboard`, `Expense Claims`, `Enable Payments`, `Balance`).
- **Trial Balance:** `Debit`, `Credit`, `YTD Debit`, and `YTD Credit` with a Total row.
- **Account Transactions:** `Date`, `Source`, `Description`, `Reference`, `Debit`, and `Credit` (Running Balance, Gross, and tax columns are ignored so totals come strictly from Debit and Credit).
