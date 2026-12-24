# Work with your accountant

Export a complete year-end zip archive your accountant can open without logging in, and import their adjusting entries back as drafts to review before posting.
<!-- help: hosted -->
You can also invite your CPA directly into your business at no extra cost ([Invite people to your books](invite-people-to-your-books.md)).
<!-- help: end -->

## Download the CPA packet

1. Open **Reports → For your accountant** and select the **tax year**.
2. Click **Download the zip** to export one self-contained archive containing:
   - Financial statements (Profit and loss, Balance sheet, Cash flow, Trial balance, General ledger)
   - Tax worksheet, 1099 vendor schedules, and sales tax summary
   - Chart of accounts (`chart-of-accounts.csv`) and complete journal (`journal.csv`)
   - Bank and card reconciliations (`reconciliations.csv`, `reconciliation-lines.csv`)
   - Full activity log (`changes.csv`)
   - Blank `adjusting-entries-template.csv`, `README.md`, and a SHA-256 `manifest.json`
3. Use **Other exports** beside it if you only want the summary pack, accountant workpapers, or the blank CSV template.

Everything in the archive is plain CSV and Markdown; your accountant needs no special software to inspect it.

## Import CPA adjusting entries

Your accountant can send back year-end adjustments (depreciation, accruals, reclassifications) using `adjusting-entries-template.csv` with six columns: `Entry`, `Date` (`YYYY-MM-DD`), `Narration`, `Account` (the account code), `Debit` and `Credit`.

1. On **Reports → For your accountant**, select the CSV file under **Import adjusting entries** and click **Check the file**. **Download a sample file** beside it gives you the empty template.
2. Review the preview. Rastrata validates every account code, date, and debit/credit balance before importing anything.
3. Click **Import 3 entries as drafts** (the number is how many entries the file holds). Imported adjustments always arrive as unposted drafts in **Transactions** so you can review and post them yourself.

If an adjustment falls in a closed month, reopen the month under [Close the books](close-a-fiscal-year.md) before posting the draft.

## From the command line

```sh
rastrata tax cpa-packet --year 2026 --out ./cpa-packet-2026.zip
rastrata tax verify-pack ./cpa-packet-2026.zip
rastrata tax adjustments preview from-cpa.csv
rastrata tax adjustments import from-cpa.csv
```
