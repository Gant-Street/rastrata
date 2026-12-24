# Review and categorize transactions

Transactions from your bank, credit cards, and Stripe arrive in **Transactions → For review**. Review and accept them to post them into your books.

## Reviewing transactions

Open **Transactions**. Each row shows the date, description, category, and amount.

- **Suggested category:** Rastrata suggests categories using your rules, your payees' categories, past payees, transfers between your own accounts, and common US merchants. Click **Accept** on a row. Or click **Accept 12** at the top to post at once every transaction your rules or payees decided or Rastrata matched (an entry already in your books, a transfer between your own accounts, a Stripe payout). The number counts only those. A suggestion from a payee says so ("The payee “Blue Bottle Coffee” has this category.") and **Open payee** takes you to it.
- **Guesses wait for you:** A category learned from your history (the row says **Learned from your history**) or the one a common merchant usually has is a guess. So is a transaction that looks like one another source brought in: the same amount a few days apart can be the same payment, or a second one. **Accept 12** leaves guesses alone. Check each one and click **Accept** on its row.
- **Uncategorized:** Pick a category from the dropdown and click **Accept**.
- **Split:** Click a row to open its detail panel and split the amount across multiple categories. The parts must add up to the full transaction amount.
- **Transfers:** Transfers between two accounts in your books link together automatically; accept either side to record both.
- **Exclude:** Click **Exclude** to set a personal or duplicate transaction aside. One transaction is excluded at once, and **Undo** on the message that follows brings it back. When you exclude several, you can give a reason if you want one kept; it is never required. Excluded transactions stay visible under **Filter** (**Show excluded**) and can be returned to review anytime.
- **Already in your books:** If you already entered a payment by hand, the transaction says **Already in your books** and shows that entry: its date, who it was paid to or from, its amount, its account and its number. Click the entry to open it. Click **Accept** to link the transaction to it. Nothing new is recorded, so the payment is never in your books twice.

By default, **Accept** posts entries immediately. If you prefer reviewing drafts before posting, switch **When I accept a suggestion** to **Save it as a draft to post later** under **Settings → Accounting**; drafts then wait under the **Ready to post** tab.

## Match a transaction to an entry already in your books

If you entered a payment by hand and Rastrata did not suggest it, you can find it yourself.

1. Click the transaction to open its detail panel.
2. Click **Find a match**. When something else is suggested, it is in the **More actions** menu (**⋯**).
3. Rastrata lists the entries in the same account for exactly the transaction's amount, closest in date first, and the closest one is already chosen. Type in **Search** to look for a payee, description or reference, or change **Within 2 weeks** to **Within 2 months** or **Any date**.
4. Choose the entry and click **Match**.

Matching books nothing new: the transaction is accounted for by the entry you chose. An entry that is already matched to another transaction is not offered, so one payment is never matched twice. If you matched the wrong one, click **Undo** on the message, or **Undo** in the transaction's panel; the link is removed and the entry stays as it was. Press `Esc` to close **Find a match** without changing anything.

## Working in bulk

Use search and the account or date filters to narrow the list, then:

- Click **Accept 12** to post every transaction matching your current filter that your rules or payees decided or Rastrata matched. Guesses stay for you to check.
- Select rows with checkboxes (or **Select all matching**) to categorize or exclude a batch together.

## Stripe payouts

Each Stripe payout arrives as one balanced entry covering gross sales, Stripe fees, refunds, disputes, and sales tax. Open the payout to view its underlying Stripe activity; accepting the payout books all of it together.

## Undo

Posted something to the wrong account? Click **Undo** on the confirmation toast or open the entry to reverse it. Rastrata never deletes posted entries; Undo creates a reversal and puts the transaction back in **For review**. Undo on a matched transaction only removes the link, and Undo after you exclude a transaction returns it to review.

If the transaction is in a closed month, reopen the month first under **Settings → Accounting → Close the books**, undo it, and close the month again.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `j` / `k` or arrows | Move between rows |
| `Enter` | Open the transaction detail panel |
| `x` or `Space` | Select row |
| `a` | Accept selected or focused row |
| `c` | Focus category picker |
| `e` | Exclude (one transaction at once, several after you confirm) |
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
rastrata inbox accept --status=proposed
rastrata inbox post
rastrata inbox undo ITEM_ID --reason "Wrong category"
```

By filter, `inbox accept` takes what your rules decided and what Rastrata matched, as **Accept 12** does. A guess is skipped with the code `guess`. Accept one by its id, or add `--guesses` when you mean to take every guess too. `rastrata inbox list --suggested-by=guess` lists them.

To find and match an entry by hand from the command line, send the transaction's id, then the entry you chose:

```sh
echo '{"itemId":"ITEM_ID"}' | rastrata call inbox.findMatches --input -
echo '{"itemId":"ITEM_ID","journalId":"JOURNAL_ID"}' | rastrata call inbox.match --input -
```
