# Recategorize transactions in bulk

When a batch of posted bank or card transactions was booked to the wrong category (for example, sitting in **Other expenses**), you can move them together without losing your audit trail.

Rastrata never edits posted entries in place. Moving a transaction reverses the old entry, re-categorizes the bank line, and posts the new entry automatically, keeping every link intact for your accountant.

## Recategorize transactions in the web app

1. Open **Transactions → All** and filter or search for the transactions you want to move.
2. Check the boxes next to the posted bank or card transactions (or click **Select page**). Up to 500 transactions can be moved in one batch.
3. Click **Change account**, pick the destination account, and optionally add a reason.
4. Click **Show what will happen** to preview every row before anything changes, then click **Move 8 transactions** (the number is how many you selected).

Splits, transfers, Stripe payouts, manual journal entries, and entries inside a closed month cannot be bulk-moved. For those, undo or reverse them individually, or reopen the closed month first under [Close the books](close-a-fiscal-year.md).

## Watch catch-all accounts

By default, Rastrata watches **Other expenses** and **Other income** and notifies you under **Settings → Accounting → Close the books** whenever activity collects there at month-end. To watch a different account, open **Accounts**, select the account, open **More actions** in the header, and choose **Watch this account** (its **Details** tab then shows **Watched at month end**).

## From the command line

```sh
rastrata inbox recategorize --journal=ID,ID --account=6200 --from-account=6290 --dry-run
rastrata inbox recategorize --journal=ID,ID --account=6200 --from-account=6290 --reason="Software, not other"
```
