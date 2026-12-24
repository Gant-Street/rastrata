import { afterEach, expect, test } from "bun:test";
import { payoutDepositName, payoutName, storedPayout } from "../../src/stripe/payout-name.ts";
import {
  type World,
  acceptAndPost,
  deposit,
  importDeposits,
  itemIdOf,
  uuid,
  world,
} from "./slice-support.ts";

/** A Stripe payout is named in words wherever a person reads it: by what it carried, and its bank deposit by
 * where the money went. Payouts written down by Stripe's id before that (an older version's sync) are named the
 * same way when they are shown, and nothing stored changes: the stored text, with the id, is beside the name. */

const open: World[] = [];
afterEach(() => {
  for (const w of open.splice(0)) w.close();
});

const P1 = "po_1Fixture00000000000107";
const P2 = "po_1Fixture00000000000117";

test("a payout is named by what it carried, and its deposit by where the money went", () => {
  expect(payoutName(["charge", "charge", "charge", "charge"])).toBe("Stripe payout, 4 sales");
  expect(payoutName(["charge", "fee", "refund", "charge"])).toBe(
    "Stripe payout, 2 sales and 1 refund",
  );
  expect(payoutName(["charge", "refund", "dispute", "dispute"])).toBe(
    "Stripe payout, 1 sale, 1 refund and 2 disputes",
  );
  expect(payoutName(["fee", "payout_reversal"])).toBe("Stripe payout, 2 transactions");
  expect(payoutName([])).toBe("Stripe payout");
  expect(payoutDepositName("Business checking")).toBe("Stripe payout to Business checking");
});

test("text written down by Stripe's id is read back, and anything else is left alone", () => {
  expect(storedPayout(`Stripe payout ${P1} (6 transactions)`)).toEqual({
    kind: "payout",
    payout: P1,
  });
  expect(storedPayout(`Stripe payout ${P1} (1 transaction)`)).toEqual({
    kind: "payout",
    payout: P1,
  });
  expect(storedPayout(`Stripe payout ${P1}`)).toEqual({ kind: "payout", payout: P1 });
  expect(storedPayout(`Stripe payout ${P1} deposited`)).toEqual({ kind: "deposit", payout: P1 });
  expect(storedPayout(`Stripe payout ${P1} bank deposit`)).toEqual({
    kind: "deposit",
    payout: P1,
  });
  // A person's own words, and the new names, are not touched.
  expect(storedPayout(`Stripe payout ${P1} for the March sales`)).toBeNull();
  expect(storedPayout("Stripe payout, 4 sales")).toBeNull();
  expect(storedPayout("STRIPE TRANSFER ST-0001")).toBeNull();
});

