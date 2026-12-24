import { expect, test } from "@playwright/test";

/** An account's page (Lanes/UXAccounting/Account register): what an account's name on Accounts opens. */
const story = (name: string) =>
  `/iframe.html?id=lanes-uxaccounting-account-register--${name}&viewMode=story`;

test("a bank account reads Date, Description, Account, Spent, Received, Balance and Reconciled, with the balance before and the totals", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(story("default"));
  const table = page.getByRole("table", { name: "Transactions of Business checking" });
  await expect(table.getByRole("columnheader")).toHaveText([
    "Date",
    "Description",
    "Account",
    "Spent",
    "Received",
    "Balance",
    "Reconciled",
  ]);
  await expect(table.getByRole("row", { name: /Balance before this period/ })).toContainText(
    "0.00",
  );
  await expect(table.getByRole("row", { name: /Totals for this period/ })).toContainText(
    "13,543.88",
  );
  await expect(table.getByRole("row", { name: /Totals for this period/ })).toContainText(
    "13,188.72",
  );
  // What was spent is the credit and what was received the debit: the totals sit under their own headings.
  const totals = table.getByRole("row", { name: /Totals for this period/ }).getByRole("cell");
  await expect(totals).toHaveText(["355.16", "13,543.88", "13,188.72", ""]);
  // One line under the name says what the books hold and what the bank says; pending items are an action button.
  await expect(page.getByText(/13,188\.72 in your books/)).toBeVisible();
  await expect(page.getByText(/Bank says 13,139\.96/)).toBeVisible();
  const reviewLink = page.getByRole("link", { name: "Review 2 transactions" });
  await expect(reviewLink).toHaveAttribute("href", "/inbox?account=acc_1000");
  await expect(reviewLink).toHaveAttribute("data-variant", "primary");
  await expect(page.getByRole("button", { name: "Reconcile" })).toHaveAttribute(
    "data-variant",
    "secondary",
  );
  await expect(page.getByText(/2 to review/)).toHaveCount(0);
  await expect(
    page.getByText(/Balance at the end of this period|carries on from the start/),
  ).toHaveCount(0);
  // Nothing scrolls sideways at desktop width.
  const region = page.getByRole("region", { name: /^Transactions of Business checking, scroll/ });
  const size = await region.evaluate((element) => ({
    scroll: element.scrollWidth,
    client: element.clientWidth,
  }));
  expect(size.scroll).toBeLessThanOrEqual(size.client);
});

test("a line is blank where there is no amount, leads to its entry, and a reversal reads in words", async ({
  page,
}) => {
  await page.goto(story("default"));
  const line = page.getByRole("row").filter({ hasText: "LINEAR ORBIT" });
  // A payment: Spent has its amount and Received is empty, not 0.00.
  await expect(line.getByRole("cell").nth(2)).toHaveText("19.00");
  await expect(line.getByRole("cell").nth(3)).toHaveText("");
  // The entry's number is on the entry's page: the list has no column of numbers.
  await expect(line).not.toContainText("No. 2");
  await expect(line.getByRole("link", { name: "LINEAR ORBIT" })).toHaveAttribute(
    "href",
    "/journal/journal-2",
  );
  const reversal = page.getByRole("row").filter({ hasText: "Entered twice by mistake" }).last();
  await expect(reversal).toContainText("Reversal: Entered twice by mistake");
  await expect(reversal).not.toContainText("No. 6");
  await expect(page.getByRole("row").filter({ hasText: "Wrong account" })).toContainText(
    "Reversal: Wrong account",
  );
  await expect(page.getByRole("table")).not.toContainText(
    /[0-9a-f]{8}-[0-9a-f]{4}-|source-[0-9a-f]{8}/,
  );
});

