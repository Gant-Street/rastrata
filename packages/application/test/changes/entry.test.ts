/** `journal.get` says who posted an entry, who approved it and what was done to it since, from the records Activity
 * reads and in the names Activity gives, and says nothing of a maker the book did not record. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ChangesState } from "../../src/slices/changes/store.ts";
import {
  type Caller,
  type Json,
  type MonthBook,
  agentCaller,
  allChanges,
  memberCaller,
  monthBook,
} from "./support.ts";

let m: MonthBook;
let agent: Awaited<ReturnType<typeof agentCaller>>;
let accountant: Caller;

const OWNER = { kind: "owner", label: "owner" };
const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

beforeAll(async () => {
  m = await monthBook();
  agent = await agentCaller(m.world, "Agent on MacBook-Pro", ["read", "draft", "post", "correct"]);
  accountant = await memberCaller(m.world, "user_0000000007", "accountant");
}, 120_000);
afterAll(() => m?.close());

/** The posted lines of the month, oldest first, each with its entry. */
async function postedLines(): Promise<Json[]> {
  const page = await m.owner.ok("inbox.list", {
    filter: { status: ["posted"] },
    sort: "date_asc",
    pageSize: 200,
  });
  return (page.items as Json[]).filter((item) => typeof item.journalId === "string");
}

/** Take a posted line back to review, as the owner, and return it with the entry it had. */
async function takeBack(index: number): Promise<{ itemId: string; journalId: string }> {
  const item = (await postedLines())[index] as Json;
  m.advance();
  const undone = await m.owner.ok("inbox.undo", { itemIds: [item.id], reason: "Wrong account" });
  expect(undone.results[0].outcome).not.toBe("refused");
  return { itemId: item.id as string, journalId: item.journalId as string };
}

async function entryOf(itemId: string): Promise<string> {
  const page = await m.owner.ok("inbox.list", { filter: { status: ["posted"] }, pageSize: 200 });
  const item = (page.items as Json[]).find((each) => each.id === itemId);
  return item?.journalId as string;
}

describe("who posted an entry and who approved it", () => {
  test("an entry the owner decided and posted names the owner, and the owner reading it is the caller", async () => {
    const [line] = await postedLines();
    const entry = await m.owner.ok("journal.get", { journalId: line?.journalId });
    expect(entry.postedBy).toEqual(OWNER);
    expect(entry.postedAt).toMatch(instant);
    expect(entry.approvedBy).toBeUndefined();
    expect(entry.caller).toEqual(OWNER);
    expect(entry.history.map((event: Json) => [event.kind, event.by.kind])).toEqual([
      ["created", "owner"],
      ["posted", "owner"],
    ]);
  });

  test("an agent that posts what the owner decided posted it, and the owner approved it", async () => {
    const { itemId, journalId: before } = await takeBack(0);
    m.advance();
    await m.owner.ok("inbox.categorize", { itemIds: [itemId], accountId: "6200" });
    m.advance(3);
    const posted = await agent.ok("inbox.post", { itemIds: [itemId] });
    expect(posted.failed).toBe(0);
    const journalId = await entryOf(itemId);
    expect(journalId).not.toBe(before);

    const entry = await m.owner.ok("journal.get", { journalId });
    const named = { kind: "agent", label: "Agent on MacBook-Pro", id: agent.tokenId };
    expect(entry.postedBy).toEqual(named);
    expect(entry.approvedBy).toEqual(OWNER);
    expect(entry.history).toEqual([
      { kind: "created", at: expect.stringMatching(instant), by: OWNER },
      { kind: "posted", at: entry.postedAt, by: named },
    ]);

    // Activity names the same maker for the same posting, from the same record.
    const { changes } = await allChanges(m.owner, { kinds: ["entry.posted"] });
    const change = changes.find((each) => each.subject.id === journalId);
    expect(change?.by).toEqual(entry.postedBy);
    expect(change?.at).toBe(entry.postedAt);

    // The agent reading it is the caller, named as it named itself.
    expect((await agent.ok("journal.get", { journalId })).caller).toEqual(named);
  });

  test("the entry a line was taken back from says who reversed it, after who posted it", async () => {
    const { journalId } = await takeBack(1);
    const entry = await m.owner.ok("journal.get", { journalId });
    expect(entry.correction.originalJournalId).toBe(journalId);
    // The line went back to review and no longer names this entry, so who decided it is not said: the ledger still
    // says who posted it and who reversed it.
    expect(entry.history.map((event: Json) => event.kind)).toEqual(["posted", "reversed"]);
    expect(entry.history.at(-1).by).toEqual(OWNER);
    // The reversal is an entry of its own, posted by whoever reversed.
    const reversal = await m.owner.ok("journal.get", {
      journalId: entry.correction.correctionJournalId,
    });
    expect(reversal.postedBy).toEqual(OWNER);
    expect(reversal.history.map((event: Json) => event.kind)).toEqual(["posted"]);
  });

  test("an owner who posts what an agent drafted posted it, and no one is said to have approved it", async () => {
    const { itemId } = await takeBack(2);
    m.advance();
    await agent.ok("inbox.categorize", { itemIds: [itemId], accountId: "6200" });
    m.advance(2);
    await m.owner.ok("inbox.post", { itemIds: [itemId] });
    const entry = await m.owner.ok("journal.get", { journalId: await entryOf(itemId) });
    expect(entry.postedBy).toEqual(OWNER);
    expect(entry.approvedBy).toBeUndefined();
    expect(entry.history.map((event: Json) => [event.kind, event.by.kind])).toEqual([
      ["created", "agent"],
      ["posted", "owner"],
    ]);
  });

  test("a member reading an entry is the caller, named by their role", async () => {
    const line = (await postedLines()).at(-1);
    const entry = await accountant.ok("journal.get", { journalId: line?.journalId });
    expect(entry.caller).toEqual({ kind: "person", label: "accountant", id: "user_0000000007" });
    expect(entry.postedBy).toEqual(OWNER);
  });
});

