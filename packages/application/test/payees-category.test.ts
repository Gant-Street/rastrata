/** A payee's category: set on the payee, suggested for its transactions waiting for review, counted with
 * rules by "Accept N", and never over a match, a transfer or a rule. Lines already drafted or posted keep
 * what they were given; setting and clearing it are changes in Activity. */
import { afterEach, expect, test } from "bun:test";
import { closeAccount } from "./support/move-book.ts";
import {
  batchOf,
  closeFixtures,
  type Fixture,
  ingestFixture,
  type Json,
  postManual,
} from "./support/ingest-fixture.ts";

afterEach(() => closeFixtures());

const uuid = () => crypto.randomUUID();

async function ok(f: Fixture, name: string, input: unknown, operationId?: string): Promise<Json> {
  const reply = await f.call(name, input, operationId);
  expect(reply.body.ok, `${name}: ${JSON.stringify(reply.body)}`).toBe(true);
  return reply.body.data as Json;
}

const save = (f: Fixture, input: Record<string, unknown>) => ok(f, "payees.save", input, uuid());

async function bottle(f: Fixture, extra: Record<string, unknown> = {}): Promise<Json> {
  return (await save(f, { name: "Blue Bottle Coffee", words: ["blue bottle"], ...extra })).payee;
}

function importLines(
  f: Fixture,
  lines: readonly { date: string; amount: string; description: string }[],
) {
  f.port.submit(batchOf(f.port, lines, { ledgerAccountId: "1000" }));
}

async function items(f: Fixture, filter: Json = {}): Promise<Json[]> {
  return (await ok(f, "inbox.list", { filter, pageSize: 200 })).items as Json[];
}

const byText = (list: readonly Json[], text: string): Json =>
  list.find((item) => item.line.description === text) as Json;

async function proposals(f: Fixture, itemId: string): Promise<Json[]> {
  return (await ok(f, "inbox.get", { itemId })).proposals as Json[];
}

const fromPayee = (list: readonly Json[]) =>
  list.filter((proposal) => String(proposal.proposer).startsWith("payee:"));

test("a payee's category is suggested for its waiting lines, money out and money in, and Accept N takes it", async () => {
  const f = await ingestFixture();
  const payee = await bottle(f, { categoryAccountId: "5100" });
  expect(payee.categoryAccountId).toBe("5100");
  expect((await ok(f, "payees.list", {})).payees[0].categoryAccountId).toBe("5100");
  importLines(f, [
    { date: "2026-03-02", amount: "-5.75", description: "SQ *BLUE BOTTLE COFFEE 1234" },
    { date: "2026-03-04", amount: "5.75", description: "REFUND SQ *BLUE BOTTLE" },
    { date: "2026-03-05", amount: "-61.20", description: "AWS EMEA 123456" },
  ]);
  const list = await items(f);
  const spent = byText(list, "SQ *BLUE BOTTLE COFFEE 1234");
  const refund = byText(list, "REFUND SQ *BLUE BOTTLE");
  expect(spent.suggestion).toMatchObject({
    proposer: `payee:${payee.id}`,
    kind: "categorize",
    confidence: 100,
    legs: [
      { accountId: "1000", amount: "-5.75" },
      { accountId: "5100", amount: "5.75" },
    ],
  });
  const [shown] = fromPayee(await proposals(f, spent.id));
  expect(shown?.reasons).toEqual([
    "The payee “Blue Bottle Coffee” has this category.",
    "Found by “blue bottle”",
    "Booked to 5100 Meals",
  ]);
  // A refund from the payee goes back to the same category.
  expect(refund.suggestion).toMatchObject({
    proposer: `payee:${payee.id}`,
    legs: [
      { accountId: "1000", amount: "5.75" },
      { accountId: "5100", amount: "-5.75" },
    ],
  });
  // A line of no payee gets nothing from it.
  expect(fromPayee(await proposals(f, byText(list, "AWS EMEA 123456").id))).toEqual([]);
  // Counted with rules and matches: listed as such, and taken by an accept by filter without guesses.
  const ruled = (await items(f, { suggestedBy: "rule_or_match" })).map((item) => item.id).sort();
  expect(ruled).toEqual([spent.id, refund.id].sort());
  expect((await items(f, { proposer: "payee" })).map((item) => item.id).sort()).toEqual(ruled);
  const accepted = await ok(
    f,
    "inbox.accept",
    { filter: { suggestedBy: "rule_or_match" }, expectedCount: 2 },
    uuid(),
  );
  expect(accepted).toMatchObject({ applied: 2, failed: 0 });
  const decided = (await ok(f, "inbox.get", { itemId: spent.id })).item;
  expect(decided.status).toBe("drafted");
  expect(decided.decision.by).toBe(`payee:${payee.id}`);
});

