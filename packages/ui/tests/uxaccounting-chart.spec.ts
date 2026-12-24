import { expect, type Page, test } from "@playwright/test";
import { pick } from "./support/pick";
import { shown } from "./support/shown";

/** Accounts (Lanes/UXAccounting/Chart of accounts): the bank and card accounts as rows, then the chart
 * with type tabs (All, Assets, Liabilities, Equity, Income, Expenses, and Closed when present). "New account"
 * and "Edit account" are drawers whose footer says what saving will do. */
const story = (name: string) =>
  `/iframe.html?id=lanes-uxaccounting-chart-of-accounts--${name}&viewMode=story`;

const group = (page: Page, id: string) => page.locator(`.rt-chart-group[data-group="${id}"]`);
const tab = (page: Page, name: string | RegExp) => page.getByRole("tab", { name });
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("a bank or card account is a row: its name, its statement balance and its balance at the edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(story("default"));
  const bankSection = page.getByRole("region", { name: "Banks and cards" });
  const rows = bankSection.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(bankSection.locator(".rt-bank-group-label")).toHaveText([
    /^Cash and banks \(1\)$/,
    /^Credit cards \(1\)$/,
    /^Payments \(1\)$/,
  ]);
  await expect(bankSection.locator(".rt-bank-group-total")).toHaveText(["20,729.65", "1,250.00"]);
  const checking = rows.nth(0);
  await expect(checking.getByRole("link", { name: "Business checking" })).toHaveAttribute(
    "href",
    "#account-acc_1000",
  );
  await expect(checking.locator(".rt-bank-row-line .rt-bank-row-said").first()).toHaveText(
    "Statement balance 21,004.15 on Mar 20, 2026",
  );
  await expect(checking.locator(".rt-bank-row-line .rt-bank-row-waiting")).toHaveText(
    "8 to review",
  );
  // "to review" sits cleanly on its own line below the statement balance (the fixture's balance is a statement's, so it is named for what it is).
  const saidBox = await checking.locator(".rt-bank-row-said").first().boundingBox();
  const waitBox = await checking.locator(".rt-bank-row-line .rt-bank-row-waiting").boundingBox();
  expect(waitBox?.y).toBeGreaterThanOrEqual((saidBox?.y ?? 0) + (saidBox?.height ?? 0) - 1);
  await expect(checking.locator(".rt-acct-mark")).toHaveAttribute("data-mark-variant", "cash");
  await expect(rows.nth(1).locator(".rt-acct-mark")).toHaveAttribute("data-mark-variant", "card");
  await expect(rows.nth(2).locator(".rt-acct-mark")).toHaveAttribute("data-mark-variant", "stripe");
  await expect(checking.locator(".rt-bank-row-balance")).toHaveText("20,729.65");
  // The balance ends at the right edge, in the same column as its group's total and the chart's balances.
  const balanceBox = await checking.locator(".rt-bank-row-balance").boundingBox();
  const totalBox = await bankSection.locator(".rt-bank-group-total").first().boundingBox();
  expect(
    Math.abs(
      (balanceBox?.x ?? 0) + (balanceBox?.width ?? 0) - (totalBox?.x ?? 0) - (totalBox?.width ?? 0),
    ),
  ).toBeLessThan(2);
  // The row has no button: its name opens the account's register, where it is reconciled.
  await expect(checking.getByRole("button")).toHaveCount(0);
  // A card that owes money displays its positive liability figure (matching Chart of accounts → Liabilities).
  await expect(rows.nth(1).locator(".rt-bank-row-balance")).toHaveText("1,250.00");
  await expect(rows.nth(1).locator(".rt-bank-row-line")).toHaveText("Balance owed");
  // Stripe, not connected: it says so, has no figure, and its one control is the way in.
  await expect(rows.nth(2)).toContainText("Not connected");
  await expect(rows.nth(2).getByRole("link", { name: "Connect Stripe" })).toHaveAttribute(
    "href",
    "#connect-stripe",
  );
  await expect(rows.nth(2).getByRole("button")).toHaveCount(0);
});

