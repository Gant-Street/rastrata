import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import axe from "axe-core";
import { shown } from "../support/shown";
import { pick } from "../support/pick";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

// The move from another system, driven the way a person would, against a fresh book on the real
// local API: the opening balances are typed from the keyboard, "Review the entry" saves the start date
// and shows the exact entry, "Post opening balances" posts it, and the checklist then says why the month
// cannot close yet. The entry the ledger holds is compared with the figures typed, to the cent.
const version = "rastrata-application-v1";
test.describe.configure({ mode: "serial" });

/** The first day of the month two months ago: a cutover in the past, so a month has ended since. */
const now = new Date();
const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
const CUTOVER = first.toISOString().slice(0, 10);
/** The fiscal year starts on the cutover month, so the book's calendar holds both it and today. */
const setup = {
  name: "Harbor Studio",
  currency: "USD",
  fiscalYear: first.getUTCFullYear(),
  fiscalYearStartMonth: first.getUTCMonth() + 1,
  basis: "accrual",
  periodModel: "monthly",
  accounts: [
    { code: "1000", name: "Operating account", role: "asset", tags: { cashFlowClass: "cash" } },
    { code: "1100", name: "Equipment", role: "asset", tags: { cashFlowClass: "investing" } },
    { code: "2000", name: "Card balance", role: "liability", tags: { cashFlowClass: "operating" } },
    { code: "3000", name: "Owner capital", role: "equity", tags: { cashFlowClass: "financing" } },
    { code: "3900", name: "Opening balance equity", role: "equity" },
    { code: "4000", name: "Design fees", role: "income" },
    { code: "5000", name: "Supplies", role: "expense" },
  ],
};

// Xero's exports are made up here, small, in the layouts Xero documents. The trial balance is as at
// the day before the cutover date, written the way Xero writes a date in a title line.
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const dayBefore = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 0));
/** The day the balances are for: the end of the day before the start date. */
const DAY_BEFORE = dayBefore.toISOString().slice(0, 10);
const XERO_AS_AT = `${dayBefore.getUTCDate()} ${MONTH_NAMES[dayBefore.getUTCMonth()]} ${dayBefore.getUTCFullYear()}`;
const XERO_CHART = [
  "*Code,*Name,*Type,*Tax Code,Description,Dashboard,Expense Claims,Enable Payments,Balance",
  "090,Operating account,Bank,Tax Exempt,,No,No,No,12000.00",
  "091,Card balance,Bank,Tax Exempt,,No,No,No,-523.10",
  "200,Design fees,Revenue,Tax Exempt,,No,No,Yes,",
  "310,Cost of Goods Sold,Direct Costs,Tax Exempt,,No,No,Yes,",
  "400,Supplies,Expense,Tax Exempt,,No,No,Yes,",
  "470,Other Revenue,Revenue,Tax Exempt,,No,No,Yes,",
].join("\n");
const XERO_TRIAL_BALANCE = [
  "Trial Balance",
  "Harbor Studio",
  `As at ${XERO_AS_AT}`,
  "",
  "Account,Debit,Credit,YTD Debit,YTD Credit",
  "Assets",
  "Operating account (090),12000.00,,12000.00,",
  "Liabilities",
  "Card balance (091),,523.10,,523.10",
  "Equity",
  "Retained Earnings (960),,11476.90,,11476.90",
  "Total,12000.00,12000.00,12000.00,12000.00",
].join("\n");
const csvFile = (name: string, text: string) => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(text),
});

async function api(request: APIRequestContext, name: string, input: unknown, operationId?: string) {
  const response = await request.post(`/v1/${name}`, {
    data: { version, bookId: "local-book", input, ...(operationId ? { operationId } : {}) },
  });
  const body = await response.json();
  expect(body.ok, JSON.stringify(body.error)).toBe(true);
  return body.data;
}

