import { expect, test } from "@playwright/test";
import { shown } from "./support/shown";
// Transactions (For review) against fictional transactions in Storybook: the switch under the title, the
// account select, the category and Accept on each row, the pane with the reason and its action bar, Undo, a
// payout and the transactions it books, and the keyboard. (The whole flow against the real service is in
// apps/web, tests/browser/inbox.spec.ts, and every story is scanned in both themes by lane-stories.spec.ts.)
const story = (id: string) => `/iframe.html?id=lanes-ingest-inbox--${id}&viewMode=story`;
const rows = (page: import("@playwright/test").Page) => page.locator(".rt-inbox-table tbody tr");
const note = (page: import("@playwright/test").Page) => page.locator(".rt-inbox-note");
const pane = (page: import("@playwright/test").Page) => page.locator(".rt-inbox-detail");
/** Open a transaction in the pane, by its description. */
const openRow = (page: import("@playwright/test").Page, text: string) =>
  rows(page).filter({ hasText: text }).first().locator(".rt-inbox-description").click();
/** Where a thing is on the screen: it has to be on it. */
async function box(locator: import("@playwright/test").Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("not on the screen");
  return found;
}
/** The category on a row: filled in and quiet where one is suggested, a field that asks where none is. */
const category = (row: import("@playwright/test").Locator) =>
  row.locator(".rt-inbox-col-category").getByRole("combobox");

test("For review narrows by money in or out, an amount, a suggestion and a period", async ({
  page,
}) => {
  await page.goto(story("default"));
  await expect(rows(page).first()).toBeVisible();
  const all = await rows(page).count();
  await page.getByRole("button", { name: /^Filter/ }).click();
  const fold = page.locator(".rt-inbox-filter-more");
  // The dates are one field with ready-made periods, as on All transactions; every date to start.
  await expect(fold.getByRole("combobox", { name: "Dates" })).toHaveText(/All dates/);
  await fold.getByRole("combobox", { name: "Money in or out" }).click();
  await page.getByRole("option", { name: "Money out", exact: true }).click();
  for (const row of await rows(page).all()) {
    await expect(row.locator(".rt-inbox-col-received")).toHaveText("");
  }
  // An amount bound is read exactly when the field is left; what is not an amount says so.
  const from = fold.getByRole("textbox", { name: "Amount from" });
  await from.fill("fifty");
  await from.press("Tab");
  await expect(fold.getByText("Type an amount, like 50.00.")).toBeVisible();
  await from.fill("1,000");
  await from.press("Enter");
  await expect(from).toHaveValue("1,000.00");
  await expect(fold.getByText("Type an amount, like 50.00.")).toHaveCount(0);
  await expect.poll(() => rows(page).count()).toBeLessThan(all);
  await from.fill("");
  await from.press("Enter");
  await fold.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Needs a category" }).click();
  // What needs a category has no suggestion to accept.
  await expect(
    page.getByRole("region", { name: "From your rules, payees and matches" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Filter, 2 on" })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(rows(page)).toHaveCount(all);
});

test("a payout says how many transactions it books and can show just those", async ({ page }) => {
  await page.goto(story("payout-and-its-lines"));
  await expect(
    page.getByText(
      /This payout includes 4 transactions\. Book the payout and they are booked with it\./,
    ),
  ).toBeVisible();
  await expect(rows(page)).toHaveCount(8);

  await page.getByRole("button", { name: "Show the transactions it books" }).click();
  await expect(page.getByText("Showing only the transactions booked by")).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  for (const row of await rows(page).all()) {
    // One quiet note under its name says what covers it; its category cell is left empty.
    await expect(row).toContainText("Covered by payout");
    await expect(row).not.toContainText("Nothing to decide");
    await expect(row.getByText("Covered", { exact: true })).toBeVisible();
  }

  await page.getByRole("button", { name: "Back to the list" }).click();
  await expect(page.getByText("Showing only the transactions booked by")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(8);
});

test("a Stripe deposit offers to connect Stripe while it is not connected, and Not now takes the offer away", async ({
  page,
}) => {
  await page.goto(story("stripe-payout-not-connected"));
  const offer = pane(page).getByText("This looks like a payout from Stripe.");
  await expect(offer).toBeVisible();
  await expect(
    pane(page).getByText(
      "If you connect Stripe, each payout is split into the sales and fees behind it.",
    ),
  ).toBeVisible();
  await expect(pane(page).getByRole("link", { name: "Connect Stripe" })).toHaveAttribute(
    "href",
    "#connect-stripe",
  );
  // It sits above the category, where it is read before a category is chosen.
  expect((await box(offer)).y).toBeLessThan(
    (await box(pane(page).locator(".rt-inbox-field-label", { hasText: "Category" }))).y,
  );

  // Money out is not a payout.
  await openRow(page, "ADOBE CREATIVE CLOUD");
  await expect(pane(page)).toContainText("ADOBE CREATIVE CLOUD");
  await expect(offer).toHaveCount(0);

  // Not now: the offer is gone from this payout and from the next.
  await openRow(page, "STRIPE TRANSFER ST-T1U3V5W7");
  await pane(page).getByRole("button", { name: "Not now" }).click();
  await expect(offer).toHaveCount(0);
  await openRow(page, "STRIPE TRANSFER ST-P3Q5R7S9");
  await expect(pane(page)).toContainText("ST-P3Q5R7S9");
  await expect(offer).toHaveCount(0);
});

test("a covered transaction says it follows its payout and offers nothing of its own", async ({
  page,
}) => {
  await page.goto(story("covered-line"));
  await expect(page.getByText("This transaction is booked with its payout.")).toBeVisible();
  // Its own pane has no decision to make, and its row has no button.
  await expect(
    pane(page).getByRole("button", { name: /^(Accept|Categorize|Exclude)/ }),
  ).toHaveCount(0);
  await expect(
    rows(page)
      .nth(1)
      .getByRole("button", { name: /^(Accept|Categorize)/ }),
  ).toHaveCount(0);

  // Ticking covered transactions does not offer to decide them.
  await rows(page).nth(1).locator(".rt-inbox-checkbox").locator("xpath=ancestor::label[1]").click();
  const bar = page.getByRole("region", { name: "Actions for the selected transactions" });
  await expect(bar).toContainText("1 transaction selected on this page.");
  await expect(bar.getByRole("button", { name: /^Accept/ })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: /^Categorize/ })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: /^Exclude/ })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: /^Post/ })).toHaveCount(0);
});

