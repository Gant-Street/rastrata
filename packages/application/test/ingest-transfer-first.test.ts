/** A payment between two of the owner's own accounts is two lines, one on each, and is booked once. What
 * could book it twice is a guess that stands above the transfer: accepted for one line, it books that line
 * alone and leaves the other to be booked again. These tests hold the order of suggestions and what the
 * classifier learns from such payments, and then the payment itself through the Inbox. */
import { afterEach, describe, expect, test } from "bun:test";
import { orderProposals, type StoredProposal } from "../src/ingest/proposals.ts";
import type { DecidedItem } from "../src/ingest-types.ts";
import { CLASSIFIER_LOGIC } from "../src/rules/classifier.ts";
import { exampleFromDecision, exampleFromPosted, type PostedLine } from "../src/rules/history.ts";
import { learnIfBehind } from "../src/slices/rules/classifier-ops.ts";
import { forgetLearner, learnerOf } from "../src/slices/rules/learning.ts";
import { readTraining } from "../src/slices/rules/store.ts";
import {
  batchOf,
  closeFixtures,
  ingestFixture,
  type Fixture,
  type Json,
} from "./support/ingest-fixture.ts";

afterEach(() => closeFixtures());

const CHART = [
  ["1000", "Checking", "asset"],
  ["1030", "Old checking", "asset"],
  ["2000", "First card", "liability"],
  ["2010", "Second card", "liability"],
  ["3000", "Capital", "equity"],
  ["4000", "Sales", "income"],
  ["5000", "Software", "expense"],
].map(([code, name, role]) => ({ code, name, role }));

const suggestion = (
  proposer: string,
  kind: StoredProposal["kind"],
  confidence: number,
): StoredProposal => ({
  id: `${proposer}-${confidence}`,
  proposer,
  kind,
  confidence,
  reasons: [""],
});
const order = (...proposals: StoredProposal[]) =>
  orderProposals(proposals).map((proposal) => proposal.proposer);

describe("the order suggestions stand in", () => {
  test("a guess never stands above a transfer whose other side is clear, however sure it is", () => {
    const transfer = suggestion("transfer", "transfer", 70);
    expect(order(suggestion("classifier", "categorize", 99), transfer)).toEqual([
      "transfer",
      "classifier",
    ]);
    // Equal confidence used to go to the name that sorts first.
    expect(order(suggestion("classifier", "categorize", 70), transfer)[0]).toBe("transfer");
    expect(order(suggestion("starter", "categorize", 99), transfer)[0]).toBe("transfer");
  });

  test("a transfer that could be any of several lines stands by its confidence", () => {
    expect(
      order(suggestion("transfer", "transfer", 50), suggestion("classifier", "categorize", 87)),
    ).toEqual(["classifier", "transfer"]);
  });

  test("the owner's rule, a match and a duplicate keep their places", () => {
    expect(
      order(
        suggestion("classifier", "categorize", 95),
        suggestion("transfer", "transfer", 85),
        suggestion("rule:r1", "categorize", 100),
        suggestion("duplicate", "exclude", 60),
        suggestion("journal-match", "match", 55),
      ),
    ).toEqual(["journal-match", "duplicate", "rule:r1", "transfer", "classifier"]);
  });
});