test("a rule that matches the line wins, even one that can no longer be applied", async () => {
  const f = await ingestFixture();
  const payee = await bottle(f, { categoryAccountId: "5100" });
  const rule = await ok(
    f,
    "rules.create",
    {
      rule: {
        name: "Coffee with clients",
        conditions: [{ field: "description", operator: "contains", value: "blue bottle" }],
        action: { kind: "categorize", accountId: "5200" },
      },
      madeBy: { kind: "person" },
    },
    uuid(),
  );
  importLines(f, [
    { date: "2026-03-02", amount: "-5.75", description: "SQ *BLUE BOTTLE COFFEE 1234" },
  ]);
  const [line] = await items(f);
  expect(line?.suggestion).toMatchObject({ proposer: `rule:${rule.id}` });
  expect(fromPayee(await proposals(f, line?.id))).toEqual([]);
  // The rule's account closes: the rule cannot be applied, and the payee still does not speak over it.
  await closeAccount(f, "5200", "Fees", "2026-03-01");
  const after = await proposals(f, line?.id);
  expect(after.some((entry) => String(entry.proposer).startsWith("rule:"))).toBe(false);
  expect(fromPayee(after)).toEqual([]);
  expect(payee.id).toBeString();
});

test("a transfer between your own accounts and an entry already in the books never take a payee's category", async () => {
  const f = await ingestFixture();
  await save(f, { name: "Online transfer", words: ["transfer"], categoryAccountId: "5100" });
  await bottle(f, { categoryAccountId: "5100" });
  const journalId = await postManual(f, "2026-03-03", "Coffee for the team, blue bottle", [
    { accountId: "5100", debit: "48.00", credit: "0.00" },
    { accountId: "1000", debit: "0.00", credit: "48.00" },
  ]);
  importLines(f, [
    { date: "2026-03-01", amount: "-500.00", description: "ONLINE TRANSFER TO SAVINGS" },
    { date: "2026-03-03", amount: "-48.00", description: "BLUE BOTTLE CATERING" },
  ]);
  f.port.submit(
    batchOf(
      f.port,
      [{ date: "2026-03-02", amount: "500.00", description: "TRANSFER FROM CHECKING" }],
      { ledgerAccountId: "1100", provider: "csv", sourceKey: "csv:1100", accountKey: "csv:1100" },
    ),
  );
  const list = await items(f);
  for (const text of ["ONLINE TRANSFER TO SAVINGS", "TRANSFER FROM CHECKING"]) {
    const line = byText(list, text);
    expect(line.suggestion).toMatchObject({ proposer: "transfer", kind: "transfer" });
    expect(fromPayee(await proposals(f, line.id))).toEqual([]);
  }
  const matched = byText(list, "BLUE BOTTLE CATERING");
  expect(matched.suggestion).toMatchObject({ kind: "match" });
  const offered = await proposals(f, matched.id);
  expect(offered.some((entry) => entry.matchJournalId === journalId)).toBe(true);
  expect(fromPayee(offered)).toEqual([]);
});

