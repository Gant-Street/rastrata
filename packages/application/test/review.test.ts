/** `review.get` answers "what needs review?" in one read. These tests hold what it says to what the lanes it
 * gathers from say, line for line, and hold the things a person was left to find out for themselves before it:
 * the account of every line, the two sides of a transfer, the owner's own note, the charges still pending, and
 * how a line like this one was booked the last time. */
import { afterEach, describe, expect, test } from "bun:test";
import type { Review, ReviewLine } from "../src/client-contracts.gen.ts";
import { at, checkingOffer, closeWorlds, tx, world } from "./banks/support.ts";
import { registerProposer } from "../src/slices/ingest/proposers.ts";
import {
  batchOf,
  bankLine,
  closeFixtures,
  ingestFixture,
  postManual,
  stripeEvent,
  type Fixture,
  type Json,
  type LineInit,
} from "./support/ingest-fixture.ts";

afterEach(() => {
  closeFixtures();
  closeWorlds();
});

const read = async (f: Fixture, name: string, input: unknown = {}): Promise<Json> => {
  const { body } = await f.call(name, input);
  expect(body.ok, `${name} ${JSON.stringify(body)}`).toBe(true);
  return body.data;
};
const write = async (f: Fixture, name: string, input: unknown): Promise<Json> => {
  const { body } = await f.call(name, input, crypto.randomUUID());
  expect(body.ok, `${name} ${JSON.stringify(body)}`).toBe(true);
  return body.data;
};
const review = (f: Fixture, input: unknown = {}): Promise<Review> => read(f, "review.get", input);
const ids = async (f: Fixture): Promise<Record<string, string>> =>
  Object.fromEntries(
    (await read(f, "accounts.list")).accounts.map((row: Json) => [row.code, row.id]),
  );
const put = async (f: Fixture, code: string, lines: LineInit[]) =>
  f.port.submit(
    batchOf(f.port, lines, {
      ledgerAccountId: (await ids(f))[code] as string,
      sourceKey: `csv:${code}`,
      accountKey: `csv:${code}`,
    }),
  );
const waiting = async (f: Fixture): Promise<Json[]> =>
  (await read(f, "inbox.list", { pageSize: 200, filter: { status: ["new", "proposed"] } })).items;
const book = async (f: Fixture, description: string, code: string) => {
  const itemIds = (await waiting(f))
    .filter((item) => item.line.description === description)
    .map((item) => item.id);
  expect(itemIds.length, description).toBeGreaterThan(0);
  await write(f, "inbox.categorize", { itemIds, accountId: (await ids(f))[code] });
  await write(f, "inbox.post", { itemIds });
};
const find = (lines: readonly ReviewLine[], description: string): ReviewLine => {
  const line = lines.find((item) => item.description === description);
  if (!line) throw new Error(`${description} is not in ${JSON.stringify(lines)}`);
  return line;
};

test("an empty book has nothing to review and says so in every part", async () => {
  const f = await ingestFixture();
  const seen = await review(f);
  expect(seen).toMatchObject({
    currency: "USD",
    toReview: 0,
    ready: [],
    decide: [],
    notListed: 0,
    drafted: 0,
    coveredByPayouts: 0,
    pending: [],
    pendingCount: 0,
    connections: [],
    stripe: null,
    unavailable: [],
  });
  expect(seen.close?.openMonths).toBeGreaterThanOrEqual(0);
});