describe("what was done to an entry since", () => {
  test("notes are listed with who wrote them, and a call that only adds nothing is not", async () => {
    const [line] = await postedLines();
    const journalId = line?.journalId as string;
    m.advance(10);
    await agent.ok("entries.annotate", {
      journalId,
      workpaper: "Annual plan, used by the studio.",
    });
    m.advance(10);
    await m.owner.ok("entries.annotate", { journalId, taxTag: "mixed_use" });
    const entry = await m.owner.ok("journal.get", { journalId });
    expect(entry.history.slice(-2)).toEqual([
      {
        kind: "noted",
        at: expect.stringMatching(instant),
        by: { kind: "agent", label: "Agent on MacBook-Pro", id: agent.tokenId },
      },
      { kind: "noted", at: expect.stringMatching(instant), by: OWNER },
    ]);
    const ats = entry.history.map((event: Json) => event.at);
    expect([...ats].sort()).toEqual(ats);
  });

  test("an agent's note is named as its postings are after the service forgot whom it saw", () => {
    // A new process has seen no request: the name comes from what the book recorded with the agent's commits.
    const fresh = new ChangesState(m.world.service.store);
    expect(fresh.labelFor(`agent:${agent.tokenId}`)).toBe("Agent on MacBook-Pro");
    // A caller that never committed anything is named by what the string says, as before.
    expect(fresh.labelFor("agent:ffffffff00000000")).toBe("agent ffffffff");
  });
});

describe("an entry whose maker was never recorded", () => {
  test("says nothing of who posted it, and lists nothing it cannot name", async () => {
    const draft = await m.owner.ok("drafts.create", {
      data: {
        date: "2026-03-20",
        reference: "OLD-1",
        narration: "Posted before makers were recorded",
        lines: [
          { accountId: "6200", debit: "12.00", credit: "" },
          { accountId: "1000", debit: "", credit: "12.00" },
        ],
      },
    });
    const plan = await m.owner.ok("journal.prepare", {
      draftId: draft.id,
      expectedVersion: draft.version,
    });
    // Committed with nobody named, as every posting was before Rastrata recorded who asked.
    const receipt = await m.world.service.commitAction(plan.planId, plan.planHash);
    expect(receipt.disposition).toBe("committed");
    const page = await m.owner.ok("journal.list", { text: "Posted before makers" });
    const journalId = page.entries[0]?.id as string;
    expect(journalId).toBeString();
    const entry = await m.owner.ok("journal.get", { journalId });
    expect(entry.postedBy).toBeUndefined();
    expect(entry.postedAt).toBeUndefined();
    expect(entry.approvedBy).toBeUndefined();
    expect(entry.history).toEqual([]);
    // What it always said is unchanged.
    expect(entry.recordedAt).toBeString();
    expect(entry.narration).toBe("Posted before makers were recorded");
  });
});
