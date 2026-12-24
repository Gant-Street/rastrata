import { expect, test, type Page } from "@playwright/test";
import axe from "axe-core";
import { pick } from "../support/pick";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

// One fresh book whose chart names Stripe's sales and fees and nothing else of Stripe's, and a stand-in Stripe on
// this machine that serves a fictional month: six payouts, sales tax, a refund, two disputes, an adjustment, a payout
// that failed and one charge in euros. The service has no key in its environment: the person pastes a made-up one on
// the page, the way they would paste a real one, and the service keeps it beside the book. Everything is driven the
// way a person would, and every write goes through the real local API. Stripe itself is never called.
const version = "rastrata-application-v1";
test.describe.configure({ mode: "serial" });

// Built the way the config builds it, so no key-shaped literal is in the repository. The stand-in accepts this one.
const stripeKey = ["rk", "test", "BrowserFlowStandInKey000000"].join("_");
// A key of the right shape that the stand-in does not accept, as Stripe answers one it does not know.
const unknownKey = ["rk", "test", "BrowserFlowSomeoneElses00000"].join("_");

const setup = {
  name: "Stripe Co",
  currency: "USD",
  fiscalYear: 2026,
  periodModel: "monthly",
  accounts: [
    { code: "1000", name: "Checking", role: "asset" },
    { code: "3000", name: "Owner's equity", role: "equity" },
    { code: "4000", name: "Sales", role: "income", tags: { roleKey: "revenue.sales" } },
    { code: "4010", name: "Other sales", role: "income" },
    {
      code: "6025",
      name: "Card processing fees",
      role: "expense",
      tags: { roleKey: "stripe.fees" },
    },
    { code: "6030", name: "Bank fees", role: "expense" },
  ],
};

type Json = Awaited<ReturnType<Response["json"]>>;

async function api(
  request: import("@playwright/test").APIRequestContext,
  name: string,
  input: unknown,
  operationId?: string,
): Promise<Json> {
  const response = await request.post(`/v1/${name}`, {
    data: { version, bookId: "local-book", input, ...(operationId ? { operationId } : {}) },
  });
  const body = await response.json();
  expect(body.ok, JSON.stringify(body.error)).toBe(true);
  return body.data;
}

async function scan(page: Page, label: string) {
  // Each navigation starts a new document, so settle colours on this one: axe reads the colours a
  // theme change is still transitioning through otherwise.
  await page.addStyleTag({
    content: "*,*::before,*::after{transition:none!important;animation:none!important}",
  });
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () =>
    (
      await window.axe.run(document.body, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
      })
    ).violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) })),
  );
  expect(violations, label).toEqual([]);
}

/** The connected account on Settings, Stripe: one block, with where each kind of Stripe money goes folded under it. */
const blockOf = (page: Page) => page.locator("section.rt-stripe-block");
/** The account and its payouts, on Accounts, Stripe payouts. */
const accountOf = (page: Page) => page.locator("section.rt-stripeacct");
const rowsOf = (page: Page) =>
  accountOf(page).getByRole("list", { name: "Stripe payouts" }).getByRole("listitem");
const fold = (page: Page) => blockOf(page).locator("details.rt-stripe-books");
/** One kind of Stripe money in the fold, by the name it is shown with. */
const kindRow = (page: Page, name: string) =>
  fold(page)
    .getByRole("list", { name: "Where Stripe goes in your books" })
    .getByRole("listitem")
    .filter({ has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) });
const openFold = async (page: Page) => {
  if ((await fold(page).getAttribute("open")) === null) await fold(page).locator("summary").click();
  await expect(fold(page)).toHaveAttribute("open", "");
};
/** Stripe on Banks and cards (a person's own computer: the bank connection's page), drawn as a bank is. */
const listedOf = (page: Page) =>
  page.locator("#main").getByRole("region", { name: "Stripe", exact: true });
const keyKept = async (page: Page) =>
  page.evaluate(
    (key) =>
      JSON.stringify({ ...window.localStorage }).includes(key) ||
      JSON.stringify({ ...window.sessionStorage }).includes(key),
    stripeKey,
  );

