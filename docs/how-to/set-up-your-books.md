# Set up your books

Start a new book by picking your business name, entity type, and accounting method. Rastrata builds a starting chart of accounts for you, and you can edit any account later.

## In the web app

When you add a business, the setup flow walks through four quick choices:

1. **Business name and currency.** The name printed on your financial statements and tax reports. You can't change the currency later.
2. **Type of business.** Pick the template that matches your US tax return:
   - **Sole proprietor or single-member LLC** (Schedule C, Form 1040)
   - **S corporation** (Form 1120-S)
   - **Partnership or multi-member LLC** (Form 1065)
   - **Other business** (standard chart with no US tax form lines)

   Check **I take payments through Stripe** to include accounts for your Stripe balance, payouts, fees, refunds, disputes, and sales tax.
3. **Accounting method.** Pick **Cash** (counts money when it enters or leaves your bank; the default for most small businesses) or **Accrual** (counts income when earned and expenses when owed). Accounting method cannot be changed after creation; if you are not sure, check last year's tax return or ask your CPA.
4. **Review and create.** Confirm your choices, inspect the starting chart of accounts if you want, and select **Set up my books**.

Your bank and credit card accounts do not need to be typed in ahead of time. Rastrata creates each one automatically when you [connect your bank](connect-your-bank.md) or [import a statement](import-a-bank-statement.md).

## Next steps

Once your books are set up:

- **Connect your bank, card, Stripe, or Ramp** under **Accounts** (or **Settings → Banks and cards**, **Settings → Stripe**, and **Settings → Ramp**) so transactions flow in automatically.
- **Connect your agent** under **Settings → Agents** if you want Claude, ChatGPT, Claude Code, Codex, or opencode to run your bookkeeping or [bring in past years](move-in-with-your-agent.md).
- **Change fiscal year** under **Settings → Accounting** (click **Change** beside **Fiscal year starts**) before posting your first entry (default is January through December).

To change currency, accounting method, or fiscal year after entries already exist, see [Change accounting method or fiscal year](change-your-books-after-you-have-entries.md).

## Changing tags later

Open **Accounts** to rename, add, or close accounts anytime. Select any account, open its **More actions** menu, and choose **Tax line** (for an income or expense account) or **Cash flow section** (for a balance sheet account) to change it starting from a specific date. Earlier reports keep what was in force before, and every change is logged in the account's history.

## From the command line

You can inspect templates and initialize a book directly from the CLI:

```sh
rastrata templates list
rastrata setup --name "Acme Studio" --template sole-proprietor --add-on online-business --basis cash
rastrata accounts list
```

Use `rastrata tax-lines list` to see available tax lines and `rastrata accounts tag` to update tags from a date.