test("a posted transaction says it is on a reconciliation, and one after the statement does not", async ({
  page,
}) => {
  await page.goto(story("posted-and-reconciled"));
  await expect(rows(page)).toHaveCount(2);
  // The word and the statement, in the list (the date is read out, not shown) and in the pane.
  await expect(rows(page).nth(0)).toContainText("Reconciled");
  await expect(rows(page).nth(0)).toContainText(`to the statement of ${shown.date("2026-09-30")}`);
  await expect(rows(page).nth(1)).not.toContainText("Reconciled");
  await expect(
    pane(page).getByText(
      `This transaction is on the reconciliation to the statement of ${shown.date("2026-09-30")}.`,
    ),
  ).toBeVisible();
  await expect(pane(page).getByRole("link", { name: "View the reconciliation" })).toHaveAttribute(
    "href",
    "#reconciliation-rec_2026_09",
  );
  // The one dated after the statement is posted and says nothing of reconciling.
  await page.goto(story("posted-not-yet-reconciled"));
  await expect(pane(page)).toContainText("STATIONERY PLUS #208");
  await expect(pane(page)).not.toContainText("Reconciled");
  await expect(page.getByRole("link", { name: "View the reconciliation" })).toHaveCount(0);
});

test("the keyboard moves between transactions, ticks them, and clears the selection", async ({
  page,
}) => {
  await page.goto(story("default"));
  const boxes = page.locator(".rt-inbox-table tbody .rt-inbox-checkbox");
  await boxes.first().focus();
  await page.keyboard.press("x");
  const bar = page.getByRole("region", { name: "Actions for the selected transactions" });
  await expect(bar).toContainText("1 transaction selected on this page.");
  await page.keyboard.press("j");
  await expect(boxes.nth(1)).toBeFocused();
  await page.keyboard.press("x");
  await expect(bar).toContainText("2 transactions selected on this page.");
  await page.keyboard.press("k");
  await expect(boxes.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
});

test("a press with Shift held ticks every transaction from the last press to this one", async ({
  page,
}) => {
  await page.goto(story("default"));
  const boxes = page.locator(".rt-inbox-table tbody .rt-inbox-checkbox");
  const press = (index: number, shift = false) =>
    boxes
      .nth(index)
      .locator("xpath=ancestor::label[1]")
      .click(shift ? { modifiers: ["Shift"] } : {});
  await press(0);
  await press(2, true);
  for (const index of [0, 1, 2]) await expect(boxes.nth(index)).toBeChecked();
  await expect(boxes.nth(3)).not.toBeChecked();
  // The same press again clears the same run.
  await press(0);
  await press(2, true);
  for (const index of [0, 1, 2]) await expect(boxes.nth(index)).not.toBeChecked();
});

test("the exclude key sets one transaction aside at once, and asks first for several, in a dialog that Escape closes", async ({
  page,
}) => {
  await page.goto(story("default"));
  const first = page.locator(".rt-inbox-table tbody .rt-inbox-checkbox").first();
  const dialog = page.getByRole("dialog");
  // One transaction: no dialog, it is excluded (what is said afterwards offers Undo in the app).
  await first.focus();
  await page.keyboard.press("e");
  await expect(note(page)).toContainText("Excluded the transactions");
  await expect(dialog).toHaveCount(0);
  // Several ticked: the dialog asks, with a reason if one is wanted.
  await page.goto(story("default"));
  await first.focus();
  await page.keyboard.press("x");
  await page.keyboard.press("j");
  await page.keyboard.press("x");
  await page.keyboard.press("e");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Exclude 2 transactions");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  // Focus returns to the transaction that was being worked on.
  await expect(page.locator(".rt-inbox-table tbody .rt-inbox-checkbox").nth(1)).toBeFocused();
});

test("a post refused for its date says why, and nothing beside it asks for a step the book takes itself", async ({
  page,
}) => {
  await page.goto(story("posting-refused-for-its-date"));
  await expect(note(page)).toContainText(
    "Posted 11 transactions. 2 could not be posted and are still drafts.",
  );
  await expect(note(page)).toContainText(
    "2 are dated Feb 3, 2101, past the last day your books can hold. Check the date.",
  );
  // The calendar grows by itself up to that year, so there is no button to extend it.
  await expect(page.locator(".rt-inbox-note-extra")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Extend the calendar/ })).toHaveCount(0);
});

