# Set up rules

Rules categorize recurring bank and credit card charges automatically so they arrive in **For review** ready to accept. Rules only suggest; nothing is posted until you accept it.

## Create a rule

The fastest way is from an existing transaction: open any row in **For review** and click **Create a rule from this transaction**. Rastrata strips changing numbers and dates from the bank text (for example, turning `GITHUB, INC. SAN FRANCISCO CA 4829104` into `contains github`) and pre-fills the category.

You can also open **Transactions → Rules** and click **New rule**.

1. **Match conditions:** Test the description, payee, reference, amount, direction (money in or out), or source. Text matching ignores case and punctuation. Combine conditions with **all** or **any**, and nest one group if needed.
   - To use a rule on only some of your bank or card accounts, choose **Only some accounts** under **Applies to**.
   - Older rules could also test the account in a condition. Rastrata moved each one to **Applies to** where that matches the same transactions, and the activity log shows the change. A condition it could not move (for example, one of two ways to match) still works as before. You can remove it, but not change it.
2. **Action:** Choose what to suggest when a line matches:
   - **Categorize** to a single account.
   - **Split** across multiple accounts by fixed amounts, percentages, or the remainder.
   - **Transfer** between two accounts in your books.
   - **Exclude** with a reason for non-business charges.
3. **Preview before saving:** The live preview says how many recent transactions the rule catches, and flags any that were recorded somewhere else before. Use **Test a transaction** to test any sample description and amount, even before you choose a category.
4. **Name:** Rastrata names the rule from what it does, for example "Github to Software". Change it if you like.

## Rule order matters

Rules run from top to bottom, and the first enabled rule that matches wins. Put specific rules above general ones. Reorder rules with the move controls or `Alt` + up/down arrows.

The **Rules** list shows how often each rule matched, decided a line, or was overridden by an earlier rule. Toggle a rule off to pause it, or delete it to retire it permanently while keeping its history.

## Local suggestions

When no rule matches, Rastrata suggests categories based on how you categorized similar transactions before (with no external model). You can inspect its accuracy or adjust its confidence threshold under **Transactions → Rules**.

## From the command line

```sh
rastrata rules list --usage
rastrata rules suggest --description "AWS EMEA 5599" --amount -50.00 --category 6200 > rule.json
rastrata rules test --input rule.json --try-description "AWS EMEA 9001" --try-amount -12.40
rastrata rules create --input rule.json
rastrata rules move RULE_ID --to 1
```
