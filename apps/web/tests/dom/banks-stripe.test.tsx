import { render, screen, waitFor, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import type { StripeStatus } from "@rastrata/application/client-contracts";
import { BankAccounts, UiProvider } from "@rastrata/ui";
import type { StripeAppView } from "@rastrata/ui/stripe/types";
import { expect, test } from "bun:test";
import { stripeBankGroup } from "../../src/routes/stripe/bank-group";

// Connected Stripe on the hosted Banks and cards, as the page draws it: after the banks, as a bank is drawn, with its
// Sync now and a menu that leads to the payouts and to Settings, Stripe. Every figure is made up.

const status = {
  configured: true,
  link: { accountId: "acct_1", livemode: true, since: "2026-10-01" },
  through: "2026-10-03",
  key: { present: false, source: null, ending: null, mode: null, restricted: null, problem: null },
  settings: { salesTax: "stripe", mapping: [] },
  roles: [{ role: "stripe.balance", accountId: "a5", code: "1100", removed: false }],
  lastRead: null,
  lastSync: null,
} as unknown as StripeStatus;

const app: StripeAppView = {
  stage: "connected",
  accountId: "acct_1",
  live: true,
  connectedAt: "2026-10-01T09:00:00.000Z",
  syncedAt: "2026-10-04T09:12:00.000Z",
  reading: false,
  problem: null,
  canConnect: true,
  canReadNow: true,
  canDisconnect: true,
};

test("connected Stripe is listed after the banks with one row; Sync now reads it and its menu leads to its payouts and its settings", async () => {
  const user = userEvent.setup();
  const went: string[] = [];
  let synced = 0;
  const stripe = stripeBankGroup({
    status,
    tile: {
      accountId: "a5",
      code: "1100",
      name: "Stripe",
      kind: "stripe",
      bookBalance: "2431.17",
      toReview: 3,
      imported: true,
      waitingForPayout: true,
    },
    ledger: { id: "a5", label: "Stripe" },
    app,
    canAct: true,
    onSync: () => {
      synced += 1;
    },
    when: () => "today 9:12 AM",
    go: (path) => went.push(path),
  });
  if (!stripe) throw new Error("Stripe is connected and must be listed");
  render(() => (
    <UiProvider locale="en-US">
      <BankAccounts
        groups={[
          {
            institution: "Ramp",
            dateline: "Updated today 9:41 AM",
            accounts: [
              {
                id: "fca_1",
                name: "Checking",
                ending: "4417",
                ledger: { label: "Ramp Checking", href: "/ledger?accountId=a1" },
                review: { count: 0, href: "/inbox?account=a1" },
                balance: "48210.57",
                actions: [],
              },
            ],
          },
          stripe,
        ]}
        currency="USD"
        onConnect={() => undefined}
        onImport={() => undefined}
      />
    </UiProvider>
  ));
  const blocks = screen.getAllByRole("region");
  expect(blocks.map((block) => block.getAttribute("aria-label"))).toEqual(["Ramp", "Stripe"]);
  const block = screen.getByRole("region", { name: "Stripe" });
  // Stripe's own mark, and not its first letter.
  expect(block.querySelector(".rt-stripe-mark svg")).not.toBeNull();
  expect(within(block).getByRole("heading", { name: "Stripe", level: 2 })).toBeTruthy();
  expect(block.textContent).toContain("Updated today 9:12 AM");
  expect(block.textContent).toContain("Stripe balance");
  expect(block.textContent).toContain("2,431.17");
  expect(block.textContent).toContain("Waiting for payout");
  expect(within(block).getByRole("link", { name: "Stripe" }).getAttribute("href")).toBe(
    "/ledger?accountId=a5",
  );
  expect(
    within(block)
      .getByRole("link", { name: "3 transactions to review in Stripe balance" })
      .getAttribute("href"),
  ).toBe("/inbox?provider=stripe");
  // Nothing raw: not Stripe's account id.
  expect(block.textContent).not.toContain("acct_");

  await user.click(within(block).getByRole("button", { name: "Sync now" }));
  expect(synced).toBe(1);

  await user.click(within(block).getByRole("button", { name: "Actions for Stripe balance" }));
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((item) => item.textContent?.trim())).toEqual([
    "View payouts",
    "Stripe connection",
  ]);
  await user.click(screen.getByRole("menuitem", { name: "Stripe connection" }));
  await waitFor(() => expect(went).toEqual(["/settings/stripe"]));
});
