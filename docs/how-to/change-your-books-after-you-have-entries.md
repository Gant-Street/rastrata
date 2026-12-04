# Change accounting method or fiscal year

A book keeps a fixed currency, accounting method (cash or accrual), and fiscal-year end once entries are posted. Before your first entry is posted, you can still update the fiscal-year end under **Settings → Accounting**.

To change accounting method, fiscal year, or currency after posting entries, rebuild your history in a new book and verify each year against your original trial balances. Your original book remains untouched for reference.

## What migrates and what does not

- **Migrates:** Every posted entry (date, accounts, amounts, reference, description) and every chart account used by those entries.
- **Reconfigure in the new book:** Bank feeds, Stripe and Ramp connections, bank rules, reconciliations, team members, and connected agents.
- **Source links:** Migrated entries import as historical journals rather than linked bank-feed rows. Retain your old business or its full export for audit records.

## 1. Export your general ledger and trial balances

Export your full general ledger and each year-end trial balance from the original book:

```sh
rastrata reports general-ledger --from 2019-01-01 --as-of 2026-12-31 --format csv > ledger.csv
rastrata reports trial-balance --as-of 2019-12-31 --format csv > tb-2019.csv
```

## 2. Create the new book

<!-- help: hosted -->
Add a new business configured with your target accounting method, fiscal year, and currency.
<!-- help: end -->
<!-- help: installed -->
Add a new business in the browser (or run `rastrata_setup_book`) configured with your target accounting method, fiscal year, and currency.
<!-- help: end -->

Leave the new book empty before importing history.

## 3. Import historical entries

Preview and import your exported general ledger:

```sh
rastrata history preview ledger.csv
rastrata history import ledger.csv
```

You can also upload the file in the web app under **Settings → Import** ([Import historical books](bring-in-history.md)).

## 4. Verify trial balances

Check each year against the original book's closing trial balance:

```sh
rastrata history tie-out tb-2019.csv --as-of 2019-12-31
```

Every account should match to `$0.00`. Resolve any discrepancy before closing the year.

## 5. Close completed years

Close each completed fiscal year ([Close a fiscal year](close-a-fiscal-year.md)) and resume day-to-day bookkeeping in the new business.
<!-- help: hosted -->
Keep the original business or download a full export ([Export or delete your business](export-or-delete-your-workspace.md)) for statutory retention.
<!-- help: end -->
<!-- help: installed -->
Keep the original book or an open export ([Back up, verify and restore your book](back-up-and-restore.md)) for statutory retention.
<!-- help: end -->

## Alternative: accountant adjustments

If you only need an accrual-basis view for a single tax return or lender package, your accountant can prepare adjusting entries from the standard [CPA packet](work-with-your-accountant.md) without rebuilding your books.
