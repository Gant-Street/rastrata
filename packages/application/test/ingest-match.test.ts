import { afterEach, expect, test } from "bun:test";
import {
  batchOf,
  closeFixtures,
  count,
  ingestFixture,
  type Fixture,
  type Json,
  type LineInit,
  postManual,
} from "./support/ingest-fixture.ts";

// Matching a bank line to an entry already in the books, by hand: the entries it could be, found on its
// account for exactly its amount, said as a person checks them; and linking one, which books nothing, so a
// payment is never in the books twice.

afterEach(() => closeFixtures());

const uuid = () => crypto.randomUUID();

/** Import lines into the checking account (1000) and return the ids of the new items. */
function importLines(f: Fixture, lines: readonly LineInit[]): string[] {
  const report = f.port.submit(batchOf(f.port, lines, { ledgerAccountId: "1000" }));
  return report.dispositions.flatMap((item) => (item.itemId ? [item.itemId] : []));
}

const act = async (f: Fixture, name: string, input: unknown, operationId = uuid()) => {
  const reply = await f.call(name, input, operationId);
  expect(reply.body.ok, JSON.stringify(reply.body)).toBe(true);
  return reply.body.data as Json;
};

/** Money received into checking, booked by hand as a sale. */
const received = (f: Fixture, date: string, narration: string, amount = "2450.00") =>
  postManual(f, date, narration, [
    { accountId: "1000", debit: amount, credit: "" },
    { accountId: "4000", debit: "", credit: amount },
  ]);

/** A deposit nothing was suggested for (the words share nothing with the entries), and three entries of its
 * amount at different distances from it, one of another amount, and one on another account. */
async function deposit(f: Fixture) {
  const far = await received(f, "2026-01-02", "Maple Lane Catering INV-1033");
  const near = await received(f, "2026-02-24", "Blue Heron Studio INV-1057");
  const mid = await received(f, "2026-02-16", "Northwind Traders INV-1052");
  await received(f, "2026-02-27", "Oakwood Furniture", "640.00");
  await postManual(f, "2026-02-26", "Into savings by hand", [
    { accountId: "1100", debit: "2450.00", credit: "" },
    { accountId: "4000", debit: "", credit: "2450.00" },
  ]);
  const [item] = importLines(f, [
    { date: "2026-02-28", amount: "2450.00", description: "MOBILE DEPOSIT" },
  ]) as [string];
  return { far, near, mid, item };
}

test("the entries a line could be are on its account for exactly its amount, nearest first, said as a person checks them", async () => {
  const f = await ingestFixture();
  const { far, near, mid, item } = await deposit(f);
  const found = await act(f, "inbox.findMatches", { itemId: item });
  expect(found.entries.map((entry: Json) => entry.journalId)).toEqual([near, mid, far]);
  const [first] = found.entries;
  expect(first).toMatchObject({
    journalId: near,
    date: "2026-02-24",
    description: "Blue Heron Studio INV-1057",
    reference: "Blue Heron Studio INV-1057",
    amount: "2450.00",
    accountIds: ["4000"],
  });
  expect(first.number).toMatch(/^\d+$/);
  // Words narrow them, every word somewhere; dates narrow them; a limit cuts the list.
  const named = await act(f, "inbox.findMatches", { itemId: item, text: "northwind 1052" });
  expect(named.entries.map((entry: Json) => entry.journalId)).toEqual([mid]);
  const byNumber = await act(f, "inbox.findMatches", { itemId: item, text: first.number });
  expect(byNumber.entries.map((entry: Json) => entry.journalId)).toContain(near);
  const window = await act(f, "inbox.findMatches", {
    itemId: item,
    from: "2026-02-14",
    to: "2026-03-14",
  });
  expect(window.entries.map((entry: Json) => entry.journalId)).toEqual([near, mid]);
  const one = await act(f, "inbox.findMatches", { itemId: item, limit: 1 });
  expect(one.entries.map((entry: Json) => entry.journalId)).toEqual([near]);
  // Finding changes nothing.
  expect((await f.call("inbox.get", { itemId: item })).body.data.item.status).toBe("new");
});

