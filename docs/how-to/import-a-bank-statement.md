# Import a statement

Upload a bank or credit card statement file when you do not use a live bank feed or want to bring in older months. Importing adds lines to **For review** and never posts anything until you accept them.

## Supported file formats

Download account activity from your bank or card issuer in one of these formats:

- **OFX, QFX, or QBO** (recommended when available): includes unique bank transaction IDs to prevent duplicates and carries statement ending balances.
- **CSV or Excel (.xlsx):** works with any bank. Rastrata detects common US bank layouts automatically (Chase, Bank of America, Wells Fargo, American Express, Mercury, Rho, Capital One, Citi, U.S. Bank, Schwab) and lets you map columns for any other CSV.

A workbook is read one sheet at a time. If other sheets hold transactions too, the preview names them; save each one as its own file to bring it in.

PDF statements and legacy `.xls` files cannot be imported.

## Import in the web app

1. Open **Transactions → Import statement** (or click **Import statement** on an account page).
2. Choose the bank or credit card account (or create a new account right from the picker) and drop one or more statement files.
3. Review the preview: confirm the date range, transaction count, and signs (money in is positive; withdrawals and credit card charges are negative). If your card issuer exports charges as positive numbers (common with American Express), turn on **Flip the sign of every amount** or pick the issuer preset under **Details**.
4. Click **Import 42 transactions** (the number is how many are new).

Re-importing the same file or an overlapping date range skips transactions already in your books automatically. If you keep two cards in one account in your books, import both files: the same amount on the same day on each card stays as two purchases.

## Starting part-way through history

Under **Details → Start date and history**, you can:

- Set a **Start date** so older rows in a statement file are excluded cleanly while staying tracked for duplicate detection.
- Mark a file as **Catch up** if you already recorded those months manually and only want to bring the overlap tracker up to date.

<!-- help: hosted -->
## File size

If a single file holds more than ~5,000 transactions (several years of high-volume activity), split it into quarterly or annual exports and import each file.
<!-- help: end -->
<!-- help: installed -->
## File size

Self-hosted imports support files up to 16 MB and 100,000 transactions.
<!-- help: end -->

## From the command line

```sh
rastrata import ~/Downloads/Chase_Activity.csv --account "Chase Checking" --dry-run=true
rastrata import ~/Downloads/Chase_Activity.csv --account "Chase Checking"
rastrata import presets
```

Moving a whole business from older statements? Your agent can [migrate your books](move-in-with-your-agent.md) for you.