describe("the lines", () => {
  test("a rule's line is ready with the entry it would book; one nothing speaks for is to decide", async () => {
    const f = await ingestFixture();
    const chart = await ids(f);
    await write(f, "rules.create", {
      rule: {
        name: "Hosting",
        conditions: [{ field: "description", operator: "contains", value: "HETZNER" }],
        action: { kind: "categorize", accountId: chart["5000"] },
      },
    });
    await put(f, "2000", [
      { date: "2026-03-02", amount: "-42.10", description: "HETZNER ONLINE" },
      { date: "2026-03-01", amount: "-900.00", description: "OBSCURE WORKSHOP" },
      { date: "2026-03-03", amount: "-5.00", description: "HETZNER ONLINE <script>" },
    ]);
    const seen = await review(f);
    expect(seen.toReview).toBe(3);
    expect(seen.ready).toEqual([
      {
        itemId: expect.any(String),
        date: "2026-03-02",
        accountId: chart["2000"] as string,
        account: "2000 Card",
        amount: "-42.10",
        description: "HETZNER ONLINE",
        suggestion: {
          from: "rule",
          confidence: 100,
          reason: expect.any(String),
          books: [
            { accountId: chart["2000"] as string, account: "2000 Card", credit: "42.10" },
            { accountId: chart["5000"] as string, account: "5000 Software", debit: "42.10" },
          ],
        },
      },
    ]);
    // Oldest first, and a line whose text asks for care is never among those to accept together.
    expect(seen.decide.map((line) => line.description)).toEqual([
      "OBSCURE WORKSHOP",
      "HETZNER ONLINE <script>",
    ]);
    expect(find(seen.decide, "OBSCURE WORKSHOP").suggestion).toBeUndefined();
    expect(find(seen.decide, "HETZNER ONLINE <script>").flags).toContain("markup");
  });

  test("a transfer is one row with its other side, told from the side the money left", async () => {
    const f = await ingestFixture();
    await put(f, "2000", [{ date: "2026-03-09", amount: "750.25", description: "THANK YOU" }]);
    await put(f, "1000", [{ date: "2026-03-10", amount: "-750.25", description: "CARD EPAY" }]);
    const seen = await review(f);
    expect(seen.toReview).toBe(2);
    expect(seen.notListed).toBe(0);
    expect(seen.decide).toEqual([]);
    expect(seen.ready).toHaveLength(1);
    const [row] = seen.ready as [ReviewLine];
    expect(row).toMatchObject({
      account: "1000 Checking",
      amount: "-750.25",
      description: "CARD EPAY",
      otherSide: { account: "2000 Card", amount: "750.25", description: "THANK YOU" },
      suggestion: { from: "transfer" },
    });
    expect(
      row.suggestion?.books?.map(({ account, debit, credit }) => [account, debit, credit]),
    ).toEqual([
      ["1000 Checking", undefined, "750.25"],
      ["2000 Card", "750.25", undefined],
    ]);
    // What the row says to accept takes both.
    await write(f, "inbox.accept", { itemIds: [row.itemId] });
    expect(await review(f)).toMatchObject({ toReview: 0, ready: [], decide: [], drafted: 2 });
  });

  test("a transfer whose other side is not on the list is still one row, and no line is lost or told twice", async () => {
    const f = await ingestFixture();
    await put(f, "1000", [
      { date: "2026-03-08", amount: "-600.00", description: "TO CARD" },
      { date: "2026-03-09", amount: "-11.00", description: "WORKSHOP A" },
      { date: "2026-03-12", amount: "-12.00", description: "WORKSHOP B" },
    ]);
    await put(f, "2000", [{ date: "2026-03-11", amount: "600.00", description: "THANK YOU" }]);
    const first = await review(f, { limit: 1 });
    expect(first.ready.map((line) => line.otherSide?.description)).toEqual(["THANK YOU"]);
    expect([first.toReview, first.notListed]).toEqual([4, 2]);
    const all = await review(f);
    expect([all.ready.length, all.decide.length, all.notListed]).toEqual([1, 2, 0]);
  });

  test("a transfer with more than one possible other side is the owner's to decide", async () => {
    const f = await ingestFixture();
    await put(f, "1000", [
      { date: "2026-03-10", amount: "-500.00", description: "MOVE A" },
      { date: "2026-03-10", amount: "-500.00", description: "MOVE B" },
    ]);
    await put(f, "1100", [{ date: "2026-03-10", amount: "500.00", description: "ARRIVED" }]);
    const seen = await review(f);
    expect(seen.ready).toEqual([]);
    const listed = seen.decide.flatMap((line) => [
      line.itemId,
      ...(line.otherSide && !seen.decide.some((other) => other.itemId === line.otherSide?.itemId)
        ? [line.otherSide.itemId]
        : []),
    ]);
    expect(new Set(listed).size).toBe(3);
  });

  test("a payment already in the books is a match, with the entry it is and nothing to book", async () => {
    const f = await ingestFixture();
    const chart = await ids(f);
    const journalId = await postManual(f, "2026-03-04", "March rent by hand", [
      { accountId: chart["5200"] as string, debit: "1200.00", credit: "0.00" },
      { accountId: chart["1000"] as string, debit: "0.00", credit: "1200.00" },
    ]);
    await put(f, "1000", [{ date: "2026-03-05", amount: "-1200.00", description: "CHECK 104" }]);
    const [line] = (await review(f)).ready as [ReviewLine];
    expect(line.suggestion).toMatchObject({
      from: "match",
      entry: { journalId, description: "March rent by hand", accounts: ["5200 Fees"] },
    });
    expect(line.suggestion?.books).toBeUndefined();
  });

  test("the owner's note and the receipts that came with a line are told", async () => {
    const f = await ingestFixture();
    const base = batchOf(f.port, [
      { date: "2026-03-05", amount: "-640.00", description: "EQUIPMENT STORE" },
    ]);
    const line = bankLine(
      { date: "2026-03-05", amount: "-640.00", description: "EQUIPMENT STORE" },
      0,
    );
    f.port.submit({
      ...base,
      ledgerAccountId: (await ids(f))["2000"] as string,
      lines: [
        {
          ...line,
          memo: "Standing desk for the office",
          attachments: [{ sha256: "a".repeat(64), kind: "receipt", filename: "desk.pdf" }],
        },
      ],
    });
    const [seen] = (await review(f)).decide as [ReviewLine];
    expect(seen).toMatchObject({ note: "Standing desk for the office", receipts: 1 });
  });
});