const scan = async (page: Page, label: string) => {
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () =>
    (
      await window.axe.run(document.body, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
      })
    ).violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) })),
  );
  expect(violations, label).toEqual([]);
};
const settle = async (page: Page, theme: "light" | "dark") => {
  await page.evaluate((value) => {
    document.documentElement.dataset.theme = value;
  }, theme);
  await page.addStyleTag({
    content: "*,*::before,*::after{transition:none!important;animation:none!important}",
  });
};
/** Both themes, one after the other, on whatever the page now shows. */
const scanBothThemes = async (page: Page, label: string) => {
  for (const theme of ["light", "dark"] as const) {
    await settle(page, theme);
    await scan(page, `${label} (${theme})`);
  }
  await settle(page, "light");
};
const noSidewaysScroll = async (page: Page, label: string) => {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  // When it does scroll, say which elements reach past the edge, so the cause is in the message.
  const offenders =
    overflow > 0
      ? await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("body *")]
            .filter(
              (element) =>
                element.getBoundingClientRect().right > document.documentElement.clientWidth + 1,
            )
            .slice(0, 8)
            .map((element) => `${element.tagName.toLowerCase()}.${element.className}`.slice(0, 80)),
        )
      : [];
  expect(overflow, `${label} scrolls sideways: ${offenders.join(" | ")}`).toBeLessThanOrEqual(0);
};

const balance = (page: Page, account: string) =>
  page.getByLabel(`Balance for ${account}`, { exact: true });
const tableRow = (page: Page, name: RegExp) => page.getByRole("row", { name });

test("before there is a book, every screen of the move says so in plain words and does not fail", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // A request the service answers with an error status is the browser's own console line.
    if (message.type() === "error" && !/^Failed to load resource/.test(message.text()))
      errors.push(message.text());
  });
  const screens = [
    ["/opening", "Opening balances"],
    ["/xero", "Import from Xero"],
    ["/tie-out", "Compare with Xero"],
    ["/gaps", "Things to check"],
  ] as const;
  for (const [path, title] of screens) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title }), path).toBeVisible();
    await expect(page.getByText("Set up your books first"), path).toBeVisible();
    await expect(
      page.locator("main").getByRole("link", { name: "Set up your books" }),
      path,
    ).toHaveAttribute("href", "/");
    // Not an error: nothing says it could not be loaded.
    await expect(page.getByText(/could not be loaded/), path).toHaveCount(0);
  }
  await scanBothThemes(page, "a screen of the move before there is a book");
  expect(errors).toEqual([]);
});

