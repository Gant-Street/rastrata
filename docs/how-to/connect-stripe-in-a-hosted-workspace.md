# Connect Stripe on app.rastrata.com

Connect your Stripe account through the [Rastrata app on the Stripe App Marketplace](https://marketplace.stripe.com/apps/rastrata) using read-only OAuth to sync payouts, gross sales, processing fees, refunds, disputes, and reported sales tax into Rastrata Cloud. Rastrata never modifies your Stripe account and queues payouts in **For review** before anything posts to your books.

See [Stripe payouts and fees](../explanation/stripe-booking.md) for how each payout is split into journal lines. To sync from your local machine using a restricted API key instead, see [Connect Stripe with an API key](book-stripe-in-a-hosted-workspace.md).
<!-- help: skip -->
If you self-host Rastrata, see [Connect Stripe](connect-stripe.md).
<!-- help: end -->

## Prerequisites

- **Rastrata role:** Owner.
- **Stripe role:** Administrator on the Stripe account you want to connect.

## Connect Stripe

1. Go to **Accounts** and click **Connect Stripe** on the Stripe row.
2. Select your Stripe account and approve read-only access for balances, payouts, charges, refunds, disputes, and reported sales tax.
3. Stripe redirects you back to Rastrata and starts the initial sync automatically.

## Where Stripe goes in your books

Nothing about accounts is asked before the first sync. Rastrata books each kind of Stripe money to the
account your chart names for it, and a chart made from the online business template names them all.
Where your chart has none, or two that could both fit, Rastrata makes one with a plain name: Stripe,
Stripe sales, Stripe fees and Stripe payouts on the way the first time it reads Stripe, and Sales tax
collected, Disputes and Other Stripe adjustments the first time a payout needs one. Refunds are booked
against sales unless you choose an account for them. Making an account changes your chart and posts
nothing.

To change where one kind of money goes, open **Where Stripe goes in your books** under the Stripe
balance on the Stripe settings page, choose **Change account in books** in that row's menu, pick an
account or a new one, and save. If an account Stripe uses is closed or deleted, Rastrata stops reading
and that row asks you where the money goes now, with a new account already chosen.

## Review and post payouts

Payouts are listed under **Accounts** on the Stripe row (**View payouts** on **Settings → Stripe** opens the same list), showing each payout's date, amount, and whether its bank deposit is matched. **Settings → Stripe** manages the connection itself (account, sync status, **Sync now**, start date, and **Disconnect**).

Once Stripe is connected, **Settings → Banks and cards** lists it after your banks and cards, as one row,
**Stripe balance**, with its account in your books, what is to review and its balance. Its menu opens
**View payouts** and **Stripe connection**, which is **Settings → Stripe**.

Your books keep two accounts for Stripe, and they read as one place. On **Accounts** and on the balance
sheet, **Stripe payouts on the way** is listed under **Stripe**, each with its own balance, and opens its
own activity. Where you choose a category, Stripe payouts on the way is not offered, because a payout is
booked for you. A journal entry, a transfer, and money coming in on the For review page still offer it,
for a payout you book by hand.

The initial sync for a year of activity takes a few minutes while the status shows **Reading now**.

1. Open **Transactions → For review**. Each payout appears as a single balanced entry with its underlying charges, fees, refunds, and disputes attached as evidence.
2. Verify any payout that does not reconcile exactly (Rastrata flags the exact difference and holds it instead of guessing).
3. Accept and post reviewed entries. See [Review and categorize transactions](work-through-the-inbox.md).

After the initial sync, Rastrata syncs daily. Click **Read now** on the Stripe settings page to trigger an immediate sync.

## Live mode vs. test mode

> **Caution:** Each business binds permanently to the first Stripe account and mode (live mode or test mode) it syncs. Add a separate business if you want to test with a Stripe sandbox so test payouts never mix with production books.

## Disconnect Stripe

Open the menu on the Stripe settings page and click **Disconnect** (Owner only). Previously imported transactions remain in your books.

To revoke the app inside Stripe as well, open the Stripe Dashboard and remove Rastrata under **Settings → Installed apps**. You can reconnect later by clicking **Connect Stripe**.

## Troubleshooting

| Message | Resolution |
| --- | --- |
| `Stripe could not be connected. Nothing was changed.` | Retry the connection. Contact support if the issue persists. |
| `The connection timed out` | Click **Connect Stripe** to restart. Authorization links expire after 15 minutes. |
| `These books read a different Stripe account` | Reconnect the original Stripe account, or add a new business for the second account. |
| `These books hold the other kind of Stripe data` | Add a separate business for live mode and test mode data. |
| `An account Stripe uses is no longer in your books.` | Choose where that money goes in the row that asks, and save. |
| `These books are read-only until a subscription starts` | Subscribe under **Settings → Billing** to resume syncing. |
| `The Rastrata app was removed in Stripe` / `Stripe refused access` | Click **Connect Stripe** to reauthorize the app in Stripe. |
| `Stripe could not be read. Rastrata is trying again.` | Temporary API or network error. Rastrata retries automatically, or click **Read now**. |
