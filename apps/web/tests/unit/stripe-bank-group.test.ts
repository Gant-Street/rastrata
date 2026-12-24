import { expect, test } from "bun:test";
import type { StripeStatus } from "@rastrata/application/client-contracts";
import type { BankTileData } from "@rastrata/ui/banking/types";
import type { StripeAppView } from "@rastrata/ui/stripe/types";
import {
  type StripeBankInput,
  stripeBankGroup,
  stripeListed,
} from "../../src/routes/stripe/bank-group";

// Connected Stripe on Banks and cards: listed only once it is connected (or was), drawn as a bank with one row, and its
// figures the Home tile's. Every figure is made up.

const status = (patch: {
  present?: boolean;
  mode?: "live" | "test";
  problem?: string | null;
  link?: { accountId: string; livemode: boolean; since: string } | null;
  through?: string | null;
  removed?: string;
  salesTax?: "stripe" | "none";
  finishedAt?: string | null;
}): StripeStatus =>
  ({
    configured: true,
    link: patch.link ?? null,
    through: patch.through ?? null,
    key: {
      present: patch.present ?? true,
      source: "file",
      ending: "4f2a",
      mode: patch.mode ?? "live",
      restricted: true,
      problem: patch.problem ?? null,
      warning: null,
    },
    settings: { salesTax: patch.salesTax ?? "stripe", mapping: [] },
    roles: [
      { role: "stripe.balance", accountId: "a5", code: "1100", removed: false },
      ...(patch.removed
        ? [{ role: patch.removed, accountId: null, code: null, removed: true }]
        : []),
    ],
    lastRead: null,
    lastSync:
      patch.finishedAt === null
        ? null
        : {
            startedAt: "2026-10-04T09:11:00.000Z",
            finishedAt: patch.finishedAt ?? "2026-10-04T09:12:00.000Z",
            disposition: "complete",
          },
  }) as unknown as StripeStatus;

const tile = (patch: Partial<BankTileData> = {}): BankTileData => ({
  accountId: "a5",
  code: "1100",
  name: "Stripe",
  kind: "stripe",
  bookBalance: "2431.17",
  toReview: 3,
  imported: true,
  waitingForPayout: true,
  ...patch,
});

const app = (patch: Partial<StripeAppView> = {}): StripeAppView => ({
  stage: "connected",
  accountId: "acct_1",
  live: true,
  connectedAt: "2026-10-01T09:00:00.000Z",
  syncedAt: "2026-10-04T10:00:00.000Z",
  reading: false,
  problem: null,
  canConnect: true,
  canReadNow: true,
  canDisconnect: true,
  ...patch,
});

const went: string[] = [];
const input = (patch: Partial<StripeBankInput> = {}): StripeBankInput => ({
  status: status({}),
  tile: tile(),
  ledger: { id: "a5", label: "1100 Stripe" },
  canAct: true,
  when: (instant) => `at ${instant.slice(11, 16)}`,
  go: (path) => went.push(path),
  ...patch,
});

test("before Stripe is connected Banks and cards does not list it, and once it was it stays", () => {
  // A person's own computer: a key that is held, or anything read.
  expect(stripeListed(status({ present: false }), false)).toBe(false);
  expect(stripeListed(status({}), false)).toBe(true);
  expect(stripeListed(status({ present: false, through: "2026-10-03" }), false)).toBe(true);
  // A hosted service: the link the book holds, or the connection as the control plane says it.
  expect(stripeListed(status({ present: false }), true, app({ stage: "none" }))).toBe(false);
  expect(stripeListed(status({ present: false }), true, app({ stage: "connected" }))).toBe(true);
  expect(stripeListed(status({ present: false }), true, app({ stage: "stopped" }))).toBe(true);
  expect(
    stripeListed(
      status({ present: false, link: { accountId: "acct_1", livemode: true, since: "" } }),
      true,
      null,
    ),
  ).toBe(true);
  expect(stripeListed(null, false)).toBe(false);
  expect(stripeBankGroup(input({ status: status({ present: false }) }))).toBeNull();
  expect(stripeBankGroup(input({ status: null }))).toBeNull();
});

test("connected Stripe is one block like a bank: its mark, when it was read, and one row with the Home tile's figures", () => {
  const group = stripeBankGroup(input());
  expect(group).toMatchObject({
    institution: "Stripe",
    mark: "stripe",
    dateline: "Updated at 09:12",
  });
  expect(group?.attention).toBeUndefined();
  // A person's own computer syncs Stripe from its own page, as it syncs its banks from the header.
  expect(group?.onSync).toBeUndefined();
  expect(group?.accounts).toHaveLength(1);
  const row = group?.accounts[0];
  expect(row).toMatchObject({
    name: "Stripe balance",
    ending: null,
    ledger: { label: "1100 Stripe", href: "/ledger?accountId=a5" },
    review: { count: 3, href: "/inbox?provider=stripe" },
    balance: "2431.17",
    reported: null,
    balanceNote: "Waiting for payout",
  });
  expect(row?.note).toBeUndefined();
  // No raw identifier is shown: not Stripe's account, not the key.
  expect(JSON.stringify(group)).not.toMatch(/acct_|4f2a/);
});

