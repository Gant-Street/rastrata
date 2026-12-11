import { expect, test, type APIRequestContext } from "./support/playwright";

// Stripe can be connected in Settings, Stripe and was offered again in the Plugins catalog, and both would bring the
// same payouts in. Once Stripe is connected, the catalog's Stripe card opens Settings, Stripe in place of Install, and
// the command line example names another plugin (the ruling of 2026-12-02 and its change of 2026-12-11). The tests
// share one book and run one after another.
test.describe.configure({ mode: "serial" });

const version = "rastrata-application-v1";

async function api(request: APIRequestContext, name: string, input: unknown, operationId?: string) {
  const response = await request.post(`/v1/${name}`, {
    data: { version, bookId: "local-book", input, ...(operationId ? { operationId } : {}) },
  });
  const body = (await response.json()) as { ok: boolean; data: unknown };
  expect(body.ok).toBe(true);
  return body.data;
}

test("a book is set up through the API", async ({ request }) => {
  await api(
    request,
    "book.setup",
    {
      name: "Cedar Row Studio",
      currency: "USD",
      fiscalYear: 2026,
      periodModel: "monthly",
      accounts: [
        { code: "1000", name: "Business checking", role: "asset" },
        { code: "3000", name: "Owner's investment", role: "equity" },
        { code: "4000", name: "Sales", role: "income" },
      ],
    },
    crypto.randomUUID(),
  );
});

test("with Stripe not connected, the catalog offers Stripe to install and the example installs it", async ({
  page,
}) => {
  await page.goto("/settings/plugins");
  await expect(page.locator(".rt-plugins-code")).toHaveText("rastrata plugin install stripe");
  await page.getByRole("button", { name: "Install a plugin" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Install a plugin" });
  const stripe = dialog.locator(".rt-plugin-catalog-list > li").filter({ hasText: "Stripe" });
  await expect(stripe.getByRole("button", { name: "Install", exact: true })).toBeVisible();
  await expect(stripe.getByRole("link", { name: "Open Stripe" })).toHaveCount(0);
  await expect(stripe.getByText("Connected", { exact: true })).toHaveCount(0);
});

test("with Stripe connected, its catalog card says so and opens Settings, Stripe in place of Install", async ({
  page,
}) => {
  // Stripe is connected when the service keeps its key: the status says so (a key Stripe accepted needs Stripe itself).
  await page.route("**/v1/stripe.status", async (route) => {
    const answer = (await (await route.fetch()).json()) as {
      data: { key: Record<string, unknown> };
    };
    answer.data.key = { ...answer.data.key, present: true, mode: "test" };
    await route.fulfill({ json: answer });
  });
  await page.goto("/settings/plugins");
  // The example on the empty page names the plugin that is not connected another way.
  await expect(page.locator(".rt-plugins-code")).toHaveText("rastrata plugin install ramp");
  await page.getByRole("button", { name: "Install a plugin" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Install a plugin" });
  const rows = dialog.locator(".rt-plugin-catalog-list > li");
  const stripe = rows.filter({ hasText: "Stripe" });
  await expect(stripe.getByText("Connected", { exact: true })).toBeVisible();
  await expect(stripe.getByRole("button", { name: "Install", exact: true })).toHaveCount(0);
  const open = stripe.getByRole("link", { name: "Open Stripe" });
  await expect(open).toHaveAttribute("href", "/settings/stripe");
  await expect(open).toHaveText("Open");
  // Ramp is not connected another way: it is still installed from here.
  await expect(
    rows.filter({ hasText: "Ramp" }).getByRole("button", { name: "Install", exact: true }),
  ).toBeVisible();
  await open.click();
  await expect(page).toHaveURL(/\/settings\/stripe$/);
  await expect(dialog).toBeHidden();
  await page.unroute("**/v1/stripe.status");
});
