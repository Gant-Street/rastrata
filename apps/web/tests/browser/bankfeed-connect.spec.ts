import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { expectWithin } from "../support/budget";
import { pick } from "../support/pick";
import { shown } from "../support/shown";

// Connecting a bank on a Rastrata a person runs themselves, end to end against the real local API and a stand-in
// SimpleFIN Bridge on this machine: one fresh book, a setup token, one review of every account the bank brought (each
// with its place in the books chosen from the evidence, a new account where the books hold none, and one skipped),
// and Save. bankfeed.spec.ts carries on from the book this leaves. Nothing here is a real credential, bank or account.
const version = "rastrata-application-v1";
test.describe.configure({ mode: "serial" });

const bridge = process.env.RASTRATA_FAKE_SIMPLEFIN_URL ?? "";

const setup = {
  name: "Feed Co",
  currency: "USD",
  fiscalYear: 2026,
  periodModel: "monthly",
  accounts: [
    { code: "1000", name: "Business Checking", role: "asset" },
    { code: "1100", name: "Business Savings", role: "asset" },
    { code: "3000", name: "Owner's equity", role: "equity" },
    { code: "4000", name: "Sales", role: "income" },
    { code: "5000", name: "Software", role: "expense" },
  ],
};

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

/** One account's row on the page, by its bank and name. */
const row = (page: Page, bank: string, name: string) =>
  page
    .getByRole("region", { name: bank, exact: true })
    .locator(".rt-bankacct-row")
    .filter({ has: page.getByText(name, { exact: true }) });