test("a fresh book: Home offers the opening balances, and the review saves the start date", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await api(request, "book.setup", setup, crypto.randomUUID());

  await page.goto("/");
  // The start of a new book has one quiet line for a person moving from another system, and it goes there.
  const start = page.locator(".rt-start");
  await expect(start).toContainText("Moving from another system");
  await start.getByRole("link", { name: "Bring in your books", exact: true }).click();
  // The page of that name lists the ways in; the start date and the opening balances are the first.
  await expect(page).toHaveURL(/\/settings\/bring-in$/);
  await page
    .locator("main")
    .getByRole("link", { name: /^Opening balances/ })
    .click();
  await expect(page).toHaveURL(/\/opening$/);
  const heading = page.getByRole("heading", { level: 1, name: "Opening balances" });
  await expect(heading).toBeVisible();

  // Nothing can be reviewed before there is a start date and a balance, and the screen says which is missing.
  const review = page.getByRole("button", { name: "Review the entry" });
  await expect(review).toBeDisabled();
  const balancesStep = page.getByRole("region", { name: "1 Balances" });
  await expect(balancesStep.getByText("Choose the start date.")).toBeVisible();

  // The date is typed with the balances and names the day they are for. Typing it saves nothing, and there
  // is no button of its own to save it: the review does.
  await page.getByLabel("Start date", { exact: true }).fill(CUTOVER);
  await expect(
    page.getByText(`Enter each account's balance at the end of ${shown.date(DAY_BEFORE)}`),
  ).toBeVisible();
  await expect(balancesStep.getByText("Enter at least one balance to review.")).toBeVisible();
  await expect(page.getByRole("button", { name: /start date/i })).toHaveCount(0);
  expect((await api(request, "cutover.get", {})).cutover).toBeNull();

  await balance(page, "Operating account").fill("100.00");
  await review.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("table", { name: `Opening entry dated ${shown.date(CUTOVER)}` }),
  ).toBeVisible();
  // The one press saved the start date: the service holds it, not only the page. Nothing was posted.
  const state = await api(request, "cutover.get", {});
  expect(state.cutover.cutoverDate).toBe(CUTOVER);
  expect((await api(request, "journal.list", { status: "Posted" })).entries).toEqual([]);

  // With the date recorded the books are still not in: only a posted entry takes the line away.
  await page.goto("/");
  await expect(
    page.locator(".rt-start").getByRole("link", { name: "Bring in your books", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("Xero's chart is read, decided and kept, and the mapping stands", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/xero");
  await expect(page.getByRole("heading", { level: 1, name: "Import from Xero" })).toBeVisible();
  // Four files, one step at a time: the first is open and asks for its file, the others are only named.
  await expect(page.getByText("Four files from Xero, one at a time.")).toBeVisible();
  const step = (name: RegExp) => page.locator(".rt-step-trigger").filter({ hasText: name });
  await expect(step(/Chart of accounts/)).toHaveAttribute("aria-expanded", "true");
  for (const name of [/Trial balance/, /Account transactions/, /Where Xero was reconciled/])
    await expect(step(name)).toHaveAttribute("aria-expanded", "false");
  const choose = page.getByRole("main").getByRole("button", { name: "Choose a file", exact: true });
  await expect(choose).toHaveText(["Choose a file"]);
  // Its words can be read: they are not the colour of the button (they once were, black on black).
  const colours = await choose.first().evaluate((element) => {
    const style = getComputedStyle(element);
    return { text: style.color, button: style.backgroundColor };
  });
  expect(colours.text).not.toBe(colours.button);
  await scanBothThemes(page, "the Xero import before any file");

  await page
    .getByLabel(/^In Xero, go to Accounting, then Chart of accounts/)
    .setInputFiles(csvFile("chart.csv", XERO_CHART));
  await expect(page.getByText("Read chart.csv.")).toBeVisible();
  // Every column the chart needs was found, so how the columns were read is not shown.
  await expect(page.getByText(/^How the columns were read/)).toHaveCount(0);
  // Every account was read and is shown with how sure its match is; nothing is kept yet.
  expect((await api(request, "xero.status", {})).chartImportedAt).toBeNull();
  await expect(page.getByText(/^Needs your decision \(\d+\)$/)).toBeVisible();

  // What nothing in the book resembles is decided from the keyboard: one account is left out on
  // purpose, one is mapped to an account of the book.
  await pick(page, page.getByLabel("Account for Xero account 310"), "Leave out");
  await pick(page, page.getByLabel("Account for Xero account 470"), "4000 Design fees");
  await expect(page.getByLabel("Account for Xero account 470")).toHaveAttribute(
    "data-value",
    "4000",
  );
  await scanBothThemes(page, "the Xero chart, decided");
  await page.getByRole("button", { name: "Save matches" }).click();
  // Kept: the step folds to one line that says what came of it, and the next file is asked for.
  await expect(step(/Chart of accounts/)).toContainText("6 accounts, 1 not matched");
  await expect(step(/Trial balance/)).toHaveAttribute("aria-expanded", "true");

  // The service holds the decisions, not only the page.
  const status = await api(request, "xero.status", {});
  expect(status.chartImportedAt).not.toBeNull();
  expect(status.counts.skipped).toBe(1);
  // The finished step is one line that says what came of it, and the next file is what is asked for.
  await page.reload();
  await expect(step(/Chart of accounts/)).toContainText("6 accounts, 1 not matched");
  await expect(step(/Chart of accounts/)).toContainText("Change");
  await expect(step(/Trial balance/)).toHaveAttribute("aria-expanded", "true");
  expect(errors).toEqual([]);
});

test("a trial balance is read as at the day before the cutover and fills the opening balances", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/xero");
  await page
    .getByLabel(/^Xero's Trial Balance report/)
    .setInputFiles(csvFile("tb.csv", XERO_TRIAL_BALANCE));
  await expect(page.getByText("Read tb.csv.")).toBeVisible();
  await expect(page.getByText(/Debits and credits balance on every column/)).toBeVisible();
  await expect(
    page.getByText(/That is the day before the start date.*right for opening balances/),
  ).toBeVisible();
  const table = page.getByRole("table", { name: "Accounts in the trial balance" });
  await expect(table.getByRole("row", { name: /Operating account/ })).toContainText("12,000.00");
  await expect(table.getByRole("row", { name: /Retained Earnings/ })).toContainText(
    "Retained earnings",
  );
  await scanBothThemes(page, "the Xero trial balance");

  // Kept for the comparison, and the service holds it.
  await page.getByRole("button", { name: "Keep for the comparison" }).first().click();
  await expect(page.getByText("tb.csv is kept for the comparison.")).toBeVisible();
  expect((await api(request, "xero.status", {})).trialBalances).toHaveLength(1);

  // Taken to the opening balances screen, which fills its table and says what to do next. Nothing is
  // reviewed or posted by the hand-off.
  await page.getByRole("button", { name: "Use as opening balances" }).click();
  await expect(page).toHaveURL(/\/opening$/);
  await expect(
    page.getByText(/Filled 2 balances from the Xero trial balance as of /),
  ).toBeVisible();
  await expect(balance(page, "Operating account")).toHaveValue("12,000.00");
  await expect(balance(page, "Card balance")).toHaveValue("523.10");
  expect((await api(request, "journal.list", { status: "Posted" })).entries).toEqual([]);
  expect(errors).toEqual([]);
});

test("balances are typed from the keyboard and the entry balances to the cent", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/opening");
  // The saved start date is the one the page holds, and the balances are for the day before it.
  await expect(
    page.getByText(`Enter each account's balance at the end of ${shown.date(DAY_BEFORE)}`),
  ).toBeVisible();

  const checking = balance(page, "Operating account");
  const equipment = balance(page, "Equipment");
  const card = balance(page, "Card balance");
  // The offset is calculated, so it is not a row to type in.
  await expect(page.getByLabel(/^Balance for Opening balance equity/)).toHaveCount(0);

  await checking.focus();
  await page.keyboard.type("12,000.00");
  // Enter and Down move to the next account's amount, with its text selected.
  await page.keyboard.press("Enter");
  await expect(equipment).toBeFocused();
  await page.keyboard.type("1,300.50");
  await page.keyboard.press("ArrowDown");
  await expect(card).toBeFocused();
  await page.keyboard.type("523.10");
  await page.keyboard.press("ArrowUp");
  await expect(equipment).toBeFocused();
  await expect(equipment).toHaveValue("1,300.50");

  // The totals follow while typing, in exact cents: 13,300.50 owned, 523.10 owed, and the rest is equity.
  await expect(tableRow(page, /^Entered balances/)).toContainText("13,300.50");
  await expect(tableRow(page, /^Entered balances/)).toContainText("523.10");
  const offset = tableRow(page, /Opening balance equity.*Takes the difference/);
  await expect(offset).toContainText("12,777.40");
  await expect(tableRow(page, /^Total/)).toContainText("13,300.50");
  // The two sides agree, so nothing is said about it: only a difference is.
  await expect(page.getByText("Debits and credits do not agree.")).toHaveCount(0);

  // An amount that is not an amount says so beside the field, blocks the review, and is not added.
  // Income and expense accounts are folded away until they are asked for.
  const profitLoss = page.getByRole("button", { name: /Income and expenses/ });
  await expect(profitLoss).toHaveAttribute("aria-expanded", "false");
  const owner = balance(page, "Owner capital");
  await owner.fill("12.345");
  await expect(page.getByText("Use two decimal places at most.").first()).toBeVisible();
  await expect(owner).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByRole("region", { name: "1 Balances" }).getByText("Fix 1 amount before reviewing."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Review the entry" })).toBeDisabled();
  await scanBothThemes(page, "the opening balances with an amount that cannot be read");
  await owner.fill("");
  await owner.press("Tab");
  await expect(page.getByRole("button", { name: "Review the entry" })).toBeEnabled();

  // Review shows the exact entry the ledger will post, once: the typed lines and the offset, balanced. The
  // balances fold to one line that says what they hold, and the entry takes the focus.
  await page.getByRole("button", { name: "Review the entry" }).focus();
  await page.keyboard.press("Enter");
  const entry = page.getByRole("table", { name: `Opening entry dated ${shown.date(CUTOVER)}` });
  await expect(entry).toBeVisible();
  await expect(entry.getByRole("row", { name: /Operating account/ })).toContainText("12,000.00");
  await expect(entry.getByRole("row", { name: /Card balance/ })).toContainText("523.10");
  await expect(entry.getByRole("row", { name: /Opening balance equity/ })).toContainText(
    "12,777.40",
  );
  await expect(page.getByText("Debits and credits do not agree.")).toHaveCount(0);
  await expect(entry.locator("caption")).toBeFocused();
  const balancesStep = page.getByRole("button", { name: /Balances.*accounts, starting/ });
  await expect(balancesStep).toContainText(`3 accounts, starting ${shown.date(CUTOVER)}`);
  await expect(page.getByRole("button", { name: "Post opening balances" })).toBeEnabled();
  await scanBothThemes(page, "the reviewed entry");

  // Changing a balance after the review takes the review away: the balances open again, and the main
  // button is Review once more.
  await balancesStep.click();
  await checking.fill("12,000.01");
  await expect(page.getByRole("button", { name: "Post opening balances" })).toBeHidden();
  // The review step keeps its own Review button while it folds away, so ask the open step for it.
  const reviewInBalances = page
    .getByRole("region", { name: /Balances/ })
    .getByRole("button", { name: "Review the entry" });
  await expect(reviewInBalances).toBeVisible();
  await checking.fill("12,000.00");
  await reviewInBalances.click();
  await expect(page.getByRole("button", { name: "Post opening balances" })).toBeEnabled();
  expect(errors).toEqual([]);

  // Nothing has been posted: reviewing and typing wrote no journal.
  const page1 = await api(request, "journal.list", { status: "Posted" });
  expect(page1.entries).toEqual([]);
});

test("opening balances are posted in two presses, and the ledger holds them exactly as typed", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/opening");
  const typed = {
    "Operating account": "12,000.00",
    Equipment: "1,300.50",
    "Card balance": "523.10",
  };
  for (const [account, amount] of Object.entries(typed)) await balance(page, account).fill(amount);
  // Press one prepares the entry (the start date was saved by the first review, and has not changed); press
  // two posts exactly that entry.
  await page.getByRole("button", { name: "Review the entry" }).click();
  await expect(
    page.getByRole("table", { name: `Opening entry dated ${shown.date(CUTOVER)}` }),
  ).toBeVisible();
  // No internal revision or plan hash is shown in the UI.
  await expect(page.getByText("Book revision", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Details", exact: true })).toHaveCount(0);
  await expect(page.getByText(/^[0-9a-f]{64}$/)).toHaveCount(0);
  // Reviewed is not posted.
  expect((await api(request, "journal.list", { status: "Posted" })).entries).toEqual([]);

  // Press two.
  await page.getByRole("button", { name: "Post opening balances" }).click();
  // The button that had the focus is gone: the confirmation takes it.
  const confirmed = page.getByRole("heading", { name: "Opening balances are posted." });
  await expect(confirmed).toBeVisible();
  await expect(confirmed).toBeFocused();
  // The page shows the balances the entry holds.
  const held = page.getByRole("table", { name: `Balances on ${shown.date(CUTOVER)}` });
  await expect(held.getByRole("row", { name: /Operating account/ })).toContainText("12,000.00");
  await expect(held.getByRole("row", { name: /Opening balance equity/ })).toContainText(
    "12,777.40",
  );

  // The ledger holds one entry, dated on the cutover date, with exactly the typed figures and the
  // offset that makes the two sides agree.
  const posted = (await api(request, "journal.list", { status: "Posted" })).entries;
  expect(posted).toHaveLength(1);
  const [entry] = posted;
  expect(entry.isoDate).toBe(CUTOVER);
  expect(entry.debitTotal).toBe("13300.50");
  expect(entry.creditTotal).toBe("13300.50");
  const lines = Object.fromEntries(
    entry.lines.map((line: { accountId: string; debit: string | null; credit: string | null }) => [
      line.accountId,
      { debit: line.debit, credit: line.credit },
    ]),
  );
  expect(lines["1000"]).toEqual({ debit: "12000.00", credit: null });
  expect(lines["1100"]).toEqual({ debit: "1300.50", credit: null });
  expect(lines["2000"]).toEqual({ debit: null, credit: "523.10" });
  expect(lines["3900"]).toEqual({ debit: null, credit: "12777.40" });
  expect(entry.lines).toHaveLength(4);
  expect(errors).toEqual([]);
});

test("once posted, the screen says so, the date is fixed, and the next steps are offered", async ({
  page,
}) => {
  await page.goto("/opening");
  await expect(page.getByRole("heading", { name: "Opening balances are posted." })).toBeVisible();
  // The entry is opened, or reversed to start again, from the page's menu.
  await page.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Open the entry" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Reverse and start again" })).toBeVisible();
  await page.keyboard.press("Escape");
  // The date is read, not edited: it cannot move once the entry is posted, so there is no field to leave
  // disabled, only what was saved.
  await expect(page.getByText(`Your books start on ${shown.date(CUTOVER)}.`)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Start date" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Post opening balances" })).toHaveCount(0);
  const next = page.getByRole("region", { name: "What to do next" });
  await expect(
    next.getByRole("link", { name: "Import your bank and card statements" }),
  ).toBeVisible();
  await expect(next.getByRole("link", { name: "Close the books" })).toBeVisible();
  await scanBothThemes(page, "the opening balances once posted");
  await next.getByRole("link", { name: "Close the books" }).click();
  await expect(page).toHaveURL(/\/periods$/);
  await expect(page.getByRole("heading", { level: 1, name: "Close the books" })).toBeVisible();
});

