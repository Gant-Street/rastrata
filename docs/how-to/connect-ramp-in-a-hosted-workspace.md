# Connect Ramp in a hosted workspace

For an owner of a workspace on `app.rastrata.com` whose business uses Ramp corporate cards. You press one button, approve read-only access in Ramp, and choose the credit card account in your chart. There is no API key to create or copy.

Rastrata imports your cleared Ramp card charges, refunds, cardholder memos, and attached receipts every day. Nothing is posted automatically and nothing is changed in Ramp.

If you run Rastrata on your own computer or prefer a private Ramp Developer App key, use the `@rastrata/plugin-ramp` plugin with the command line (`rastrata plugin install ramp`) instead.

## 1. Connect

Open **Settings → Ramp** and press **Connect Ramp**. Ramp asks you to approve read-only access for:

- **Transactions (`transactions:read`)**: settled corporate card charges, refunds, and cardholder memos.
- **Receipts (`receipts:read`)**: attached receipt images, PDFs, and OCR line items.
- **Business (`business:read`)**: your business name and identifier.

Approve, and Ramp sends you back to Rastrata. Only a workspace owner can connect Ramp, and you need Ramp Admin permission to authorize an app.

## 2. Choose your credit card account

Pick the liability account in your chart that holds your Ramp card balance (for example **Ramp Corporate Card**) and press **Save account**. Rastrata starts importing cleared charges and archiving receipts right away.

## 3. Review and post

Cleared charges appear in **For review** with each cardholder's memo, Ramp category, and attached receipt. Categorize and post as usual; the receipt and memo stay attached to the posted journal entry and are included in your year-end Accountant Pack (`workpapers.csv` and `evidence.csv`).

After the first sync, Rastrata checks Ramp every day automatically. Use **Sync now** on **Settings → Ramp** to pull new charges immediately, or **Change start date** from the menu to adjust the earliest date imported.

## Disconnecting

Open **Settings → Ramp**, choose **Disconnect** from the menu, and confirm. Rastrata immediately revokes its Ramp OAuth token, erases the stored encrypted token, and stops importing new charges. Transactions and receipts already in your books stay untouched.