test("nothing about accounts is asked: the key is pasted once and checked with Stripe, the first sync starts by itself, and what the chart lacks is made with plain names", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await api(request, "book.setup", setup, crypto.randomUUID());

  // Before Stripe is connected, Banks and cards does not offer it: Stripe is connected from its own place in Settings.
  await page.goto("/settings/bankfeed");
  await expect(page.getByRole("heading", { name: "Banks and cards", level: 1 })).toBeVisible();
  await expect(page.locator("#main").getByLabel("Setup token")).toBeVisible();
  await expect(listedOf(page)).toHaveCount(0);
  await expect(page.locator("#main")).not.toContainText("Stripe");

  // Nothing is connected yet: the page is the way to connect.
  await page.goto("/settings/stripe");
  await expect(page.getByRole("heading", { name: "Stripe", level: 1 })).toBeFocused();

  // The page is the way to connect: one field and one button, and no account to choose.
  const main = page.locator("#main");
  await expect(main.getByRole("heading", { name: "Connect Stripe" })).toBeVisible();
  const field = main.getByLabel("Stripe key", { exact: true });
  await expect(field).toHaveAttribute("type", "password");
  await expect(main.getByRole("combobox")).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Sync now" })).toHaveCount(0);
  await scan(page, "stripe, connect");

  // A key Stripe does not accept is said in a sentence, and nothing is kept.
  await field.fill(unknownKey);
  await main.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(
    main.getByText("Stripe did not accept this key. Check that you copied all of it."),
  ).toBeVisible();
  expect((await api(request, "stripe.status", {})).key.present).toBe(false);

  // The key Stripe accepts is kept by the service, and the first reading starts at once.
  await field.fill(stripeKey);
  await page.keyboard.press("Enter");
  await expect(blockOf(page)).toBeVisible({ timeout: 30_000 });
  await expect(blockOf(page).getByText(/^Updated /)).toBeVisible({ timeout: 90_000 });
  await expect(main.locator("input[type=password]")).toHaveCount(0);
  // It says only how the key ends, and that the key reads Stripe's test mode.
  await expect(blockOf(page)).toContainText("Key ending in 0000");
  await expect(blockOf(page)).toContainText("Test mode");
  await expect(page.locator("body")).not.toContainText(stripeKey);
  expect(await keyKept(page)).toBe(false);
  const status = await api(request, "stripe.status", {});
  expect(status.key).toMatchObject({ present: true, source: "file", ending: "0000" });
  expect(JSON.stringify(status)).not.toContain(stripeKey);

  // The accounts the chart lacked were made with plain names, and nothing was posted: every payout waits for review.
  const names = ((await api(request, "accounts.list", {})).accounts as Json[]).map((a) => a.name);
  for (const made of [
    "Stripe",
    "Stripe payouts on the way",
    "Sales tax collected",
    "Disputes",
    "Other Stripe adjustments",
  ])
    expect(names, made).toContain(made);
  expect(names).not.toContain("Stripe sales");
  expect(names).not.toContain("Stripe fees");
  expect(names).not.toContain("Refunds");
  expect(status.roles.filter((role: Json) => role.removed)).toEqual([]);
  await expect(blockOf(page).locator('a[href="/inbox?provider=stripe"]')).toHaveCount(1);

  // Where each kind of money goes is folded away: what the chart named, what was made, and refunds with sales.
  await openFold(page);
  await expect(kindRow(page, "Sales")).toContainText(/4000\s+Sales/);
  await expect(kindRow(page, "Refunds")).toContainText(/4000\s+Sales/);
  await expect(kindRow(page, "Stripe fees")).toContainText(/6025\s+Card processing fees/);
  await expect(kindRow(page, "Disputes")).toContainText(/\d+\s+Disputes/);
  await expect(kindRow(page, "Sales tax")).toContainText(/\d+\s+Sales tax collected/);
  await expect(kindRow(page, "Other adjustments")).toContainText(/\d+\s+Other Stripe adjustments/);
  await expect(kindRow(page, "Payouts on the way to your bank")).toContainText(
    /\d+\s+Stripe payouts on the way/,
  );
  // Raw Stripe account IDs stay out of the UI, and what works is not spoken of.
  await expect(blockOf(page)).not.toContainText("acct_1FixtureAccount0001");
  await expect(main).not.toContainText(
    /Sync finished|agree to the cent|Already imported|Choose an/,
  );
  await expect(blockOf(page).locator(".rt-bankacct-attention")).toHaveCount(0);

  // The header holds the sync and the connection's menu: the key and the start date, and no check of its own.
  await expect(main.getByRole("button", { name: "Check again" })).toHaveCount(0);
  await main.getByRole("button", { name: "Actions for Stripe", exact: true }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Change key", "Change start date"]);
  await page.keyboard.press("Escape");

  // Six payouts in the books, on their own page under Accounts; the failed one went back to Stripe, and the way to
  // match a bank deposit is the cell itself.
  await blockOf(page).getByRole("button", { name: "Actions for Stripe balance" }).click();
  await page.getByRole("menuitem", { name: "View payouts" }).click();
  await expect(page).toHaveURL(/\/accounts\/stripe$/);
  await expect(page.getByRole("heading", { name: "Stripe payouts", level: 1 })).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Accounts", exact: true }),
  ).toHaveAttribute("aria-current", "true");
  await expect(rowsOf(page)).toHaveCount(6);
  await expect(rowsOf(page).getByRole("link", { name: "Match deposit", exact: true })).toHaveCount(
    5,
  );
  await expect(rowsOf(page).filter({ hasText: "Returned to Stripe" })).toHaveCount(1);
  await expect(rowsOf(page).filter({ hasText: "93.31" })).toHaveCount(1);
  await expect(rowsOf(page).getByRole("link").first()).toHaveAttribute(
    "href",
    /^\/inbox\?from=.*&to=/,
  );
  // Beside the payouts the menu holds the way back to the connection, and nothing that changes it.
  await page.locator("#main").getByRole("button", { name: "Actions for Stripe" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Stripe connection"]);
  await page.keyboard.press("Escape");

  // Banks and cards lists Stripe with the banks, as one row with the same figures; its settings stay on its own page,
  // which the row's menu opens.
  await page.goto("/settings/bankfeed");
  const listed = listedOf(page);
  await expect(listed).toBeVisible();
  await expect(listed.getByText("Stripe balance", { exact: true })).toBeVisible();
  // The note is shown once: beside the name on a wide screen, and in the grey line under it on a phone.
  const testMode = listed.getByText("Test mode", { exact: true }).filter({ visible: true });
  await expect(testMode).toHaveCount(1);
  await expect(testMode).toBeVisible();
  await expect(listed.getByText(/^Updated /)).toBeVisible();
  await expect(listed.locator('a[href="/inbox?provider=stripe"]')).toHaveCount(1);
  await expect(listed.locator('a[href^="/ledger?accountId="]')).toHaveText(/^\d+ Stripe$/);
  // Here Stripe is synced from its own page, as the banks are from this page's header, and nothing needs the person.
  await expect(listed.getByRole("button", { name: "Sync now" })).toHaveCount(0);
  await expect(listed.locator(".rt-bankacct-attention")).toHaveCount(0);
  await expect(listed).not.toContainText(/acct_|0000|Where Stripe goes/);
  await scan(page, "banks and cards, with Stripe");
  await listed.getByRole("button", { name: "Actions for Stripe balance" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["View payouts", "Stripe connection"]);
  await page.getByRole("menuitem", { name: "Stripe connection" }).click();
  await expect(page).toHaveURL(/\/settings\/stripe$/);
  await expect(blockOf(page)).toBeVisible();

  // Home carries the same story at a glance: the payouts without a deposit are a row under Needs you, which opens them.
  await page.getByRole("link", { name: "Home", exact: true }).click();
  const homeTile = page.locator(".rt-bank-tile").filter({ hasText: "Stripe" });
  await expect(homeTile.getByRole("link", { name: "Stripe", exact: true })).toBeVisible();
  await expect(homeTile).not.toContainText("Finish setting up");
  await expect(page.locator('[data-need="stripe"]')).toContainText("no matching bank deposit");
  await expect(page.locator('[data-need="stripe"]').getByRole("link")).toHaveAttribute(
    "href",
    "/accounts/stripe",
  );
  expect(errors).toEqual([]);
});

test("where a kind of Stripe money goes is changed in its row, to an account in the chart or to a new one with its plain name", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/settings/stripe");
  await expect(blockOf(page)).toBeVisible();
  await openFold(page);

  // Fees go to another account of the chart.
  const fees = kindRow(page, "Stripe fees");
  await fees.getByRole("button", { name: "Actions for Stripe fees" }).click();
  await page.getByRole("menuitem", { name: "Change account in books" }).click();
  await pick(page, fees.getByRole("combobox", { name: "Account in your books for Stripe fees" }), {
    value: "6030",
  });
  await fees.getByRole("button", { name: "Save", exact: true }).click();
  await expect(fees).toContainText(/6030\s+Bank fees/);
  await expect(fees.getByRole("combobox")).toHaveCount(0);

  // Refunds get an account of their own, made with its plain name.
  const refunds = kindRow(page, "Refunds");
  await refunds.getByRole("button", { name: "Actions for Refunds" }).click();
  await page.getByRole("menuitem", { name: "Change account in books" }).click();
  await pick(page, refunds.getByRole("combobox", { name: "Account in your books for Refunds" }), {
    value: "new",
  });
  await refunds.getByRole("button", { name: "Save", exact: true }).click();
  await expect(refunds).toContainText(/\d+\s+Refunds/);

  // Both are saved with the rest of the choices kept; the new account is in the chart, tagged as Stripe's.
  const status = await api(request, "stripe.status", {});
  const made = ((await api(request, "accounts.list", {})).accounts as Json[]).find(
    (a) => a.name === "Refunds",
  ) as Json;
  expect(made.role).toBe("income");
  expect(status.roles.find((r: Json) => r.role === "stripe.fees")).toMatchObject({
    state: "chosen",
    accountId: "6030",
  });
  expect(status.roles.find((r: Json) => r.role === "refunds")).toMatchObject({
    accountId: made.id,
  });
  expect(status.roles.find((r: Json) => r.role === "chargebacks").accountId).not.toBeNull();
  await expect(blockOf(page).locator(".rt-bankacct-attention")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("an account Stripe used that is closed is the one thing asked: its row asks with a new account chosen, and saving lets reading go on", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // The fees account Stripe now uses is closed in the chart.
  const when = (await api(request, "accounts.list", {})).suggestedEffectiveOn as string;
  const plan = await api(
    request,
    "accounts.prepareChange",
    { accountId: "6030", name: "Bank fees", close: true, effectiveOn: when },
    crypto.randomUUID(),
  );
  expect(plan.valid, JSON.stringify(plan)).toBe(true);
  await api(
    request,
    "operations.commit",
    { planId: plan.planId, planHash: plan.planHash },
    crypto.randomUUID(),
  );

  // Banks and cards says it too, in orange, and its one button leads to where it is answered.
  await page.goto("/settings/bankfeed");
  const listed = listedOf(page);
  await expect(listed).toHaveAttribute("data-attention", "");
  await expect(
    listed.getByText("An account Stripe uses is no longer in your books.", { exact: true }),
  ).toBeVisible();
  await scan(page, "banks and cards, Stripe needs you");
  await listed.getByRole("button", { name: "Stripe connection", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/stripe$/);

  await page.goto("/settings/stripe");
  await expect(page.getByRole("heading", { name: "Stripe", level: 1 })).toBeFocused();
  const main = page.locator("#main");
  await expect(
    blockOf(page).getByText("An account Stripe uses is no longer in your books.", { exact: true }),
  ).toBeVisible();
  await expect(main.getByRole("button", { name: "Sync now" })).toBeDisabled();
  // The fold opens on the row that asks; a new account is already chosen, and there is nothing to cancel.
  await expect(fold(page)).toHaveAttribute("open", "");
  const fees = kindRow(page, "Stripe fees");
  await expect(fees).toContainText("The account it used is no longer in your books.");
  await expect(
    fees.getByRole("combobox", { name: "Account in your books for Stripe fees" }),
  ).toContainText("New account: Stripe fees");
  await expect(fees.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await scan(page, "stripe, an account to choose");
  // Kept with the run, to be looked at: the one state of the screen in which it asks something.
  await page.screenshot({ path: test.info().outputPath("stripe-asks-1440.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: test.info().outputPath("stripe-asks-390.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });

  // Saving makes the new account and settles the row; reading goes on.
  await fees.getByRole("button", { name: "Save", exact: true }).click();
  await expect(fees).toContainText(/\d+\s+Stripe fees/);
  await expect(fees.getByRole("combobox")).toHaveCount(0);
  await expect(blockOf(page).locator(".rt-bankacct-attention")).toHaveCount(0);
  const sync = main.getByRole("button", { name: "Sync now" });
  await expect(sync).toBeEnabled();
  await sync.click();
  await expect(blockOf(page).getByText(/^Updated /)).toBeVisible({ timeout: 60_000 });
  const status = await api(request, "stripe.status", {});
  expect(status.roles.filter((role: Json) => role.removed)).toEqual([]);
  await expect(page.locator("body")).not.toContainText(stripeKey);
  expect(errors).toEqual([]);
});

test("the key can be changed from the menu, and a key set where Rastrata runs wins: it is shown by how it ends and cannot be changed here", async ({
  page,
}) => {
  await page.goto("/settings/stripe");
  const main = page.locator("#main");
  await expect(blockOf(page)).toBeVisible();

  // Change key: the same field in a dialog, checked with Stripe before it replaces the one kept.
  await main.getByRole("button", { name: "Actions for Stripe", exact: true }).click();
  await page.getByRole("menuitem", { name: "Change key" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Stripe key", { exact: true }).fill(unknownKey);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    dialog.getByText("Stripe did not accept this key. Check that you copied all of it."),
  ).toBeVisible();
  await dialog.getByLabel("Stripe key", { exact: true }).fill(stripeKey);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(blockOf(page)).toContainText("Key ending in 0000");
  await expect(page.locator("body")).not.toContainText(stripeKey);
  expect(await keyKept(page)).toBe(false);

  // A key from the environment: this service has none there, so the status is answered as if it had.
  await page.route("**/v1/stripe.status", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.ok) body.data.key = { ...body.data.key, source: "environment" };
    await route.fulfill({ response, json: body });
  });
  await page.reload();
  await expect(blockOf(page)).toContainText("Key ending in 0000");
  await main.getByRole("button", { name: "Actions for Stripe", exact: true }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Change start date"]);
  await page.keyboard.press("Escape");
  await page.unroute("**/v1/stripe.status");
});

for (const theme of ["light", "dark"] as const) {
  test(`the Stripe screen passes the accessibility scan, fits a phone and stays in its own scroll boxes (${theme})`, async ({
    page,
  }) => {
    // The connection first, with its fold open, then the payouts: both pages, in this theme.
    await page.goto("/settings/stripe");
    await expect(blockOf(page)).toBeVisible();
    await openFold(page);
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await scan(page, `stripe connection (${theme})`);
    await page.screenshot({
      path: test.info().outputPath(`stripe-connection-${theme}-1440.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`stripe-connection-${theme}-390.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/accounts/stripe");
    await expect(rowsOf(page)).toHaveCount(6);
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await scan(page, `stripe (${theme})`);
    await page.screenshot({
      path: test.info().outputPath(`stripe-${theme}-1440.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`stripe-${theme}-390.png`),
      fullPage: true,
    });
    await page.goto("/");
    await expect(page.locator(".rt-bank-tile").filter({ hasText: "Stripe" })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await scan(page, `home (${theme})`);
  });
}

test("a lost reply stops the sync and resuming sends the original request, never a new one", async ({
  page,
}) => {
  await page.goto("/settings/stripe");
  const sync = page.locator("#main").getByRole("button", { name: "Sync now" });
  await expect(sync).toBeEnabled();
  let sent = 0;
  await page.route("**/v1/stripe.sync", async (route) => {
    sent += 1;
    await route.fetch();
    await route.abort("failed");
  });
  await sync.click();
  const unknown = blockOf(page).getByText(
    "The last sync did not answer, so its result is not known.",
  );
  await expect(unknown).toBeVisible();
  await expect(sync).toBeDisabled();
  await page.unroute("**/v1/stripe.sync");
  // After a reload the retained request is still there, exactly as it was.
  await page.reload();
  await expect(unknown).toBeVisible();
  await blockOf(page).getByRole("button", { name: "Resume" }).click();
  await expect(unknown).toHaveCount(0);
  await expect(blockOf(page).getByText(/^Updated /)).toBeVisible();
  expect(sent).toBe(1);
});
