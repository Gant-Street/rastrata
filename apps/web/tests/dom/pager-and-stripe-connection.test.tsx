import { fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { Pager, StripeAccount, type StripePayoutView, UiProvider } from "@rastrata/ui";
import { expect, test } from "bun:test";
import { createSignal, type JSX } from "solid-js";

const wrap = (ui: () => JSX.Element) =>
  render(() => <UiProvider locale="en-US">{ui()}</UiProvider>);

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

const block = (extra: { payoutsHref?: string }) => (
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
    {...extra}
  />
);

// Settings, Stripe is the connection: the account, when it was read, and the way to its payouts. The list itself,
// which is read and matched and not set, is under Accounts.
test("the Stripe block drawn as the connection has no list of payouts, and one link to them", () => {
  wrap(() => block({ payoutsHref: "/accounts/stripe" }));
  expect(screen.getByRole("heading", { name: "Example Co" })).toBeTruthy();
  expect(screen.getByText("1 payout")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Stripe payouts" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Match deposit" })).toBeNull();
  expect(screen.getByRole("link", { name: "View payouts" }).getAttribute("href")).toBe(
    "/accounts/stripe",
  );
});

test("the Stripe block drawn with its payouts lists them, each with the way to match its deposit, and no link to itself", () => {
  wrap(() => block({}));
  const list = screen.getByRole("list", { name: "Stripe payouts" });
  expect(within(list).getAllByRole("listitem").length).toBe(1);
  expect(within(list).getByRole("link", { name: "Match deposit" }).getAttribute("href")).toBe(
    "/inbox",
  );
  expect(screen.queryByRole("link", { name: "View payouts" })).toBeNull();
});
