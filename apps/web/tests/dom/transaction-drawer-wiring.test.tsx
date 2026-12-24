// The transaction sheet (routes/accounting/transaction-drawer.tsx) on every list that opens an entry: Transactions
// (All), an account's register, a reconciliation and Activity open a posted entry over the list, so the filters, the
// page and the scroll stay where they were; a draft still leads to its form. The deep pages each have a way back in
// their head (a reconciliation in every state, a rule, retired or not, or one that could not be opened), the way back from an account's lines
// goes to Reports or Tax time and nowhere else, and a year-end that closed only part of the year can be left.
import { test as bunTest, expect as bunExpect, afterEach } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { UiProvider, YearEndFlow } from "@rastrata/ui";
import { safeBack } from "../../src/routes/ledger";
import { expect, test, type APIRequestContext, type Page } from "./support/playwright";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 20_000 });

const version = "rastrata-application-v1";
type Json = Awaited<ReturnType<Response["json"]>>;

async function call(
  request: APIRequestContext,
  name: string,
  input: unknown,
  write = false,
): Promise<Json> {
  const response = await request.post(`/v1/${name}`, {
    data: {
      version,
      bookId: "local-book",
      input,
      ...(write ? { operationId: crypto.randomUUID() } : {}),
    },
  });
  expect(response.ok(), `${name}: ${await response.text()}`).toBe(true);
  return (await response.json()).data as Json;
}

/** A draft of two lines, money from `credit` to `debit`. */
const draftOf = (
  date: string,
  narration: string,
  debit: string,
  credit: string,
  amount: string,
) => ({
  data: {
    date,
    reference: narration.slice(0, 40),
    narration,
    lines: [
      { accountId: debit, debit: amount, credit: "" },
      { accountId: credit, debit: "", credit: amount },
    ],
  },
});

/** Post an entry the way a program does: a draft, a plan, and the commit. */
async function post(
  request: APIRequestContext,
  date: string,
  narration: string,
  debit: string,
  credit: string,
  amount: string,
) {
  const draft = await call(
    request,
    "drafts.create",
    draftOf(date, narration, debit, credit, amount),
    true,
  );
  const plan = await call(
    request,
    "journal.prepare",
    { draftId: draft.id, expectedVersion: draft.version },
    true,
  );
  const receipt = await call(request, "operations.commit", {
    planId: plan.planId,
    planHash: plan.planHash,
  });
  expect(receipt.disposition).toBe("committed");
}

const sheet = (page: Page) => page.getByRole("dialog");
const register = (page: Page) => page.locator(".rt-register-table");

test("a book is seeded through the API: three posted entries and a draft", async ({ request }) => {
  await call(
    request,
    "book.setup",
    {
      name: "Drawer Studio",
      currency: "USD",
      fiscalYear: 2026,
      periodModel: "monthly",
      accounts: [
        { code: "1000", name: "Business checking", role: "asset", tags: { cashFlowClass: "cash" } },
        { code: "3000", name: "Owner's investment", role: "equity" },
        { code: "6200", name: "Software and subscriptions", role: "expense" },
      ],
    },
    true,
  );
  await post(request, "2026-03-01", "Opening balances", "1000", "3000", "12000.00");
  await post(request, "2026-03-18", "Figma annual plan", "6200", "1000", "540.00");
  await post(request, "2026-03-20", "Adobe Creative Cloud", "6200", "1000", "59.99");
  await call(
    request,
    "drafts.create",
    draftOf("2026-03-22", "Team lunch draft", "6200", "1000", "42.00"),
    true,
  );
});

test("Transactions: a posted row opens the sheet in place, keeps the search, and gives focus back; a draft still leads to its form", async ({
  page,
}) => {
  await page.goto("/journal");
  await page.getByRole("searchbox", { name: /Search/ }).fill("Figma");
  await expect(page).toHaveURL(/[?&]text=Figma/);
  const row = register(page).getByRole("button", { name: "Figma annual plan" });
  await row.click();
  // The row's own figures are on the sheet's first frame, and the address is still the list's.
  await expect(sheet(page).getByRole("heading", { name: "Figma annual plan" })).toBeVisible();
  await expect(sheet(page)).toContainText("540.00");
  await expect(page).toHaveURL(/\/journal\?text=Figma$/);
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toBeFocused();
  await expect(page.getByRole("searchbox", { name: /Search/ })).toHaveValue("Figma");

  // A draft has no entry to show yet: it leads to its form.
  await page.goto("/journal");
  await expect(register(page).getByRole("link", { name: "Team lunch draft" })).toHaveAttribute(
    "href",
    /^\/journal\/new\?draft=/,
  );
  await expect(register(page).getByRole("button", { name: "Team lunch draft" })).toHaveCount(0);
});

