# Track your 1099 vendors

Open **Reports → 1099 vendors** to track annual contractor totals from your books, see who is over the IRS reporting threshold, and track W-9 status. Rastrata prepares the list and CSV exports; you or your accountant file the forms.

For IRS reporting thresholds, payments made in **2025** use the **$600** threshold and payments made in **2026** use **$2,000**. Payments made by credit card, debit card, or third-party payment apps are reported separately by the processor on Form 1099-K and are excluded from your countable total.

See also [Get your books ready for tax time](get-your-books-ready-for-tax-time.md) and [Work with your accountant](work-with-your-accountant.md).

## 1. Choose which accounts count

1. Open **Reports → 1099 vendors** and select the **tax year**.
2. Click **Choose accounts** and check the expense accounts where you book contractor payments (such as *Contract labor* or *Legal and professional services*). Only marked accounts are counted. When you booked a contractor's work to equipment or improvements, check that account too.

## 2. Add vendors and track W-9s

Switch to **Unassigned payees** to see payees found in your marked accounts, largest first, or click **Add a vendor** above the table:

- **Name & payee texts:** Enter the vendor's name and the words that identify them in bank descriptions (for example, `jane doe`).
- **Needs a 1099:** Mark *Needs a 1099*, *No 1099* (with reason, such as corporation or paid by card), or *Not decided*.
- **W-9 & payment method:** Record whether you have a W-9 on file and whether you paid by bank/check/cash or card/app. Do not enter SSNs, EINs, or bank account numbers in notes.

## A vendor is a payee

Every 1099 vendor shares the same underlying payee record shown in [Money by payee](see-who-you-paid-and-who-paid-you.md). Renaming a vendor or updating its matching words updates both views automatically.

## Review totals and export

The **Vendors** table splits each vendor's annual activity into **Counted** (bank, check, or cash payments compared against the threshold), **By card or app** (excluded), and **Other**, and flags missing W-9s or unconfirmed payment methods.

**Bills not counted** means you booked the work to a bill or a loan, so the list knows what you owed but not what you paid. Check what left your bank during the year and give your accountant that figure.

Click **Download the vendor list (CSV)** or **Download every payment (CSV)** to export the data, or include it in your full [CPA packet](work-with-your-accountant.md).

## From the command line

```sh
rastrata tax accounts mark 6030 6080
rastrata tax vendors --year 2026
rastrata tax vendor save --name "Jane Doe Design" --payees "jane doe" \
  --reporting yes --w9 received --w9-on 2026-02-10 --paid-by bank
rastrata tax vendors --year 2026 --format csv > 1099-vendors.csv
```
