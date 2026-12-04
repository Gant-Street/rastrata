# Record manual transactions

Record cash purchases, paper checks, owner draws or contributions, and internal transfers that have not cleared through a connected bank feed or imported statement. Rastrata generates the balanced double-entry journal automatically.

Do not record transactions here if they will arrive through a bank feed or statement import; review and accept those in **Transactions → For review** instead. If you do record a transaction ahead of time, **For review** detects the matching amount and offers to match it rather than double-booking.

## Spend money

1. Click **+ New → Transaction** (or press `Cmd+K` / `Ctrl+K` and type `spend`).
2. Select **Spend money** and enter:
   - **Date** (defaults to today)
   - **Paid from** (bank, credit card, or cash account)
   - **Category** (expense, asset, or equity account)
   - **Amount** (positive dollar amount)
   - **Paid to** and **Description** (optional)
3. Check the **This will record** preview line showing the exact balance impact on both accounts.
4. Click **Post** to record immediately, or **Save draft** to review and post later.

## Receive money

Select **Receive money**, then enter **Deposit to** (bank or cash account), **Category** (income or equity account), **Amount**, and optional **Received from**.

## Transfer between accounts

Select **Transfer**, then pick **From** and **To** accounts (for example, checking to savings or checking to pay off a credit card balance). Transfers require no income or expense category.

## Owner draws and contributions

For sole proprietors and single-member LLCs, two shortcuts are available directly in the form:

- **Owner took money out** (under **Spend money**) records an equity draw rather than a business expense.
- **Owner put money in** (under **Receive money**) records an owner contribution rather than business income.

## Validation rules

- **Closed periods:** Posting to a locked month is rejected. Reopen the period under **Settings → Accounting → Close the books**, post the entry, and close it again.
- **Date range:** Dates before your book's start date are rejected. Future dates automatically extend your fiscal calendar and log an event in **Activity**.
- **Duplicate protection:** Retrying after a dropped connection will not create a duplicate journal entry.

## Reverse a posted transaction

> **Note:** Posted entries are immutable and can never be edited or deleted.

To correct a manual entry, open it in **Transactions** and click **Reverse** to post a linked reversing entry. For transactions imported from a bank feed or statement, use **Undo** in **For review** ([Review and categorize transactions](work-through-the-inbox.md#undo)).

## From the command line

Create, prepare, and commit a two-line journal entry with `rastrata drafts create`, `rastrata journal prepare`, and `rastrata operations commit` ([Set up your books](set-up-your-books.md)).
