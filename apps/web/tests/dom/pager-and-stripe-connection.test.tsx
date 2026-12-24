import { fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import {
  Pager,
  STRIPE_NEW_ACCOUNT,
  StripeAccount,
  type StripeAccountOption,
  StripeBlock,
  type StripePayoutView,
  type StripeRoleKey,
  type StripeRoleView,
  UiProvider,
} from "@rastrata/ui";
import { expect, test } from "bun:test";
import { createSignal, type JSX } from "solid-js";
import { newStripeAccount } from "../../src/routes/stripe/new-account";

const wrap = (ui: () => JSX.Element) =>
  render(() => <UiProvider locale="en-US">{ui()}</UiProvider>);

// Here and not with the controller's tests because the names and kinds come from the UI package, which is JSX.
test("a new account for a kind of Stripe money has its plain name, the next code of its kind, and the role key only where it is free", () => {
  const row = (code: string, role: string, roleKey?: string) =>
    ({
      id: code,
      code,
      name: code,
      role,
      closedOn: null,
      tags: roleKey ? { roleKey } : {},
    }) as never;
  const accounts = [
    row("1000", "asset"),
    row("1110", "asset", "payouts.in-transit"),
    row("4000", "income"),
    row("6025", "expense", "stripe.fees"),
  ];
  expect(newStripeAccount(accounts, "stripe.balance", "2026-01-01")).toEqual({
    values: {
      name: "Stripe",
      kind: "asset",
      code: "1120",
      parentId: "",
      effectiveOn: "2026-01-01",
      cashFlowClass: "",
      taxLine: "",
    },
    tags: { cashFlowClass: "cash", roleKey: "stripe.balance" },
  });
  // The fees role key is on 6025 already: the new account is named in the Stripe settings, not by the key.
  expect(newStripeAccount(accounts, "stripe.fees", "2026-01-01")).toMatchObject({
    values: { name: "Stripe fees", kind: "expense", code: "6040" },
    tags: {},
  });
  expect(newStripeAccount(accounts, "tax.sales", "2026-01-01")).toMatchObject({
    values: { name: "Sales tax collected", kind: "liability", code: "2100" },
    tags: { cashFlowClass: "operating", roleKey: "tax.sales" },
  });
  expect(newStripeAccount(accounts, "refunds", "2026-01-01").values).toMatchObject({
    name: "Refunds",
    kind: "income",
    code: "4010",
  });
});

// The pages of a list are Ark's pagination whole: a button for each page with the one you are on marked, an arrow at
// each end, and a gap where pages are left out. (It once drew only two arrows and "Page 1 of 2".)
test("the pager lists the pages, marks the one you are on, and goes where a page is pressed", async () => {
  const [page, setPage] = createSignal(1);
  wrap(() => <Pager count={60} pageSize={25} page={page()} onPageChange={setPage} />);
  const pager = screen.getByRole("navigation", { name: "Pagination" });
  const pages = () =>
    within(pager)
      .getAllByRole("button")
      .filter((button) => /^Page \d+ of \d+$/.test(button.getAttribute("aria-label") ?? ""));
  expect(pages().map((button) => button.textContent)).toEqual(["1", "2", "3"]);
  expect(pages().map((button) => button.getAttribute("aria-current"))).toEqual([
    "page",
    null,
    null,
  ]);
  expect(
    within(pager).getByRole("button", { name: "Previous page" }).hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(within(pager).getByRole("button", { name: "Page 3 of 3" }));
  // Ark answers a press on its next turn.
  await waitFor(() => expect(page()).toBe(3));
  expect(pages().map((button) => button.getAttribute("aria-current"))).toEqual([
    null,
    null,
    "page",
  ]);
  expect(within(pager).getByRole("button", { name: "Next page" }).hasAttribute("disabled")).toBe(
    true,
  );
  fireEvent.click(within(pager).getByRole("button", { name: "Previous page" }));
  await waitFor(() => expect(page()).toBe(2));
});

test("a long list leaves pages out between the first, the ones around yours, and the last", () => {
  wrap(() => <Pager count={500} pageSize={25} page={10} onPageChange={() => undefined} />);
  const pager = screen.getByRole("navigation", { name: "Pagination" });
  const shown = within(pager)
    .getAllByRole("button")
    .map((button) => button.textContent)
    .filter((text) => text !== "");
  expect(shown).toEqual(["1", "9", "10", "11", "20"]);
  expect(pager.textContent).toContain("…");
  // The position in words is there for a phone, where the numbers are not drawn.
  expect(pager.textContent).toContain("Page 10 of 20");
});

const payout: StripePayoutView = {
  id: "po_1",
  arrivalOn: "2026-03-17",
  amount: "19.12",
  currency: "usd",
  status: "paid",
  automatic: true,
  booking: "booked",
  memberCount: 3,
  memberNet: "19.12",
  deposit: "unmatched",
  difference: null,
  reason: null,
};

const payoutsList = () => (
  <StripeAccount
    accountId="acct_1"
    accountName="Example Co"
    syncFrom="2026-01-01"
    dateline="Updated today at 6:27 PM"
    rows={[payout]}
    count={1}
    page={1}
    pageSize={25}
    state="ready"
    currency="USD"
    inboxHref="/inbox"
    onPageChange={() => undefined}
  />
);

// The payouts are under Accounts: each with where it stands and the way to match its deposit. The connection, in
// Settings, is the Stripe block, which has no list.
test("the Stripe payouts are listed, each with the way to match its deposit, and no link to the page they are on", () => {
  wrap(payoutsList);
  expect(screen.getByRole("heading", { name: "Example Co" })).toBeTruthy();
  const list = screen.getByRole("list", { name: "Stripe payouts" });
  expect(within(list).getAllByRole("listitem").length).toBe(1);
  expect(within(list).getByRole("link", { name: "Match deposit" }).getAttribute("href")).toBe(
    "/inbox",
  );
  expect(screen.queryByRole("link", { name: "View payouts" })).toBeNull();
});

const accounts: StripeAccountOption[] = [
  { value: "1100", label: "1100  Stripe balance", kind: "asset", closed: false },
  { value: "4000", label: "4000  Sales", kind: "income", closed: false },
  { value: "6025", label: "6025  Stripe fees", kind: "expense", closed: false },
  { value: "6050", label: "6050  Other processing costs", kind: "expense", closed: false },
  { value: "6090", label: "6090  Old fees", kind: "expense", closed: true },
];

const role = (over: Partial<StripeRoleView> & Pick<StripeRoleView, "role">): StripeRoleView => ({
  required: false,
  state: "tagged",
  accountId: null,
  code: null,
  problem: null,
  removed: false,
  ...over,
});

const ROLES: StripeRoleView[] = [
  role({ role: "stripe.balance", required: true, accountId: "1100", code: "1100" }),
  role({ role: "revenue.sales", required: true, accountId: "4000", code: "4000" }),
  // Refunds have no account of their own: they go where sales go.
  role({ role: "refunds", state: "default", accountId: "4000", code: "4000" }),
  role({ role: "stripe.fees", required: true, accountId: "6025", code: "6025" }),
  role({ role: "chargebacks", state: "missing" }),
  role({ role: "tax.sales", state: "missing" }),
  role({ role: "stripe.adjustments", state: "missing" }),
  role({ role: "payouts.in-transit", required: true, state: "missing" }),
];

function stripeBlock(
  roles: () => readonly StripeRoleView[],
  onChange: (role: StripeRoleKey, accountId: string) => void,
) {
  return wrap(() => (
    <StripeBlock
      name="Example Co"
      keyEnding="4f2a"
      currency="USD"
      balance="81.40"
      review={{ count: 2, href: "/inbox?provider=stripe" }}
      roles={roles()}
      accounts={accounts}
      salesTax="stripe"
      onChangeAccount={onChange}
    />
  ));
}

const row = (name: string): HTMLElement => {
  const strong = screen.getAllByText(name, { selector: "strong" })[0];
  const found = strong?.closest(".rt-bankacct-row");
  if (!(found instanceof HTMLElement)) throw new Error(`no row for ${name}`);
  return found;
};

test("the fold says where each kind of Stripe money goes, refunds with sales, and once what is made when first needed, and asks nothing", () => {
  stripeBlock(
    () => ROLES,
    () => undefined,
  );
  const block = document.querySelector(".rt-stripe-block");
  expect(block?.hasAttribute("data-attention")).toBe(false);
  expect(document.querySelector("details.rt-stripe-books")?.hasAttribute("open")).toBe(false);
  expect(screen.getByText("Key ending in 4f2a")).toBeTruthy();
  expect(row("Refunds").textContent).toContain("4000  Sales");
  // An account not made yet is a dash in its row, and the fold says once that it is made when first needed.
  expect(row("Disputes").textContent).toContain("Not made yet");
  expect(row("Payouts on the way to your bank").textContent).toContain("Not made yet");
  expect(
    screen.getAllByText("Accounts not chosen yet are made the first time Stripe needs them."),
  ).toHaveLength(1);
  // Nothing is being chosen: no field is open anywhere.
  expect(document.querySelector("[data-choosing]")).toBeNull();
  expect(screen.queryByText("The account it used is no longer in your books.")).toBeNull();
});

test("changing where one kind of money goes is done in its row: the menu, a choice of accounts of the right kind, Save; the saved answer closes it", async () => {
  const user = userEvent.setup();
  const [roles, setRoles] = createSignal<readonly StripeRoleView[]>(ROLES);
  const changes: [StripeRoleKey, string][] = [];
  stripeBlock(roles, (changed, accountId) => changes.push([changed, accountId]));
  const fees = row("Stripe fees");
  await user.click(within(fees).getByRole("button", { name: "Actions for Stripe fees" }));
  await user.click(await screen.findByRole("menuitem", { name: "Change account in books" }));
  await waitFor(() => expect(fees.hasAttribute("data-choosing")).toBe(true));
  const choice = within(fees).getByRole("combobox", {
    name: "Account in your books for Stripe fees",
  });
  expect(choice.getAttribute("data-value")).toBe("6025");
  await user.click(choice);
  const listbox = await screen.findByRole("listbox");
  const offered = within(listbox)
    .getAllByRole("option")
    .map((option) => option.textContent?.trim());
  // Expense accounts that are open, and a new one with its plain name; never an asset or a closed account.
  expect(offered).toEqual([
    "New account: Stripe fees",
    "6025  Stripe fees",
    "6050  Other processing costs",
  ]);
  await user.click(
    within(listbox).getByRole("option", { name: /^6050\s+Other processing costs$/ }),
  );
  await waitFor(() => expect(choice.getAttribute("data-value")).toBe("6050"));
  await user.click(within(fees).getByRole("button", { name: "Save" }));
  expect(changes).toEqual([["stripe.fees", "6050"]]);
  // The service answers with the new account: the choice closes and the row names it.
  setRoles(
    ROLES.map((r) =>
      r.role === "stripe.fees" ? { ...r, state: "chosen", accountId: "6050", code: "6050" } : r,
    ),
  );
  await waitFor(() => expect(row("Stripe fees").hasAttribute("data-choosing")).toBe(false));
  expect(row("Stripe fees").textContent).toContain("6050  Other processing costs");
});

test("an account that is gone is the one question: the rule turns orange, the fold opens, and its row asks with a new account chosen", async () => {
  const user = userEvent.setup();
  const gone = ROLES.map((r) =>
    r.role === "stripe.fees"
      ? {
          ...r,
          state: "unusable" as const,
          accountId: null,
          code: null,
          removed: true,
          problem: "The account chosen for Stripe fees is no longer in the chart.",
        }
      : r,
  );
  const changes: [StripeRoleKey, string][] = [];
  const [roles, setRoles] = createSignal<readonly StripeRoleView[]>(gone);
  stripeBlock(roles, (changed, accountId) => changes.push([changed, accountId]));
  expect(document.querySelector(".rt-stripe-block")?.hasAttribute("data-attention")).toBe(true);
  expect(screen.getByText("An account Stripe uses is no longer in your books.")).toBeTruthy();
  expect(document.querySelector("details.rt-stripe-books")?.hasAttribute("open")).toBe(true);
  const fees = row("Stripe fees");
  expect(fees.hasAttribute("data-choosing")).toBe(true);
  expect(within(fees).getByText("The account it used is no longer in your books.")).toBeTruthy();
  const choice = within(fees).getByRole("combobox", {
    name: "Account in your books for Stripe fees",
  });
  expect(choice.getAttribute("data-value")).toBe(STRIPE_NEW_ACCOUNT);
  // The question has no way to put it off: only Save.
  expect(within(fees).queryByRole("button", { name: "Cancel" })).toBeNull();
  await user.click(within(fees).getByRole("button", { name: "Save" }));
  expect(changes).toEqual([["stripe.fees", STRIPE_NEW_ACCOUNT]]);
  // Only that row asks.
  expect(document.querySelectorAll("[data-choosing]").length).toBe(1);
  // The service answers with the account it made: the row names it, the rule is quiet again, and the fold stays open
  // so the answer is in view.
  setRoles(
    ROLES.map((r) =>
      r.role === "stripe.fees" ? { ...r, state: "chosen", accountId: "6050", code: "6050" } : r,
    ),
  );
  await waitFor(() => expect(row("Stripe fees").hasAttribute("data-choosing")).toBe(false));
  expect(document.querySelector(".rt-stripe-block")?.hasAttribute("data-attention")).toBe(false);
  expect(document.querySelector("details.rt-stripe-books")?.hasAttribute("open")).toBe(true);
});