describe("how lines that read the same are booked", () => {
  test("it says the accounts, how often and when last, for money moving the same way only", async () => {
    const f = await ingestFixture();
    await put(f, "1000", [
      { date: "2026-01-05", amount: "-20.00", description: "ACME SUPPLY 00121" },
      { date: "2026-02-05", amount: "-21.00", description: "ACME SUPPLY 00456" },
      { date: "2026-02-20", amount: "-9.00", description: "ACME SUPPLY LUNCH" },
    ]);
    await book(f, "ACME SUPPLY 00121", "5000");
    await book(f, "ACME SUPPLY 00456", "5000");
    await book(f, "ACME SUPPLY LUNCH", "5100");
    await put(f, "2000", [
      { date: "2026-03-05", amount: "-22.00", description: "Acme Supply 00789" },
      { date: "2026-03-06", amount: "22.00", description: "ACME SUPPLY 00790" },
      { date: "2026-03-07", amount: "-23.00", description: "0042 1120" },
    ]);
    const seen = await review(f);
    const lines = [...seen.ready, ...seen.decide];
    // The lunch reads differently and is not counted with them.
    expect(find(lines, "Acme Supply 00789").earlier).toEqual([
      {
        accounts: [{ accountId: (await ids(f))["5000"] as string, account: "5000 Software" }],
        times: 2,
        lastOn: "2026-02-05",
      },
    ]);
    expect(find(lines, "ACME SUPPLY 00790").earlier).toBeUndefined();
    expect(find(lines, "0042 1120").earlier).toBeUndefined();
  });

  test("it says what the books say: a line moved to another account counts there, one taken back nowhere", async () => {
    const f = await ingestFixture();
    const chart = await ids(f);
    await put(f, "1000", [
      { date: "2026-01-05", amount: "-20.00", description: "ACME SUPPLY 1" },
      { date: "2026-02-05", amount: "-21.00", description: "ACME SUPPLY 2" },
    ]);
    await book(f, "ACME SUPPLY 1", "5000");
    await book(f, "ACME SUPPLY 2", "5000");
    const posted = (await read(f, "inbox.list", { filter: { status: ["posted"] } })).items;
    const second = posted.find((item: Json) => item.line.description === "ACME SUPPLY 2");
    await write(f, "inbox.recategorize", { itemIds: [second.id], accountId: chart["5100"] });
    await put(f, "1000", [{ date: "2026-03-05", amount: "-22.00", description: "ACME SUPPLY 3" }]);
    const told = async () => {
      const seen = await review(f);
      return find([...seen.ready, ...seen.decide], "ACME SUPPLY 3").earlier?.map((before) => [
        before.accounts.map((row) => row.account).join(),
        before.times,
        before.lastOn,
      ]);
    };
    expect(await told()).toEqual([
      ["5100 Meals", 1, "2026-02-05"],
      ["5000 Software", 1, "2026-01-05"],
    ]);
  });

  test("a payment to a card says it went to the card, which no guess is made from", async () => {
    const f = await ingestFixture();
    await put(f, "1000", [{ date: "2026-02-10", amount: "-300.00", description: "CARD EPAY 1" }]);
    await put(f, "2000", [{ date: "2026-02-10", amount: "300.00", description: "THANK YOU" }]);
    const [pair] = (await review(f)).ready as [ReviewLine];
    await write(f, "inbox.accept", { itemIds: [pair.itemId] });
    await write(f, "inbox.post", { itemIds: [pair.itemId] });
    // The card's own line has not come in.
    await put(f, "1000", [{ date: "2026-03-10", amount: "-310.00", description: "CARD EPAY 2" }]);
    const [next] = (await review(f)).decide as [ReviewLine];
    expect(next.earlier?.[0]?.accounts.map((row) => row.account)).toEqual(["2000 Card"]);
  });
});