test("payouts an older version wrote down by Stripe's id read in words everywhere they are shown, and nothing stored changes", async () => {
  const w = await world({ realPort: true });
  open.push(w);
  await w.call("stripe.configure", {}, uuid());
  await w.call("stripe.sync", {}, uuid());
  // The first payout as an older version wrote it: its line, and so its entry, named by Stripe's id.
  const old = `Stripe payout ${P1} (6 transactions)`;
  w.service.store
    .query(
      "UPDATE app_ingest_items SET line = json_set(line, '$.summary', ?), proposed_rev = NULL WHERE provider = 'stripe' AND provider_id = ? AND covered_by IS NULL",
    )
    .run(old, P1);
  // Its bank deposit, suggested and accepted the way an older version did it.
  importDeposits(w, [deposit("bank-p1", "2026-03-09", "93.31")]);
  await acceptAndPost(w);
  const depositItem = await itemIdOf(w, "bank-p1");
  w.service.store
    .query(
      "UPDATE app_ingest_proposals SET body = json_set(body, '$.narration', ?) WHERE item_id = ?",
    )
    .run(`Stripe payout ${P1} deposited`, depositItem);
  await w.call("inbox.accept", { itemIds: [depositItem], proposer: "stripe" }, uuid());
  await w.call("inbox.post", { itemIds: [depositItem] }, uuid());

  // For review (here, the posted lines): the stored words with the id, and the name beside them.
  const lines = (
    await w.call("inbox.list", { pageSize: 50, filter: { provider: "stripe", covered: false } })
  ).body.data.items as {
    journalId: string;
    line: { providerId: string; description: string; name?: string };
  }[];
  const p1 = lines.find((item) => item.line.providerId === P1);
  expect(p1?.line.description).toBe(old);
  expect(p1?.line.name).toBe("Stripe payout, 4 sales and 1 refund");
  // A payout that came in today is named in words already, and needs no name beside it.
  const p2 = lines.find((item) => item.line.providerId === P2);
  expect(p2?.line.description).toBe("Stripe payout, 6 sales and 2 disputes");
  expect(p2?.line.name).toBeUndefined();
  const detail = (await w.call("inbox.get", { itemId: await itemIdOf(w, P1) })).body.data;
  expect(detail.item.line.name).toBe("Stripe payout, 4 sales and 1 refund");

  // The payout's entry: the narration and the id stay for agents, and the name is what a person reads.
  const payoutJournal = p1?.journalId as string;
  const entry = (await w.call("journal.get", { journalId: payoutJournal })).body.data;
  expect(entry.narration).toBe(old);
  expect(entry.name).toBe("Stripe payout, 4 sales and 1 refund");
  expect(entry.evidenceReference).toContain(P1);
  // Its bank deposit is named by the account the money went to.
  const depositJournal = (
    (await w.call("inbox.get", { itemId: depositItem })).body.data.item as { journalId: string }
  ).journalId;
  const depositEntry = (await w.call("journal.get", { journalId: depositJournal })).body.data;
  expect(depositEntry.narration).toBe(`Stripe payout ${P1} deposited`);
  expect(depositEntry.name).toBe("Stripe payout to Checking");

  // Transactions.
  const register = (await w.call("journal.list", { page: 1 })).body.data.entries as {
    id: string;
    description: string;
    name?: string;
  }[];
  expect(register.find((e) => e.id === payoutJournal)?.name).toBe(
    "Stripe payout, 4 sales and 1 refund",
  );
  expect(register.find((e) => e.id === depositJournal)?.name).toBe("Stripe payout to Checking");
  expect(register.filter((e) => e.name !== undefined)).toHaveLength(2);

  // The ledger of Stripe payouts on the way, and the general ledger.
  const activity = (
    await w.call("activity.get", {
      accountId: "1110",
      asOf: "2026-12-31",
      from: "2026-01-01",
      to: "2026-12-31",
    })
  ).body.data.rows as { journalId: string; narration: string; name?: string }[];
  expect(activity.find((r) => r.journalId === payoutJournal)?.name).toBe(
    "Stripe payout, 4 sales and 1 refund",
  );
  expect(activity.find((r) => r.journalId === depositJournal)?.name).toBe(
    "Stripe payout to Checking",
  );
  const ledger = (await w.call("reports.generalLedger", { asOf: "2026-12-31" })).body.data
    .lines as { journalId: string; name?: string }[];
  expect(ledger.filter((l) => l.journalId === depositJournal).map((l) => l.name)).toEqual([
    "Stripe payout to Checking",
    "Stripe payout to Checking",
  ]);

  // Reconciling checking: the deposit reads where it went, and the figures are the stored ones.
  const started = (
    await w.call(
      "reconcile.start",
      { accountId: "1000", statementDate: "2026-03-20", statementBalance: "93.31" },
      uuid(),
    )
  ).body.data as { id: string };
  const reconciliation = (await w.call("reconcile.get", { id: started.id })).body.data as {
    lines: { journalId: string; narration: string; name?: string; amount: string }[];
  };
  const line = reconciliation.lines.find((l) => l.journalId === depositJournal);
  expect(line).toMatchObject({
    narration: `Stripe payout ${P1} deposited`,
    name: "Stripe payout to Checking",
    amount: "93.31",
  });

  // Nothing stored was rewritten to say it.
  const stored = w.service.store
    .query("SELECT line FROM app_ingest_items WHERE provider = 'stripe' AND provider_id = ?")
    .get(P1) as { line: string };
  expect(JSON.parse(stored.line).summary).toBe(old);
});