test("a result groups what could not be done by reason, and shows just those transactions", async ({
  page,
}) => {
  await page.goto(story("result-with-skipped-lines"));
  await expect(note(page)).toContainText(
    "14 are in euros. Rastrata does not convert currencies, so book them by hand or exclude them.",
  );
  await expect(note(page)).toContainText(
    "9 come from an account that is not in your books yet. Choose where it goes first.",
  );
  await page.getByRole("button", { name: "Show these 23" }).click();
  await expect(rows(page)).toHaveCount(23);
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(rows(page).filter({ hasText: "GITHUB INC" }).first()).toBeVisible();
});

test("a closed month is named, never the period's id", async ({ page }) => {
  await page.goto(story("result-failed"));
  await expect(note(page)).toContainText(
    "2 are dated in March 2026, which is closed. Reopen March or change their dates.",
  );
  await expect(page.getByText(/period-2026-03|ledger refused/)).toHaveCount(0);
});

test("the list has Spent and Received columns, a Category, and no confidence percentage", async ({
  page,
}) => {
  await page.goto(story("default"));
  const head = page.locator(".rt-inbox-table thead");
  for (const name of ["Date", "Description", "Category", "Spent, USD", "Received, USD"])
    await expect(head.getByRole("columnheader", { name, exact: true })).toBeVisible();
  // Money out is in Spent and money in is in Received, each as a plain figure without a sign.
  const github = rows(page).filter({ hasText: "GITHUB INC" }).first();
  await expect(github.locator(".rt-inbox-col-spent")).toHaveText(shown.moneyAbsolute("-4.00"));
  await expect(github.locator(".rt-inbox-col-received")).toHaveText("");
  const credit = rows(page).filter({ hasText: "BRIGHT LABS" }).first();
  await expect(credit.locator(".rt-inbox-col-received")).toHaveText(shown.moneyAbsolute("1200.00"));
  await expect(credit.locator(".rt-inbox-col-spent")).toHaveText("");
  // The category is on the row: where the money would go, filled in; a transaction with no suggestion has a
  // field that asks for one.
  await expect(category(github)).toHaveValue("Software and subscriptions");
  await expect(category(rows(page).filter({ hasText: "STAPLES" }))).toHaveValue("");
  await expect(category(rows(page).filter({ hasText: "STAPLES" }))).toHaveAttribute(
    "placeholder",
    "Choose a category",
  );
  await expect(page.locator(".rt-inbox-table")).not.toContainText("%");
});