test("Transactions: the filters the address names open the list as it was left, and the default page is not written", async ({
  page,
}) => {
  await page.goto("/journal?text=Adobe&page=1&status=Posted&type=nonsense");
  await expect(page.getByRole("searchbox", { name: /Search/ })).toHaveValue("Adobe");
  await expect(register(page).getByRole("button", { name: "Adobe Creative Cloud" })).toBeVisible();
  await expect(register(page).getByRole("button", { name: "Figma annual plan" })).toHaveCount(0);
  await expect(page).toHaveURL(/\/journal\?text=Adobe&status=Posted$/);
});

test("an account's register opens a transaction in the sheet in place, and its range follows the address", async ({
  page,
}) => {
  await page.goto("/ledger?accountId=1000&from=2026-03-01&to=2026-03-31");
  await expect(page.getByRole("heading", { level: 1, name: "Business checking" })).toBeVisible();
  const row = page
    .getByRole("region", { name: /^Transactions of / })
    .getByRole("button", { name: "Figma annual plan" });
  await row.click();
  await expect(sheet(page).getByRole("heading", { name: "Figma annual plan" })).toBeVisible();
  await expect(page).toHaveURL(/\/ledger\?accountId=1000&from=2026-03-01&to=2026-03-31$/);
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toBeFocused();
});

test("the way back from an account's lines goes to Reports or Tax time, and says which", async ({
  page,
  request,
}) => {
  expect(safeBack("/tax?tab=worksheet&year=2026")).toEqual({
    href: "/tax?tab=worksheet&year=2026",
    label: "tax",
  });
  expect(safeBack("/reports?tab=profit-loss")).toEqual({
    href: "/reports?tab=profit-loss",
    label: "report",
  });
  for (const unsafe of [
    "//evil.example/tax",
    "https://evil.example/reports",
    "/tax#x",
    "/tax?x=1#y",
    "/tax\\evil",
    "/reports?a b",
    "/taxes",
    "/reports/other",
  ])
    expect(safeBack(unsafe), unsafe).toBeUndefined();

  const report = await call(request, "reports.get", { asOf: "2026-03-31" });
  const query = new URLSearchParams({
    accountId: "6200",
    asOf: "2026-03-31",
    population: report.populationHash,
    from: "2026-01-01",
    to: "2026-03-31",
    back: "/tax?tab=worksheet&year=2026",
  });
  await page.goto(`/ledger?${query.toString()}`);
  await expect(page.getByRole("link", { name: "Back to tax" })).toHaveAttribute(
    "href",
    "/tax?tab=worksheet&year=2026",
  );
  await expect(page.getByRole("link", { name: "Back to report" })).toHaveCount(0);
});

