import { expect, type Page, test } from "@playwright/test";
import axe from "axe-core";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

// One fresh book, driven the way a person would: backed up, checked with progress, tested, exported,
// with a lost reply and the settings. Every write goes through the real local API, whose first answer
// to a long job is "running" (RASTRATA_SAFETY_WAIT_MS=0), so the page's polling is what is tested.
const version = "rastrata-application-v1";
test.describe.configure({ mode: "serial" });

const setup = {
  name: "Safety Co",
  currency: "USD",
  fiscalYear: 2026,
  periodModel: "monthly",
  accounts: [
    { code: "1000", name: "Checking", role: "asset" },
    { code: "3000", name: "Capital", role: "equity" },
    { code: "4000", name: "Sales", role: "income" },
  ],
};

// biome-ignore lint/suspicious/noExplicitAny: tests read untyped JSON answers
type Api = (name: string, input: unknown, operationId?: string) => Promise<any>;

async function scan(page: Page, label: string) {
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

const theme = (page: Page, value: "light" | "dark") =>
  page.evaluate((chosen) => {
    document.documentElement.dataset.theme = chosen;
  }, value);

/** What the service answers while a replay is still going, for the operation identity asked about. */
const running = (operationId: string, kind: string, done: number) => ({
  version,
  bookId: "local-book",
  ok: true,
  operationId,
  data: {
    state: "running",
    kind,
    startedAt: new Date().toISOString(),
    stage: "Replaying the ledger",
    done,
    total: 1204,
    elapsedMs: 9000,
    remainingMs: 31_000,
  },
});

test("a book never backed up says so plainly; backing up, checking, testing a restore and exporting each say what happened", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const api: Api = async (name, input, operationId) => {
    const response = await request.post(`/v1/${name}`, {
      data: { version, bookId: "local-book", input, ...(operationId ? { operationId } : {}) },
    });
    const body = await response.json();
    expect(body.ok, JSON.stringify(body.error)).toBe(true);
    return body.data;
  };
  const post = async (date: string, narration: string, lines: [string, string, string][]) => {
    const draft = await api(
      "drafts.create",
      {
        data: {
          date,
          reference: narration,
          narration,
          lines: lines.map(([accountId, debit, credit]) => ({ accountId, debit, credit })),
        },
      },
      crypto.randomUUID(),
    );
    const plan = await api(
      "journal.prepare",
      { draftId: draft.id, expectedVersion: 1 },
      crypto.randomUUID(),
    );
    await api("operations.commit", { planId: plan.planId, planHash: plan.planHash });
  };
  await api("book.setup", setup, crypto.randomUUID());
  await post("2026-01-02", "Owner contribution", [
    ["1000", "1000.00", ""],
    ["3000", "", "1000.00"],
  ]);
  await post("2026-01-05", "Invoice 1042 paid", [
    ["1000", "250.00", ""],
    ["4000", "", "250.00"],
  ]);

  // Home does not ask for a backup: backups run on their own, and a book not backed up yet is not a need
  // (rulings, 2026-12-10). Home has a backup row only when a backup failed.
  await page.goto("/");
  await expect(page.locator(".rt-today")).toHaveAttribute("data-read", "");
  await expect(page.locator('[data-need="backup"]')).toHaveCount(0);

  await page.goto("/settings/backups");
  await expect(page.getByRole("heading", { name: "Backups and export", level: 1 })).toBeVisible();
  // One sentence says where the books stand. This test service runs with automatic backups off
  // (RASTRATA_BACKUPS=off), so the page says so, and its button makes the first backup.
  await expect(
    page.getByRole("heading", { name: "Your books have not been backed up yet", level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByText("Automatic backups are off until you restart Rastrata."),
  ).toBeVisible();
  await expect(page.getByText("None yet")).toBeVisible();
  // Nothing to check and no list yet: the page asks for nothing it does not need.
  await expect(page.getByRole("button", { name: /^Check/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Your backups/ })).toHaveCount(0);
  // How to restore is in Help.
  await expect(page.getByRole("link", { name: "How to restore" })).toHaveAttribute(
    "href",
    "/help/restore-a-backup",
  );
  await scan(page, "no backup (light)");

  // Make the first backup, from the keyboard: the answer takes focus.
  await page.getByRole("button", { name: "Make your first backup", exact: true }).focus();
  await page.keyboard.press("Enter");
  const made = page.getByRole("region", { name: "Backup made" });
  await expect(made).toBeVisible({ timeout: 30_000 });
  await expect(made.getByRole("heading", { name: "Backup made" })).toBeFocused();
  // The books are backed up. The backup has not been checked yet, and the page does not ask for that.
  await expect(
    page.getByRole("heading", { name: "Your books are backed up", exact: true, level: 2 }),
  ).toBeVisible();
  await expect(page.getByText(/It has not been checked yet\./)).toBeVisible();
  await expect(page.getByRole("button", { name: "Back up now", exact: true })).toBeVisible();
  // The backups are folded under the page.
  await page.getByRole("button", { name: "Your backups (1)" }).click();
  const table = page.getByRole("table", { name: "Backups, newest first" });
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(table).toContainText("By you");
  await expect(table).toContainText("Not checked");

  // Checking shows progress and an honest estimate. The first two answers are the replay in
  // progress; the third reaches the real job.
  let asked = 0;
  await page.route("**/v1/backup.verify", async (route) => {
    asked += 1;
    const body = route.request().postDataJSON() as { operationId: string };
    if (asked <= 2)
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(running(body.operationId, "verify", 340 * asked)),
      });
    else await route.continue();
  });
  // A backup's actions are in the menu at the end of its row.
  await table.getByRole("button", { name: /^Actions for the backup made / }).click();
  await page.getByRole("menuitem", { name: "Check backup" }).click();
  const progress = page.getByRole("region", { name: "Checking a backup" });
  await expect(progress).toBeVisible();
  await expect(progress.getByRole("progressbar")).toBeVisible();
  await expect(progress).toContainText("Replaying the ledger");
  await expect(progress).toContainText("340 of 1,204");
  await expect(progress).toContainText("about 31 seconds left (an estimate)");
  await expect(progress).toContainText("about a second for every thousand entries");
  await expect(progress).toContainText("Your books stay usable while this runs.");
  // While it runs the other actions wait.
  await expect(page.getByRole("button", { name: "Back up now", exact: true })).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath("backups-checking.png"), fullPage: true });
  const checked = page.getByRole("region", { name: "The backup passed its check" });
  await expect(checked).toBeVisible({ timeout: 60_000 });
  await expect(checked.getByRole("heading", { name: "The backup passed its check" })).toBeFocused();
  await expect(
    checked.getByRole("list", { name: "What was checked" }).getByRole("listitem"),
  ).toHaveCount(6);
  await expect(checked).toContainText("Every entry is there, in order.");
  expect(asked).toBeGreaterThanOrEqual(3);
  await page.unroute("**/v1/backup.verify");
  await expect(page.getByText(/It passed its check\./)).toBeVisible();
  await expect(table).toContainText("Passed");
  await checked.getByRole("button", { name: "Dismiss" }).click();
  await expect(checked).toHaveCount(0);

  // A restore test rebuilds the books from the backup and compares them with the live books.
  // A backup's actions are in the menu at the end of its row.
  await table.getByRole("button", { name: /^Actions for the backup made / }).click();
  await page.getByRole("menuitem", { name: "Test restore" }).click();
  const drilled = page.getByRole("region", { name: "The restore test passed" });
  await expect(drilled).toBeVisible({ timeout: 60_000 });
  await expect(drilled).toContainText("The backup rebuilds the same books.");
  await expect(drilled).toContainText("Every restored balance matches your books");
  await drilled.getByRole("button", { name: "Dismiss" }).click();

  // The export says where the files are, and the last export says what it holds.
  await page.getByRole("button", { name: "Export my books" }).click();
  const exported = page.getByRole("region", { name: "Export made" });
  await expect(exported).toBeVisible({ timeout: 60_000 });
  await expect(exported).toContainText("exports");
  await expect(page.getByText(/with 2 entries and 3 accounts in /)).toBeVisible();

  // Both themes pass the accessibility scan, with the checks and the table on screen.
  await theme(page, "light");
  await scan(page, "backups (light)");
  await theme(page, "dark");
  await scan(page, "backups (dark)");
  await theme(page, "light");
  await page.screenshot({
    path: test.info().outputPath("backups-desktop-light.png"),
    fullPage: true,
  });
  await theme(page, "dark");
  await page.screenshot({
    path: test.info().outputPath("backups-desktop-dark.png"),
    fullPage: true,
  });
  await theme(page, "light");

  // How to restore opens its Help page, in this copy of Rastrata.
  await page.getByRole("link", { name: "How to restore" }).click();
  await expect(page).toHaveURL(/\/help\/restore-a-backup$/);
  await expect(page.getByRole("heading", { name: "Restore a backup", level: 1 })).toBeVisible();
  await expect(page.getByText("rastrata restore latest --replace")).toBeVisible();

  // Home still asks for nothing about backups.
  await page.goto("/");
  await expect(page.locator(".rt-today")).toHaveAttribute("data-read", "");
  await expect(page.locator('[data-need="backup"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a lost reply keeps the job: reconnecting reaches the same one and never makes a second backup", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const api: Api = async (name, input, operationId) => {
    const response = await request.post(`/v1/${name}`, {
      data: { version, bookId: "local-book", input, ...(operationId ? { operationId } : {}) },
    });
    const body = await response.json();
    expect(body.ok, JSON.stringify(body.error)).toBe(true);
    return body.data;
  };
  const count = async () => ((await api("backup.list", {})).backups as unknown[]).length;
  // Something to back up that the newest backup does not hold.
  const draft = await api(
    "drafts.create",
    {
      data: {
        date: "2026-01-09",
        reference: "Late sale",
        narration: "Late sale",
        lines: [
          { accountId: "1000", debit: "75.00", credit: "" },
          { accountId: "4000", debit: "", credit: "75.00" },
        ],
      },
    },
    crypto.randomUUID(),
  );
  const plan = await api(
    "journal.prepare",
    { draftId: draft.id, expectedVersion: 1 },
    crypto.randomUUID(),
  );
  await api("operations.commit", { planId: plan.planId, planHash: plan.planHash });

  await page.goto("/settings/backups");
  await expect(page.getByRole("heading", { name: "Backups and export", level: 1 })).toBeVisible();
  const before = await count();
  await expect(page.getByRole("button", { name: `Your backups (${before})` })).toBeVisible();

  // The service does the work but the reply is lost.
  await page.route("**/v1/backup.create", async (route) => {
    await route.fetch();
    await route.abort("failed");
  });
  await page.getByRole("button", { name: "Back up now", exact: true }).click();
  await expect(page.getByText("The connection dropped")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reconnect" })).toBeVisible();
  await page.unroute("**/v1/backup.create");
  await page.reload();
  // A reload reaches the retained job by itself.
  const made = page.getByRole("region", { name: "Backup made" });
  await expect(made).toBeVisible({ timeout: 30_000 });
  // The lost reply and the reload made exactly one backup between them, never a second.
  await expect(page.getByRole("button", { name: `Your backups (${before + 1})` })).toBeVisible();
  expect(await count()).toBe(before + 1);
  await page.waitForTimeout(1500);
  expect(await count()).toBe(before + 1);
  // Asking again on purpose makes another one: a person who asks for a backup gets one.
  await made.getByRole("button", { name: "Dismiss" }).click();
  await page.getByRole("button", { name: "Back up now", exact: true }).click();
  await expect(page.getByRole("region", { name: "Backup made" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: `Your backups (${before + 2})` })).toBeVisible();
  expect(await count()).toBe(before + 2);
});