test("the whole reason is in the pane, with the rule it came from, and the row has no second control for it", async ({
  page,
}) => {
  await page.goto(story("default"));
  const github = rows(page).filter({ hasText: "GITHUB INC" }).first();
  await expect(github.getByRole("button", { name: /^Why/ })).toHaveCount(0);
  await github.locator(".rt-inbox-description").click();
  await expect(pane(page)).toContainText(
    "Rule “GitHub” matched: the description contains “GITHUB”",
  );
  // Rule actions live quietly inside the More actions overflow menu.
  await pane(page).getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Open rule" })).toHaveAttribute(
    "href",
    "#rule-42",
  );
  await page.keyboard.press("Escape");
  // A suggestion that did not come from a rule says who made it.
  await rows(page)
    .filter({ hasText: "SWEETGREEN" })
    .first()
    .locator(".rt-inbox-description")
    .click();
  await expect(pane(page)).toContainText("14 earlier transactions");
});

test("Accept is on the row and says what it did; a row with no suggestion needs a category first; the bar accepts what rules, payees and matches decided", async ({
  page,
}) => {
  await page.goto(story("default"));
  await rows(page)
    .filter({ hasText: "GITHUB INC" })
    .first()
    .getByRole("button", { name: /^Accept GITHUB INC/ })
    .click();
  await expect(note(page)).toContainText("Posted the transactions (preview: nothing was stored).");
  // A transaction with no suggestion has a field that asks, and Accept waits for the answer (not shown, and
  // disabled for assistive technology, until then).
  const staples = rows(page).filter({ hasText: "STAPLES" }).first();
  const accept = staples.getByRole("button", { name: /^Accept STAPLES/ });
  await expect(accept).toBeDisabled();
  await expect(accept).toHaveCSS("opacity", "0");
  await category(staples).click();
  await page.getByRole("option", { name: /^Meals/ }).click();
  await expect(category(staples)).toHaveValue(/Meals/);
  await expect(accept).toBeEnabled();
  await accept.click();
  await expect(note(page)).toContainText("Posted the transactions");
  // One button above the list acts on every suggestion a rule or a match made, and says how many: the
  // guess learned from history (Sweetgreen) is not counted, and keeps its own Accept on its row.
  const bar = page.getByRole("region", { name: "From your rules, payees and matches" });
  await expect(bar).toContainText("5 come from your rules and payees or match your books.");
  await expect(
    rows(page)
      .filter({ hasText: "SWEETGREEN" })
      .first()
      .getByRole("button", { name: /^Accept SWEETGREEN/ }),
  ).toBeEnabled();
  await bar.getByRole("button", { name: "Accept 5", exact: true }).click();
  await expect(note(page)).toContainText("Posted the transactions");
});

