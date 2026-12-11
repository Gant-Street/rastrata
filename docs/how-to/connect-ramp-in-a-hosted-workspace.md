# Connect Ramp on app.rastrata.com

Connect Ramp with OAuth to automatically import cleared corporate card charges, refunds, cardholder memos, and attached receipts into Rastrata Cloud every day. Rastrata requests read-only access, never modifies your Ramp account, and queues imported charges in **For review** until you accept them.

If you self-host Rastrata or prefer a private Ramp Developer App key, install the open-source CLI plugin instead (`rastrata plugin install ramp`).

## Prerequisites

- **Rastrata role:** Owner.
- **Ramp role:** Ramp Admin.

## 1. Connect Ramp

1. Go to **Settings → Ramp** and click **Connect Ramp**.
2. Approve read-only access in Ramp for:
   - `transactions:read`: settled card charges, refunds, and cardholder memos.
   - `receipts:read`: attached receipt images, PDFs, and OCR line items.
   - `business:read`: business name and identifier.
3. Ramp redirects you back to Rastrata.

## 2. Say where your Ramp transactions go

Rastrata asks once where your Ramp transactions go in your books, with the answer chosen already: the card account named for Ramp, or your only card account. When your books have no card account, the answer is a new one, **Ramp card**, which Rastrata makes for you when you save. When two card accounts could be it, nothing is chosen and you pick. Press **Save**, and Rastrata starts importing cleared transactions and receipts immediately.

Afterwards the account shows where Ramp goes in your books and how many of its transactions wait for review; the number opens them. **Change account in books**, in its menu, asks again.

## 3. Review and post

Imported charges appear in **Transactions → For review** with each cardholder's memo, Ramp category, and attached receipt. Receipts stay linked to posted journal entries and export automatically in your year-end CPA packet (`workpapers.csv` and `evidence.csv`).

Rastrata syncs daily after setup. Open **Settings → Ramp** to trigger **Sync now** or adjust the import start date with **Change start date**.

## Disconnect Ramp

Go to **Settings → Ramp**, open the menu, and click **Disconnect**. Rastrata revokes and deletes the encrypted OAuth token immediately. Existing transactions and receipts in your books remain untouched.
