# Income and expenses by payee

Open **Reports → Money by payee** to see total income and expenses grouped by customer or vendor for any date range. The totals reconcile directly back to your Profit and loss statement.

See also [Read your financial statements](read-financial-statements.md) and [Track your 1099 vendors](track-1099-vendors.md) (1099 vendors and payees share one list).

## Read the report

1. Open **Reports → Money by payee**.
2. Pick a **Date range** and choose whether to show **Received and spent**, **Spent only**, or **Received only**.
3. Review the four groups:
   - **Payees:** Named customers and vendors, largest first. Click any name to inspect its transactions.
   - **Not named yet:** What the bank wrote that doesn't match a payee yet. Texts that differ only in their numbers share a row, and each check has a row of its own. A long list shows 100 rows to a page.
   - **Matched by more than one payee:** Texts that two payees match equally well, waiting for more specific payee words.
   - **No payee:** The entries your books make on a schedule, listed by the schedule's name, then entries you typed in yourself, then bank transactions that came with no name.

Transfers between your own accounts, owner draws, and balance-sheet purchases are excluded since they are not income or expenses.

## Name a payee

1. Click **Name this payee** on any row under **Not named yet**.
2. Type a **Name**, or pick one of your payees from the list. When the text looks like a payee you already have, that payee's name is filled in for you.
3. Check the **Words that find them**: whole words the bank always writes, such as `blue bottle`, with each set on a row of its own. Under them you see which transactions they find before anything is saved.
4. Click **Name this payee**. If the name is a payee you already have, the button says **Add to** and that payee's name instead, and the words are added to that payee, so you never end up with the same payee twice.

Naming a payee never changes any posted entry or account balance; it only groups transactions for reporting. Longer matching words win over shorter ones.

## Give a payee a category

When a payee is always the same category, say so once on the payee instead of writing a rule. Blue Bottle Coffee is always Meals, for example.

1. Click the payee's name to open it.
2. Under **Category**, choose an account. It's saved as soon as you choose it.

From then on, the payee's transactions waiting in **For review** are suggested that category, and **Accept** at the top of **Transactions** takes them along with what your rules decided. A transaction that a rule matches gets the rule's category instead, and a transfer between your own accounts or an entry already in your books is never given a payee's category. Transactions you already accepted or posted keep their category. Click **Clear** to take the category off. Setting or clearing it shows in **Reports → Activity**.

## Name the payee of a check

A check doesn't say who it's to, so each check has its own row under **Not named yet**.

1. Click **Name this payee** on the check's row.
2. Type the **Name**, or pick one of your payees from the list.
3. Click **Name this payee**. The payee is set on that one check, and no words are saved, so your other checks stay where they are.

## Entries your books make on a schedule

Depreciation, costs paid ahead and income paid ahead that a schedule spreads over the months are listed under **No payee**, one row for each schedule, by its name. There's no payee to name for them. Click **See transactions** to see each month's entry, such as `Laptop, 4 of 36`, and **Open the schedule** to go to the schedule itself.

## Export or use the command line

Click **Export** to download the payee summary or every underlying transaction as CSV.

```sh
rastrata payees totals --from 2026-01-01 --as-of 2026-12-31
rastrata payees totals --from 2026-01-01 --as-of 2026-12-31 --format csv > money-by-payee.csv
rastrata payees test --words "blue bottle coffee" --from 2026-01-01 --as-of 2026-12-31
rastrata payees save --name "Blue Bottle Coffee" --words "blue bottle coffee"
rastrata payees save --id PAYEE_ID --expected-version 2 --category ACCOUNT_ID
```
