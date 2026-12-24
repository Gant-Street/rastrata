/** `journal.list` marks each bank account and card among its accounts, so the list of every transaction can say
 * which one the money went through. It counts them as Reconcile does: tagged as a bank or a card, or as cash for
 * the cash flow statement, and never Stripe's clearing accounts. */
import { afterEach, expect, test } from "bun:test";
import { type Json, closeFixtures, ingestFixture } from "./support/ingest-fixture.ts";

afterEach(() => closeFixtures());

const uuid = () => crypto.randomUUID();

test("the journal's accounts say which are bank accounts and cards, and nothing of the rest", async () => {
  const f = await ingestFixture();
  const tag = async (accountId: string, tags: Record<string, string>) => {
    const reply = await f.call(
      "accounts.setTags",
      { accountId, effectiveOn: "2026-01-01", tags },
      uuid(),
    );
    expect(reply.body.ok, JSON.stringify(reply.body)).toBe(true);
  };
  await tag("1000", { kind: "bank" });
  await tag("2000", { kind: "card" });
  // A savings account the cash flow statement counts as cash is a bank account too.
  await tag("1100", { cashFlowClass: "cash" });

  const kinds = async () => {
    const reply = await f.call("journal.list", {});
    expect(reply.body.ok, JSON.stringify(reply.body)).toBe(true);
    return Object.fromEntries(
      (reply.body.data.accounts as Json[]).map((account) => [account.value, account.kind]),
    );
  };
  expect(await kinds()).toEqual({
    "1000": "bank",
    "1100": "bank",
    "2000": "card",
    "3000": undefined,
    "4000": undefined,
    "5000": undefined,
    "5100": undefined,
    "5200": undefined,
  });

  // Stripe's balance is cash, but a clearing account, not a bank: Reconcile does not count it, and nor does this.
  await tag("1100", { cashFlowClass: "cash", roleKey: "stripe.balance" });
  expect((await kinds())["1100"]).toBeUndefined();
});