test("each line says the account on its other side in grey, Split for several, and a reconciled line has a check mark at the right edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(story("default"));
  const row = (text: string) => page.getByRole("row").filter({ hasText: text }).first();
  const status = (text: string) => row(text).locator('[data-cell="status"]');
  await expect(row("LINEAR ORBIT").getByRole("cell").nth(1)).toHaveText(
    "Software and subscriptions",
  );
  // The account is grey beside the description in ink.
  const colour = (cell: import("@playwright/test").Locator) =>
    cell.evaluate((element) => getComputedStyle(element).color);
  expect(await colour(row("LINEAR ORBIT").locator('[data-cell="account"]'))).not.toBe(
    await colour(row("LINEAR ORBIT").getByRole("rowheader")),
  );
  // A line on a finished reconciliation has a check mark in the last column, which says its word to a screen
  // reader; the check after the description is for a phone only.
  await expect(status("LINEAR ORBIT")).toHaveText("Reconciled");
  await expect(status("LINEAR ORBIT").locator("svg")).toBeVisible();
  await expect(row("LINEAR ORBIT").locator(".rt-account-register-check-inline")).toBeHidden();
  // A line ticked on the reconciliation in progress is not marked until it is finished, nor is one on none.
  await expect(status("Stripe payout")).toHaveText("");
  await expect(status("Tools purchase entered twice")).toHaveText("");
  await expect(page.getByRole("table")).not.toContainText("Cleared");
  // An entry booked to several other accounts says Split; its sheet lists them with their amounts.
  await expect(row("HARBOR SUPPLY CO").getByRole("cell").nth(1)).toHaveText("Split");
  await expect(status("HARBOR SUPPLY CO")).toHaveText("");
  // Nothing is said about the balance before the period.
  const opening = page.getByRole("row", { name: /Balance before this period/ });
  await expect(opening.locator('[data-cell="account"]')).toHaveText("");
  await expect(opening.locator('[data-cell="status"]')).toHaveText("");
  await page.goto(story("split-opened"));
  const sheet = page.getByRole("dialog", { name: "HARBOR SUPPLY CO" });
  await expect(sheet).toContainText("Office supplies");
  await expect(sheet).toContainText("142.40");
  await expect(sheet).toContainText("Tools and equipment");
  await expect(sheet).toContainText("70.00");
});

test("an account that is not a bank or card account says Debit and Credit, from the balance before the period", async ({
  page,
}) => {
  await page.goto(story("fiscal-year-to-date"));
  const table = page.getByRole("table", { name: "Transactions of Software and subscriptions" });
  // An expense account is never reconciled: it has no Reconciled column.
  await expect(table.getByRole("columnheader")).toHaveText([
    "Date",
    "Description",
    "Account",
    "Debit",
    "Credit",
    "Balance",
  ]);
  await expect(table.getByRole("row", { name: /Balance before this period/ })).toContainText(
    "0.00",
  );
  const line = table.getByRole("row").filter({ hasText: "LINEAR ORBIT" });
  await expect(line.getByRole("cell").nth(1)).toHaveText("Business checking");
  await expect(line.getByRole("cell").nth(2)).toHaveText("19.00");
  await expect(line.getByRole("cell").nth(3)).toHaveText("");
});