test("Accounts always lists every open bank account including zero-balance ones, with no hide menu", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(story("with-zero-balance"));
  const bankSection = page.getByRole("region", { name: "Banks and cards" });
  const rows = bankSection.getByRole("listitem");
  await expect(rows).toHaveCount(4);
  await expect(bankSection.getByText(/zero balance/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "View" })).toHaveCount(0);
  const reserve = rows.filter({ hasText: "Reserve Account 4425" });
  await expect(reserve.locator(".rt-bank-row-balance")).toHaveAttribute("data-zero", "");
});

test("the chart uses type tabs, shows all active accounts directly, and puts closed accounts in Closed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(story("default"));
  await expect(page.getByRole("tablist", { name: "Account types" })).toBeVisible();
  await expect(tab(page, "All")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab")).toHaveText([
    /^All/,
    /^Assets/,
    /^Liabilities/,
    /^Equity/,
    /^Income/,
    /^Expenses/,
    /^Closed/,
  ]);
  await expect(page.locator(".rt-chart-group-head")).toHaveCount(5);
  await expect(page.locator(".rt-chart-group-name")).toHaveText([
    /^Assets \(4\)/,
    /^Liabilities \(1\)/,
    /^Equity \(2\)/,
    /^Income \(1\)/,
    /^Expenses \(3\)/,
  ]);
  await expect(group(page, "asset").locator(".rt-chart-group-total")).toHaveText("20,120.50");
  // All active accounts — including zero-balance ones — are immediately visible with no hidden footer.
  await expect(page.getByRole("link", { name: "Business savings" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Other expenses" })).toBeVisible();
  await expect(page.locator(".rt-chart-group-rest")).toHaveCount(0);
  await expect(page.getByText(/more with nothing in them/i)).toHaveCount(0);
  // Closed accounts are kept out of active tabs until Closed is picked.
  await expect(page.getByRole("link", { name: "Old account" })).toHaveCount(0);
  // Zero-balance active rows mute their $0.00 figure.
  const zeroRow = group(page, "expense").getByRole("row").filter({ hasText: "Other expenses" });
  await expect(zeroRow.locator("td.amount")).toHaveAttribute("data-zero", "");
  // Clicking a type tab filters to that kind only.
  await tab(page, "Expenses").click();
  await expect(tab(page, "Expenses")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".rt-chart-group-head")).toHaveCount(1);
  await expect(group(page, "expense").getByRole("row")).toHaveCount(4);
  // Clicking Closed shows closed accounts with a Closed label.
  await tab(page, "Closed").click();
  await expect(page.getByRole("link", { name: "Old account" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Old account" })).toContainText("Closed");
  // No code, type or tax line column, and no switch for more columns.
  await expect(page.getByRole("columnheader", { name: /Code|Type|Tax line/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

test("sub-accounts appear directly under their parent and are indented, even in a new book", async ({
  page,
}) => {
  await page.goto(story("default"));
  const expenses = group(page, "expense");
  const linksInOrder = expenses.getByRole("link");
  await expect(linksInOrder).toHaveText([
    "Software and subscriptions",
    "Cloud hosting",
    "Other expenses",
  ]);
  const child = expenses.locator(".rt-chart-group-account").filter({ hasText: "Cloud hosting" });
  await expect(child).toHaveAttribute("data-depth", "1");
  // A new book still shows all active accounts directly with zero balances muted.
  await page.goto(story("new-book"));
  await expect(group(page, "equity").getByRole("row")).toHaveCount(3);
  await expect(page.locator(".rt-chart-group-rest")).toHaveCount(0);
});

test("a row is a name and a balance: the name opens the account, and nothing else is on the row", async ({
  page,
}) => {
  await page.goto(story("every-kind-open"));
  const link = page
    .locator(".rt-chart-groups")
    .getByRole("link", { name: "Business checking", exact: true });
  await expect(link).toHaveAttribute("href", /\/ledger\?accountId=acct-1000$/);
  // An account is renamed, closed, watched and tagged on its own page: the chart has no menu on a row.
  await expect(
    page.locator(".rt-chart-groups").getByRole("button", { name: /^Actions for/ }),
  ).toHaveCount(0);
  const row = page.getByRole("row").filter({ hasText: "Software and subscriptions" });
  await expect(row.getByRole("link")).toHaveCount(1);
  await expect(row.getByRole("button")).toHaveCount(0);
  await expect(row.getByRole("cell")).toHaveText(["19.00"]);
});

test("a search finds matches across every type including closed accounts, and clearing restores the tab", async ({
  page,
}) => {
  await page.goto(story("default"));
  await tab(page, "Assets").click();
  await expect(page.locator(".rt-chart-group-head")).toHaveCount(1);
  await page.getByRole("searchbox", { name: "Search accounts" }).fill("old");
  // Search bypasses the active tab and finds closed accounts too.
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.locator(".rt-chart-group-head")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Old account" })).toBeVisible();
  // By its code, and by the words of its tax line.
  await page.getByRole("searchbox", { name: "Search accounts" }).fill("1010");
  await expect(page.getByRole("link", { name: "Business savings" })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search accounts" }).fill("gross receipts");
  await expect(page.locator(".rt-chart-groups").getByRole("link")).toHaveText(["Sales"]);
  await page.getByRole("searchbox", { name: "Search accounts" }).fill("zzz");
  await expect(page.getByRole("status").filter({ hasText: "No accounts match" })).toBeVisible();
  // Clearing the search returns to the previously chosen tab.
  await page.getByRole("searchbox", { name: "Search accounts" }).fill("");
  await expect(tab(page, "Assets")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".rt-chart-group-head")).toHaveCount(1);
});

test("the new account drawer asks a name, a type and a code, offers the code, and says what it will do", async ({
  page,
}) => {
  await page.goto(story("new-account-drawer-open"));
  const dialog = page.getByRole("dialog", { name: "New account" });
  await expect(dialog).toBeVisible();
  // It opens on the name, offering the next free code.
  await expect(dialog.getByRole("textbox", { name: /^Name/ })).toBeFocused();
  const code = dialog.getByRole("textbox", { name: /^Code/ });
  await expect(code).toHaveValue("6300");
  // The type changes the code offered, until a code has been typed.
  await pick(page, dialog.getByLabel("Type"), { value: "bank" });
  await expect(code).toHaveValue("1020");
  await code.fill("1999");
  await pick(page, dialog.getByLabel("Type"), { value: "card" });
  await expect(code).toHaveValue("1999");
  // Advanced holds the rest, closed until it is asked for.
  await expect(dialog.getByRole("combobox", { name: "Parent account" })).toBeHidden();
  await dialog.getByRole("button", { name: "Advanced" }).click();
  await expect(dialog.getByRole("combobox", { name: "Parent account" })).toBeVisible();
  await expect(dialog.getByLabel(/^Starts on/)).toHaveValue(shown.dateBox("2026-03-21"));
});

test("a missing name or a taken code is said beside its field, and the cursor goes to it", async ({
  page,
}) => {
  await page.goto(story("new-account-empty"));
  const dialog = page.getByRole("dialog", { name: "New account" });
  await dialog.getByRole("button", { name: "Add account" }).click();
  await expect(dialog).toContainText("Enter a name.");
  await expect(dialog.getByRole("textbox", { name: /^Name/ })).toBeFocused();
  await dialog.getByRole("textbox", { name: /^Name/ }).fill("Software");
  await dialog.getByRole("textbox", { name: /^Code/ }).fill("6200");
  await dialog.getByRole("button", { name: "Add account" }).click();
  await expect(dialog).toContainText("6200 is already used by Software and subscriptions.");
  await expect(dialog.getByRole("textbox", { name: /^Code/ })).toBeFocused();
});

test("Enter in the name adds the account, Escape closes the drawer and focus goes back", async ({
  page,
}) => {
  await page.goto(story("new-account-drawer-open"));
  const dialog = page.getByRole("dialog", { name: "New account" });
  await dialog.getByRole("textbox", { name: /^Name/ }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("status").filter({ hasText: "Adding 6300 Software in this preview." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New account" }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "New account" })).toBeFocused();
});

test("a warning is read before the account is added, and the form stays open to fix it", async ({
  page,
}) => {
  await page.goto(story("new-account-warning"));
  const dialog = page.getByRole("dialog", { name: "New account" });
  await expect(dialog.getByText("Check before you add")).toBeVisible();
  await expect(dialog).toContainText("already closed");
  // The warning is about the start date: Advanced is open on it, and every field can be changed.
  await expect(dialog.getByRole("textbox", { name: /Starts on/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Add anyway" })).toBeEnabled();
  await dialog.getByRole("textbox", { name: /^Name/ }).fill("Software and apps");
  await expect(dialog.getByText("Check before you add")).toBeHidden();
  await expect(dialog.getByRole("button", { name: "Add account" })).toBeEnabled();
});

test("a refused code is said on its field, and adding waits until it changes", async ({ page }) => {
  await page.goto(story("new-account-refused"));
  const dialog = page.getByRole("dialog", { name: "New account" });
  const code = dialog.getByRole("textbox", { name: /^Code/ });
  await expect(code).toHaveAttribute("aria-invalid", "true");
  await expect(code).toBeFocused();
  await expect(dialog).toContainText("6200 is already used. Choose another code.");
  await expect(dialog.getByRole("button", { name: "Add anyway" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Add account" })).toBeDisabled();
  await code.fill("6250");
  await expect(dialog.getByRole("button", { name: "Add account" })).toBeEnabled();
});

test("a refused start date opens Advanced and is said on the date", async ({ page }) => {
  await page.goto(story("new-account-date-refused"));
  const dialog = page.getByRole("dialog", { name: "New account" });
  const date = dialog.getByRole("textbox", { name: /Starts on/ });
  await expect(date).toBeVisible();
  await expect(date).toHaveAttribute("aria-invalid", "true");
  await expect(dialog).toContainText("March 2026 is closed. Pick a date in an open month.");
  await expect(dialog.getByRole("button", { name: "Add account" })).toBeDisabled();
});

test("the edit drawer renames or closes, and says which", async ({ page }) => {
  await page.goto(story("edit-account-drawer-open"));
  const dialog = page.getByRole("dialog", { name: "Edit account" });
  await expect(dialog).toContainText("Rename an account, or close it. Its history stays.");
  await dialog.getByRole("textbox", { name: /^Name/ }).fill("Software and apps");
  await expect(dialog.getByRole("button", { name: "Save changes" })).toBeVisible();
  // Close account sits at the start of the bar and asks once more there before anything is sent.
  await dialog.getByRole("button", { name: "Close account" }).click();
  await expect(dialog.getByRole("button", { name: "Keep it open" })).toBeFocused();
  await expect(dialog).toContainText(
    "This renames Software and subscriptions to Software and apps",
  );
  await expect(dialog.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Keep it open" }).click();
  await expect(dialog.getByRole("button", { name: "Save changes" })).toBeVisible();
});

test("on a phone a bank row is two lines, the chart fits, and the drawer fits", async ({
  page,
}) => {
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(story("every-kind-open"));
    await expect(page.locator(".rt-chart-group-head")).toHaveCount(5);
    expect(await fits(page)).toBe(true);
    // The name and the balance on one line, then what the bank says with what waits for review at its right.
    const row = page.getByRole("region", { name: "Banks and cards" }).getByRole("listitem").first();
    const name = await row.locator(".rt-bank-row-name").boundingBox();
    const balance = await row.locator(".rt-bank-row-balance").boundingBox();
    const line = await row.locator(".rt-bank-row-line").boundingBox();
    const review = await row.locator(".rt-bank-row-review").boundingBox();
    expect(Math.abs((name?.y ?? 0) - (balance?.y ?? 99))).toBeLessThan(6);
    expect(line?.y).toBeGreaterThan((name?.y ?? 0) + (name?.height ?? 0) - 1);
    expect(Math.abs((line?.y ?? 0) - (review?.y ?? 99))).toBeLessThan(6);
    await expect(row.getByRole("button")).toHaveCount(0);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(story("new-account-drawer-open"));
  expect(await fits(page)).toBe(true);
  await expect(
    page.getByRole("dialog", { name: "New account" }).getByRole("button", { name: "Add account" }),
  ).toBeVisible();
});
