# Activity log

Open **Reports → Activity** for a single chronological log of everything that happened in your books: entries posted or reversed, months closed or reopened, chart of accounts edits, bank rules, payees and their categories, reconciliations, and agent or member access changes.

Nothing in Rastrata is ever overwritten or silently deleted. Every correction appears as a reversal right in the activity log.

## Filter and review activity

1. Open **Reports → Activity** (or click **Look at them** on Home when new changes from an agent or collaborator appear).
2. Filter the log using the controls at the top:
   - **Since:** Last reviewed, last closed period, 7 days, 30 days, start of year, or start of books.
   - **Who:** Anyone, all people, all agents, or a specific person or agent key.
   - **What:** Entries, periods, accounts, rules, payees, reconciliations, or access changes.
   - **Search:** Plain-text match on descriptions, accounts, or actors.
3. Click **Open entry**, **Open account**, or **Open reconciliation** on any row to inspect the full record.

## Who made an entry

Open any entry from **Transactions**, and the line under its date says when it was posted and who posted it, in the same names Activity uses, for example "Posted on Dec 9, 2026 by Agent on MacBook-Pro. You approved it." It says you approved it when you decided the transaction in **For review** and your agent posted it.

A **History** list at the foot of the entry shows what else happened to it, such as a note or a receipt added or a reversal, each with who did it and when. An entry posted before Rastrata recorded who made it says nothing about who posted it.

## Mark as reviewed

When you have checked the recent changes, click **Mark as reviewed**. The next time you open Activity, only newer changes appear by default, and the notice on Home clears until someone else makes another change.

Only a person who owns the business can mark activity as reviewed; agents are never allowed to clear their own review queue.

## In your CPA packet

Every year-end [CPA packet](work-with-your-accountant.md) includes `changes.csv` with the full audit trail for that tax year.

## From the command line

```sh
rastrata changes --since last-review
rastrata changes --since last-close
rastrata changes --since 2026-03-01 --by agent
rastrata changes --format text --since last-review
rastrata changes review
```
