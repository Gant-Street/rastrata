import { expect, type Page, test } from "@playwright/test";

// The Home components against fictional data in Storybook. (Every story is also swept for axe in both
// themes by lane-stories.spec.ts; the page against the real service is in apps/web, tests/browser.)
const story = (group: string, id: string) =>
  `/iframe.html?id=lanes-uxhome-${group}--${id}&viewMode=story`;
const start = (id: string) => story("start-of-a-new-book", id);
const needs = (id: string) => story("needs-you", id);
const money = (id: string) => story("money-in-and-out", id);
const home = (id: string) => story("home", id);

const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

// ---- The start of a new book ---------------------------------------------------------------------

test("the start is one thing to do: a title, a sentence, one button, and the other way in beside it", async ({
  page,
}) => {
  await page.goto(start("connect-a-bank"));
  await expect(
    page.getByRole("heading", { name: "Connect a bank or card to start" }),
  ).toBeVisible();
  await expect(page.getByText("Its transactions come in for you to review.")).toBeVisible();
  const connect = page.getByRole("link", { name: "Connect account", exact: true });
  await expect(connect).toHaveAttribute("href", "#banks");
  await expect(connect).toHaveAttribute("data-variant", "primary");
  const other = page.getByRole("link", { name: "Import statement", exact: true });
  await expect(other).toHaveAttribute("href", "#import");
  // The other way in is a second, quieter button on the main one's line: a way to do something is a button.
  await expect(page.locator(".rt-start .rt-button")).toHaveCount(2);
  await expect(other).toHaveAttribute("data-variant", "secondary");
  const button = await connect.boundingBox();
  const link = await other.boundingBox();
  expect(link?.x).toBeGreaterThan((button?.x ?? 0) + (button?.width ?? 0));
  expect(
    Math.abs(
      (link?.y ?? 0) + (link?.height ?? 0) / 2 - ((button?.y ?? 0) + (button?.height ?? 0) / 2),
    ),
  ).toBeLessThan(4);
  // No list of steps, and nothing ticked.
  await expect(page.getByText("Finish setting up")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Setup steps" })).toHaveCount(0);
});

test("under the start, one row for each person it might be for, and the row is the link", async ({
  page,
}) => {
  await page.goto(start("connect-a-bank"));
  const lines = page.locator(".rt-start-lines").getByRole("listitem");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText("Moving from another system");
  await expect(lines.nth(1)).toContainText("For the agent you already use");
  // No sentence carries a link: each row holds one link, and it is the whole row.
  await expect(page.locator(".rt-start-lines li > a.rt-start-row")).toHaveCount(2);
  await expect(
    page.getByRole("link", { name: "Bring in your books", exact: true }),
  ).toHaveAttribute("href", "#bring-in");
  await expect(page.getByRole("link", { name: "Connect an agent", exact: true })).toHaveAttribute(
    "href",
    "#agent",
  );
  // With no line to say, there is no list and no rule over nothing.
  await page.goto(start("no-quiet-lines"));
  await expect(
    page.getByRole("heading", { name: "Connect a bank or card to start" }),
  ).toBeVisible();
  await expect(page.locator(".rt-start-lines")).toHaveCount(0);
});

test("where no bank can be connected the statement file is the one way in", async ({ page }) => {
  await page.goto(start("import-a-statement"));
  await expect(page.getByRole("heading", { name: "Import a statement to start" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Import statement", exact: true })).toHaveAttribute(
    "data-variant",
    "primary",
  );
  await expect(page.locator(".rt-start .rt-button")).toHaveCount(1);
});

test("on a phone the start fits, with both ways in", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(start("at-phone-width"));
  await expect(
    page.getByRole("heading", { name: "Connect a bank or card to start" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect account", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Import statement", exact: true })).toBeVisible();
  expect(await fits(page)).toBe(true);
});

// ---- Needs you ------------------------------------------------------------------------------------

test("each row is one sentence and the row is its link, in the order given, and the heading counts them", async ({
  page,
}) => {
  await page.goto(needs("three-things"));
  await expect(page.getByRole("heading", { name: /^Needs you/ })).toBeVisible();
  const list = page.getByRole("list", { name: "Things that need you" });
  const items = list.getByRole("listitem");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText("8 transactions to review.");
  await expect(items.nth(1)).toContainText("5 things stand in the way of closing March 2026.");
  await expect(items.nth(2)).toContainText("Your books are not safely backed up.");
  // Each row holds one link, the whole row, with a chevron at its end: no row has a button of its own.
  for (const item of await items.all()) {
    await expect(item.getByRole("link")).toHaveCount(1);
    await expect(item.locator("a.rt-need-link > svg")).toHaveCount(1);
  }
  await expect(list.locator(".rt-button")).toHaveCount(0);
  await expect(items.nth(0).getByRole("link")).toHaveAttribute("href", "#inbox");
  // The count is the chip beside the heading; a screen reader hears it in the heading.
  await expect(page.locator(".rt-needs-count")).toHaveText("3");
  await expect(page.getByRole("heading", { name: /^Needs you\s*, 3$/ })).toBeAttached();
  // The tone is said in words as well as drawn.
  await expect(items.nth(0)).toContainText("Needs attention:");
});

test("a row's link says its tone, its sentence and its verb, so a list of links still says what each one does", async ({
  page,
}) => {
  await page.goto(needs("three-things"));
  const items = page.getByRole("list", { name: "Things that need you" }).getByRole("listitem");
  await expect(items.nth(0).getByRole("link")).toHaveAccessibleName(
    "Needs attention: 8 transactions to review. Review",
  );
  await expect(items.nth(2).getByRole("link")).toHaveAccessibleName(
    /Your books are not safely backed up\. See why$/,
  );
  // The verb is said, not drawn: the row shows only its sentence.
  await expect(items.nth(0).getByText("Review", { exact: true })).toHaveClass(/rt-sr-only/);
});

test("a failure has its own marker and says so in words", async ({ page }) => {
  await page.goto(needs("a-problem"));
  const first = page.getByRole("listitem").first();
  await expect(first.locator(".rt-tone-marker")).toHaveAttribute("data-tone", "problem");
  await expect(first).toContainText("Problem:");
  await expect(first).toContainText("2 Stripe payouts do not add up.");
});

test("five rows is the most, and what does not fit opens in place", async ({ page }) => {
  await page.goto(needs("more-than-fit"));
  await expect(page.getByRole("listitem")).toHaveCount(5);
  await expect(page.locator(".rt-needs-count")).toHaveText("7");
  await page.getByRole("button", { name: "Show 2 more" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(7);
  await expect(page.getByText("1 agent stops working within 14 days.")).toBeVisible();
  await page.getByRole("button", { name: "Show fewer" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(5);
});

test("nothing to do is said once every check was read; a new book says nothing needs it yet; reading says checking", async ({
  page,
}) => {
  await page.goto(needs("nothing-needs-you"));
  await expect(page.getByText("All clear")).toBeVisible();
  await expect(page.getByText("Nothing needs you right now.")).toBeVisible();
  await expect(page.locator(".rt-needs-count")).toHaveCount(0);
  await page.goto(needs("new-book"));
  await expect(page.getByText("Ready when you are")).toBeVisible();
  await expect(
    page.getByText("Connect a bank or card, or import a statement to get started."),
  ).toBeVisible();
  await page.goto(needs("checking"));
  await expect(page.getByRole("status").filter({ hasText: "Checking…" })).toBeVisible();
  await expect(page.locator("section.rt-needs")).toHaveAttribute("aria-busy", "true");
  await expect(page.getByText("All clear")).toHaveCount(0);
});

test("a check that could not be read is said, with a way to try again, and never reads as all clear", async ({
  page,
}) => {
  await page.goto(needs("something-could-not-be-checked"));
  await expect(page.getByRole("alert")).toContainText("Backups and Stripe could not be checked.");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByText("8 transactions to review.")).toBeVisible();
  // How many need you is not known while a check failed, so the heading says no figure.
  await expect(page.locator(".rt-needs-count")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Needs you", exact: true })).toBeVisible();
  // One ink rule over the rows: the list under the failed check carries on without a second one.
  await expect(page.locator(".rt-needs-list")).toHaveCSS("border-top-width", "0px");
  await page.goto(needs("nothing-could-be-checked"));
  await expect(page.getByText("All clear")).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText("What needs you could not be checked.");
});

test("on a narrow row a long sentence takes the row, and the whole row is the link", async ({
  page,
}) => {
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(needs("long-sentence-at-phone-width"));
    for (const row of await page.getByRole("listitem").all()) {
      const box = await row.boundingBox();
      const link = await row.getByRole("link").boundingBox();
      const text = await row.locator(".rt-need-text").boundingBox();
      // The target is the row, at least as tall as a finger.
      expect(Math.abs((link?.width ?? 0) - (box?.width ?? 0))).toBeLessThan(2);
      expect(link?.height).toBeGreaterThanOrEqual(44);
      // The sentence has the row but for its marker and its chevron.
      expect(text?.width).toBeGreaterThan((box?.width ?? 0) * 0.7);
    }
    expect(await fits(page)).toBe(true);
  }
});

// ---- Money in and out -----------------------------------------------------------------------------

test("six months are drawn as two bars a month, to a scale whose top is an easy number", async ({
  page,
}) => {
  await page.goto(money("six-months"));
  await expect(page.getByRole("heading", { name: "Money in and out" })).toBeVisible();
  // The line under the chart says the months its net covers, once.
  await expect(page.getByText("Last 6 months")).toHaveCount(1);
  const chart = page.getByRole("figure", { name: /Bar chart of money in and money out/ });
  await expect(chart).toBeVisible();
  await expect(chart.locator(".rt-inout-col")).toHaveCount(6);
  await expect(chart.locator(".rt-inout-bar")).toHaveCount(12);
  await expect(chart.getByText("10,000")).toBeVisible();
  await expect(chart.getByText("5,000")).toBeVisible();
  await expect(chart.locator(".rt-inout-month")).toHaveText([
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
  ]);
  // September took in 9,360.00 on a scale that tops out at 10,000: the bar stands 93.6% of the plot.
  const plot = (await chart.locator(".rt-inout-plot").boundingBox())?.height ?? 0;
  const bar =
    (await chart.locator(".rt-inout-col").nth(4).locator('[data-series="in"]').boundingBox())
      ?.height ?? 0;
  expect(Math.abs(bar / plot - 0.936)).toBeLessThan(0.02);
  // The legend says which is which, and the second is hatched with an SVG pattern so no meaning rests on colour.
  const legend = page.locator(".rt-inout-legend");
  await expect(legend).toContainText("Money in");
  await expect(legend).toContainText("Money out");
  const hatch = await chart
    .locator('.rt-inout-bar[data-series="out"] rect')
    .first()
    .getAttribute("fill");
  expect(hatch).toMatch(/^url\(#.+\)$/);
});

test("the same figures are a table for a screen reader, and each month is an accessible button", async ({
  page,
}) => {
  await page.goto(money("six-months"));
  const table = page.getByRole("table", { name: /Money in and out by month/ });
  await expect(table).toBeAttached();
  await expect(table.getByRole("row")).toHaveCount(7);
  const first = table.getByRole("row").nth(1);
  await expect(first.getByRole("rowheader")).toHaveText("May 2026");
  await expect(first.getByRole("cell").nth(0)).toHaveText("6,300.00");
  await expect(first.getByRole("cell").nth(1)).toHaveText("2,100.00");
  // The table is out of sight, the figure says the table has its figures, and each of the six months is a button.
  await expect(table).toHaveClass(/rt-sr-only/);
  await expect(
    page.getByRole("figure", { name: /the table after it has them all\.$/ }),
  ).toBeVisible();
  await expect(page.locator(".rt-inout-chart").getByRole("button")).toHaveCount(6);
});

test("hovering a month opens its readout card without moving the line below", async ({ page }) => {
  await page.goto(money("six-months"));
  const facts = page.locator(".rt-inout-facts");
  await expect(facts).toHaveText(/^Last 6 months\s*Net profit 21,301\.41$/);
  await expect(facts.locator("dt")).toHaveCount(1);
  const before = await facts.boundingBox();
  await page.locator(".rt-inout-col").nth(2).hover();
  const readout = page.locator(".rt-inout-readout");
  await expect(readout).toBeVisible();
  await expect(readout).toContainText("July 2026");
  await expect(readout).toContainText("5,200.00");
  await expect(readout).toContainText("4,870.20");
  // The line under the chart stays in place.
  expect(await facts.boundingBox()).toEqual(before);
  await page.mouse.move(0, 0);
  await expect(readout).toBeHidden();
});

test("a tap opens a month's readout card and keeps it open; a second tap closes it", async ({
  browser,
}) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await page.goto(money("at-phone-width"));
  const facts = page.locator(".rt-inout-facts");
  await expect(facts).toContainText("Last 6 months");
  const column = page.locator(".rt-inout-col").nth(4);
  const readout = page.locator(".rt-inout-readout");
  await column.tap();
  await expect(readout).toBeVisible();
  await expect(readout).toContainText("September 2026");
  await expect(readout).toContainText("9,360.00");
  await column.tap();
  await expect(readout).toBeHidden();
  await context.close();
});

test("an accrual book says income and expenses, not money", async ({ page }) => {
  await page.goto(money("accrual-book"));
  await expect(page.getByRole("heading", { name: "Income and expenses" })).toBeVisible();
  await expect(page.getByText("Money in", { exact: true })).toHaveCount(0);
  await expect(page.locator(".rt-inout-legend")).toContainText("Income");
  await expect(page.locator(".rt-inout-legend")).toContainText("Expenses");
});

test("a month before the books began is not a zero, and one that could not be read says so", async ({
  page,
}) => {
  await page.goto(money("books-began-recently"));
  const table = page.getByRole("table");
  await expect(table.getByText("Before your books began")).toHaveCount(3);
  await page.goto(money("one-month-could-not-be-read"));
  await expect(page.getByRole("table").getByText("Could not be read")).toHaveCount(1);
});

test("nothing recorded is one sentence, not an empty plot; reading and failing say so", async ({
  page,
}) => {
  await page.goto(money("nothing-recorded"));
  await expect(page.getByText("Nothing recorded in these months yet.")).toBeVisible();
  await expect(page.locator(".rt-inout-chart")).toHaveCount(0);
  await page.goto(money("reading"));
  await expect(
    page.getByRole("status").filter({ hasText: "Reading the last six months…" }),
  ).toBeVisible();
  await page.goto(money("failed"));
  await expect(page.getByRole("alert")).toContainText("Money in and out could not be read");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("a loss keeps its sign, and seven-figure months do not widen the page", async ({ page }) => {
  await page.goto(money("a-loss-so-far"));
  // A loss is said as a loss, over the same months as the bars.
  await expect(page.locator(".rt-inout-facts")).toHaveText(/^Last 6 months\s*Net loss 21,301\.41$/);
  await page.goto(money("big-numbers"));
  expect(await fits(page)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(money("at-phone-width"));
  expect(await fits(page)).toBe(true);
  await expect(page.locator(".rt-inout-col")).toHaveCount(6);
});

// ---- The page --------------------------------------------------------------------------------------

test("on a wide page what needs you and the money sit side by side, and on a phone they stack", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(home("working-day"));
  const needsBox = await page.locator("section.rt-needs").boundingBox();
  const moneyBox = await page.locator("section.rt-inout").boundingBox();
  expect(Math.abs((needsBox?.y ?? 0) - (moneyBox?.y ?? 99))).toBeLessThan(2);
  expect(moneyBox?.x).toBeGreaterThan((needsBox?.x ?? 0) + (needsBox?.width ?? 0) - 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(home("at-phone-width"));
  const stackedNeeds = await page.locator("section.rt-needs").boundingBox();
  const stackedMoney = await page.locator("section.rt-inout").boundingBox();
  expect(stackedMoney?.y).toBeGreaterThan((stackedNeeds?.y ?? 0) + (stackedNeeds?.height ?? 0) - 1);
  expect(await fits(page)).toBe(true);
});

test("a new book's page is the start alone: no section with nothing to say", async ({ page }) => {
  await page.goto(home("new-book"));
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Connect a bank or card to start" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(1);
  await expect(page.locator(".rt-needs, .rt-inout, .rt-tiles, .rt-need")).toHaveCount(0);
  await expect(page.getByText(/Nothing (needs you|recorded)/)).toHaveCount(0);
  await expect(page.locator('.rt-today .rt-button[data-variant="primary"]')).toHaveCount(1);
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(home("new-book-at-phone-width"));
    await expect(
      page.getByRole("heading", { name: "Connect a bank or card to start" }),
    ).toBeVisible();
    expect(await fits(page)).toBe(true);
  }
});

test("a working day is what needs you, the money, then the accounts", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(home("working-day"));
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    /^Needs you/,
    "Money in and out",
    "Accounts",
  ]);
  const needsBox = await page.locator("section.rt-needs").boundingBox();
  const tilesBox = await page.locator(".rt-tiles").boundingBox();
  expect(tilesBox?.y).toBeGreaterThan((needsBox?.y ?? 0) + (needsBox?.height ?? 0) - 1);
  // Each thing to do is a row that is its own link, so no button stands in what needs you.
  await expect(page.locator(".rt-needs .rt-button")).toHaveCount(0);
  // Nothing about the book under the title, and no list of setup steps.
  await expect(page.getByText(/Cash basis|Fiscal year/)).toHaveCount(0);
  await expect(page.getByText("Finish setting up")).toHaveCount(0);
});

test("before anything is posted there is no chart, and what needs you fills the row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(home("first-import"));
  await expect(page.locator(".rt-inout")).toHaveCount(0);
  const needsBox = await page.locator("section.rt-needs").boundingBox();
  const whole = await page.locator(".rt-home-columns").boundingBox();
  expect(Math.abs((needsBox?.width ?? 0) - (whole?.width ?? 0))).toBeLessThan(2);
});

test("a book with everything done says nothing needs it, once", async ({ page }) => {
  await page.goto(home("all-quiet"));
  await expect(page.getByText("All clear")).toBeVisible();
  // Nothing asks to be done: no main button. (A tile may still offer a quiet one, to connect Stripe.)
  await expect(page.locator('.rt-today .rt-button[data-variant="primary"]')).toHaveCount(0);
});

test("the summary's figures carry no currency code, and the chart under it says no second net profit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(home("with-summary"));
  const strip = page.locator(".rt-kpi");
  await expect(strip.locator(".rt-kpi-value")).toHaveText([
    "26,729.65",
    "45,094.11",
    "35,256.96",
    "9,837.15",
  ]);
  await expect(strip).not.toContainText("USD");
  await expect(strip.getByText("This year")).toHaveCount(3);
  // The strip says the year's net profit, so the chart has no footer saying another one.
  await expect(page.locator(".rt-inout-facts")).toHaveCount(0);
  await expect(page.getByText(/Net profit/)).toHaveCount(1);
  // With no strip, the chart keeps its line.
  await page.goto(home("working-day"));
  await expect(page.locator(".rt-inout-facts")).toHaveText(
    /^Last 6 months\s*Net profit 21,301\.41$/,
  );
});

test("the start's rows are what each does, who it is for in grey under it, and a chevron", async ({
  page,
}) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(start("connect-a-bank"));
    for (const row of await page.locator(".rt-start-row").all()) {
      const label = await row.locator(".rt-start-row-label").boundingBox();
      const note = await row.locator(".rt-start-row-note").boundingBox();
      const chevron = await row.locator("svg").boundingBox();
      // The note sits under the name, from the same edge, and the chevron is at the row's end.
      expect(note?.y).toBeGreaterThanOrEqual((label?.y ?? 0) + (label?.height ?? 0) - 1);
      expect(Math.abs((note?.x ?? 0) - (label?.x ?? 0))).toBeLessThan(1);
      const box = await row.boundingBox();
      expect(
        (box?.x ?? 0) + (box?.width ?? 0) - ((chevron?.x ?? 0) + (chevron?.width ?? 0)),
      ).toBeLessThan(2);
    }
  }
});