test("a period with nothing in it says so, and a second page has its pager", async ({ page }) => {
  await page.goto(story("nothing-in-the-period"));
  await expect(page.getByText("No transactions in this period.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Totals for this period/ })).toBeVisible();
  await page.goto(story("second-page"));
  // The balance before the period is said on the first page only.
  await expect(page.getByRole("row", { name: /Balance before this period/ })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Pagination" })).toBeVisible();
  // It is the last page: Next is off, and Previous goes back.
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();
  await page.getByRole("button", { name: "Previous page" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Page 1 in this preview." }),
  ).toBeVisible();
});

test("on a phone each day is a heading, a line is its description and amount over its account and balance, money out has a minus, and nothing scrolls sideways", async ({
  page,
}) => {
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(story("default"));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    // The table does not scroll inside its region either: every figure is on the screen.
    const region = page.getByRole("region", { name: /^Transactions of Business checking/ });
    const size = await region.evaluate((element) => ({
      scroll: element.scrollWidth,
      client: element.clientWidth,
    }));
    expect(size.scroll).toBeLessThanOrEqual(size.client);
    const line = page.getByRole("row").filter({ hasText: "LINEAR ORBIT" });
    const cell = (name: string) => line.locator(`[data-cell="${name}"]`);
    const description = await line.getByRole("rowheader").boundingBox();
    const date = await cell("date").boundingBox();
    const other = await cell("account").boundingBox();
    const spent = await cell("first").boundingBox();
    const balance = await cell("balance").boundingBox();
    // The first line of a day has the day over it, in grey capitals; the next line of the same day does not.
    await expect(cell("date")).toHaveText("Mar 20, 2026");
    expect(await cell("date").evaluate((element) => getComputedStyle(element).textTransform)).toBe(
      "uppercase",
    );
    expect(date?.y ?? 99).toBeLessThan(description?.y ?? 0);
    const sameDay = page.getByRole("row").filter({ hasText: "PERSONAL GROCERY MARKET" });
    expect((await sameDay.locator('[data-cell="date"]').boundingBox())?.height ?? 0).toBeLessThan(
      2,
    );
    // What it was and its amount on one row; the account it went to and the balance after it on the next.
    expect(Math.abs((description?.y ?? 0) - (spent?.y ?? 99))).toBeLessThan(6);
    expect(other?.y).toBeGreaterThan((description?.y ?? 0) + (description?.height ?? 0) - 2);
    expect(Math.abs((other?.y ?? 0) - (balance?.y ?? 99))).toBeLessThan(6);
    // Money out says so by its minus, money in by none, and no figure in a line is named.
    const before = (name: string) =>
      line
        .locator(`[data-cell="${name}"]`)
        .evaluate((element) => getComputedStyle(element, "::before").content);
    expect(await before("first")).toBe('"\u2212"');
    expect(await before("balance")).toBe("none");
    const received = page.getByRole("row").filter({ hasText: "Reversal: Wrong account" });
    expect(
      await received
        .locator('[data-cell="second"]')
        .evaluate((element) => getComputedStyle(element, "::before").content),
    ).toBe("none");
    // The Reconciled column is out of sight: a reconciled line's check mark follows its description, on the
    // line of its last word, and the cell still says its word to a screen reader.
    await expect(line.locator(".rt-account-register-check-inline")).toBeVisible();
    await expect(cell("status")).toHaveText("Reconciled");
    const wrapped = page.getByRole("row").filter({ hasText: "PERSONAL GROCERY MARKET" });
    const last = await wrapped.locator(".rt-account-register-last").boundingBox();
    const check = await wrapped.locator(".rt-account-register-check-inline").boundingBox();
    expect(
      Math.abs(
        (check?.y ?? 0) + (check?.height ?? 0) / 2 - ((last?.y ?? 99) + (last?.height ?? 0) / 2),
      ),
    ).toBeLessThan(4);
    expect(last?.height ?? 99).toBeLessThan(28);
    // The figures keep one right edge: the amount, the balance and the totals.
    const right = (box: { x: number; width: number } | null) => (box?.x ?? 0) + (box?.width ?? 0);
    expect(Math.abs(right(spent) - right(balance))).toBeLessThan(2);
    // The totals are one block: each names its figure on the left and has it on the right, the same size, with a
    // pale rule over the balance.
    const totals = page.getByRole("row", { name: /Totals for this period/ });
    const figures = totals.locator("td[data-label]");
    await expect(figures).toHaveCount(3);
    const sizes = new Set<string>();
    for (const [index, name] of ["Spent", "Received", "Balance"].entries()) {
      const figure = figures.nth(index);
      expect(
        await figure.evaluate((element) => getComputedStyle(element, "::before").content),
      ).toContain(name);
      expect(Math.abs(right(await figure.boundingBox()) - right(balance))).toBeLessThan(2);
      sizes.add(
        await figure
          .locator(".rt-money, span")
          .first()
          .evaluate((element) => getComputedStyle(element).fontSize),
      );
    }
    expect(sizes.size).toBe(1);
    expect(
      await figures.nth(2).evaluate((element) => getComputedStyle(element).borderTopStyle),
    ).toBe("solid");
    // It is still a table to a screen reader.
    await expect(
      page.getByRole("table", { name: "Transactions of Business checking" }),
    ).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Spent" })).toBeAttached();
  }
});

test("on a phone a register with no Account column says each day as a heading too, with the balance under the amount", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(story("stripe-payouts-on-the-way"));
  const lines = page.getByRole("row").filter({ hasText: "Stripe payout" });
  const first = lines.nth(0);
  const second = lines.nth(1);
  const day = await first.getByRole("cell").nth(0).boundingBox();
  const description = await first.getByRole("rowheader").boundingBox();
  const amount = await first.getByRole("cell").nth(1).boundingBox();
  const balance = await first.getByRole("cell").nth(3).boundingBox();
  expect((day?.y ?? 0) + (day?.height ?? 0)).toBeLessThanOrEqual((description?.y ?? 0) + 1);
  expect(Math.abs((description?.y ?? 0) - (amount?.y ?? 99))).toBeLessThan(6);
  expect(balance?.y).toBeGreaterThan((amount?.y ?? 0) + (amount?.height ?? 0) - 2);
  // The second payout of the day says no date of its own.
  expect((await second.getByRole("cell").nth(0).boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);
});