test("where the books and Stripe differ the row says what Stripe says, as Home does", () => {
  const { waitingForPayout: _waiting, ...differs } = tile({
    bookBalance: "12.00",
    statementBalance: "2431.17",
    statementSource: "feed",
  });
  const row = stripeBankGroup(input({ tile: differs }))?.accounts[0];
  expect(row?.balance).toBe("12.00");
  expect(row?.reported).toEqual({ label: "Stripe says", amount: "2431.17" });
  expect(row?.balanceNote).toBeUndefined();
});

test("the row's menu leads to the payouts and to Settings, Stripe", () => {
  went.length = 0;
  const actions = stripeBankGroup(input())?.accounts[0]?.actions ?? [];
  expect(actions.map((action) => action.label)).toEqual(["View payouts", "Stripe connection"]);
  for (const action of actions) action.onSelect();
  expect(went).toEqual(["/accounts/stripe", "/settings/stripe"]);
});

test("an account Stripe uses that is gone turns the block orange, and its one button leads to Settings, Stripe", () => {
  went.length = 0;
  const group = stripeBankGroup(input({ status: status({ removed: "stripe.fees" }) }));
  expect(group?.attention?.text).toBe("An account Stripe uses is no longer in your books.");
  expect(group?.attention?.action?.label).toBe("Stripe connection");
  group?.attention?.action?.onSelect();
  expect(went).toEqual(["/settings/stripe"]);
  // Sales tax that is not split from sales has no account to lose.
  expect(
    stripeBankGroup(input({ status: status({ removed: "tax.sales", salesTax: "none" }) }))
      ?.attention,
  ).toBeUndefined();
  // Someone who may not set it right is told in grey, with nothing to press.
  const member = stripeBankGroup(
    input({ status: status({ removed: "stripe.fees" }), canAct: false }),
  );
  expect(member?.attention).toBeUndefined();
  expect(member?.note).toBe("An account Stripe uses is no longer in your books.");
});

test("a key that stopped working, or a sync that did not finish, is said as Home's tile says it", () => {
  const group = stripeBankGroup(
    input({
      tile: tile({
        connection: {
          kind: "stripe",
          state: "attention",
          problem: "Reconnect Stripe to keep this account up to date.",
        },
      }),
    }),
  );
  expect(group?.attention?.text).toBe("Reconnect Stripe to keep this account up to date.");
});

test("test mode is said on the row, and a key that is gone is Disconnected with the day it last read", () => {
  expect(stripeBankGroup(input({ status: status({ mode: "test" }) }))?.accounts[0]?.note).toBe(
    "Test mode",
  );
  const gone = stripeBankGroup(
    input({ status: status({ present: false, through: "2026-10-03", removed: "stripe.fees" }) }),
  );
  expect(gone?.accounts[0]?.note).toBe("Disconnected");
  expect(gone?.dateline).toBe("Last updated at 09:12");
  // A stopped connection asks nothing.
  expect(gone?.attention).toBeUndefined();
});

test("before Rastrata has made Stripe's account, the books cell says it is made the first time Stripe needs it", () => {
  const row = stripeBankGroup(input({ ledger: null }))?.accounts[0];
  expect(row?.ledger).toBeNull();
  expect(row?.unplaced).toBe("Made the first time Stripe needs it");
});

test("hosted: the control plane says when it was read, Sync now is offered as for a bank, and stopping is Disconnected", () => {
  let synced = 0;
  const hosted = (view: StripeAppView | null, patch: Partial<StripeBankInput> = {}) =>
    stripeBankGroup(
      input({
        status: status({
          present: false,
          link: { accountId: "acct_1", livemode: true, since: "2026-10-01" },
        }),
        app: view,
        ledger: { id: "a5", label: "Stripe" },
        onSync: () => {
          synced += 1;
        },
        ...patch,
      }),
    );
  const working = hosted(app(), { syncing: true });
  expect(working?.dateline).toBe("Updated at 10:00");
  expect(working?.syncing).toBe(true);
  working?.onSync?.();
  expect(synced).toBe(1);
  expect(working?.accounts[0]?.note).toBeUndefined();
  // Someone who may not read now has no Sync now.
  expect(hosted(app({ canReadNow: false }))?.onSync).toBeUndefined();
  // Test mode, from the control plane; and from the book's link while the control plane is still being read.
  expect(hosted(app({ live: false }))?.accounts[0]?.note).toBe("Test mode");
  expect(
    stripeBankGroup(
      input({
        status: status({
          present: false,
          link: { accountId: "acct_1", livemode: false, since: "2026-10-01" },
        }),
        app: null,
      }),
    )?.accounts[0]?.note,
  ).toBe("Test mode");
  // What the control plane says went wrong is said, with the way to Settings, Stripe.
  expect(
    hosted(app({ problem: "Stripe authorization expired. Reconnect to continue." }))?.attention,
  ).toMatchObject({ text: "Stripe authorization expired. Reconnect to continue." });
  const stopped = hosted(app({ stage: "stopped" }));
  expect(stopped?.accounts[0]?.note).toBe("Disconnected");
  expect(stopped?.dateline).toBe("Last updated at 10:00");
  expect(stopped?.onSync).toBeUndefined();
});
