import { afterEach, expect, test } from "bun:test";
import {
  batchOf,
  closeFixtures,
  type Fixture,
  ingestFixture,
  type Json,
} from "./support/ingest-fixture.ts";

afterEach(closeFixtures);

const ok = async (f: Fixture, name: string, input: unknown = {}) => {
  const reply = await f.call(name, input, crypto.randomUUID());
  expect(reply.body.ok, JSON.stringify(reply.body)).toBe(true);
  return reply.body.data as Json;
};

/** A month of a business that takes cards through Stripe and has not connected it: two payouts, spelled the
 * two ways banks write them, and three lines that mention Stripe and are not payouts. */
function statement(f: Fixture) {
  f.port.submit(
    batchOf(
      f.port,
      [
        { date: "2026-03-03", amount: "1284.50", description: "STRIPE TRANSFER ST-K8L2M4N6" },
        { date: "2026-03-10", amount: "962.18", description: "STRIPE DES:TRANSFER ID:ST-P3Q5R7S9" },
        { date: "2026-03-12", amount: "-40.00", description: "STRIPE TRANSFER ST-DEBIT01" },
        { date: "2026-03-14", amount: "45.00", description: "STRIPE REFUND RE-7731" },
        { date: "2026-03-15", amount: "-23.00", description: "SQUARESPACE SUBSCRIPTION" },
      ],
      { ledgerAccountId: "1000" },
    ),
  );
}

test("deposits the bank says Stripe paid out are counted in the Inbox summary while Stripe is not connected", async () => {
  const f = await ingestFixture();
  expect("connectStripe" in (await ok(f, "inbox.summary"))).toBe(false);
  statement(f);
  // Money out to Stripe and a refund from Stripe are not payouts.
  expect((await ok(f, "inbox.summary")).connectStripe).toEqual({ payouts: 2 });
  // A payout already booked still counts: it is still a payout that connecting Stripe would split. One left out does not.
  const items = (await ok(f, "inbox.list", { filter: { text: "ST-K8L2M4N6" } })).items as Json[];
  await ok(f, "inbox.exclude", { itemIds: [items[0]?.id], reason: "Personal" });
  expect((await ok(f, "inbox.summary")).connectStripe).toEqual({ payouts: 1 });
});

test("Not now is kept with the business: the summary stops offering Stripe, and asking again brings it back", async () => {
  const f = await ingestFixture();
  statement(f);
  const declined = await ok(f, "book.update", { suggestStripe: false });
  expect(declined.changed).toEqual(["suggestStripe"]);
  expect((declined.settings as Json).suggestStripe).toBe(false);
  expect("connectStripe" in (await ok(f, "inbox.summary"))).toBe(false);
  expect((await ok(f, "book.get")).settings).toMatchObject({ suggestStripe: false });
  // Saying it twice changes nothing.
  expect((await ok(f, "book.update", { suggestStripe: false })).changed).toEqual([]);
  // It is the same book after a restart.
  await f.restart();
  expect("connectStripe" in (await ok(f, "inbox.summary"))).toBe(false);
  expect((await ok(f, "book.update", { suggestStripe: true })).changed).toEqual(["suggestStripe"]);
  expect((await ok(f, "inbox.summary")).connectStripe).toEqual({ payouts: 2 });
});

test("a person who may not configure the book cannot turn the suggestion off", async () => {
  const f = await ingestFixture();
  const reply = await f.call("book.update", { suggestStripe: false }, crypto.randomUUID(), [
    "read",
    "draft",
  ]);
  expect(reply.body.ok).toBe(false);
  expect(reply.status).toBe(403);
});

test("once Stripe is set up in the book it is not offered", async () => {
  const f = await ingestFixture();
  statement(f);
  await ok(f, "stripe.configure", { syncFrom: "2026-01-01" });
  expect("connectStripe" in (await ok(f, "inbox.summary"))).toBe(false);
});