test("the switch says what waits, and Ready to post and Excluded show only while they hold something", async ({
  page,
}) => {
  await page.goto(story("default"));
  const views = page.getByRole("navigation", { name: "Show transactions" });
  await expect(views.getByRole("link", { name: /^For review/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(views.getByRole("link", { name: "All" })).toHaveAttribute("href", "#all");
  // Excluded is a view only while it is open, and Ready to post only while something is in it.
  await expect(views.getByRole("link", { name: /^Excluded/ })).toHaveCount(0);
  await page.goto(story("ready-to-post"));
  await expect(views.getByRole("link", { name: /^Ready to post/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.goto(story("excluded"));
  await expect(views.getByRole("link", { name: /^Excluded/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  // Excluded carries no lifetime count, even while open.
  await expect(views.getByRole("link", { name: /^Excluded/ })).toHaveText("Excluded");
  // When caught up, For review stays clear of any excluded footer count; Excluded lives quietly inside Filter.
  await page.goto(story("caught-up"));
  await expect(page.getByText(/^\d+ excluded$/)).toHaveCount(0);
  await page.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("link", { name: "Show excluded" }).click();
  await expect(views.getByRole("link", { name: "Excluded", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("button", { name: /^Filter/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  // A book with nothing in it has nothing to search or narrow: no Search, no Filter.
  await page.goto(story("empty-inbox"));
  await expect(views.getByRole("link", { name: /^Ready to post/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Filter/ })).toHaveCount(0);
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  // The header has the two things to do beside the list: the rules, and a statement to import.
  await expect(page.getByRole("link", { name: "Rules" })).toHaveAttribute("href", "#rules");
  await expect(page.getByRole("link", { name: "Import statement" })).toHaveAttribute(
    "href",
    "#import",
  );
});

test("a question mark opens the keyboard shortcuts in a dialog, and Escape closes it", async ({
  page,
}) => {
  await page.goto(story("default"));
  // The key is heard once the page has drawn its list.
  await expect(rows(page).first()).toBeVisible();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("?");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Accept");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("a book that keeps drafts says so where a category is chosen", async ({ page }) => {
  await page.goto(story("saves-drafts"));
  await rows(page).filter({ hasText: "STAPLES" }).first().locator(".rt-inbox-description").click();
  await expect(pane(page).locator("#rt-inbox-categorize")).toContainText(
    "Saved as a draft, because that is how you chose to accept.",
  );
});

test("the account is one select, and is said on a row only while every account is shown", async ({
  page,
}) => {
  await page.goto(story("default"));
  const select = page.getByRole("combobox", { name: "Account", exact: true });
  await expect(select).toContainText("All accounts");
  await expect(rows(page).first().locator(".rt-inbox-source")).toContainText("Business card");
  await select.click();
  await expect(page.getByRole("option")).toHaveText([
    "All accounts",
    "Operating checking",
    "Savings",
    "Business card",
  ]);
  await page.getByRole("option", { name: "Operating checking" }).click();
  await expect(select).toContainText("Operating checking");
  await expect(rows(page).first()).toBeVisible();
  await expect(page.locator(".rt-inbox-table tbody .rt-inbox-source").first()).not.toContainText(
    "Operating checking",
  );
  await expect(page.locator(".rt-inbox-table tbody")).not.toContainText("Business card");
});

test("with no account to choose between there is no select", async ({ page }) => {
  await page.goto(story("empty-inbox"));
  // The page is there first: a count of none is true of a page that has not been drawn yet, which is how this
  // passed while the story still offered three accounts (found on the runners' WebKit, 2026-11-20).
  await expect(page.getByText("Ready for your transactions")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Account", exact: true })).toHaveCount(0);
});

test("the pane is closed until a transaction is opened, and its action bar stays with it", async ({
  page,
}) => {
  await page.goto(story("default"));
  await expect(pane(page)).toHaveCount(0);
  await rows(page)
    .filter({ hasText: "GITHUB INC" })
    .first()
    .locator(".rt-inbox-description")
    .click();
  await expect(pane(page)).toBeVisible();
  const bar = pane(page).getByRole("toolbar", { name: "Actions for this transaction" });
  for (const name of ["Accept", "Exclude"])
    await expect(bar.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(pane(page).getByRole("button", { name: "Split", exact: true })).toBeVisible();
  await expect(pane(page).getByRole("combobox", { name: "Category" })).toHaveValue(
    "Software and subscriptions",
  );
  // The action bar stays in view and Close at the top right dismisses the pane.
  await expect(bar).toBeInViewport();
  await pane(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(pane(page)).toHaveCount(0);
});

test("Enter on a row opens its pane and Escape closes it, without a mouse", async ({ page }) => {
  await page.goto(story("default"));
  const first = page.locator(".rt-inbox-table tbody .rt-inbox-checkbox").first();
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(pane(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pane(page)).toHaveCount(0);
});

test("categorizing from the pane asks for the category and enables the action once chosen", async ({
  page,
}) => {
  await page.goto(story("default"));
  await rows(page).filter({ hasText: "STAPLES" }).first().locator(".rt-inbox-description").click();
  // Nothing is suggested for it, so the pane asks in its own field, instead of a dialog.
  const section = pane(page).locator("#rt-inbox-categorize");
  const field = section.getByRole("combobox", { name: "Category" });
  const confirm = section.getByRole("button", { name: "Categorize", exact: true });
  await expect(field).toBeVisible();
  await expect(confirm).toBeDisabled();
  // Choosing a category fills the field and enables Categorize.
  await field.fill("meals");
  await page.getByRole("option", { name: /^Meals/ }).click();
  await expect(field).toHaveValue(/Meals/);
  await expect(confirm).toBeEnabled();
});

test("posted transactions can be taken back from the row and from the pane, reconciled or not", async ({
  page,
}) => {
  await page.goto(story("posted-with-undo"));
  const first = rows(page).first();
  await first.getByRole("button", { name: /^Undo / }).click();
  await expect(note(page)).toContainText("Undone: 1 waiting for review again");

  // One on a finished reconciliation is taken back all the same: the page that hears of it says what that
  // means for the statement afterwards (the web test reads that sentence off the real service).
  await page.goto(story("posted-and-reconciled"));
  await rows(page)
    .nth(0)
    .getByRole("button", { name: /^Undo / })
    .click();
  await expect(note(page)).toContainText("Undone: 1 waiting for review again");
  // The pane has Undo too, and it works.
  const undo = pane(page).getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeVisible();
  await undo.click();
  await expect(note(page)).toContainText("Undone: 1 waiting for review again");
});

test("without a way to take things back, a posted transaction has no Undo", async ({ page }) => {
  await page.goto(story("posted-without-undo"));
  await expect(rows(page).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
});

test("an empty list says only what is true, with the way forward", async ({ page }) => {
  // A book nobody has imported into says so and offers a bank (the header has the statement); it is never
  // "caught up".
  await page.goto(story("empty-inbox"));
  await expect(page.getByText("Ready for your transactions")).toBeVisible();
  const list = page.locator(".rt-inbox-list");
  await expect(list.getByRole("link", { name: "Connect account" })).toHaveAttribute(
    "href",
    "#connect",
  );
  await expect(page.getByRole("link", { name: "Import statement" })).toHaveAttribute(
    "href",
    "#import",
  );
  await expect(page.getByText("All caught up")).toHaveCount(0);
  // Caught up is said only when there were transactions and every one is decided.
  await page.goto(story("caught-up"));
  await expect(page.getByText("All caught up")).toBeVisible();
  // A search that finds nothing is not "caught up" either.
  await page.goto(story("no-matches"));
  await expect(page.getByText("No matching transactions")).toBeVisible();
  await expect(page.getByText("All caught up")).toHaveCount(0);
});

test("on a phone a transaction is two lines: the description and amount, then the category and Accept", async ({
  page,
}) => {
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(story("default"));
    const github = rows(page).filter({ hasText: "GITHUB INC" }).first();
    await expect(github.getByRole("button", { name: /^Accept GITHUB INC/ })).toBeVisible();
    await expect(category(github)).toBeVisible();
    await expect(github.locator(".rt-inbox-col-spent")).toBeHidden();
    await expect(github.locator(".rt-inbox-col-amount")).toBeVisible();
    // The boxes are for a wide screen; a phone accepts many with the button above the list.
    await expect(github.locator(".rt-inbox-checkbox")).toBeHidden();
    // The first line (description and amount) is above the second (category and Accept), and the button
    // keeps the end of its line.
    const description = await box(github.locator(".rt-inbox-description"));
    const field = await box(category(github));
    const button = await box(github.getByRole("button", { name: /^Accept GITHUB INC/ }));
    expect(field.y).toBeGreaterThan(description.y + description.height - 1);
    expect(Math.abs(button.y - field.y)).toBeLessThan(20);
    expect(button.x + button.width).toBeGreaterThan(width - 40);
    // Nothing scrolls sideways.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
});

test("pending authorizations sit read-only above settled rows and stay visible when caught up", async ({
  page,
}) => {
  await page.goto(story("pending-authorizations"));
  const pending = page.locator(".rt-inbox-table tbody tr[data-pending]");
  await expect(pending).toHaveCount(2);
  await expect(pending.first()).toContainText("Linear");
  // The holds sit under one "Pending" heading, with no word repeated on each row.
  await expect(page.locator(".rt-inbox-table tbody tr.rt-inbox-group").first()).toHaveText(
    "Pending",
  );
  await expect(pending.first().locator(".rt-inbox-col-action")).toHaveText("");
  await expect(pending.first().locator("input[type=checkbox]")).toHaveCount(0);
  await expect(pending.first().getByRole("button")).toHaveCount(0);
  // Clicking a pending row does not open the detail pane or select it.
  await pending.first().click();
  await expect(pane(page)).toHaveCount(0);
  // Select-all ticks only the settled rows, never pending ones.
  const settledRows = page.locator(".rt-inbox-table tbody tr[data-index]");
  const settledCount = await settledRows.count();
  await page
    .locator(".rt-inbox-table thead .rt-inbox-checkbox")
    .locator("xpath=ancestor::label[1]")
    .click();
  await expect(
    page.getByRole("region", { name: "Actions for the selected transactions" }),
  ).toContainText(`${settledCount} transactions selected on this page.`);

  // Pending-only state keeps pending rows visible without a dead header checkbox, and says it is caught up
  // and that the hold comes here once it settles.
  await page.goto(story("pending-only"));
  await expect(page.locator(".rt-inbox-table tbody tr[data-pending]")).toHaveCount(1);
  await expect(page.locator(".rt-inbox-table thead .rt-inbox-checkbox")).toHaveCount(0);
  await expect(page.getByText("All caught up")).toBeVisible();
  await expect(
    page.getByText("1 pending transaction will show up here once the bank settles it.", {
      exact: false,
    }),
  ).toBeVisible();
});

test("Find a match is reached, worked and left from the keyboard, and focus goes back to the menu that opened it", async ({
  page,
}) => {
  await page.goto(story("match-suggestion"));
  // The match is shown as the entry it is, with its number, before anything is pressed.
  await expect(pane(page)).toContainText("Already in your books");
  await expect(pane(page)).toContainText("No. 41");
  const more = pane(page).getByRole("button", { name: "More actions" });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Find a match" })).toBeVisible();
  await expect(page.getByRole("menu")).toBeFocused();
  await page.keyboard.press("Enter");
  // The search is where the keys are, and the closest entry is chosen already.
  const searchBox = pane(page).getByRole("searchbox", { name: "Search entries" });
  await expect(searchBox).toBeFocused();
  const choices = pane(page).getByRole("radiogroup", {
    name: "Entries that could be this transaction",
  });
  await expect(choices.getByRole("radio").first()).toBeChecked();
  // Escape puts the search away, and the pane is as it was, with the keys on the menu that opened it.
  await page.keyboard.press("Escape");
  await expect(choices).toHaveCount(0);
  await expect(pane(page)).toContainText("Already in your books");
  await expect(more).toBeFocused();
});

test("with nothing suggested, Find a match is a button of its own, and Match links the one chosen from the keyboard", async ({
  page,
}) => {
  await page.goto(story("nothing-suggested"));
  await pane(page).getByRole("button", { name: "Find a match" }).click();
  const choices = pane(page).getByRole("radiogroup", {
    name: "Entries that could be this transaction",
  });
  await expect(choices.getByRole("radio")).toHaveCount(2);
  await expect(choices.getByRole("radio").first()).toBeChecked();
  // The arrow keys move the choice; the one main button links it.
  await choices.getByRole("radio").first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(choices.getByRole("radio").nth(1)).toBeChecked();
  await pane(page).getByRole("button", { name: "Match", exact: true }).press("Enter");
  await expect(note(page)).toContainText("Matched the transaction to the entry");
  // Search all dates widens a search that found nothing near.
  await page.goto(story("find-a-match-nothing-near"));
  await pane(page).getByRole("button", { name: "Search all dates" }).click();
  await expect(choices.getByRole("radio").first()).toBeChecked();
});
