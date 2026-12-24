# Connect Stripe

For someone who already runs a book in Rastrata and wants every Stripe charge, fee, refund, dispute
and payout in it. Read [Stripe payouts and fees](../explanation/stripe-booking.md) for what ends
up in the books: one entry for each payout, with its transactions kept as evidence.

Rastrata only reads from Stripe. It uses a restricted key that cannot move money, and the key is
never printed, logged, returned or sent anywhere except to Stripe. Nothing about accounts is asked
before it reads: Rastrata uses the accounts your chart names and makes the ones it lacks.

<!-- help: skip -->
This page is for Rastrata running on your own computer. If your books are on
app.rastrata.com, which holds no Stripe key, use [Book Stripe with your own key on app.rastrata.com](book-stripe-in-a-hosted-workspace.md).
<!-- help: end -->

## 1. Make a key that can only read

In the Stripe dashboard, open Developers, then API keys, and create a restricted key. Give it Read
access to the permissions below and None to everything else. The names are Stripe's own, from its
[API permissions reference](https://docs.stripe.com/keys/permissions-reference):

| Permission | Why Rastrata reads it |
| --- | --- |
| `balance_read` | Balance transactions and Stripe's own balance |
| `charge_read` | The charges and refunds behind each balance transaction |
| `dispute_read` | The disputes behind each balance transaction |
| `payout_read` | Payouts and their transactions |
| `checkout_session_read` | The sales tax Stripe reports on Checkout payments |
| `invoice_read` | The sales tax Stripe reports on invoices and subscriptions |
| `connected_account_read` | Which Stripe account this is, and its time zone |

A restricted key starts with `rk_live_` for real sales or `rk_test_` for Stripe's test mode. A secret
key that starts with `sk_` works too, but it can also make changes in Stripe, so Rastrata says so
once beside the account. If you do not collect sales tax, you can leave out the Checkout and invoice
permissions.

## 2. Paste the key into Rastrata

In the web app, open Settings, then Stripe, paste the key and press **Connect**. Rastrata asks Stripe
once whose key it is and whether it can read the account. If Stripe says yes, Rastrata keeps the key
in a file named `stripe.key` in the data folder beside the book, which only the user Rastrata runs as
can read or write, and starts the first sync. If Stripe says no, nothing is kept and the page says
why under the field.

Rastrata never shows the key again. The page says only how it ends, for example "Key ending in 4f2a",
and no answer, log or file of Rastrata's other than `stripe.key` holds it. Never paste the key into
a prompt for an agent, an issue or a message: no Rastrata tool for agents accepts one.

To use another key later, choose **Change key** in the page's menu and paste the new one. Rastrata
checks it with Stripe before it replaces the old one, and it refuses a key for a different Stripe
account, or for test mode in books that hold real sales, without changing anything.

### Or set the key where Rastrata runs

You can give Rastrata the key in the environment instead, which suits a server you set up with a
script:

```sh
export RASTRATA_STRIPE_KEY=rk_live_...
```

When `RASTRATA_STRIPE_KEY` is set, it wins over a pasted key. Rastrata reads that one, the page shows
its last four characters and has no **Change key**, and pasting is refused. To go back to pasting,
remove the variable and start Rastrata again.

You can also write the `stripe.key` file yourself. Rastrata refuses a key file that other users can
read, and tells you the command that fixes it:

```sh
chmod 600 path/to/data/stripe.key
```

## 3. The accounts Rastrata uses and makes

Rastrata never asks you to choose accounts before it reads Stripe. It books each kind of Stripe money
to the account your chart names for it with a role key, and a chart made from the online business
template names them all. Where your chart names none, or names two that could both fit, or names one
of the wrong kind, Rastrata makes an account with a plain name rather than guess:

| Stripe money | The account Rastrata makes | When it makes it |
| --- | --- | --- |
| What is in your Stripe balance | Stripe | The first time it reads Stripe |
| Sales | Stripe sales | The first time it reads Stripe |
| Stripe's fees | Stripe fees | The first time it reads Stripe |
| Payouts on their way to your bank | Stripe payouts on the way | The first time it reads Stripe |
| Sales tax Stripe collected | Sales tax collected | The first time a payout carries sales tax |
| Disputes | Disputes | The first time a payout carries a dispute |
| Adjustments, top-ups and reserves | Other Stripe adjustments | The first time a payout carries one |

Refunds have no account of their own unless you choose one. A refund is a sale given back, so it is
booked against the account sales go to.

Making an account changes your chart, not your books: nothing is posted, and every payout still
waits for you in For review. If your chart already has an open account with exactly the plain name
and the right kind that nothing else uses, Rastrata uses it rather than make a second one. A new
account starts on the first day of your books, or on the day after your latest entry if you have
entries already, because an account cannot be added before what is already in the books.

## 4. Change where Stripe goes

On the Stripe page, open **Where Stripe goes in your books** under the Stripe balance. Each kind of
Stripe money is a row with the account it goes to. Choose **Change account in books** in its menu,
pick another account of the right kind or a new one, and save. The change applies to what is booked
from then on, and the rest stay as they are.

From the command line, `rastrata stripe status` lists where each kind of money goes, and
`rastrata stripe configure` changes it:

```sh
rastrata stripe configure --map "stripe.fees=6025,refunds=4100"
```

`--map` replaces the accounts that are chosen, so list the ones to keep with the one you change.
You can also give an account a role key in the chart:
`rastrata accounts tag ACCOUNT_ID --role-key stripe.fees --effective-on 2026-01-01`. A role key is read
as of the date of each entry, so a key that moves to another account on a date is followed.

The time zone that decides which day a payout falls on, and whether sales tax is split from sales,
are set the same way, for example
`rastrata stripe configure --time-zone America/Denver --sales-tax stripe`. Without them Rastrata uses
the time zone of your Stripe dashboard and the sales tax Stripe reports.

If an account Stripe uses is closed or deleted, Rastrata does not replace it by itself, because that
was your choice. It stops reading Stripe, the Stripe page turns that row orange with a new account
already chosen, and saving it, or choosing another, lets the next sync go on.

## 5. Sync and check

Once Stripe is connected, Banks and cards in Settings lists it after your banks, as one row,
**Stripe balance**, with its account in your books, what is to review and its balance. Its menu opens
**View payouts** and **Stripe connection**, which is the Stripe page.

Your books keep two accounts for Stripe, and they read as one place. On **Accounts** and on the balance
sheet, **Stripe payouts on the way** is listed under **Stripe**, each with its own balance, and opens its
own activity. Where you choose a category, Stripe payouts on the way is not offered, because a payout is
booked for you. A journal entry, a transfer, and money coming in on the For review page still offer it,
for a payout you book by hand.

The first sync starts by itself once the key is connected. After that, press **Sync now** on the
Stripe page, or run:

```sh
rastrata stripe sync
```

The first sync reads from the first day of your books (or your cutover date), in steps, until it is
caught up. It never posts anything. For each payout Stripe has finished itemising, one entry waits in
For review, with the transactions it carries listed as evidence. Transactions Stripe has not paid out
yet wait, and a payout Stripe is still itemising is booked on a later sync. Each run reads only what
is new, with a three-day overlap so a late movement is not missed, and nothing is imported twice.
**Change start date** in the page's menu moves the first day.

The Stripe page shows the account, when it was last read, the Stripe balance with how many of its
lines wait for review, and where each kind of money goes. **View payouts** in the balance row's menu
opens the payouts, each with its date, its amount and whether its bank deposit is matched. The page
speaks of the key only when it cannot be used, of an account only when one Stripe used is gone, and
of Stripe's balance only when it differs from what was read. The same from the command line:

```sh
rastrata stripe status
rastrata stripe payouts
```

`status` compares Stripe's own balance (available plus pending) with what Rastrata knows is in Stripe
and not yet paid out, and explains any difference. `payouts` shows each payout, how it is booked,
whether the transactions Stripe lists for it add up to the exact payout amount, and whether a bank
deposit has been matched to it (`--filter unmatched` lists the ones still waiting). A payout that
does not add up is reported and never booked.

## 6. Post what you have checked

The entries wait in For review, one for each payout (**Transactions > For review**, with **Stripe** chosen in
the account strip). Look at a few payouts (`rastrata inbox show ITEM_ID` lists the transactions each one
is made of), then accept and post the ones the Stripe proposer is sure of:

```sh
rastrata inbox accept --provider=stripe --proposer=stripe --min-confidence=100
rastrata inbox post --provider=stripe
```

Bank deposits you import from your statements are then matched to the payouts (For review proposes
clearing Stripe payouts on the way); accept those the same way. Payouts of the same amount are paired with
their deposits one to one, the closest dates first, and each proposal names its payout and says how it
was chosen; one with a doubt (another transaction of that amount is just as close) is proposed at a lower
confidence, so a bulk accept at 90 or more leaves it for you to look at. A payout is matched once its
deposit is accepted; one that should have arrived days ago and has no deposit is reported as overdue.

## When it stops

| Code | Meaning | What to do |
| --- | --- | --- |
| `stripe_account_removed` | An account Stripe used was closed or deleted | Step 4: choose where that money goes now |
| `stripe_key_missing` | No key found | Step 2 |
| `stripe_key_from_environment` | A key was pasted while `RASTRATA_STRIPE_KEY` is set | Change the variable, or remove it and start Rastrata again |
| `stripe_key_unusable` | The key or its file is unusable | Fix what the message says |
| `stripe_key_rejected` | Stripe refused the key | Create a new restricted key |
| `stripe_permission_denied` | The key lacks a read permission | Add the one Stripe names (an account with top-ups or transfers needs Read for those too, because each movement's source is read with it) |
| `stripe_account_changed` | The key is for a different Stripe account | Use the original account's key |
| `stripe_mode_changed` | The key is for live mode and the books hold test mode, or the other way round | Use a key of the same mode |
| `stripe_rate_limited`, `stripe_unavailable` | Stripe is busy or down | Wait, then sync again |

A sync that stops partway resumes from the last page it applied. A payout is booked whole or not at
all, so a stop never leaves half a payout.