test("only lines waiting for review take it: drafted and posted lines keep what they were given", async () => {
  const f = await ingestFixture();
  const payee = await bottle(f);
  importLines(f, [
    { date: "2026-03-02", amount: "-5.75", description: "SQ *BLUE BOTTLE 1" },
    { date: "2026-03-03", amount: "-6.50", description: "SQ *BLUE BOTTLE 2" },
    { date: "2026-03-04", amount: "-7.25", description: "SQ *BLUE BOTTLE 3" },
  ]);
  const first = await items(f);
  const [one, two, three] = ["SQ *BLUE BOTTLE 1", "SQ *BLUE BOTTLE 2", "SQ *BLUE BOTTLE 3"].map(
    (text) => byText(first, text).id as string,
  ) as [string, string, string];
  // Nothing is suggested for them yet: the payee has no category.
  for (const id of [one, two, three]) expect(fromPayee(await proposals(f, id))).toEqual([]);
  // One is posted to Software and one drafted to Fees by hand, before the payee has a category.
  await ok(f, "inbox.categorize", { itemIds: [one], accountId: "5000" }, uuid());
  await ok(f, "inbox.post", { itemIds: [one] }, uuid());
  await ok(f, "inbox.categorize", { itemIds: [two], accountId: "5200" }, uuid());
  const posted = (await ok(f, "inbox.get", { itemId: one })).item;
  const drafted = (await ok(f, "inbox.get", { itemId: two })).item;
  expect(posted.status).toBe("posted");
  expect(drafted.status).toBe("drafted");
  const entry = await ok(f, "journal.get", { journalId: posted.journalId });

  await save(f, { payeeId: payee.id, expectedVersion: payee.version, categoryAccountId: "5100" });
  const after = await items(f, { status: ["new", "proposed", "drafted", "posted"] });
  // The line still waiting takes it; the drafted and the posted are as they were.
  expect(byText(after, "SQ *BLUE BOTTLE 3").suggestion?.proposer).toBe(`payee:${payee.id}`);
  const postedAfter = (await ok(f, "inbox.get", { itemId: one })).item;
  const draftedAfter = (await ok(f, "inbox.get", { itemId: two })).item;
  expect(postedAfter).toMatchObject({ status: "posted", journalId: posted.journalId });
  expect(postedAfter.decision).toEqual(posted.decision);
  expect(draftedAfter).toMatchObject({ status: "drafted", draftId: drafted.draftId });
  expect(draftedAfter.decision).toEqual(drafted.decision);
  expect(await ok(f, "journal.get", { journalId: posted.journalId })).toEqual(entry);
  const draft = await ok(f, "drafts.get", { draftId: drafted.draftId });
  expect(draft.data.lines.map((line: Json) => line.accountId).sort()).toEqual(["1000", "5200"]);
});

test("clearing the category takes the suggestion back; a retired payee's category still works", async () => {
  const f = await ingestFixture();
  let payee = await bottle(f, { categoryAccountId: "5100" });
  importLines(f, [{ date: "2026-03-02", amount: "-5.75", description: "SQ *BLUE BOTTLE 1" }]);
  const [line] = await items(f);
  expect(line?.suggestion?.proposer).toBe(`payee:${payee.id}`);
  payee = (await save(f, { payeeId: payee.id, expectedVersion: payee.version, retired: true }))
    .payee;
  expect((await items(f))[0]?.suggestion?.proposer).toBe(`payee:${payee.id}`);
  payee = (
    await save(f, { payeeId: payee.id, expectedVersion: payee.version, categoryAccountId: null })
  ).payee;
  expect(payee.categoryAccountId).toBeNull();
  const cleared = await proposals(f, line?.id);
  expect(fromPayee(cleared)).toEqual([]);
});

test("two payees whose words match a line equally give it no category", async () => {
  const f = await ingestFixture();
  await save(f, { name: "Blue Bottle", words: ["blue bottle"], categoryAccountId: "5100" });
  await save(f, { name: "Bottle Shop", words: ["bottle shop"], categoryAccountId: "5200" });
  importLines(f, [
    { date: "2026-03-02", amount: "-9.00", description: "BLUE BOTTLE SHOP" },
    { date: "2026-03-03", amount: "-4.00", description: "BLUE BOTTLE" },
  ]);
  const list = await items(f);
  expect(fromPayee(await proposals(f, byText(list, "BLUE BOTTLE SHOP").id))).toEqual([]);
  expect(byText(list, "BLUE BOTTLE").suggestion?.legs[1]).toEqual({
    accountId: "5100",
    amount: "4.00",
  });
});