test("Close the books says why the month cannot close, and Home agrees", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // The old address of the month checklist opens Close the books.
  await page.goto("/cutover");
  await expect(page).toHaveURL(/\/periods$/);
  await expect(page.getByRole("heading", { level: 1, name: "Close the books" })).toBeVisible();
  // One card, for the oldest month that has ended, holds something and is still open.
  const card = page.locator(".rt-close-card");
  await expect(card.getByRole("heading", { level: 2 })).toHaveText(/^Close [A-Z][a-z]+ \d{4}$/);
  // What is left is a sentence a line, each with the one place that deals with it.
  await expect(card).toContainText(/Operating account is not reconciled through /);
  // A liability named like a card is a card to reconcile: it stands in the way until it is.
  await expect(card).toContainText(/Card balance is not reconciled through /);
  await expect(card.getByRole("link", { name: "Reconcile Operating account" })).toHaveAttribute(
    "href",
    /^\/reconcile/,
  );
  await expect(card.getByRole("link", { name: "Reconcile Card balance" })).toHaveAttribute(
    "href",
    /^\/reconcile/,
  );
  // Nothing has been backed up, and the card does not ask for it: a close never waits on a backup.
  await expect(card).not.toContainText(/backup|back up|backed up/i);
  await expect(card.getByRole("button", { name: /^Close through / })).toBeDisabled();
  // An account with a balance and no statement that is not a bank or a card is not asked for.
  await expect(card).not.toContainText("Equipment");

  // What the page says is what the service says: the same verdict, the same reasons, one source.
  const checklist = await api(request, "cutover.checklist", {});
  expect(checklist.verdict.state).toBe("not_yet");
  expect(
    checklist.verdict.blocking.filter(
      (reason: { section: string }) => reason.section === "backups",
    ),
  ).toEqual([]);
  expect(checklist.opening.status).toBe("posted");
  expect(checklist.accounts.map((account: { code: string }) => account.code)).toEqual([
    "1000",
    "2000",
  ]);
  expect(checklist.otherAccounts.map((account: { code: string }) => account.code)).toEqual([
    "1100",
  ]);

  await scanBothThemes(page, "Close the books with things left");

  // Home says the same thing as rows a person can act on (the accounts to reconcile), and does not name the
  // month a second time for them. Backups run on their own, so a book never backed up is not a need.
  await page.goto("/");
  const reconcile = page.locator('[data-need="reconcile"]');
  await expect(reconcile).toContainText(
    /ready to check against (its|their) [A-Z][a-z]+ statements?\./,
  );
  await expect(page.locator('[data-need="backup"]')).toHaveCount(0);
  await expect(page.locator('[data-need="close"]')).toHaveCount(0);
  await scanBothThemes(page, "Home with the month's accounts to reconcile");
  // The row is the link: its sentence, then its verb for a screen reader.
  const toReconcile = reconcile.getByRole("link");
  await expect(toReconcile).toHaveAccessibleName(
    /ready to check against (its|their) [A-Z][a-z]+ statements?\. Reconcile$/,
  );
  await toReconcile.click();
  await expect(page).toHaveURL(/\/reconcile/);
  expect(errors).toEqual([]);
});