test("a reconciliation has a way back to Reconcile in every state, and View entry opens the sheet over it", async ({
  page,
  request,
}) => {
  const back = () =>
    page.getByRole("main").getByRole("link", { name: "All reconciliations", exact: true });
  // A reconciliation that cannot be opened is not a dead end.
  await page.goto("/reconcile/not-a-reconciliation");
  await expect(page.getByText("This reconciliation could not be opened")).toBeVisible();
  await expect(back()).toHaveAttribute("href", "/reconcile");

  // A draft: the way back keeps it, and an entry opens without leaving the ticks.
  let draft = await call(
    request,
    "reconcile.start",
    { accountId: "1000", statementDate: "2026-03-31", statementBalance: "0.00" },
    true,
  );
  await page.goto(`/reconcile/${draft.id}`);
  await expect(page.getByRole("heading", { level: 1, name: /Business checking/ })).toBeVisible();
  await expect(back()).toHaveAttribute("href", "/reconcile");
  await page.getByRole("button", { name: /View entry Figma annual plan/ }).click();
  await expect(sheet(page).getByRole("heading", { name: "Figma annual plan" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/reconcile/${draft.id}$`));
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Completed: the record has the way back beside its report.
  draft = await call(
    request,
    "reconcile.setCleared",
    { id: draft.id, expectedVersion: draft.version, reset: "all" },
    true,
  );
  draft = await call(
    request,
    "reconcile.setStatement",
    {
      id: draft.id,
      expectedVersion: draft.version,
      statementDate: "2026-03-31",
      statementBalance: draft.clearedBalance,
    },
    true,
  );
  await call(request, "reconcile.complete", { id: draft.id, expectedVersion: draft.version }, true);
  await page.goto(`/reconcile/${draft.id}`);
  await expect(page.getByRole("button", { name: "Export" })).toBeVisible();
  await expect(back()).toHaveAttribute("href", "/reconcile");
  await page.getByRole("button", { name: "Adobe Creative Cloud" }).click();
  await expect(sheet(page).getByRole("heading", { name: "Adobe Creative Cloud" })).toBeVisible();
});

test("a rule that could not be opened still has the way back to Rules in its head", async ({
  page,
}) => {
  await page.goto("/rules/no-such-rule");
  await expect(
    page.getByRole("main").getByRole("link", { name: "Rules", exact: true }),
  ).toHaveAttribute("href", "/rules");
});

test("Activity opens a change's entry in the sheet over the list", async ({ page }) => {
  await page.goto("/changes?since=all");
  const figma = page.locator(".rt-change").filter({ hasText: "Figma annual plan" });
  await figma.getByRole("button", { name: "Figma annual plan" }).click();
  await expect(sheet(page).getByRole("heading", { name: "Figma annual plan" })).toBeVisible();
  await expect(page).toHaveURL(/\/changes/);
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(figma.getByRole("button", { name: "Figma annual plan" })).toBeFocused();
});

test("General ledger opens a posting's entry in the sheet in place and restores focus on close", async ({
  page,
}) => {
  await page.goto("/reports?tab=general-ledger&from=2026-03-01&to=2026-03-31");
  const row = page
    .locator(".rt-ledger-lines")
    .getByRole("button", { name: "Figma annual plan" })
    .first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(sheet(page).getByRole("heading", { name: "Figma annual plan" })).toBeVisible();
  await expect(page).toHaveURL(/\/reports\?.*tab=general-ledger/);
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toBeFocused();
});

test("a rule, and a retired rule that can no longer be saved, both have the way back to Rules in their head", async ({
  page,
  request,
}) => {
  const rule = await call(
    request,
    "rules.create",
    {
      rule: {
        name: "Figma",
        conditions: [{ field: "description", operator: "contains", value: "figma" }],
        action: { kind: "categorize", accountId: "6200" },
      },
    },
    true,
  );
  const back = () => page.getByRole("main").getByRole("link", { name: "Rules", exact: true });
  await page.goto(`/rules/${rule.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(back()).toHaveAttribute("href", "/rules");

  await call(request, "rules.delete", { ruleId: rule.id, expectedRevision: rule.revision }, true);
  await page.goto(`/rules/${rule.id}`);
  await expect(page.getByText("This rule has been deleted")).toBeVisible();
  // Nothing can be saved (the action bar is gone), and the head still leads back to the list.
  await expect(page.getByRole("button", { name: "Save rule" })).toHaveCount(0);
  await expect(back()).toHaveAttribute("href", "/rules");
  await back().click();
  await expect(page).toHaveURL(/\/rules$/);
});

afterEach(cleanup);

bunTest("a year-end that closed only part of the year can be left with Done", () => {
  let left = 0;
  let again = 0;
  render(() => (
    <UiProvider locale="en-US">
      <YearEndFlow
        fiscalYear={2026}
        startsOn="2026-01-01"
        endsOn="2026-12-31"
        stage="done"
        checklist={[]}
        statements={null}
        reason="Year end"
        onReason={() => {}}
        plan={null}
        planCurrent={false}
        receipt={{ disposition: "rejected", closed: 3, total: 12 }}
        uncertain={false}
        periodsToClose={12}
        onPrepare={() => {}}
        onCommit={() => {}}
        onResume={() => {}}
        onBack={() => {
          left += 1;
        }}
        onReviewAgain={() => {
          again += 1;
        }}
      />
    </UiProvider>
  ));
  const review = screen.getByRole("button", { name: "Review the year again" });
  const done = screen.getByRole("button", { name: "Done" });
  bunExpect(review.parentElement).toBe(done.parentElement);
  fireEvent.click(done);
  bunExpect(left).toBe(1);
  fireEvent.click(review);
  bunExpect(again).toBe(1);
});
