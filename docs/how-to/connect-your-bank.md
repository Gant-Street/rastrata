# Connect a bank or card

Connect your US bank and credit card accounts through Stripe Financial Connections to import daily transactions automatically into **Transactions → For review**. Rastrata has read-only access, never stores your bank credentials, and never posts entries until you approve them.

## Prerequisites

- **Rastrata role:** Owner.
- A supported US bank or card account.
- Up to 10 live bank or card connections are included per Rastrata Cloud subscription across all businesses you own (Stripe, Ramp, plugins, and statement imports are unlimited).

## Connect a bank or card account

1. Go to **Accounts** (or **Settings → Banks and cards**), click **Connect account**, then **Continue**.
2. Sign in to your bank or card issuer in the Stripe Financial Connections dialog and select the accounts to sync.
3. Back in Rastrata, choose where each account goes in your books, then click **Save**. When Rastrata can tell from the last four digits or an earlier connection, the account is already chosen. When nothing matches, it offers a new account.

Transactions start the day after the last one already in that account, so nothing comes in twice. A bank shares about the last six months. When your books start before that, the account says which day its transactions begin, and you bring in the earlier ones with [a statement](import-a-bank-statement.md). If you click **Later**, the accounts wait on **Banks and cards**, each with its choice in the **In your books** column.

To remap an account or adjust its sync start date later, open the row menu and select **Change account in books**.

Stripe is connected under **Settings → Stripe** ([Connect Stripe](connect-stripe-in-a-hosted-workspace.md)). Once it is, **Banks and cards** lists it after your banks and cards, as one row, **Stripe balance**.

## Review imported transactions

Synced transactions appear in **Transactions → For review** with suggested categories from your rules and history ([Review and categorize transactions](work-through-the-inbox.md)). On **Accounts**, Rastrata displays the bank-reported balance beside your book balance whenever they differ.

## Re-authenticate a connection

Banks periodically require re-authentication. When an account shows **Needs you to sign in again**, click **Sign in** beside the bank name and complete authentication. Syncing resumes from where it left off with no duplicate transactions, and the account keeps its place in the 10 your plan includes.

## Disconnect an account

Open the menu on the account row and click **Disconnect**. Syncing stops immediately; transactions already imported or posted stay in your books.

## Troubleshooting skipped transactions

If a bank returns a transaction whose amount or currency cannot be parsed cleanly, Rastrata skips it rather than guessing and lists it under **Transactions that could not be read exactly**. Download a statement for that date range and upload it via [Import a statement](import-a-bank-statement.md); Rastrata deduplicates existing lines automatically.