test("a category must be an open account that takes postings", async () => {
  const f = await ingestFixture();
  const missing = await f.call(
    "payees.save",
    { name: "Blue Bottle Coffee", categoryAccountId: "9999" },
    uuid(),
  );
  expect(missing.body.error).toMatchObject({ code: "account_not_found" });
  await closeAccount(f, "5200", "Fees", "2026-03-01");
  const closed = await f.call(
    "payees.save",
    { name: "Blue Bottle Coffee", categoryAccountId: "5200" },
    uuid(),
  );
  expect(closed.body.error).toMatchObject({ code: "account_closed" });
  expect((await ok(f, "payees.list", {})).count).toBe(0);
  // Saved on an open account, the account closing afterwards leaves the lines with nothing from it.
  const payee = await bottle(f, { categoryAccountId: "5100" });
  importLines(f, [{ date: "2026-03-02", amount: "-5.75", description: "SQ *BLUE BOTTLE 1" }]);
  expect((await items(f))[0]?.suggestion?.proposer).toBe(`payee:${payee.id}`);
  await closeAccount(f, "5100", "Meals", "2026-03-01");
  expect(fromPayee(await proposals(f, (await items(f))[0]?.id))).toEqual([]);
});

test("a book that sets no category is proposed for exactly as before", async () => {
  const f = await ingestFixture();
  const payee = await bottle(f);
  importLines(f, [{ date: "2026-03-02", amount: "-5.75", description: "SQ *BLUE BOTTLE 1" }]);
  const [line] = await items(f);
  const before = await proposals(f, line?.id);
  const proposedRev = (
    f.service.store
      .query("SELECT proposed_rev FROM app_ingest_items WHERE id = ?")
      .get(line?.id) as {
      proposed_rev: string;
    }
  ).proposed_rev;
  // A change to a payee with no category (here its note) does not make the Inbox propose again.
  await save(f, { payeeId: payee.id, expectedVersion: payee.version, note: "Team coffee" });
  expect(await proposals(f, line?.id)).toEqual(before);
  expect(
    (
      f.service.store
        .query("SELECT proposed_rev FROM app_ingest_items WHERE id = ?")
        .get(line?.id) as { proposed_rev: string }
    ).proposed_rev,
  ).toBe(proposedRev);
});

test("setting and clearing a category are changes in Activity, with who and the account's name", async () => {
  const f = await ingestFixture();
  let payee = await bottle(f);
  payee = (
    await save(f, { payeeId: payee.id, expectedVersion: payee.version, categoryAccountId: "5100" })
  ).payee;
  payee = (
    await save(f, { payeeId: payee.id, expectedVersion: payee.version, categoryAccountId: null })
  ).payee;
  await save(f, { name: "Dunmore Law", words: ["dunmore law"], categoryAccountId: "5200" });
  const listed = await ok(f, "changes.list", { kinds: ["payee.created", "payee.changed"] });
  const summaries = (listed.changes as Json[]).map((change) => change.summary);
  // Newest first; changes made in the same instant to two payees may come in either order.
  expect(summaries.filter((summary: string) => summary.includes("Blue Bottle"))).toEqual([
    'Cleared the category of payee "Blue Bottle Coffee".',
    'Set the category of payee "Blue Bottle Coffee" to 5100 Meals.',
    'Created payee "Blue Bottle Coffee".',
  ]);
  expect(summaries).toContain('Created payee "Dunmore Law" with the category 5200 Fees.');
  expect(summaries).toHaveLength(4);
  for (const change of listed.changes as Json[]) {
    expect(change.by.kind).toBe("owner");
    expect(change.subject.kind).toBe("payee");
  }
  const source = (listed.sources as Json[]).find((entry) => entry.name === "payees");
  expect(source).toMatchObject({ read: true, title: "Payees", changes: 4 });
  // The list gives each payee's versions when asked, oldest first.
  const withHistory = await ok(f, "payees.list", { includeHistory: true, includeRetired: true });
  const versions = (withHistory.history as Json[]).find(
    (entry) => entry.payeeId === payee.id,
  ).versions;
  expect(versions.map((version: Json) => version.categoryAccountId)).toEqual([null, "5100", null]);
  expect((await ok(f, "payees.list", {})).history).toBeUndefined();
});
