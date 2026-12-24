import { afterEach, expect, test } from "bun:test";
import { buildTemplate } from "../../src/chart/templates.ts";
import { EAGER_ROLES, NEW_ACCOUNT_NAMES } from "../../src/stripe/roles.ts";
import { pull } from "./pull-support.ts";
import { KEY, type World, uuid, world } from "./slice-support.ts";

/** A new book's template names Stripe's two accounts the way the Stripe connection names the accounts it makes,
 * "Stripe" and "Stripe payouts on the way" (ruling of 2026-12-11), so a book reads the same whether its chart came
 * with them or Stripe made them. Connecting Stripe then finds the template's accounts by their role keys and makes
 * no second pair. Books that exist keep the names they have: nothing is renamed. */

// biome-ignore lint/suspicious/noExplicitAny: tests inspect JSON responses loosely.
type Loose = any;

const open: World[] = [];
afterEach(() => {
  for (const w of open.splice(0)) w.close();
});

/** A book made from the Schedule C template with the Stripe add-on, and the owner's own checking account. */
function templateBook() {
  const built = buildTemplate("sole-proprietor", {
    basis: "cash",
    taxYear: 2026,
    addOns: ["online-business"],
  });
  return {
    name: "Example Co",
    currency: "USD",
    fiscalYear: 2026,
    periodModel: "monthly",
    basis: "cash",
    accounts: [
      { code: "1000", name: "Checking", role: "asset", tags: { cashFlowClass: "cash" } },
      ...built.accounts.map((account) => ({
        code: account.code,
        name: account.name,
        role: account.role,
        ...(account.parentCode ? { parentCode: account.parentCode } : {}),
        tags: account.tags,
      })),
    ],
  };
}

test("the template names Stripe's accounts as the connection does, and reading Stripe uses them and makes no second pair", async () => {
  const book = templateBook();
  const holder = (key: string) =>
    book.accounts.filter((account) => (account.tags as Loose).roleKey === key);
  expect(holder("stripe.balance")).toMatchObject([
    { code: "1100", name: NEW_ACCOUNT_NAMES["stripe.balance"] },
  ]);
  expect(holder("payouts.in-transit")).toMatchObject([
    { code: "1110", name: NEW_ACCOUNT_NAMES["payouts.in-transit"] },
  ]);
  expect(NEW_ACCOUNT_NAMES["stripe.balance"]).toBe("Stripe");
  expect(NEW_ACCOUNT_NAMES["payouts.in-transit"]).toBe("Stripe payouts on the way");

  const w = await world({ realPort: true, key: null, senderFetches: true, book });
  open.push(w);
  const list = async (): Promise<Loose[]> => (await w.call("accounts.list", {})).body.data.accounts;
  const before = await list();

  // Connecting finds every account a payout needs by its role key on the template's accounts.
  const configured = await w.call("stripe.configure", { timeZone: "America/Denver" }, uuid());
  expect(configured.body.ok).toBe(true);
  const roles: Loose[] = configured.body.data.roles;
  expect(roles.find((role) => role.role === "stripe.balance")).toMatchObject({
    state: "tagged",
    code: "1100",
  });
  expect(roles.find((role) => role.role === "payouts.in-transit")).toMatchObject({
    state: "tagged",
    code: "1110",
  });

  // Reading Stripe books its payouts against them, and makes none of the accounts every payout needs again.
  const pulled = await pull(w, { key: KEY, follow: true });
  expect(pulled.last.body.ok, JSON.stringify(pulled.last.body.error ?? null)).toBe(true);
  expect((await w.call("stripe.status")).body.data.payouts.booked).toBeGreaterThan(0);
  const after = await list();
  for (const name of ["Stripe", "Stripe payouts on the way", "Stripe fees"])
    expect(
      after.filter((account) => account.name === name).map((account) => account.code),
      name,
    ).toHaveLength(1);
  expect(after.find((account) => account.name === "Stripe")?.code).toBe("1100");
  expect(after.find((account) => account.name === "Stripe payouts on the way")?.code).toBe("1110");
  const made = after.filter((account) => !before.some((earlier) => earlier.id === account.id));
  for (const account of made)
    expect(EAGER_ROLES as readonly string[], account.name).not.toContain(account.tags?.roleKey);
  expect(made.map((account) => account.name)).not.toContain("Stripe sales");
  for (const role of EAGER_ROLES)
    expect(
      after.filter((account) => account.tags?.roleKey === role),
      role,
    ).toHaveLength(1);
});