test("at phone width nothing scrolls sideways and the amounts stay readable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/opening", "/periods", "/"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noSidewaysScroll(page, path);
  }
  await page.goto("/periods");
  await expect(page.locator(".rt-close-card")).toBeVisible();
  await scanBothThemes(page, "Close the books at phone width");
});

test("the comparison with Xero says what could be compared, and the gap log keeps what was found", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/tie-out");
  await expect(page.getByRole("heading", { level: 1, name: "Compare with Xero" })).toBeVisible();
  // Only a trial balance as at the day before the cutover is stored: no month ends with Xero
  // reconciled, so nothing is compared, and the screen says so instead of saying all is well.
  await expect(page.getByText("No month can be compared yet.")).toBeVisible();
  // The way forward is the one main button, inside what is said.
  await expect(
    page.locator("main").getByRole("link", { name: "Import Xero files" }).first(),
  ).toBeVisible();
  await scanBothThemes(page, "the comparison with nothing to compare");
  await noSidewaysScroll(page, "the comparison");

  // Recording is offered only when there is something to record, and says how many items it added.
  const record = page.getByRole("button", { name: "Add to Things to check" });
  if ((await record.count()) > 0) {
    await record.click();
    await expect(
      page.getByText(/\d+ items? (was|were) added\. \d+ (was|were) already on the list\./),
    ).toBeVisible();
  }

  // A gap is added by hand, and closed only with a note.
  await page.goto("/gaps");
  await expect(page.getByRole("heading", { level: 1, name: "Things to check" })).toBeVisible();
  await page.getByRole("button", { name: "Add an item" }).click();
  await page
    .getByLabel("Title", { exact: true })
    .fill("Xero's repeating invoices have no home here");
  await pick(page, page.getByLabel("Kind"), "Missing feature");
  await page.getByLabel("Detail").fill("Two customers are billed every month.");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByText("Item added.")).toBeVisible();
  const card = page.getByRole("article").filter({ hasText: "repeating invoices" });
  await expect(card).toBeVisible();
  await expect(card.getByText("Missing feature")).toBeVisible();
  await scanBothThemes(page, "the gap log with one open gap");

  await card.getByRole("button", { name: "Mark as checked" }).click();
  const note = card.getByLabel("What was found", { exact: true });
  await expect(note).toBeFocused();
  await card.getByRole("button", { name: "Mark as checked" }).click();
  await expect(card.getByText(/Write a note of what you found first/)).toBeVisible();
  await note.fill("Not needed: the studio bills by hand.");
  await card.getByRole("button", { name: "Mark as checked" }).click();
  await expect(page.getByText("Everything from Xero is checked.", { exact: true })).toBeVisible();
  const closed = await api(request, "gaps.list", { status: "closed" });
  expect(closed.gaps).toHaveLength(1);
  expect(closed.gaps[0].resolution).toBe("Not needed: the studio bills by hand.");

  await page.getByText(/^Checked \(/).click();
  await expect(page.getByText("Not needed: the studio bills by hand.")).toBeVisible();
  await page.getByRole("button", { name: "Reopen" }).click();
  await expect(page.getByText("Nothing has been checked yet.", { exact: true })).toBeVisible();
  expect((await api(request, "gaps.list", { status: "open" })).gaps).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("the Xero screens fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/xero", "/tie-out", "/gaps"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noSidewaysScroll(page, path);
  }
  await page.goto("/gaps");
  await scanBothThemes(page, "the gap log at phone width");
});
