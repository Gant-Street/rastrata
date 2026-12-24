# Stripe payouts and fees

Rastrata books each automatic Stripe payout as one balanced double-entry journal that breaks out gross sales, sales tax, refunds, disputes, and processing fees. Every underlying Stripe balance transaction is archived as supporting evidence so your Profit and Loss shows true revenue and fees while your bank deposits reconcile to `$0.00`.

To enable syncing, see [Connect Stripe](../how-to/connect-stripe.md).
<!-- help: hosted -->
To sync with a restricted API key instead, see [Connect Stripe with an API key](../how-to/book-stripe-in-a-hosted-workspace.md).
<!-- help: end -->
<!-- help: skip -->
Implementation notes: the internal engineering notes.

Rastrata records and reports figures; it does not calculate or file sales tax.
<!-- help: end -->

All sales tax figures come directly from what Stripe reports.

## One journal entry per payout

Stripe deposits net payouts into your bank account (gross sales minus fees, refunds, and disputes). Recording a bank deposit directly as revenue understates both sales and fees.

Instead, Rastrata follows the standard payout-accounting model:

- **One journal entry per payout** aggregates all underlying charges, fees, refunds, disputes, and reported sales tax by account.
- **Full evidence retained:** Every individual Stripe balance transaction (`charge`, `refund`, `dispute`, `fee`, and other reporting categories) is imported and linked to its payout in **For review** so you can inspect the exact breakdown without duplicating entries.
- **A count you can check:** Each payout entry records how many Stripe transactions it covers.

<!-- help: skip -->
Keeping one entry per payout rather than one per charge also keeps the ledger compact (~250 payout entries per year instead of 2,000+ charge entries) while preserving full auditability (scale record).
<!-- help: end -->

## Account mapping

Rastrata maps Stripe activity to eight chart roles. The online business template tags these accounts automatically. Where your chart has no account for a role, Rastrata makes one with a plain name rather than ask, and you can change where any role goes on the Stripe settings page.

| Role | Account type | Purpose |
| --- | --- | --- |
| Payouts on the way (`payouts.in-transit`) | Asset | Clearing account for payouts sent by Stripe and not yet matched to a bank deposit |
| Sales (`revenue.sales`) | Income | Gross sales excluding sales tax |
| Sales tax payable (`tax.sales`) | Liability | Sales tax reported by Stripe |
| Refunds (`refunds`) | Contra-income | Customer refunds (reduces net revenue) |
| Chargebacks (`chargebacks`) | Expense | Lost disputed amounts |
| Stripe fees (`stripe.fees`) | Expense | Processing fees, network costs, dispute fees, and fee taxes |
| Other Stripe adjustments (`stripe.adjustments`) | Expense or income | Optional account for reserves, top-ups, and miscellaneous adjustments |
| Stripe balance (`stripe.balance`) | Asset | Account used for manual payouts that require manual categorization |

Stripe, Stripe sales, Stripe fees and Stripe payouts on the way are made the first time Stripe is read, and Sales tax collected, Disputes and Other Stripe adjustments the first time a payout needs one. A book set up with **I take payments through Stripe** already has **Stripe** and **Stripe payouts on the way**, under the same names, and Stripe uses them. Refunds are booked against sales unless you choose an account for them. Making an account posts nothing. If an account Stripe uses is closed or deleted, Rastrata stops reading and asks where that money goes now, because the account was your choice.

## Example payout entry

Suppose a $93.31 payout arrives on March 9. It covers two $20.00 sales, a $20.00 sale with $1.65 sales tax ($21.65 charged), a $42.00 sale, a $5.00 refund and $5.34 in Stripe fees:

| Account | Debit | Credit |
| --- | --- | --- |
| Stripe payouts on the way | 93.31 | |
| Sales | | 102.00 |
| Sales tax payable | | 1.65 |
| Refunds | 5.00 | |
| Stripe fees | 5.34 | |

Lost disputes and dispute fees appear in the same entry under **Chargebacks** and **Stripe fees**.

When the `$93.31` deposit hits your checking account, Rastrata suggests a clearing entry:

| Account | Debit | Credit |
| --- | --- | --- |
| Checking | 93.31 | |
| Stripe payouts on the way | | 93.31 |

After clearing, **Stripe payouts on the way** holds only payouts still on their way between Stripe and your bank. On **Accounts** and on the balance sheet it is listed under **Stripe**, so Stripe reads as one place; the books keep both accounts.

## What a payout is called

A payout is named by what it carried, so the payout above reads **Stripe payout, 4 sales and 1 refund** in For review, Transactions and the ledger. Its bank deposit is named by where the money went: **Stripe payout to Checking**. Payouts brought in by an earlier version read the same way, and what was stored for them is not changed. Stripe's own payout ID stays with each entry for agents and the CLI.

## Cent-exact verification

Before queuing a payout, Rastrata sums the `net` amount of every balance transaction in that payout and checks that it matches the payout total to the exact cent.

- If the sum differs from the payout amount, Rastrata flags the exact difference and holds the payout.
- If a transaction amount cannot be split cleanly, Rastrata marks the payout unusable rather than rounding.
- Unsettled funds still sitting in Stripe (available plus pending) remain off the books until paid out and are compared against Stripe's reported balance on every sync.

## Payouts held for manual review

Rastrata holds a payout without guessing when:

- **Manual payout:** Stripe does not itemize manual payouts, so they appear on **Stripe balance** for manual categorization.
- **Foreign currency:** Payouts outside your book's currency are held without conversion.
- **In-progress itemization:** Stripe has not finished this payout yet. Rastrata tries again on the next sync.
- **Unmapped adjustments:** Payouts containing top-ups, reserves, or adjustments wait until you assign an **Other Stripe adjustments** account.

## Matching payouts to bank deposits

Rastrata matches each payout to its bank deposit by exact amount within the arrival date window (two days by default) and proposes the clearing entry in **For review**.

When multiple daily payouts share the exact same net amount, Rastrata performs a global one-to-one minimum-lag match across the book, breaking ties chronologically. If an unmatched deposit is equally close, Rastrata lowers match confidence and flags the deposit for manual review.

Payouts whose arrival window has passed without a matching bank deposit are marked **overdue** on the Stripe settings page.

## Entry dates and accounting basis

Each payout entry is dated on its Stripe **arrival date** (UTC). On cash basis, revenue is recorded when payouts arrive. On accrual basis, payouts arriving at the start of a month may include charges from the last days of the prior month; automatic month-end payout splitting is not yet supported.

## Limitations

- **Sales tax:** Uses only tax amounts explicitly reported by Stripe on Checkout Sessions or Invoices matching the charge. Partial refunds of taxed sales are booked fully to **Refunds**; adjust sales tax manually if needed.
- **No month-end accrual splitting** or deferred subscription revenue recognition.
- **Single currency:** Foreign-currency payouts and FX gain/loss tracking are not supported.
- **Unsupported Stripe products:** Stripe Connect platform transfers/application fees, Issuing, Treasury, and Climate activity are not automatically booked.
- **No sales tax filing:** Rastrata tracks collected sales tax as a liability; you or your accountant remit and file.