test("before anything is connected the page says what this is in one sentence, and asks for the token alone", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await fake(request, "POST", "reset");
  await api(request, "book.setup", setup);
  // The books start from September: the bank is read from then.
  await api(request, "cutover.set", { cutoverDate: "2026-09-01" });

  // Home asks for nothing yet, and offers the way to connect a bank.
  await page.goto("/");
  await expect(page.locator(".rt-today")).toHaveAttribute("data-read", "");
  await expect(page.locator('[data-need="bankfeed"]')).toHaveCount(0);
  await page.getByRole("link", { name: "Connect account" }).click();
  await expect(page).toHaveURL(/\/settings\/bankfeed$/);
  await expect(page.getByRole("heading", { name: "Banks and cards", level: 1 })).toBeFocused();

  await expect(
    page.getByText(/through SimpleFIN Bridge, a paid service that reads your bank/),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "How to connect" })).toHaveAttribute(
    "href",
    "/help/connect-your-bank",
  );
  const token = page.getByLabel("Setup token");
  await expect(token).toHaveAttribute("type", "password");
  await expect(token).toHaveAttribute("autocomplete", "off");
  await expect(page.locator("input[type=password]")).toHaveCount(1);
  // Nothing to sync with, and the page does not pretend otherwise.
  await expect(page.getByRole("button", { name: "Sync now" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Bank connection actions" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a token that is not one, or points elsewhere, is refused before anything is sent, and the field is cleared", async ({
  page,
  request,
}) => {
  const asked: string[] = [];
  page.on("request", (sent) => asked.push(sent.url()));
  await page.goto("/settings/bankfeed");
  const token = page.getByLabel("Setup token");

  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Paste the setup token first.")).toBeVisible();

  await token.fill("this is not a setup token at all");
  await token.press("Enter");
  await expect(page.getByText("That is not a SimpleFIN setup token.")).toBeVisible();
  await expect(token).toHaveValue("");

  const elsewhere = Buffer.from("https://example.invalid/simplefin/claim/ABCDEF123456").toString(
    "base64",
  );
  await token.fill(elsewhere);
  await token.press("Enter");
  await expect(
    page.getByText("This setup token points to a server that is not SimpleFIN Bridge"),
  ).toBeVisible();
  await expect(token).toHaveValue("");

  expect(asked.filter((url) => url.includes(elsewhere) || url.includes("token="))).toEqual([]);
  expect(
    await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
  ).not.toContain(elsewhere);
  expect((await fake(request, "GET", "log")).requests).toHaveLength(0);
});

test("connecting asks once where every account goes, with the evidence's answer chosen, and Save puts each in its place", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const asked: string[] = [];
  page.on("request", (sent) => asked.push(sent.url()));
  // A card the books hold nothing for.
  await fake(request, "POST", "accounts", {
    id: "ACT-card-0004",
    name: "Company Card",
    currency: "USD",
    balance: "-312.45",
    balanceDate: Math.floor(Date.now() / 1000),
    connId: "CON-bank-a",
    transactions: [
      {
        id: "C-1",
        posted: Math.floor(Date.now() / 1000) - 86_400,
        amount: "-312.45",
        description: "AIRLINE",
      },
    ],
  });
  const { setupToken } = await fake(request, "GET", "token");
  const secrets = await fake(request, "GET", "access");

  await page.goto("/settings/bankfeed");
  const token = page.getByLabel("Setup token");
  await token.fill(setupToken);
  await page.getByRole("button", { name: "Connect", exact: true }).focus();
  const started = Date.now();
  await page.keyboard.press("Enter");
  await expect(token).toHaveCount(0);

  // One question for every account, each with its answer chosen already and the day it starts.
  const review = page.getByRole("dialog", { name: "Where do these accounts go?" });
  await expect(review).toBeVisible();
  expectWithin("connecting and listing the accounts", Date.now() - started, 10_000);
  const choice = (bank: string, name: string) =>
    review.getByLabel(`Account in your books for ${bank} ${name}`);
  // Named as the books name it: these are the same accounts.
  await expect(choice("Example Bank", "Business Checking")).toContainText("1000 Business Checking");
  await expect(choice("Example Bank", "Business Savings")).toContainText("1100 Business Savings");
  // The books hold no card: a new one, named as the bank names it.
  await expect(choice("Example Bank", "Company Card")).toContainText("New account: Company Card");
  await expect(choice("Example Euro Bank", "Euro Account")).toContainText(
    "New account: Euro Account",
  );
  await expect(review.getByText(`From ${shown.date("2026-09-01")}`).first()).toBeVisible();
  await expect(review).toContainText("It is in EUR, so each transaction waits for you.");
  // The euro account is not read at all.
  await pick(page, choice("Example Euro Bank", "Euro Account"), "Skip");
  await expect(review).toContainText("It will not be read.");
  await review.getByRole("button", { name: "Save" }).click();
  await expect(review).toHaveCount(0);

  // Each is in its place, read from the first of September, and nothing more is asked.
  await expect(
    row(page, "Example Bank", "Business Checking").getByRole("link", {
      name: "1000 Business Checking",
    }),
  ).toBeVisible();
  await expect(
    row(page, "Example Bank", "Business Savings").getByRole("link", {
      name: "1100 Business Savings",
    }),
  ).toBeVisible();
  await expect(
    row(page, "Example Bank", "Company Card").getByRole("link", { name: /Company Card$/ }),
  ).toBeVisible();
  await expect(row(page, "Example Euro Bank", "Euro Account")).toContainText("Not read");
  await expect(page.locator("[data-choosing]")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Example Bank", exact: true })).toContainText(
    "Waiting for transactions",
  );
  // A new connection syncs once a day by itself; this copy of Rastrata says it does not run the timer.
  await expect(page.getByLabel("Sync once a day")).toBeChecked();
  await expect(page.getByText("The daily sync runs only in the installed Rastrata.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sync now" })).toBeVisible();

  // The service holds exactly that: three accounts read from the cutover, a card account made in the books, one
  // skipped, and nothing posted.
  const status = await api(request, "bankfeed.status", {});
  const byId = Object.fromEntries(
    status.accounts.map((account: { id: string }) => [account.id, account]),
  );
  expect(byId["ACT-checking-0001"].link).toMatchObject({
    ledgerAccount: "1000 Business Checking",
    startOn: "2026-09-01",
  });
  expect(byId["ACT-savings-0002"].link.startOn).toBe("2026-09-01");
  expect(byId["ACT-card-0004"].link.ledgerAccount).toMatch(/Company Card$/);
  expect(byId["ACT-euro-0003"]).toMatchObject({ state: "unlinked", skipped: true, link: null });
  expect(status.settings.dailySync).toBe(true);
  const chart = await api(request, "accounts.list", {});
  const card = chart.accounts.find((account: { name: string }) => account.name === "Company Card");
  expect(card).toMatchObject({ role: "liability", tags: { kind: "card" } });
  expect((await api(request, "journal.list", { page: 1 })).count).toBe(0);

  // The access URL is in a private file beside the book: not in the page, not in storage, not in any address.
  const body = page.locator("body");
  for (const secret of [secrets.password, secrets.user, secrets.accessUrl, setupToken])
    await expect(body).not.toContainText(secret);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  for (const secret of [secrets.password, secrets.user, setupToken])
    expect(stored).not.toContain(secret);
  expect(asked.filter((url) => url.includes(setupToken) || url.includes(secrets.password))).toEqual(
    [],
  );
  expect(errors).toEqual([]);
});

test("a skipped account asks nothing until the owner starts reading it, and then asks in its own row", async ({
  page,
}) => {
  await page.goto("/settings/bankfeed");
  const euro = row(page, "Example Euro Bank", "Euro Account");
  await expect(euro).toContainText("Not read");
  await euro.getByRole("button", { name: "Actions for Example Euro Bank Euro Account" }).click();
  await page.getByRole("menuitem", { name: "Start reading" }).click();
  // The question opens in the row, with nothing chosen: the owner said no once already.
  await expect(euro).toHaveAttribute("data-choosing", "");
  await expect(
    euro.getByLabel("Account in your books for Example Euro Bank Euro Account"),
  ).toContainText("Choose an account");
  // Left as it is, it stays skipped.
  await page.reload();
  await expect(row(page, "Example Euro Bank", "Euro Account")).toContainText("Not read");
});
