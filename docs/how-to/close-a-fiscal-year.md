# Close a fiscal year

Closing locks completed months so nothing can be posted or changed accidentally. Rastrata records a snapshot of your financial statements at the close without posting closing entries, so past Profit and loss reports never change.

## Before closing

1. Finish reviewing transactions dated in the period under [For review](work-through-the-inbox.md).
2. [Reconcile](reconcile-an-account.md) your bank and credit card accounts through the period end date.

A close never waits for a backup. Backups run on their own.

## Close a month in the web app

Open **Settings → Accounting → Close the books** (when a month is ready, **Home** also links directly to it). The top line shows how far your books are closed, and the card below names the next month ready to close.

1. Clear any remaining items listed in the card (unreviewed transactions, unreconciled accounts, or open Stripe differences).
2. If scheduled entries are due, the card says how many and for how much. Click **Post them** to post them before you close.
3. Review any optional notices (such as unusual month-over-month swings, or a loan whose balance has never been compared with a statement). Notices never block closing.
4. Click **Close through Month Year** to lock every completed month through that date in one step.

Closed months appear under **Closed months**, each with a **Closing report** and a **Reopen** option.

## Close a full fiscal year

Once a fiscal year has ended, open **Settings → Accounting → Close the books** and click **Close fiscal year YYYY**. A year waits for what its last month waits for: transactions to review, accounts to reconcile through the year's last day and Stripe to compare. Anything left is listed above the button, and the year closes once it is done.

1. Review the year-end checklist and final statements.
2. Enter a short reason for the close (recorded in the audit log).
3. Review the period plan and click **Close fiscal year YYYY**.

Your fiscal calendar extends forward automatically whenever you post an entry dated in a new year.

## Reopen a closed month

If your accountant sends a late adjustment or you spot a mistake, open **Closed months** and click **Reopen** on that month with a reason.

- Reopening lets you post or reverse entries dated in that month.
- Later closed months remain locked, marked as needing a fresh close once your fix is posted.
- After posting your correction, run **Close fiscal year** (or **Close through**) again to bring all closing reports back up to date.

## From the command line

```sh
rastrata cutover checklist
rastrata periods list
rastrata periods year-end 2026 --review
rastrata periods year-end 2026 --reason "FY2026 reviewed with CPA" --commit
rastrata periods extend --through 2029
```