test("matching by hand links the line to the entry and books nothing, and that entry is then taken", async () => {
  const f = await ingestFixture();
  const { near, mid, item } = await deposit(f);
  const [other] = importLines(f, [
    { date: "2026-02-25", amount: "2450.00", description: "COUNTER DEPOSIT" },
  ]) as [string];
  const before = (await f.call("journal.list", {})).body.data.count;
  const drafts = count(f, "app_drafts");
  const operationId = uuid();
  const matched = await act(f, "inbox.match", { itemId: item, journalId: near }, operationId);
  expect(matched).toMatchObject({ applied: 1, failed: 0, skipped: 0 });
  expect(matched.results[0]).toMatchObject({
    outcome: "applied",
    status: "posted",
    journalId: near,
  });
  // Nothing new in the books, and no draft.
  expect((await f.call("journal.list", {})).body.data.count).toBe(before);
  expect(count(f, "app_drafts")).toBe(drafts);
  // The same request again is the same answer, and still books nothing.
  expect(await act(f, "inbox.match", { itemId: item, journalId: near }, operationId)).toEqual(
    matched,
  );
  expect((await f.call("journal.list", {})).body.data.count).toBe(before);
  // The line says who matched it and to what, and its pane shows the entry.
  const detail = (await f.call("inbox.get", { itemId: item })).body.data;
  expect(detail.item).toMatchObject({
    status: "posted",
    journalId: near,
    decision: { kind: "match", by: "manual", principal: "owner" },
  });
  expect(detail.history.at(-1)).toMatchObject({ kind: "match", by: "owner", journalId: near });
  expect(detail.matchedEntry).toMatchObject({
    journalId: near,
    description: "Blue Heron Studio INV-1057",
    amount: "2450.00",
  });
  // Another line cannot be the same payment: the entry is no longer offered, and naming it is refused.
  const left = await act(f, "inbox.findMatches", { itemId: other });
  expect(left.entries.map((entry: Json) => entry.journalId)).not.toContain(near);
  expect(left.entries.map((entry: Json) => entry.journalId)[0]).toBe(mid);
  const twice = await act(f, "inbox.match", { itemId: other, journalId: near });
  expect(twice.results[0]).toMatchObject({ outcome: "failed", code: "already_matched" });
  expect((await f.call("inbox.get", { itemId: other })).body.data.item.status).toBe("new");
  // A line matched already is not matched again.
  const again = await act(f, "inbox.match", { itemId: item, journalId: mid });
  expect(again.results[0]).toMatchObject({ outcome: "skipped", code: "wrong_status" });
  expect((await f.call("inbox.findMatches", { itemId: item })).status).toBe(409);
  // Undo takes the link back and leaves the entry as it was, which can then be matched again.
  await act(f, "inbox.undo", { itemIds: [item] });
  expect((await f.call("journal.list", {})).body.data.count).toBe(before);
  const back = await act(f, "inbox.findMatches", { itemId: item });
  expect(back.entries.map((entry: Json) => entry.journalId)[0]).toBe(near);
});

test("an entry that does not fit the line is refused with the reason, and the line stays waiting", async () => {
  const f = await ingestFixture();
  const { item } = await deposit(f);
  const otherAmount = await received(f, "2026-02-28", "Smaller sale", "100.00");
  const wrong = await act(f, "inbox.match", { itemId: item, journalId: otherAmount });
  expect(wrong.results[0]).toMatchObject({ outcome: "failed", code: "amount_mismatch" });
  const missing = await act(f, "inbox.match", { itemId: item, journalId: "jn_nothing" });
  expect(missing.results[0]).toMatchObject({ outcome: "failed", code: "entry_not_found" });
  const unknown = await act(f, "inbox.match", { itemId: "it_nothing", journalId: otherAmount });
  expect(unknown.results[0]).toMatchObject({ outcome: "failed", code: "item_not_found" });
  expect((await f.call("inbox.findMatches", { itemId: "it_nothing" })).status).toBe(404);
  expect(
    (await f.call("inbox.findMatches", { itemId: item, from: "2026-03-01", to: "2026-02-01" }))
      .status,
  ).toBe(400);
  expect((await f.call("inbox.get", { itemId: item })).body.data.item.status).toBe("new");
});

test("an entry a reversal took back is never offered and cannot be matched", async () => {
  const f = await ingestFixture();
  const { near, item } = await deposit(f);
  const prepared = await f.call(
    "journal.prepareReverse",
    { journalId: near, accountingDate: "2026-02-24", reason: "Entered twice" },
    uuid(),
  );
  expect(prepared.body.ok, JSON.stringify(prepared.body)).toBe(true);
  const done = await f.call("operations.commit", {
    planId: prepared.body.data.planId,
    planHash: prepared.body.data.planHash,
  });
  expect(done.body.data.disposition).toBe("committed");
  const found = await act(f, "inbox.findMatches", { itemId: item });
  expect(found.entries.map((entry: Json) => entry.journalId)).not.toContain(near);
  const refused = await act(f, "inbox.match", { itemId: item, journalId: near });
  expect(refused.results[0]).toMatchObject({ outcome: "failed", code: "entry_not_in_effect" });
});

test("a suggested match carries the entry it is, on the list and on the line", async () => {
  const f = await ingestFixture();
  const journalId = await postManual(f, "2026-01-09", "acme saas subscription", [
    { accountId: "5000", debit: "30.00", credit: "" },
    { accountId: "1000", debit: "", credit: "30.00" },
  ]);
  const [item] = importLines(f, [
    { date: "2026-01-09", amount: "-30.00", description: "ACME SAAS SUBSCRIPTION" },
  ]) as [string];
  const entry = {
    journalId,
    date: "2026-01-09",
    description: "acme saas subscription",
    amount: "-30.00",
    accountIds: ["5000"],
  };
  const listed = (await f.call("inbox.list", {})).body.data.items[0];
  expect(listed.suggestion).toMatchObject({ kind: "match", entry });
  const detail = (await f.call("inbox.get", { itemId: item })).body.data;
  expect(detail.proposals[0]).toMatchObject({ kind: "match", matchJournalId: journalId, entry });
  expect(detail.item.suggestion.entry).toMatchObject(entry);
  expect(detail.matchedEntry).toBeUndefined();
  await act(f, "inbox.accept", { itemIds: [item] });
  expect((await f.call("inbox.get", { itemId: item })).body.data.matchedEntry).toMatchObject(entry);
});

test("finding needs read and matching needs draft", async () => {
  const f = await ingestFixture();
  const { near, item } = await deposit(f);
  expect((await f.call("inbox.findMatches", { itemId: item }, uuid(), ["read"])).body.ok).toBe(
    true,
  );
  expect(
    (await f.call("inbox.match", { itemId: item, journalId: near }, uuid(), ["read"])).status,
  ).toBe(403);
  expect(
    (await f.call("inbox.match", { itemId: item, journalId: near }, uuid(), ["draft"])).body.ok,
  ).toBe(true);
});