test("lines a payout books are counted apart, and the payout is told without its long reason", async () => {
  const f = await ingestFixture();
  const chart = await ids(f);
  const accountOf: Record<string, string> = {
    "payouts.in-transit": chart["1000"] as string,
    "stripe.fees": chart["5200"] as string,
    "revenue.sales": chart["4000"] as string,
  };
  const forget = registerProposer({
    name: "example.stripe",
    revision: () => "1",
    create: () => ({
      name: "example.stripe",
      propose: (item) =>
        item.line.kind === "event" && item.line.providerId === "po_1"
          ? [
              {
                proposer: "example.stripe",
                kind: "event" as const,
                confidence: 1,
                reasons: ["A payout whose every charge, fee and refund is written out here"],
                legs: item.line.legs.map((leg) => ({
                  accountId: accountOf[leg.role] as string,
                  amount: leg.amount,
                })),
              },
            ]
          : [],
    }),
  });
  try {
    const legs = [
      { role: "payouts.in-transit", amount: "97.00" },
      { role: "stripe.fees", amount: "3.00" },
      { role: "revenue.sales", amount: "-100.00" },
    ];
    f.port.submit({
      ...batchOf(f.port, []),
      provider: "stripe",
      sourceKey: "stripe:acct_1",
      lines: [
        stripeEvent("txn_1", "2026-03-04", legs, 0, { coveredBy: "po_1" }),
        stripeEvent("po_1", "2026-03-05", legs, 1),
      ],
    });
    const seen = await review(f);
    expect(seen).toMatchObject({ toReview: 1, coveredByPayouts: 1, decide: [], notListed: 0 });
    const [payout] = seen.ready as [ReviewLine];
    expect(payout.suggestion).toEqual({
      from: "payout",
      confidence: 100,
      books: [
        { accountId: chart["1000"] as string, account: "1000 Checking", debit: "97.00" },
        { accountId: chart["5200"] as string, account: "5200 Fees", debit: "3.00" },
        { accountId: chart["4000"] as string, account: "4000 Sales", credit: "100.00" },
      ],
    });
  } finally {
    forget();
  }
});

test("pending charges and bank connections that need attention are part of the answer", async () => {
  const w = await world();
  await w.receive(checkingOffer(), []);
  await w.book("fca_checking", "1000", "2026-10-01");
  await w.receive(checkingOffer(), [
    tx({ id: "fctxn_done", amount: -1500, description: "Print Shop" }),
    tx({
      id: "fctxn_wait",
      amount: -2000,
      description: "Parking Garage",
      status: "pending",
      transactedAt: at(17),
      postedAt: null,
      updated: at(17),
    }),
  ]);
  const seen = (await w.ok("review.get")) as Review;
  expect(seen.toReview).toBe(1);
  expect(seen.pendingCount).toBe(1);
  expect(seen.pending).toMatchObject([
    {
      date: "2026-10-17",
      amount: "-20.00",
      description: "Parking Garage",
      account: "1000 Business Checking",
    },
  ]);
  expect(seen.connections).toEqual([]);
  await w.ok("banks.offer", { accounts: [checkingOffer({ state: "inactive" })] }, w.control);
  expect(((await w.ok("review.get")) as Review).connections).toEqual([
    {
      institution: "Test Bank",
      name: "Business Checking 6789",
      attention: expect.stringContaining("Sign in to the bank again"),
    },
  ]);
});

