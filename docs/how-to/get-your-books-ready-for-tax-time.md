# Prepare for tax time

Open **Reports → Tax worksheet** to group your books by IRS form lines, review year-end checks, and export a complete CPA packet. Rastrata supports US tax worksheets for **2025 and 2026** (Schedule C, Form 1120-S, and Form 1065).

See also [Track your 1099 vendors](track-1099-vendors.md) and [Work with your accountant](work-with-your-accountant.md).

## Before you export

Nothing stops you from viewing or exporting at any time, but your numbers are cleanest after three checks:

1. Finish reviewing any remaining items in [For review](work-through-the-inbox.md).
2. [Reconcile](reconcile-an-account.md) your bank and credit card accounts through December 31.
3. Give every income and expense account with activity a tax line. The worksheet lists the ones that have none, as described below.

## Use the tax worksheet

Open **Reports** and select **Tax worksheet** under **Tax time**. Four tabs sit across the top: **Worksheet**, **1099 vendors**, **Sales tax**, and **For your accountant**.

- **Readiness strip:** Highlights anything that would affect your tax numbers (such as unreviewed transactions dated in the tax year or accounts missing a tax line). Click **Checklist** to review all year-end checks.
- **Accounts that need a tax line:** While any account with activity in the year has no line on the form, the worksheet lists those accounts first, with their amounts. Where the account's name matches a line on the form, that line is already chosen for it; check each one, change any that are wrong, and press **Save** once for all of them. Nothing is saved until you press it, and an account you leave without a line stays on the list. The suggestions come from the IRS form's own wording, so ask your accountant about any line you are unsure of. You can also set a tax line on an account under **Accounts** ([Set up your books](set-up-your-books.md)).
- **Summary strip:** Shows **Gross income**, **Total expenses**, and **Net profit** mapped to your selected IRS form.
- **Form & meals setting:** Switch between Schedule C, Form 1120-S, and Form 1065, and choose 50% (standard) or 80% (DOT hours-of-service) for business meals.
- **Which form you see first:** The **Entity type** you set for the business in **Settings** picks the form. For an LLC, the tax lines on your accounts pick it, because an LLC can be taxed in more than one way.
- **C corporations and nonprofits:** Rastrata has no worksheet for Form 1120 or the Form 990 series, so the tab says so. The packet for your accountant still has the profit and loss, balance sheet, trial balance and general ledger.
- **Drill-down & tie-out:** Expand any tax line to see the accounts and postings behind it. The bottom of the worksheet reconciles directly back to your Profit and loss net income.
- **Export:** Click **Export** to download the worksheet, account breakdown, or full postings as CSV.

## Download the CPA packet and year-end packs

1. Open the **For your accountant** tab under **Reports → Tax time**.
2. Click **Download the zip** to save everything in one archive: financial statements, tax worksheet, 1099 vendor totals, sales tax summary, full general ledger, reconciliations, activity log, an adjusting-entries CSV template, and a SHA-256 `manifest.json`.
3. Use **Other exports** beside it if you only need the summary pack, accountant workpapers, or the blank adjusting-entries template.

You can verify any saved zip archive offline at any time from the terminal:

```sh
rastrata tax verify-pack rastrata-year-end-2026.zip
```

## Read the sales tax summary

Open the **Sales tax** tab to review activity in your sales tax liability account by month, quarter, or full year: opening balance, tax collected, tax paid or returned, and ending balance.

If you connect Stripe, Rastrata also compares sales tax booked from payouts against Stripe's reported tax figures and highlights any discrepancy. Click **Export** to download the summary or individual postings as CSV.

## From the command line

```sh
rastrata tax checks --year 2026
rastrata tax worksheet --year 2026
rastrata tax worksheet --year 2026 --form form1120S --meals-percent 80
rastrata tax pack --year 2026 --out ./year-end-2026.zip
rastrata tax verify-pack ./year-end-2026.zip
```
