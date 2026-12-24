import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import axe from "axe-core";
import { expectWithin } from "../support/budget";
import { shown } from "../support/shown";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

// Banks and cards on a Rastrata a person runs themselves, after bankfeed-connect.spec.ts connected a stand-in
// SimpleFIN Bridge and put each account in its place: syncing, an account that appears later, a bank that needs the
// owner, the daily sync, a lost reply, stopping and starting an account again, and disconnecting. Every write goes
// through the real local API. Nothing here is a real credential, bank or account.
const version = "rastrata-application-v1";
test.describe.configure({ mode: "serial" });

const bridge = process.env.RASTRATA_FAKE_SIMPLEFIN_URL ?? "";

async function api(request: APIRequestContext, name: string, input: unknown) {
  const response = await request.post(`/v1/${name}`, {
    data: { version, bookId: "local-book", input, operationId: crypto.randomUUID() },
  });
  const body = await response.json();
  expect(body.ok, JSON.stringify(body.error)).toBe(true);
  return body.data;
}

async function fake(
  request: APIRequestContext,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
) {
  const response = await request.fetch(`${bridge}/__fake/${path}`, {
    method,
    ...(body === undefined ? {} : { data: body }),
  });
  expect(response.ok(), path).toBe(true);
  return response.json();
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

const bank = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** One account's row on the page, by its bank and name. */
const row = (page: Page, institution: string, name: string) =>
  bank(page, institution)
    .locator(".rt-bankacct-row")
    .filter({ has: page.getByText(name, { exact: true }) });

/** Turn the daily sync on or off by its label, as a person does. */
async function setDaily(page: Page, on: boolean) {
  const toggle = page.getByLabel("Sync once a day");
  if ((await toggle.isChecked()) !== on)
    await page.getByText("Sync once a day", { exact: true }).click();
  if (on) await expect(toggle).toBeChecked();
  else await expect(toggle).not.toBeChecked();
}

/** The page's menu: check for new accounts, the earlier syncs, disconnect. */
async function fromMenu(page: Page, item: string) {
  await page.getByRole("button", { name: "Bank connection actions" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test("a sync queues the transactions for review, posts nothing, and each row says what waits and what the books hold", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/settings/bankfeed");
  await expect(page.getByRole("heading", { name: "Banks and cards", level: 1 })).toBeFocused();
  await expect(bank(page, "Example Bank")).toContainText("Waiting for transactions");

  await page.getByRole("button", { name: "Sync now" }).focus();
  const started = Date.now();
  await page.keyboard.press("Enter");
  await expect(bank(page, "Example Bank")).toContainText("Updated");
  expectWithin("a sync of three accounts", Date.now() - started, 10_000);

  // Eleven posted transactions wait in the checking account (the pending one is not imported), and the books hold
  // nothing yet because nothing is posted.
  const checking = row(page, "Example Bank", "Business Checking");
  const waiting = checking.getByRole("link", {
    name: "11 transactions to review in Business Checking",
  });
  await expect(waiting).toBeVisible();
  await expect(checking.locator(".rt-bankacct-balance")).toContainText("0.00");
  await expect(
    row(page, "Example Bank", "Business Savings").getByRole("link", {
      name: "1 transaction to review in Business Savings",
    }),
  ).toBeVisible();
  // The bank's balance against what was read, said as a difference: 1,000.00 was there before September.
  await expect(bank(page, "Example Bank")).toContainText(
    "Your bank holds 1,000.00 more in Business Checking than Rastrata has read.",
  );
  // The skipped account was not read.
  await expect(row(page, "Example Euro Bank", "Euro Account")).toContainText("Not read");

  await waiting.click();
  await expect(page).toHaveURL(/\/inbox\?account=/);
  await expect(page.getByText("ACME INVOICE 77 PAYMENT").first()).toBeVisible();
  await expect(page.getByText("CARD HOLD HOTEL")).toHaveCount(0);
  const summary = await api(request, "inbox.summary", {});
  expect(summary.counts).toMatchObject({ toReview: 13, posted: 0 });
  expect((await api(request, "journal.list", { page: 1 })).count).toBe(0);
  const asked = (await fake(request, "GET", "log")).requests as {
    query: Record<string, string[]>;
  }[];
  for (const entry of asked) expect(entry.query.account ?? []).not.toContain("ACT-euro-0003");

  // Home: the transactions wait for a person, and nothing about the connection needs one.
  await page.goto("/");
  await expect(page.locator('[data-need="review"]')).toContainText("13 transactions to review.");
  await expect(page.locator('[data-need="bankfeed"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("an account that appears at the bank later asks where it goes in its own row, and is not read until saved", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await fake(request, "POST", "accounts", {
    id: "ACT-card-0005",
    name: "Travel Card",
    currency: "USD",
    balance: "-50.00",
    balanceDate: Math.floor(Date.now() / 1000),
    connId: "CON-bank-a",
    transactions: [
      {
        id: "TC-1",
        posted: Math.floor(Date.now() / 1000) - 86_400,
        amount: "-50.00",
        description: "TAXI",
      },
    ],
  });
  await page.goto("/settings/bankfeed");
  await expect(row(page, "Example Bank", "Travel Card")).toHaveCount(0);
  await fromMenu(page, "Check for new accounts");
  const travel = row(page, "Example Bank", "Travel Card");
  await expect(travel).toHaveAttribute("data-choosing", "");
  // The books' only card is taken: a new account, named as the bank names it.
  await expect(
    travel.getByLabel("Account in your books for Example Bank Travel Card"),
  ).toContainText("New account: Travel Card");
  await expect(travel).toContainText(`From ${shown.date("2026-09-01")}`);

  // A sync reads the accounts that have their place, and not this one.
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByRole("button", { name: "Sync now" })).toBeEnabled();
  const asked = (await fake(request, "GET", "log")).requests as {
    query: Record<string, string[]>;
  }[];
  for (const entry of asked) expect(entry.query.account ?? []).not.toContain("ACT-card-0005");
  expect((await api(request, "inbox.summary", {})).counts.toReview).toBe(13);
});

test("when SimpleFIN Bridge says a bank needs the owner, the page says which bank and where to go, and never its raw words", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await fake(request, "POST", "problems", {
    problems: [
      {
        code: "con.auth",
        msg: "<img src=x onerror=window.__pwned=1> Please sign in again",
        conn_id: "CON-bank-a",
      },
    ],
  });
  await page.goto("/settings/bankfeed");
  await fromMenu(page, "Check for new accounts");
  const needs = page.getByRole("list", { name: "What needs you" });
  await expect(needs.getByText("A bank needs you to sign in again")).toBeVisible();
  await expect(needs).toContainText("Example Bank");
  await expect(needs).toContainText("SimpleFIN Bridge");
  // The Bridge's own words are text from outside: not shown, and nothing in them runs.
  await expect(page.locator("body")).not.toContainText("onerror");
  await expect(page.locator("img[src='x']")).toHaveCount(0);
  expect(await page.evaluate(() => "__pwned" in window)).toBe(false);

  await page.goto("/");
  const line = page.locator('[data-need="bankfeed"]');
  await expect(line).toContainText("A bank needs you to sign in again at SimpleFIN Bridge.");
  // The row is the link: its sentence, then its verb for a screen reader.
  const seeWhich = line.getByRole("link");
  await expect(seeWhich).toHaveAccessibleName(
    /A bank needs you to sign in again at SimpleFIN Bridge\. See which$/,
  );
  await seeWhich.click();
  await expect(page).toHaveURL(/\/settings\/bankfeed$/);

  // The Bridge recovers; asking again clears it.
  await fake(request, "POST", "problems", {});
  await fromMenu(page, "Check for new accounts");
  await expect(page.getByText("A bank needs you to sign in again")).toHaveCount(0);
});

test("the daily sync is on for a new connection, and turning it off or moving it is kept", async ({
  page,
}) => {
  await page.goto("/settings/bankfeed");
  const daily = page.getByLabel("Sync once a day");
  await expect(daily).toBeChecked();
  await expect(page.getByText("The daily sync runs only in the installed Rastrata.")).toBeVisible();
  // This copy does not run the timer, so the page does not claim the transactions come in by themselves.
  await expect(page.getByText("New transactions are imported each time you sync.")).toBeVisible();

  const save = page.getByRole("form", { name: "Daily sync" }).getByRole("button", { name: "Save" });
  await setDaily(page, false);
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Sync once a day")).not.toBeChecked();

  await setDaily(page, true);
  await page.getByLabel("At", { exact: true }).fill("07:42");
  await save.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Sync once a day")).toBeChecked();
  await expect(page.getByLabel("At", { exact: true })).toHaveValue("07:42");
});

test("a lost reply stops the sync and resuming sends the original request, never a new one", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.goto("/settings/bankfeed");
  await expect(page.getByRole("button", { name: "Sync now" })).toBeEnabled();
  let sent = 0;
  await page.route("**/v1/bankfeed.sync", async (route) => {
    sent += 1;
    await route.fetch();
    await route.abort("failed");
  });
  await page.getByRole("button", { name: "Sync now" }).click();
  const lost = page.getByText("The last sync did not answer, so its result is not known.");
  await expect(lost).toBeVisible();
  // A lost reply is resumed, never sent again as a new one.
  await expect(page.getByRole("button", { name: "Sync now" })).toHaveCount(0);
  await page.unroute("**/v1/bankfeed.sync");
  await page.reload();
  await expect(lost).toBeVisible();
  const before = (await fake(request, "GET", "log")).requests.length;
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(lost).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sync now" })).toBeEnabled();
  expect(sent).toBe(1);
  // The resumed request got the first answer back; the Bridge was not asked again.
  expect((await fake(request, "GET", "log")).requests.length).toBe(before);
});

