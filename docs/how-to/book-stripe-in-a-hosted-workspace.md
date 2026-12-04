# Book Stripe with your own key on app.rastrata.com

Sync Stripe payouts into Rastrata Cloud from your local machine using a restricted read-only Stripe API key, without installing the Rastrata Stripe app. Your API key stays on your computer and is never sent to Rastrata.

Prefer one-click OAuth with no API keys to manage? Use [Connect Stripe](connect-stripe-in-a-hosted-workspace.md) instead. See [Stripe payouts and fees](../explanation/stripe-booking.md) for how each payout is recorded.
<!-- help: skip -->
If you self-host Rastrata, see [Connect Stripe](connect-stripe.md).
<!-- help: end -->

## Prerequisites

- The `rastrata` CLI connected to your business ([Connect your agent](connect-your-agent-to-a-hosted-workspace.md)).
- A Stripe account with permission to create restricted API keys.

## 1. Create a restricted Stripe API key

In the Stripe Dashboard, go to **Developers → API keys** and create a restricted key with **Read** access for only these resources (leave everything else set to **None**):

| Permission | Purpose |
| --- | --- |
| `balance_read` | Balance transactions and current Stripe balance |
| `balance_transaction_source_read` | Underlying charge, refund, or dispute source records |
| `charge_read` | Charges and refunds included in payouts |
| `dispute_read` | Disputed charges and dispute fees |
| `payout_read` | Payout records and itemization |
| `checkout_session_read` | Reported sales tax on Checkout payments (optional) |
| `invoice_read` | Reported sales tax on invoices and subscriptions (optional) |
| `connected_account_read` | Account identifier and reporting time zone |

If you do not collect sales tax through Stripe, omit the two tax permissions and pass `--sales-tax none` in step 3. Use a restricted live key (`rk_live_`). The CLI rejects secret keys (`sk_`) and rejects test keys (`rk_test_`) unless you pass `--test-mode=true`.

## 2. Load the key into your shell environment

Export the key without saving it to your shell history:

```sh
read -rs RASTRATA_STRIPE_KEY && export RASTRATA_STRIPE_KEY
```

Paste the key and press **Return**. The CLI sends the key only to Stripe's API directly from your machine and never uploads it to Rastrata or writes it to disk.

> **Caution:** Never paste a Stripe API key into an agent chat or commit it to a repository. Set `RASTRATA_STRIPE_KEY` in your shell before launching your agent.

## 3. Configure account mapping

Map Stripe's reporting roles (Sales, Stripe fees, Refunds, Chargebacks, Sales tax payable, Payouts in transit, Stripe balance, and optional adjustments) and set your sync start date:

```sh
rastrata stripe configure --time-zone America/Denver --sync-from 2026-01-01
```

If your chart uses the online business template, these roles resolve automatically. `--sync-from` cannot be changed after your first sync.
<!-- help: skip -->
For custom account mapping options, see [Connect Stripe](connect-stripe.md#3-choose-the-accounts).
<!-- help: end -->

## 4. Pull payouts

Run `rastrata stripe pull` to fetch new payouts from Stripe and queue them in your books:

```sh
rastrata stripe pull
```

The CLI fetches only the required Stripe endpoints, verifies every payout to the cent, and prints a summary:

```
Stripe pull: done in 9 rounds, 41 requests made of Stripe: 3 payouts booked, 27 lines queued.
```

Nothing is posted automatically and nothing is modified in Stripe. Re-run `rastrata stripe pull` on a schedule or whenever you want to sync; each run overlaps by three days to catch late items without creating duplicates.

## 5. Verify and post

Check balance parity and payout status from the CLI:

```sh
rastrata stripe status
rastrata stripe payouts
```

- `status` compares Stripe's live balance against unsettled transactions in Rastrata.
- `payouts` lists each payout, its verification status, and whether its matching bank deposit has cleared.

Open **Transactions → For review** to accept and post verified payouts ([Review and categorize transactions](work-through-the-inbox.md)).

## Troubleshooting

| Error code | Resolution |
| --- | --- |
| `stripe_key_unusable` | Key is missing, uses `sk_` instead of `rk_live_`, or is a test key without `--test-mode=true`. |
| `stripe_not_configured` | One or more required accounts are unmapped. Run `rastrata stripe configure`. |
| `stripe_permission_denied` | Add **Read** access for the named permission in the Stripe Dashboard, or pass `--sales-tax none`. |
| `stripe_account_changed` | The key belongs to a different Stripe account than the one linked to these books. |
| `permission_denied` | Your CLI token needs at least `draft` permissions. |
| `clock_ahead` | Your local system clock is more than two minutes ahead of the server. Sync your system time. |
| `stripe_unreachable` | Stripe API error or rate limit. Retry `rastrata stripe pull` shortly. |
| `stripe_pull_unavailable` | Update the `rastrata` CLI or wait for the hosted service update to complete. |
| `stripe_pull_stalled` | Re-run `rastrata stripe pull`. Contact support if the error repeats. |
