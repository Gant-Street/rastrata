# Review and categorize transactions

Transactions from your bank, credit cards, and Stripe arrive in **Transactions → For review**. Review and accept them to post them into your books.

## Reviewing transactions

Open **Transactions**. Each row shows the date, description, category, and amount.

- **Suggested category:** Rastrata suggests categories using your rules, past payees, transfers between your own accounts, and common US merchants. Click **Accept** on a row, or click **Accept N suggested** at the top to post every suggested transaction at once.
- **Uncategorized:** Pick a category from the dropdown and click **Accept**.
- **Split:** Click a row to open its detail panel and split the amount across multiple categories. The parts must add up to the full transaction amount.
- **Transfers:** Transfers between two accounts in your books link together automatically; accept either side to record both.
- **Exclude:** Mark personal or duplicate lines as **Excluded** with a reason. Excluded items stay visible under **Filter** (**Show excluded**) and can be restored anytime.
- **Already in your books:** If you already entered a transaction by hand, accepting the match links the bank line without creating a duplicate entry.

By default, **Accept** posts entries immediately. If you prefer reviewing drafts before posting, switch **When I accept a suggestion** to **Save it as a draft to post later** under **Settings → Accounting**; drafts then wait under the **Ready to post** tab.

## Working in bulk

Use search and the account or date filters to narrow the list, then:

- Click **Accept N suggested** to post every suggested item matching your current filter.
- Select rows with checkboxes (or **Select all matching**) to categorize or exclude a batch together.

## Stripe payouts

Each Stripe payout arrives as one balanced entry covering gross sales, Stripe fees, refunds, disputes, and sales tax. Open the payout to view its underlying Stripe activity; accepting the payout books all of it together.

## Undo

Posted something to the wrong account? Click **Undo** on the confirmation toast or open the entry to reverse it. Rastrata never deletes posted entries; Undo creates a linked reversal and puts the transaction back in **For review**.

If the transaction is in a closed month, reopen the month first under **Settings → Accounting → Close the books**, undo it, and close the month again.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `j` / `k` or arrows | Move between rows |
| `Enter` | Open the transaction detail panel |
| `x` or `Space` | Select row |
| `a` | Accept selected or focused row |
| `c` | Focus category picker |
| `e` | Exclude |
| `/` | Search |
| `Esc` | Clear selection or close panel |

## All transactions

Switch to the **All** tab to browse every posted entry in your books, newest first. Search by description, amount, or account, or filter by date range, account, and status.

- Click any row to inspect its debit and credit lines or add a note or receipt.
- Reverse a posted entry from the row menu to correct a mistake while preserving the full audit trail.
- Select multiple transactions and choose **Change account** to recategorize them in bulk.
- Click **+ New → Journal entry** in the top bar to record a manual entry.

## From the command line

```sh
rastrata inbox summary
rastrata inbox list
rastrata inbox accept --all-suggested
rastrata inbox post
rastrata inbox undo ITEM_ID --reason "Wrong category"
```