describe("what a posted payment teaches", () => {
  /** Checking paid the card 40.00. */
  const paid: PostedLine = {
    journalId: "j1",
    date: "2026-03-10",
    text: "as the books say it",
    cents: -4000n,
    bankAccountId: "1030",
    categoryId: "2000",
    split: false,
  };
  const decided = (account: string, amount: string, words: string, by = "manual"): DecidedItem =>
    ({
      item: {
        id: "i1",
        ledgerAccountId: account,
        line: { kind: "bankLine", postedOn: "2026-03-10", amount, description: words },
      },
      legs: [
        { accountId: "1030", amount: "-40.00" },
        { accountId: "2000", amount: "40.00" },
      ],
      decidedOn: "2026-03-11",
      decidedBy: by,
      journalId: "j1",
    }) as unknown as DecidedItem;

  test("booked from the checking line, its words lead to the card", () => {
    expect(exampleFromPosted(paid, decided("1030", "-40.00", "CARD EPAY"))).toMatchObject({
      accountId: "2000",
      direction: "out",
      source: "1030",
      text: expect.stringContaining("CARD EPAY"),
    });
  });

  test("booked from the card's line, its words lead to checking and never to the card itself", () => {
    expect(exampleFromPosted(paid, decided("2000", "40.00", "PAYMENT THANK YOU"))).toMatchObject({
      key: "journal:j1",
      accountId: "1030",
      direction: "in",
      source: "2000",
      text: expect.stringContaining("PAYMENT THANK YOU"),
    });
  });

  test("a card purchase of equipment is learned as the equipment, not as the card", () => {
    // The equipment is an asset, so the entry reads as money into it; the line is the card's.
    const bought: PostedLine = { ...paid, cents: 4000n, bankAccountId: "1500", categoryId: "2000" };
    expect(exampleFromPosted(bought, decided("2000", "-40.00", "LAPTOP SHOP"))).toMatchObject({
      accountId: "1500",
      direction: "out",
      source: "2000",
    });
  });

  test("an accepted transfer teaches nothing, before it is posted or after", () => {
    const transfer = decided("2000", "40.00", "PAYMENT THANK YOU", "transfer");
    expect(exampleFromPosted(paid, transfer)).toBeNull();
    expect(exampleFromDecision(transfer)).toBeNull();
  });

  test("several accounts on the other side teach nothing; an entry by hand is read as it is", () => {
    expect(
      exampleFromPosted({ ...paid, split: true }, decided("2000", "40.00", "PAYMENT THANK YOU")),
    ).toBeNull();
    expect(exampleFromPosted(paid, null)?.text).toBe("as the books say it");
  });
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
const put = (
  f: Fixture,
  account: string,
  lines: { date: string; amount: string; description: string }[],
) =>
  f.port.submit(
    batchOf(f.port, lines, {
      ledgerAccountId: account,
      sourceKey: `csv:${account}`,
      accountKey: `csv:${account}`,
    }),
  );
const waiting = async (f: Fixture, account?: string): Promise<Json[]> =>
  (
    await read(f, "inbox.list", {
      pageSize: 200,
      filter: { status: ["new", "proposed"], ...(account ? { ledgerAccountId: account } : {}) },
    })
  ).items;
const postAll = async (f: Fixture) => {
  for (let round = 0; round < 20; round += 1)
    if (!(await write(f, "inbox.post", { filter: { status: ["drafted"] } })).remaining) return;
};

/** Months of card payments from the old checking account, each accepted as a transfer, among ordinary
 * purchases on every account; then one payment from the account that replaced it. */
async function paymentsBook(): Promise<Fixture> {
  const f = await ingestFixture({ setup: false });
  await write(f, "book.setup", {
    name: "Transfers Co",
    currency: "USD",
    fiscalYear: 2026,
    periodModel: "monthly",
    accounts: CHART,
  });
  const shops = ["GITHUB INC", "HETZNER ONLINE", "CLOUDFLARE", "FIGMA", "NOTION LABS", "SENTRY IO"];
  for (let month = 1; month <= 5; month += 1) {
    for (const account of ["1030", "2000", "2010"]) {
      put(
        f,
        account,
        shops.map((description, index) => ({
          date: `2026-0${month}-${12 + index}`,
          amount: `-${10 + index + month}.${account.slice(2)}`,
          description,
        })),
      );
      const lines = await waiting(f, account);
      await write(f, "inbox.categorize", { itemIds: lines.map((x) => x.id), accountId: "5000" });
    }
    const day = `2026-0${month}-10`;
    put(f, "1030", [
      { date: day, amount: `-${1000 + month}.00`, description: "CARD EPAY" },
      { date: day, amount: `-${2000 + month}.00`, description: "CARD EPAY" },
    ]);
    put(f, "2000", [{ date: day, amount: `${1000 + month}.00`, description: "Payment Thank You" }]);
    put(f, "2010", [{ date: day, amount: `${2000 + month}.00`, description: "Payment Thank You" }]);
    for (const account of ["2000", "2010"])
      for (const line of await waiting(f, account)) {
        const { proposals } = await read(f, "inbox.get", { itemId: line.id });
        const transfer = proposals.find((item: Json) => item.kind === "transfer");
        await write(f, "inbox.accept", { itemIds: [line.id], proposalId: transfer.id });
      }
    await postAll(f);
  }
  put(f, "2010", [{ date: "2026-06-17", amount: "1126.40", description: "Payment Thank You" }]);
  put(f, "1000", [{ date: "2026-06-18", amount: "-1126.40", description: "CARD EPAY" }]);
  return f;
}

const balances = async (f: Fixture): Promise<Record<string, string>> => {
  const report = await read(f, "reports.get", { asOf: "2026-06-30" });
  return Object.fromEntries(
    report.trialBalance.rows.map((row: Json) => [row.accountId, row.signedBalance]),
  );
};

test("a card payment is booked once, whichever of its two lines is accepted first", async () => {
  for (const first of ["2010", "1000"]) {
    const f = await paymentsBook();
    const before = await balances(f);
    const lines = await waiting(f);
    expect(lines).toHaveLength(2);
    for (const line of lines)
      expect(line.suggestion.proposer, line.ledgerAccountId).toBe("transfer");
    const chosen = lines.find((line) => line.ledgerAccountId === first) as Json;
    const other = lines.find((line) => line.ledgerAccountId !== first) as Json;
    await write(f, "inbox.accept", { itemIds: [chosen.id] });
    await write(f, "inbox.post", { itemIds: [chosen.id] });
    // The other line went with it: accepting it again does nothing more.
    const again = await write(f, "inbox.accept", { itemIds: [other.id] });
    expect(again.results[0]).toMatchObject({ outcome: "skipped" });
    expect(await waiting(f)).toEqual([]);
    const after = await balances(f);
    expect(after["2000"], `${first} first`).toBe(before["2000"]);
    expect(Number(after["2010"]) - Number(before["2010"])).toBeCloseTo(1126.4, 2);
    expect(Number(after["1000"] ?? 0) - Number(before["1000"] ?? 0)).toBeCloseTo(-1126.4, 2);
    closeFixtures();
  }
}, 120_000);

test("a book that learned by an earlier method reads its history again the first time it is opened", async () => {
  const f = await paymentsBook();
  await waiting(f);
  const { store } = f.service;
  const learnedNow = [...learnerOf(f.service).stored.keys()].sort();
  expect(learnedNow.length).toBeGreaterThan(80);
  // As an earlier version left it: the card's words as a payment to the card, under no method's number.
  const training = JSON.parse(
    (
      store.query("SELECT value FROM rules_meta WHERE key='classifier_training'").get() as {
        value: string;
      }
    ).value,
  );
  expect(training.logic).toBe(CLASSIFIER_LOGIC);
  delete training.logic;
  store
    .query("UPDATE rules_meta SET value=? WHERE key='classifier_training'")
    .run(JSON.stringify(training));
  store
    .query(
      "INSERT INTO rules_example (key, account_id, text, direction, on_date, origin, source_id) VALUES ('journal:old', '2000', 'Payment Thank You', 'out', '2026-01-10', 'journal', '1030')",
    )
    .run();
  forgetLearner(f.service);
  expect(learnerOf(f.service).stored.has("journal:old")).toBe(true);
  expect(await learnIfBehind(f.service)).toBe(true);
  expect([...learnerOf(f.service).stored.keys()].sort()).toEqual(learnedNow);
  expect(readTraining(store).trainedThroughRevision).not.toBeNull();
  expect(await learnIfBehind(f.service)).toBe(false);
}, 120_000);
