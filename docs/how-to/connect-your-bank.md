# Connect a bank or card

Connect your US bank and credit card accounts through Stripe Financial Connections to import daily transactions automatically into **Transactions → For review**. Rastrata has read-only access, never stores your bank credentials, and never posts entries until you approve them.

## Prerequisites

- **Rastrata role:** Owner.
- A supported US bank or card account.
- Up to 10 live bank or card connections are included per Rastrata Cloud subscription across all businesses you own (Stripe, Ramp, plugins, and statement imports are unlimited).

## Connect a bank or card account

1. Go to **Accounts** (or **Settings → Banks and cards**) and click **Connect account**.
2. Sign in to your bank or card issuer in the Stripe Financial Connections dialog and select the accounts to sync.
3. Return to Rastrata. Each selected bank or card account is created in your chart and starts importing transactions from your books' start date.

If your chart already contains a matching bank or card account, click **Yes** when prompted (**Is this the same account?**) to link the feed to your existing account, or **No** to create a separate one.

To remap an account or adjust its sync start date later, open the row menu and select **Change account in books**.

## Review imported transactions

Synced transactions appear in **Transactions → For review** with suggested categories from your rules and history ([Review and categorize transactions](work-through-the-inbox.md)). On **Accounts**, Rastrata displays the bank-reported balance beside your book balance whenever they differ.

## Re-authenticate a connection

Banks periodically require re-authentication. When an account shows **Needs you to sign in again**, click **Sign in** beside the bank name and complete authentication. Syncing resumes from where it left off with no duplicate transactions.

## Disconnect an account

Open the menu on the account row and click **Disconnect**. Syncing stops immediately; transactions already imported or posted stay in your books.

## Troubleshooting skipped transactions

If a bank returns a transaction whose amount or currency cannot be parsed cleanly, Rastrata skips it rather than guessing and lists it under **Transactions that could not be read exactly**. Download a statement for that date range and upload it via [Import a statement](import-a-bank-statement.md); Rastrata deduplicates existing lines automatically.
