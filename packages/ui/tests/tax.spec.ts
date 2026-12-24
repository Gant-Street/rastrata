import { expect, type Page, test } from "@playwright/test";

// The Tax components where they have to adapt: a field inside a tab, and the tables at a phone's width. (The
// whole flow against the real service is in apps/web, tests/browser/tax.spec.ts, and every story is scanned in
// both themes by lane-stories.spec.ts.)
const story = (id: string) => `/iframe.html?id=lanes-tax-${id}&viewMode=story`;
const PHONE = { width: 390, height: 800 };
const DESKTOP = { width: 1280, height: 800 };

/** True when the page does not scroll sideways. */
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("a field inside a tab looks like the same field outside one", async ({ page }) => {
  await page.goto(story("states--select-in-a-tab"));
  const triggers = page.locator(".rt-select-trigger");
  await expect(triggers).toHaveCount(2);
  const look = (index: number) =>
    triggers.nth(index).evaluate((element) => {
      const style = getComputedStyle(element);
      return [
        style.borderTopWidth,
        style.borderBottomWidth,
        style.color,
        style.backgroundColor,
        style.paddingTop,
      ].join(" | ");
    });
  expect(await look(0)).toBe(await look(1));
  // The tabs themselves keep their own look: a pale line under the list and a 2px ink line under the one chosen
  // (docs/reference/design-language.md).
  const selected = page.getByRole("tab", { name: "Worksheet" });
  expect(await selected.evaluate((element) => getComputedStyle(element).borderBottomWidth)).toBe(
    "2px",
  );
});

test("a pack's files are one item each on a phone: the name with its size at the right, what it is under them", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto(story("export-for-your-cpa--export-downloaded"));
  await expect(page.locator(".rt-tax-filecolumn").first()).toBeVisible();
  await page.setViewportSize(PHONE);
  const path = page.locator(".rt-tax-path").first();
  const size = page.locator("tbody .rt-tax-filecolumn").first();
  const what = page.locator(".rt-tax-filewhat").first();
  await expect(size).toBeVisible();
  const [pathBox, sizeBox, whatBox] = await Promise.all([
    path.boundingBox(),
    size.boundingBox(),
    what.boundingBox(),
  ]);
  // The size is on the name's line, at the right; what the file is comes under them.
  expect(Math.abs((sizeBox?.y ?? 0) - (pathBox?.y ?? Infinity))).toBeLessThan(4);
  expect(sizeBox?.x ?? 0).toBeGreaterThan(pathBox?.x ?? Infinity);
  expect(whatBox?.y ?? 0).toBeGreaterThan((pathBox?.y ?? Infinity) + (pathBox?.height ?? 0) - 1);
  // A file name breaks at a hyphen or a slash and never inside a word.
  expect(await path.evaluate((element) => getComputedStyle(element).overflowWrap)).toBe(
    "break-word",
  );
  expect(await fits(page)).toBe(true);
});

test("the preview of an accountant's file fits a phone: each problem is said once, in red under its entry, and nothing scrolls", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await page.goto(story("adjusting-entries--adjustments-problems"));
  const table = page.locator(".rt-tax-entrytable");
  await expect(table).toBeVisible();
  // No status column: an entry's problem is its own red line.
  await expect(table.getByRole("columnheader", { name: "Status" })).toHaveCount(0);
  await expect(table.locator(".rt-tax-problem[data-severity='error']").first()).toBeVisible();
  const region = table.locator("xpath=..");
  expect(
    await region.evaluate((element) => element.scrollWidth <= element.clientWidth),
    "the preview's table is wider than its region",
  ).toBe(true);
  expect(await fits(page)).toBe(true);
});

test("the worksheet keeps both columns of figures beside their labels at a phone's width", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await page.goto(story("worksheet--worksheet-schedule-c"));
  const figure = page.locator(".rt-tax-worksheet tbody td.rt-number").last();
  await expect(figure).toBeVisible();
  const box = await figure.boundingBox();
  expect(box?.x ?? Infinity, "the last figure's left edge").toBeLessThan(PHONE.width);
  expect(
    (box?.x ?? Infinity) + (box?.width ?? 0),
    "the last figure's right edge",
  ).toBeLessThanOrEqual(PHONE.width);
  // The heading keeps the date range whole.
  const dates = page.locator(".rt-tax-tablehead-dates").first();
  const lines = await dates.evaluate((element) => element.getClientRects().length);
  expect(lines).toBe(1);
  expect(await fits(page)).toBe(true);
});
