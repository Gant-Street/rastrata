import { expect, type Page, test } from "@playwright/test";

/** Who made an entry (Lanes/UXAccounting/Transaction drawer and Entry history): a line under the date says on what
 * day it was posted and by whom, with the maker last so any name reads as a sentence, and who approved it; a History
 * feed at the foot says what was done since, a sentence for each with when under it, in the names Activity gives.
 * An entry whose maker was never recorded says nothing of who made it. The panel's buttons sit in a bar along its
 * bottom. */
const drawer = (name: string) =>
  `/iframe.html?id=lanes-uxaccounting-transaction-drawer--${name}&viewMode=story`;
const entryPage = (name: string) =>
  `/iframe.html?id=lanes-uxaccounting-entry-history--${name}&viewMode=story`;

const said = async (page: Page): Promise<string[]> =>
  (await page.locator(".rt-entry-history-what").allTextContents()).map((text) =>
    text.replace(/\s+/g, " ").trim(),
  );
const when = async (page: Page): Promise<string[]> =>
  (await page.locator(".rt-entry-history-when").allTextContents()).map((text) => text.trim());

test("an agent named for its computer posted it: the line puts the name last and says you approved it", async ({
  page,
}) => {
  await page.goto(drawer("posted-by-agent-on-mac-book-pro"));
  const sheet = page.getByRole("dialog");
  await expect(sheet.locator(".rt-txn-made-by")).toHaveText(
    "Posted on Mar 19, 2026 by Agent on MacBook-Pro. You approved it.",
  );
  const history = sheet.getByRole("region", { name: "History" });
  await expect(history).toBeVisible();
  expect(await said(page)).toEqual([
    "You created it",
    "Agent on MacBook-Pro posted it",
    "You added an invoice",
  ]);
  expect(await when(page)).toEqual([
    "Mar 18, 2026, 4:02 PM",
    "Mar 19, 2026, 3:15 PM",
    "Mar 19, 2026, 5:40 PM",
  ]);
  await expect(history.locator(".rt-change-role-tag")).toHaveCount(0);
});

test("an agent whose name does not say so is called your agent the first time, and is never tagged", async ({
  page,
}) => {
  await page.goto(drawer("posted-by-your-agent"));
  const sheet = page.getByRole("dialog");
  await expect(sheet.locator(".rt-txn-made-by")).toHaveText(
    "Posted on Mar 19, 2026 by weekly-run, your agent. You approved it.",
  );
  const history = sheet.getByRole("region", { name: "History" });
  await expect(history).toBeVisible();
  expect(await said(page)).toEqual([
    "You created it",
    "weekly-run, your agent, posted it",
    "weekly-run added a note",
    "You added an invoice",
  ]);
  await expect(history.locator(".rt-change-role-tag")).toHaveCount(0);
});

test("the feed is a column of sentences with a square on a line beside each, the same on a phone", async ({
  page,
}) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(drawer("posted-by-your-agent"));
    const items = page.locator(".rt-entry-history li");
    await expect(items).toHaveCount(4);
    // The time sits under the sentence, at the same left edge, at every width.
    const what = await page.locator(".rt-entry-history-what").first().boundingBox();
    const at = await page.locator(".rt-entry-history-when").first().boundingBox();
    expect(at && what && Math.abs(at.x - what.x)).toBeLessThan(1);
    expect(at && what && at.y).toBeGreaterThan((what?.y ?? 0) + (what?.height ?? 0) - 1);
  }
});

test("the panel's buttons are in a bar along the bottom: Open full page on the left, the actions on the right", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(drawer("posted-by-your-agent"));
  const sheet = page.getByRole("dialog");
  const bar = sheet.locator(".rt-dialog-actions");
  const full = bar.getByRole("link", { name: "Open full page" });
  const reverse = bar.getByRole("button", { name: "Reverse" });
  await expect(full).toBeVisible();
  await expect(reverse).toBeVisible();
  await expect(sheet.locator(".rt-dialog-toolbar")).toHaveCount(0);
  const panel = await sheet.boundingBox();
  const barBox = await bar.boundingBox();
  // Pinned to the bottom of the panel.
  expect(
    Math.abs((barBox?.y ?? 0) + (barBox?.height ?? 0) - ((panel?.y ?? 0) + (panel?.height ?? 0))),
  ).toBeLessThan(2);
  expect((await full.boundingBox())?.x ?? 0).toBeLessThan((await reverse.boundingBox())?.x ?? 0);
  // On a phone the actions sit side by side at the same width, with Open full page across the bar under them.
  await page.setViewportSize({ width: 390, height: 844 });
  const actions = bar.locator("[data-action]");
  const first = await actions.nth(0).boundingBox();
  const second = await actions.nth(1).boundingBox();
  const fullBox = await full.boundingBox();
  expect(Math.abs((first?.width ?? 0) - (second?.width ?? 0))).toBeLessThan(2);
  expect(Math.abs((first?.y ?? 0) - (second?.y ?? 0))).toBeLessThan(1);
  expect(fullBox?.y ?? 0).toBeGreaterThan((first?.y ?? 0) + (first?.height ?? 0) - 1);
  expect(Math.round(fullBox?.width ?? 0)).toBeGreaterThan(Math.round((first?.width ?? 0) * 1.5));
});

test("an entry you posted says so, and has no history that would only repeat it", async ({
  page,
}) => {
  await page.goto(drawer("posted-by-you"));
  const sheet = page.getByRole("dialog");
  await expect(sheet.locator(".rt-txn-made-by")).toHaveText("Posted on Mar 18, 2026 by you.");
  await expect(sheet.getByRole("region", { name: "History" })).toHaveCount(0);
});

test("an entry whose maker was never recorded says nothing of who made it, and lists only what it can name", async ({
  page,
}) => {
  await page.goto(drawer("posted-before-makers-were-recorded"));
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Notes & receipts" })).toBeVisible();
  await expect(sheet.locator(".rt-txn-made-by")).toHaveCount(0);
  await expect(sheet).not.toContainText("Posted on");
  expect(await said(page)).toEqual(["You added an invoice"]);
});

test("on an entry's page the line replaces when it was recorded, and History sits at the foot", async ({
  page,
}) => {
  await page.goto(entryPage("posted-by-agent-on-mac-book-pro"));
  await expect(page.locator(".entry-made-by")).toHaveText(
    "Posted on Dec 9, 2026 by Agent on MacBook-Pro. You approved it.",
  );
  await expect(page.locator(".entry-facts-row")).not.toContainText("Recorded");
  await expect(page.getByRole("region", { name: "History" })).toBeVisible();
  await page.goto(entryPage("posted-before-makers-were-recorded"));
  await expect(page.locator(".entry-facts-row")).toContainText("Recorded");
  await expect(page.locator(".entry-made-by")).toHaveCount(0);
});