test("settings: the schedule is one choice, saved and kept, and the page says what it means", async ({
  page,
  request,
}) => {
  const settings = async () => {
    const response = await request.post("/v1/backup.status", {
      data: { version, bookId: "local-book", input: {} },
    });
    return (await response.json()).data.settings;
  };
  await page.goto("/settings/backups");
  await page.getByRole("button", { name: "Backup settings" }).click();
  const schedule = page.getByRole("combobox", { name: "Back up automatically" });
  await expect(schedule).toHaveText(/Every day/);
  // The choices are every hour, day or week, and off. Nothing else is asked here.
  await schedule.click();
  await expect(page.getByRole("option")).toHaveText([
    "Every hour",
    "Every day",
    "Every week",
    "Off",
  ]);
  await page.getByRole("option", { name: "Off" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(
    page.getByText("Automatic backups are off, so Rastrata backs up only when you ask."),
  ).toBeVisible();
  expect((await settings()).enabled).toBe(false);

  await schedule.click();
  await page.getByRole("option", { name: "Every hour" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const saved = await settings();
  expect(saved).toMatchObject({ enabled: true, intervalHours: 1 });
  // Only the schedule changed: what is kept is the command line's, as it was.
  expect(saved).toMatchObject({ keepDaily: 7, keepWeekly: 4, keepMonthly: 12 });
  await page.reload();
  await page.getByRole("button", { name: "Backup settings" }).click();
  await expect(page.getByRole("combobox", { name: "Back up automatically" })).toHaveText(
    /Every hour/,
  );
});

test("narrow screens: nothing scrolls the page sideways and the table scrolls inside itself, in both themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const value of ["light", "dark"] as const) {
    await page.goto("/settings/backups");
    await expect(page.getByRole("heading", { name: "Backups and export", level: 1 })).toBeVisible();
    await theme(page, value);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await scan(page, `backups phone (${value})`);
    if (value === "light")
      await page.screenshot({
        path: test.info().outputPath("backups-phone-light.png"),
        fullPage: true,
      });
  }
  await page.goto("/");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
});
