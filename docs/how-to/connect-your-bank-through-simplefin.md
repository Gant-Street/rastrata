# Connect your bank through SimpleFIN

For someone who already runs a book in Rastrata and wants the bank's posted transactions to arrive in
[For review](work-through-the-inbox.md) without downloading a statement each time. Statement files keep
working and stay the fallback: [Import a statement](import-a-bank-statement.md) is unchanged, and
it is what you use for any bank this does not cover.

Read the first section before you pay for anything. A bank connection is a convenience bought from other
companies, and whether it works for your bank is something only a search at the Bridge can tell you.

## What you are agreeing to

- **A third party sees your bank data.** The [SimpleFIN Bridge](https://beta-bridge.simplefin.org) is a
  separate, paid service. Your bank is reached through an aggregator it uses (MX), then the Bridge, then
  your copy of Rastrata. The Bridge's pages say your bank login goes to the aggregator and never to its
  own servers, and Rastrata never sees your bank login at all. The Bridge's security page also
  discloses an incident in May 2026, in which a bug let up to 39 of its users see each other's
  transactions for about four hours. Read its privacy and security pages yourself and decide.
- **It costs money.** When this was written (2026-10-04) the Bridge's own pages said $1.50 a month or
  $15.00 a year, plus tax. Check its page for the price today.
- **Whether your bank works depends on the bank.** The Bridge lists the banks it can reach on a public
  page, [Supported institutions](https://beta-bridge.simplefin.org/search-institutions): type part of your
  bank's name and it says whether it is supported. You do not need an account to search. Its coverage is
  the United States and Canada. **Search for your bank before you pay**, and if it is not there, stop
  here and use statement files. A listing is a bank, not a kind of account, and the page says nothing
  about business accounts, which are covered less often than personal ones: only connecting tells you
  whether the account you want can be read. When this was written (2026-10-04) a search for "Chase"
  found Chase Bank and a search for "Rho" found Rho, so for the two banks this page was written for the
  answer was "listed", and still not "works for a business account". Do not assume.
- **It reads, never writes.** Rastrata asks the Bridge for transactions. It cannot move money, post
  anything by itself, or change anything at your bank. A sync queues transactions in For review,
  exactly where a statement import puts them, and you accept and post them as you always do.
- **Only posted transactions come in.** A pending transaction is imported once the bank has posted it:
  nothing says whether a pending item keeps its identity when it posts, and importing one that does not
  would book it twice. Expect a delay of a day or two for some banks.
- **Rastrata is careful with the Bridge's limits.** The Bridge expects about 24 requests a day and
  disables an access that asks too often. Rastrata counts every request, in your book, so a restart
  does not forget, and stops at 20 in any 24 hours. If the Bridge itself asks it to slow down, it stops
  asking for 24 hours.

## 1. Check your bank, then set up the Bridge

At the Bridge: check that your institution is listed (the search page above), create an account, add your bank there (you sign
in to your bank through the Bridge's aggregator, not through Rastrata), and create a **setup token** for
an application. A setup token is one long line of letters and digits. The Bridge's developer guide
(`https://beta-bridge.simplefin.org/info/developers`) describes it; the Bridge's menus and wording may
differ from this page, and the idea is the same.

A setup token **works once**. Rastrata trades it for an access URL and keeps that. Treat the token like
a password anyway: never paste it into a chat, an email or an agent. If you pasted it anywhere else,
disable it at the Bridge and create another.

## 2. Connect it to Rastrata

In the app, open **Settings**, then **Banks and cards**. Paste the setup token into the masked field
and press **Connect**. The field is emptied the moment you press it, and the token is never shown again. **How to
connect**, beside it, opens this page.

From the command line, give the token on standard input or in a file. **Never as an argument**: an
argument is visible to every program on your computer in the process list and is kept in your shell
history, so `--token` is refused with that reason.

```sh
pbpaste | rastrata bankfeed connect          # macOS: the token from the clipboard
rastrata bankfeed connect --token-file token.txt   # or from a file, then delete the file
```

What Rastrata keeps is the **access URL**, in a private file named `simplefin.access` in the data folder
beside your book, readable only by you. It is never shown, logged or returned, and it is **in no
backup and no export**, on purpose: those have more readers than your book should give a credential for
your bank data. The cost is that restoring a backup on another computer brings your links and your
imported transactions but not the connection; connect again there with a new setup token.

## 3. Say where each account goes

Right after you connect, Rastrata asks once where each account the Bridge brought goes in your books, all in one
list. Each one has its answer chosen already where the evidence says which:

- **An account your books already have**, when it is named as your bank names the account, or has the account's
  last four digits in its name, or took this same bank account's transactions before.
- **A new account**, named as your bank names it, when your books have no bank or card account it could be.
  Rastrata makes it for you when you save: a card when the name or the balance says it is one, otherwise a bank
  account.
- **Nothing**, when two of your accounts could be it. Rastrata does not guess: you choose.

Under each answer is the day it is read from: the day after the last transaction already in that account (from a
statement file, say, so nothing comes in twice), and never before your start date (see
[Move from Xero](move-from-xero.md)) or the first day of the fiscal year. Change any answer you want, choose **Skip**
for an account you do not want read at all, and press **Save**. Nothing is read until you do. **Later** leaves each
question in its account's row, where **Save** answers it on its own.

A skipped account stays listed and asks nothing more; **Start reading** in its row's menu asks again. An account
that appears at your bank later asks in its own row and is never read until you answer. An account in a currency
other than your book's can be read, but Rastrata never converts: its transactions wait for you in For review. To
move an account to another account in your books, or start it on another day, use **Change account in books** in
its row's menu; **Stop reading** stops it and keeps what it brought. If you choose a first day that statement files
already cover, the bank says so above its accounts, with a button that starts the day after them.

From the command line:

```sh
rastrata bankfeed status                                 # each account, and where the evidence says it goes
rastrata accounts list                                   # the chart's account ids
rastrata bankfeed link --account "<Bridge account id>" --to <chart account id>   # from the day after what is there
echo '{"accountId": "<Bridge account id>", "skip": true}' | rastrata call bankfeed.link --input -
```

## 4. Sync, then review

Press **Sync now** on the screen, or run `rastrata bankfeed sync`. The first sync reads from each account's
first day, in windows of 45 days, so it can take several steps; the screen counts the new transactions as it
goes. Each window is one of the Bridge's requests, so a first day a year back costs about eight of the day's
twenty, and a first day two years back more than the day allows: Rastrata then stops, says when it may
ask again, and carries on the next day. Choose the first day you actually need. When it finishes, each
account's row says how many of its transactions wait for review, and the number opens them. Accept them as
you would any others ([Work through For review](work-through-the-inbox.md)).

Every later sync reads from five days before where the last one stopped, so a transaction the bank
posts late is still caught, and a transaction already imported is recognised and not queued again.

Stripe is connected on its own page in Settings ([Connect Stripe](connect-stripe.md)). Once it is, Banks and
cards lists it after your banks, as one row, **Stripe balance**, and its menu opens the Stripe page.

If a sync stops with **paused**, do not ask again: either the day's budget is spent (it carries on when a
request frees up) or the Bridge asked Rastrata to slow down (24 hours). The command exits with code 3 and
says when it may be asked again.

## 5. The balance, and reconciling

Each account's row shows what your books hold in it. When the balance the Bridge reports for an account is not
explained by what your books hold, what waits in For review and what was set aside, the bank says by how much,
above its accounts (`rastrata bankfeed status` gives every figure). A difference is normal at first: an opening
balance not yet entered, or a first day after the account started. **A balance from the connection is what the
Bridge says, not your bank's statement.** Reconcile still asks for
the statement's own ending balance ([Reconcile an account](reconcile-an-account.md)); the connection never
stands in for it, and Rastrata never adjusts anything to make the two agree.

A transaction the Bridge sends that cannot be written exactly in cents is **held**, listed on the
screen and not imported. Import that period from a statement file, or add the entry by hand.

## 6. Sync by itself once a day

A new connection syncs once a day by itself. On the screen, **Sync once a day** turns it off or on, with the time
it runs (a minute that is not on the hour is kinder to the Bridge); from the command line it is
`rastrata bankfeed settings --daily false`, or `--daily true --at 07:42`. It runs inside the installed Rastrata
service only (a copy you started for development does not run it, and the screen says so), uses the same request
budget as pressing the button, never posts anything, and tries at most twice a day: the second time only after the
Bridge could not be reached, two hours later. A computer that was asleep at the chosen time syncs when it wakes.
When the Bridge has refused the access, it does not try again by itself: that needs you.

## 7. When something needs you

What needs you is said at the top of the page, with which bank and where to go; Home says only that your
bank connection needs attention, in its own **Needs you** list, with a link here. The common ones:

| It says | What it means and what to do |
| --- | --- |
| That is not a SimpleFIN setup token | Copy all of the token, with nothing before or after it |
| The token points to a server that is not SimpleFIN Bridge | It did not come from the Bridge: do not use it |
| The token does not exist or has already been used | A token works once. Disable it at the Bridge and create a new one |
| A bank needs you to sign in again | The bank is asking for your login. Reconnect it at the Bridge; Rastrata cannot do it for you and never sees the login |
| SimpleFIN Bridge refused the connection | It was revoked or disabled (an access that asks too often is disabled). Create a new setup token and connect again |
| SimpleFIN Bridge asked Rastrata to slow down | Nothing is asked for 24 hours, then it carries on by itself |
| Some transactions were not imported | They could not be read exactly. Use a statement file for that period |
| The connection is not saved on this computer | A restored backup or a copied book does not carry it. Connect again with a new token |
| The connection is out of date | Your bank was not read for a few days. Sync again, and if that does not work, look at your bank at the Bridge |

## Stopping

**Disconnect**, in the page's menu, or `rastrata bankfeed disconnect --yes`, deletes the saved access URL.
Imported transactions, your links and how far each account was read are kept, so connecting again with a new
token carries on from there. It does not tell the Bridge: to stop the access working, disable it in
your Bridge account too, and cancel the subscription there if you are done with it.

## What it does not do

It does not post, match a transaction from the connection against one from a statement, convert currencies, import pending
transactions, read investment holdings, or let an agent connect or disconnect (an agent can check the status, put an
account where you said it goes, skip one you said to leave, and sync).
<!-- help: skip -->
How this was built and
checked, and what is still open, is in the bank feed lane's record.
<!-- help: end -->