test("accounts and the close say what the reconciliation and the checklist say", async () => {
  const f = await ingestFixture();
  await put(f, "1000", [{ date: "2026-01-20", amount: "-20.00", description: "ACME SUPPLY" }]);
  await book(f, "ACME SUPPLY", "5000");
  const chart = await ids(f);
  const started = await write(f, "reconcile.start", {
    accountId: chart["1000"],
    statementDate: "2026-01-31",
    statementBalance: "-20.00",
  });
  let seen = await review(f);
  expect(seen.accounts).toContainEqual({
    accountId: chart["1000"] as string,
    account: "1000 Checking",
    balance: "-20.00",
    reconciledThrough: null,
    uncleared: 1,
    reconciling: true,
  });
  const cleared = await write(f, "reconcile.setCleared", {
    id: started.id,
    expectedVersion: started.version,
    reset: "all",
  });
  await write(f, "reconcile.complete", { id: started.id, expectedVersion: cleared.version });
  seen = await review(f);
  expect(seen.accounts.find((row) => row.account === "1000 Checking")).toMatchObject({
    reconciledThrough: "2026-01-31",
    uncleared: 0,
    reconciling: false,
  });
  const checklist = await read(f, "cutover.checklist");
  expect(seen.close).toMatchObject({
    month: checklist.period.label,
    endsOn: checklist.period.endsOn,
    state: checklist.verdict.state,
    left: checklist.verdict.blocking.map((reason: Json) => reason.message),
  });
  expect(seen.bookRevision).toBe(checklist.bookRevision);
});

test("it needs only read, changes nothing, and answers a full Inbox within what a chat can take", async () => {
  const f = await ingestFixture();
  await put(
    f,
    "2000",
    Array.from({ length: 160 }, (_, index) => ({
      date: `2026-0${1 + Math.floor(index / 28)}-${String((index % 28) + 1).padStart(2, "0")}`,
      amount: `-${index + 1}.25`,
      description: `MERCHANT ${String.fromCharCode(65 + (index % 26))}${"X".repeat(index % 9)} SAN FRANCISCO CA`,
    })),
  );
  const before = await read(f, "inbox.list", { pageSize: 200 });
  const { body } = await f.call("review.get", {}, undefined, ["read"]);
  expect(body.ok, JSON.stringify(body)).toBe(true);
  expect(body.data.ready.length + body.data.decide.length).toBe(50);
  expect(body.data.notListed).toBe(110);
  const most = await review(f, { limit: 100 });
  expect(most.notListed).toBe(60);
  expect(JSON.stringify(most).length).toBeLessThan(60_000);
  const after = await read(f, "inbox.list", { pageSize: 200 });
  expect(after.items.map((item: Json) => [item.id, item.status])).toEqual(
    before.items.map((item: Json) => [item.id, item.status]),
  );
  expect((await f.call("review.get", { limit: 101 })).status).toBe(400);
});

