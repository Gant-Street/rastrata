import { expect, test, type APIRequestContext, type Page } from "./support/playwright";

/** Moving between the application's pages never loads the document again: the header and what the
 * page holds stay, and only the screen changes. That includes the same page with another query (Reports while a
 * report is open, Transactions while a view of it is), which the shell makes again from the new address. A load
 * here draws the whole application again from nothing, so the shell that was on the page before the click is
 * gone after one: the tests hold on to it and check it is still there. */
test.describe.configure({ mode: "serial" });

const version = "rastrata-application-v1";

async function call(request: APIRequestContext, name: string, input: unknown): Promise<unknown> {
  const response = await request.post(`/v1/${name}`, {
    data: { version, bookId: "local-book", input, operationId: crypto.randomUUID() },
  });
  expect(response.ok(), `${name}: ${await response.text()}`).toBe(true);
  return (await response.json()).data;
}

/** The shell on the page now; after a move inside the application it is the same element. */
const shellNow = (): Element => {
  const shell = document.querySelector(".app-shell");
  if (!shell) throw new Error("the application is not on the page");
  return shell;
};

const headerLink = (page: Page, name: string) =>
  page.locator("header.app-header").getByRole("link", { name, exact: true });

test("a book is set up through the API", async ({ request }) => {
  await call(request, "book.setup", {
    name: "Cedar Row Studio",
    currency: "USD",
    fiscalYear: 2026,
    periodModel: "monthly",
    accounts: [
      { code: "1000", name: "Business checking", role: "asset" },
      { code: "3000", name: "Owner's investment", role: "equity" },
      { code: "4000", name: "Sales", role: "income" },
      { code: "6200", name: "Software and subscriptions", role: "expense" },
    ],
  });
});

test("Reports in the header goes from a report back to the list without loading the page", async ({
  page,
}) => {
  await page.goto("/reports?tab=profit-loss");
  await expect(page.getByRole("heading", { level: 1, name: "Profit and loss" })).toBeVisible();
  const shell = shellNow();

  await headerLink(page, "Reports").click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByRole("heading", { level: 2, name: "Statements" })).toBeVisible();
  expect(shell.isConnected).toBe(true);

  // A report from the list: the same page with another query, still without a load.
  await page.locator("main").getByRole("link", { name: "Balance sheet", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Balance sheet" })).toBeVisible();
  await expect(page).toHaveURL(/\/reports\?tab=balance-sheet/);
  expect(shell.isConnected).toBe(true);

  // Back is a move inside the application too: the list again.
  await page.goBack();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByRole("heading", { level: 2, name: "Statements" })).toBeVisible();
  expect(shell.isConnected).toBe(true);
});

test("Transactions in the header leaves a view of the page for its first view, made again from the address", async ({
  page,
}) => {
  await page.goto("/inbox?tab=excluded");
  const views = page.locator("main");
  await expect(views.getByRole("link", { name: /^Excluded/ })).toBeVisible();
  const shell = shellNow();

  await headerLink(page, "Transactions").click();
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(views.getByRole("link", { name: /^For review/ })).toBeVisible();
  // The screen read its view from the new address: the excluded view is not offered when it is not shown.
  await expect(views.getByRole("link", { name: /^Excluded/ })).toHaveCount(0);
  expect(shell.isConnected).toBe(true);
});

test("a link drawn by a shared component moves inside the application", async ({ page }) => {
  await page.goto("/accounts");
  const main = page.locator("main");
  // The chart is the shared ChartGroups, whose account names are its own links (UiLink), not the page's.
  const account = main.getByRole("link", { name: "Business checking", exact: true });
  const assets = main.getByRole("button", { name: /^Assets/ });
  await expect(assets).toBeVisible();
  if (!(await account.isVisible())) await assets.click();
  await expect(account).toBeVisible();
  const shell = shellNow();

  await account.click();
  await expect(page).toHaveURL(/\/ledger\?accountId=/);
  await expect(page.getByRole("heading", { level: 1, name: "Business checking" })).toBeVisible();
  expect(shell.isConnected).toBe(true);
});

test("returning to Transactions, All, and Accounts paints immediately from held memory with no skeleton", async ({
  page,
}) => {
  await page.goto("/inbox");
  await expect(page.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();
  await expect(page.locator(".rt-inbox-empty")).toBeVisible();
  const shell = shellNow();

  // Visit All and Accounts once to warm held memory.
  await page.locator("main").getByRole("link", { name: "All", exact: true }).click();
  await expect(page).toHaveURL(/\/journal$/);
  await expect(page.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();
  await expect(page.locator(".rt-page-skeleton")).toHaveCount(0);

  await headerLink(page, "Accounts").click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  await expect(page.locator(".rt-accounts-section").first()).toBeVisible();

  // Return to Transactions (/inbox): Frame 0 must render content with zero skeleton flash.
  await headerLink(page, "Transactions").click();
  await expect(page).toHaveURL(/\/inbox$/);
  expect(document.querySelector(".rt-page-skeleton")).toBeNull();
  expect(document.querySelector(".rt-inbox-empty")).not.toBeNull();

  // Return to All (/journal): Frame 0 must render with zero skeleton flash.
  await page.locator("main").getByRole("link", { name: "All", exact: true }).click();
  await expect(page).toHaveURL(/\/journal$/);
  expect(document.querySelector(".rt-page-skeleton")).toBeNull();

  // Return to Accounts (/accounts): Frame 0 must render with zero skeleton flash.
  await headerLink(page, "Accounts").click();
  await expect(page).toHaveURL(/\/accounts$/);
  expect(document.querySelector(".rt-page-skeleton")).toBeNull();
  expect(document.querySelector(".rt-accounts-section")).not.toBeNull();
  expect(shell.isConnected).toBe(true);
});
