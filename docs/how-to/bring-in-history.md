# Import historical books

Import historical journals from Xero, QuickBooks, or any prior system year by year, tie each year to your old trial balance, and lock completed years.

## What you need

- A book with no entries yet in the years you are importing (import oldest years first).
- **Journal export** (`.xlsx` or `.csv`) with `Date`, `Account` (code, name, or both), and `Debit` / `Credit` (or a signed `Amount`) columns. Every entry must balance.
- **Year-end Trial Balance** (`.xlsx` or `.csv`) for each imported year so Rastrata can verify every balance matches to `$0.00`.
- Optional **Chart of accounts** CSV (for Xero exports, dropping the chart alongside your journal fills in account types automatically).

## Import in the web app

1. Open **Settings → Import**.
2. Drop your chart of accounts (if you have one), your oldest year's journal export, and that year's ending trial balance.
3. Map any unrecognized accounts (matched accounts and suggested types are pre-filled).
4. Click **Import** to post the year's historical entries.
5. Click **Check trial balance** on the imported year's row to verify every account agrees with your prior books, then click **Close** to lock the year ([Close a fiscal year](close-a-fiscal-year.md)).
6. Repeat for each subsequent year, then connect your live bank feeds and Stripe starting after your last historical date.

## From the command line

```sh
rastrata history status
rastrata history preview history-2025.xlsx --accept-suggestions
rastrata history import history-2025.xlsx --accept-suggestions
rastrata history tie-out trial-balance-2025.xlsx
```

If transactions from the same dates are already waiting for review, for example from a connected bank, Rastrata sets aside the ones this history covers and tells you how many. They stay under **Excluded**, and you can return any of them to review.

To override specific account mappings from the CLI, pass `--map-file map.json` (for example `{"Sales income": "4000", "Bank Fees": "+expense"}`).