describe("rules worth making", () => {
  const spend = (month: string, description: string, counterparty?: string): LineInit => ({
    date: `2026-0${month}`,
    amount: "-12.00",
    description,
    ...(counterparty ? { counterparty } : {}),
  });
  const always = async (f: Fixture, description: string, code: string, times: number) => {
    await put(
      f,
      "2000",
      Array.from({ length: times }, (_, i) => spend(`1-0${i + 1}`, description)),
    );
    await book(f, description, code);
  };

  test("a line always booked to one account comes with the rule that would end the question, and that rule, made as it is given, ends it", async () => {
    const f = await ingestFixture();
    const chart = await ids(f);
    await always(f, "CLOUD THING", "5000", 3);
    await put(f, "2000", [spend("2-01", "CLOUD THING"), spend("2-02", "CLOUD THING")]);
    const before = await review(f);
    const waits = before.decide.map((line) => line.itemId);
    expect(waits).toHaveLength(2);
    // One rule for both lines, and it says what it is held to: every line it matches, booked where it books.
    expect(before.rules).toEqual([
      {
        rule: expect.objectContaining({
          action: { kind: "categorize", accountId: chart["5000"] as string },
        }),
        accountId: chart["5000"] as string,
        account: "5000 Software",
        times: 3,
        itemIds: expect.arrayContaining(waits),
      },
    ]);
    await write(f, "rules.create", { rule: before.rules?.[0]?.rule });
    const after = await review(f);
    expect(after).toMatchObject({ decide: [], rules: [] });
    expect(after.ready.map((line) => line.suggestion?.from)).toEqual(["rule", "rule"]);
  });

  test("a merchant one bank names and another only describes is one rule, over all of it", async () => {
    const f = await ingestFixture();
    // Named and described, then described alone, and a line whose words do not hold the name.
    await put(f, "2000", [
      spend("1-01", "BRIGHTAI *CHAT", "BrightAI"),
      spend("1-02", "BRIGHTAI *CHAT", "BrightAI"),
      spend("1-03", "BRIGHTAI *CHAT", "BrightAI"),
      spend("1-04", "BRIGHTAI *CHAT"),
      spend("1-05", "PP*CORNERSHOP COM", "Corner Shop"),
      spend("1-06", "PP*CORNERSHOP COM", "Corner Shop"),
      spend("1-07", "PP*CORNERSHOP COM", "Corner Shop"),
    ]);
    await book(f, "BRIGHTAI *CHAT", "5000");
    await book(f, "PP*CORNERSHOP COM", "5200");
    await put(f, "2000", [
      spend("2-01", "BRIGHTAI", "BrightAI"),
      spend("2-02", "CORNER SHOP 0042", "Corner Shop"),
    ]);
    const { rules = [] } = await review(f);
    expect(rules.map(({ rule, times }) => [rule.name, rule.conditions?.[0]?.field, times])).toEqual(
      [
        ["BrightAI", "description", 4],
        ["Corner Shop", "counterparty", 3],
      ],
    );
  });

  test("twice is not always", async () => {
    const f = await ingestFixture();
    await always(f, "CLOUD THING", "5000", 2);
    await put(f, "2000", [spend("2-01", "CLOUD THING")]);
    expect((await review(f)).rules).toEqual([]);
  });

  test("a line booked in two ways is still the owner's question", async () => {
    const f = await ingestFixture();
    await always(f, "CLOUD THING", "5000", 4);
    await put(f, "2000", [spend("1-20", "CLOUD THING")]);
    await book(f, "CLOUD THING", "5200");
    await put(f, "2000", [spend("2-01", "CLOUD THING")]);
    expect((await review(f)).rules).toEqual([]);
  });

  test("a rule that would also take a line booked elsewhere is not offered", async () => {
    const f = await ingestFixture();
    await always(f, "CLOUD THING", "5000", 3);
    await put(f, "2000", [spend("1-20", "CLOUD THING TRAINING DAY")]);
    await book(f, "CLOUD THING TRAINING DAY", "5200");
    await put(f, "2000", [spend("2-01", "CLOUD THING")]);
    const seen = await review(f);
    expect(find(seen.decide, "CLOUD THING").earlier).toMatchObject([{ times: 3 }]);
    expect(seen.rules).toEqual([]);
  });

  test("money moved to another of the owner's accounts is not made a rule", async () => {
    const f = await ingestFixture();
    await put(f, "1000", [
      spend("1-01", "CARD AUTOPAY"),
      spend("1-02", "CARD AUTOPAY"),
      spend("1-03", "CARD AUTOPAY"),
    ]);
    await book(f, "CARD AUTOPAY", "2000");
    await put(f, "1000", [spend("2-01", "CARD AUTOPAY")]);
    const seen = await review(f);
    expect(find(seen.decide, "CARD AUTOPAY").earlier).toMatchObject([{ times: 3 }]);
    expect(seen.rules).toEqual([]);
  });
});