test("stopping an account asks first, and its row asks again with its place chosen until it is saved", async ({
  page,
  request,
}) => {
  await page.goto("/settings/bankfeed");
  const savings = row(page, "Example Bank", "Business Savings");
  await savings.getByRole("button", { name: "Actions for Example Bank Business Savings" }).click();
  await page.getByRole("menuitem", { name: "Stop reading" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Stop reading Business Savings?" });
  await expect(dialog).toContainText("Transactions already imported stay.");
  await dialog.getByRole("button", { name: "Stop reading" }).click();
  await expect(savings).toHaveAttribute("data-choosing", "");
  const choice = savings.getByLabel("Account in your books for Example Bank Business Savings");
  await expect(choice).toContainText("1100 Business Savings");
  expect((await api(request, "inbox.summary", {})).counts.toReview).toBe(13);

  await savings.getByRole("button", { name: "Save" }).click();
  await expect(savings.getByRole("link", { name: "1100 Business Savings" })).toBeVisible();
  const status = await api(request, "bankfeed.status", {});
  const again = status.accounts.find(
    (account: { id: string }) => account.id === "ACT-savings-0002",
  );
  expect(again.link).toMatchObject({ ledgerAccount: "1100 Business Savings" });
});

for (const theme of ["light", "dark"] as const) {
  test(`Banks and cards passes the accessibility scan and fits a phone (${theme})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/settings/bankfeed");
    await expect(bank(page, "Example Bank")).toContainText("Updated");
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await scan(page, `banks and cards (${theme})`);
    await page.screenshot({
      path: test.info().outputPath(`bankfeed-${theme}-1440.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await scan(page, `banks and cards on a phone (${theme})`);
    await page.screenshot({
      path: test.info().outputPath(`bankfeed-${theme}-390.png`),
      fullPage: true,
    });
  });
}

test("disconnecting asks first, deletes the connection and keeps what was imported", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.goto("/settings/bankfeed");

  // Asked first, with the safe choice focused; Escape changes nothing.
  await fromMenu(page, "Disconnect");
  const dialog = page.getByRole("alertdialog", { name: "Disconnect your bank?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sync now" })).toBeVisible();

  await fromMenu(page, "Disconnect");
  await dialog.getByRole("button", { name: "Disconnect" }).click();
  // The setup token field is back, empty; the accounts and what was read stay on the page.
  await expect(page.getByLabel("Setup token")).toHaveValue("");
  await expect(
    row(page, "Example Bank", "Business Checking").getByRole("link", {
      name: "1000 Business Checking",
    }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Sync now" })).toHaveCount(0);
  expect((await api(request, "inbox.summary", {})).counts.toReview).toBe(13);
  expect((await api(request, "bankfeed.status", {})).connected).toBe(false);
});
