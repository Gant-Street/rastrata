import { afterEach, expect, test } from "bun:test";
import type { IngestBatch } from "../src/ingest-types.ts";
import {
  bankLine,
  batchOf,
  closeFixtures,
  count,
  ingestFixture,
  type Fixture,
  type Json,
  type LineInit,
} from "./support/ingest-fixture.ts";

afterEach(closeFixtures);

const uuid = () => crypto.randomUUID();

const act = async (f: Fixture, name: string, input: unknown, operationId = uuid()) => {
  const reply = await f.call(name, input, operationId);
  expect(reply.body.ok, JSON.stringify(reply.body)).toBe(true);
  return reply.body.data as Json;
};

let batchCounter = 0;

function sourceBatch(
  f: Fixture,
  provider: string,
  accountKey: string,
  lines: readonly LineInit[],
  ledgerAccountId = "2000",
): IngestBatch {
  const text = `${provider}:${accountKey}:${JSON.stringify(lines)}#${batchCounter++}`;
  const raw = f.port.archive(
    new TextEncoder().encode(text),
    "application/json",
    `${provider}.json`,
  );
  return {
    provider,
    sourceKey: accountKey,
    ledgerAccountId,
    raw,
    lines: lines.map((line, index) => bankLine(line, index, provider, accountKey)),
    balances: [],
    fetchedAt: "2026-04-01T00:00:00.000Z",
  };
}

async function importAndPostCsv(
  f: Fixture,
  lines: readonly LineInit[],
  expenseAccountId = "5000",
  ledgerAccountId = "2000",
): Promise<string[]> {
  const report = f.port.submit(
    batchOf(f.port, lines, {
      accountKey: `csv:${ledgerAccountId}`,
      sourceKey: `csv:${ledgerAccountId}`,
      ledgerAccountId,
    }),
  );
  const itemIds = report.dispositions.flatMap((d) => (d.itemId ? [d.itemId] : []));
  expect(itemIds).toHaveLength(lines.length);
  const categorized = await act(f, "inbox.categorize", { itemIds, accountId: expenseAccountId });
  expect(categorized).toMatchObject({ applied: lines.length, failed: 0 });
  const posted = await act(f, "inbox.post", { itemIds });
  expect(posted).toMatchObject({ applied: lines.length, failed: 0 });
  return itemIds;
}

test("OAuth withId arriving after posted CSV on exact same date and amount is caught as overlap and stays idempotent", async () => {
  const f = await ingestFixture();
  const [csvId] = await importAndPostCsv(f, [
    {
      date: "2026-01-15",
      amount: "-49.00",
      description: "GITHUB INC",
      counterparty: "GitHub",
    },
  ]);

  const oauthBatch = sourceBatch(f, "ramp", "ramp:card-1", [
    {
      providerId: "ramp_tx_001",
      date: "2026-01-15",
      amount: "-49.00",
      description: "GitHub Team",
      counterparty: "GitHub",
    },
  ]);

  const preview = f.port.preview(oauthBatch);
  expect(preview).toMatchObject({ newCount: 0, overlapCount: 1, duplicateCount: 0 });
  expect(preview.dispositions[0]).toMatchObject({ status: "overlap", itemId: csvId });

  const submitted = f.port.submit(oauthBatch);
  expect(submitted).toMatchObject({ newCount: 0, overlapCount: 1, duplicateCount: 0 });
  expect(submitted.dispositions[0]).toMatchObject({ status: "overlap", itemId: csvId });
  expect(count(f, "app_ingest_items")).toBe(1);

  // Re-submitting the same OAuth line remains idempotent.
  const again = f.port.submit(
    sourceBatch(f, "ramp", "ramp:card-1", [
      {
        providerId: "ramp_tx_001",
        date: "2026-01-15",
        amount: "-49.00",
        description: "GitHub Team",
        counterparty: "GitHub",
      },
    ]),
  );
  expect(again).toMatchObject({ newCount: 0, overlapCount: 1, duplicateCount: 0 });
  expect(count(f, "app_ingest_items")).toBe(1);
});

test("OAuth withId arriving after posted CSV with +1 day settlement offset proposes exclude even in a closed month and outranks rules", async () => {
  const f = await ingestFixture();
  const [csvId] = await importAndPostCsv(f, [
    {
      date: "2026-01-31",
      amount: "-120.00",
      description: "ANTHROPIC API USAGE",
      counterparty: "Anthropic",
    },
  ]);

  // Add a matching 100%-confidence rule for Anthropic to verify duplicate exclude still ranks first.
  await act(f, "rules.create", {
    rule: {
      name: "Anthropic to Software",
      conditions: [{ field: "description", operator: "contains", value: "anthropic" }],
      action: { kind: "categorize", accountId: "5000" },
    },
    madeBy: { kind: "person", name: "Founder" },
  });

  // Close January 2026 completely before the Ramp OAuth sync arrives.
  const periods = (await f.call("periods.list", {})).body.data;
  const jan = periods.periods.find((p: Json) => p.startsOn === "2026-01-01");
  expect(jan).toBeDefined();
  const closePlan = await act(f, "periods.prepare", {
    periodId: jan.id,
    operation: "close",
    reason: "Month reconciled",
  });
  await act(
    f,
    "operations.commit",
    { planId: closePlan.planId, planHash: closePlan.planHash },
    closePlan.planId,
  );

  // Ramp OAuth settles 1 day later (Feb 1) with providerId and settlement_date.
  const report = f.port.submit(
    sourceBatch(f, "ramp", "ramp:card-1", [
      {
        providerId: "ramp_tx_settle_1",
        date: "2026-02-01",
        amount: "-120.00",
        description: "ANTHROPIC PBC",
        counterparty: "Anthropic",
      },
    ]),
  );
  expect(report).toMatchObject({ newCount: 1, overlapCount: 0 });
  const oauthId = report.dispositions[0]?.itemId;
  expect(oauthId).toBeTruthy();

  const detail = (await f.call("inbox.get", { itemId: oauthId })).body.data;
  expect(detail.proposals.length).toBeGreaterThanOrEqual(2);
  const top = detail.proposals[0];
  expect(top).toMatchObject({
    proposer: "duplicate",
    kind: "exclude",
    confidence: 92,
  });
  expect(top.reasons[0]).toContain("Jan 31, 2026");
  expect(top.reasons[0]).toContain("1 day apart");
  expect(top.reasons[0]).not.toContain("2026-01-31");
  expect(top.reasons[0]).not.toContain(csvId);
  expect(detail.item.suggestion).toMatchObject({
    proposer: "duplicate",
    kind: "exclude",
    reason: top.reasons[0],
  });

  // Accepting the proposal excludes the Inbox duplicate cleanly without touching closed January.
  const accepted = await act(f, "inbox.accept", { itemIds: [oauthId] });
  expect(accepted).toMatchObject({ applied: 1, skipped: 0, failed: 0 });
  const after = (await f.call("inbox.get", { itemId: oauthId })).body.data;
  expect(after.item.status).toBe("excluded");
  expect(after.item.decision).toMatchObject({ kind: "exclude", by: "duplicate" });
});

test("same-source two identical-amount transactions on the same day with different providerIds are never falsely flagged", async () => {
  const f = await ingestFixture();
  // Two $5.00 coffees on Ramp OAuth on the same day, in one batch.
  const batch1 = f.port.submit(
    sourceBatch(f, "ramp", "ramp:card-1", [
      {
        providerId: "ramp_coffee_1",
        date: "2026-02-10",
        amount: "-5.00",
        description: "BLUE BOTTLE COFFEE",
        counterparty: "Blue Bottle",
      },
      {
        providerId: "ramp_coffee_2",
        date: "2026-02-10",
        amount: "-5.00",
        description: "BLUE BOTTLE COFFEE",
        counterparty: "Blue Bottle",
      },
    ]),
  );
  expect(batch1).toMatchObject({ newCount: 2, overlapCount: 0, duplicateCount: 0 });
  const [firstId, secondId] = batch1.dispositions.map((d) => d.itemId) as [string, string];

  // Categorize and post the first one; a third identical coffee from the SAME source arrives later.
  await act(f, "inbox.categorize", { itemIds: [firstId], accountId: "5100" });
  await act(f, "inbox.post", { itemIds: [firstId] });

  const batch2 = f.port.submit(
    sourceBatch(f, "ramp", "ramp:card-1", [
      {
        providerId: "ramp_coffee_3",
        date: "2026-02-10",
        amount: "-5.00",
        description: "BLUE BOTTLE COFFEE",
        counterparty: "Blue Bottle",
      },
    ]),
  );
  expect(batch2).toMatchObject({ newCount: 1, overlapCount: 0, duplicateCount: 0 });
  const thirdId = batch2.dispositions[0]?.itemId as string;

  // Neither the second nor third same-source coffee gets a cross-source duplicate proposal.
  for (const id of [secondId, thirdId]) {
    const detail = (await f.call("inbox.get", { itemId: id })).body.data;
    expect(detail.proposals.some((p: Json) => p.proposer === "duplicate")).toBe(false);
  }
});

test("1 posted CSV line plus 2 same-day OAuth lines overlaps only 1 and stays idempotent on resync", async () => {
  const f = await ingestFixture();
  await importAndPostCsv(f, [
    {
      date: "2026-02-14",
      amount: "-5.00",
      description: "BLUE BOTTLE COFFEE",
    },
  ]);

  const lines: LineInit[] = [
    {
      providerId: "ramp_tx_a",
      date: "2026-02-14",
      amount: "-5.00",
      description: "BLUE BOTTLE COFFEE",
    },
    {
      providerId: "ramp_tx_b",
      date: "2026-02-14",
      amount: "-5.00",
      description: "BLUE BOTTLE COFFEE",
    },
  ];
  const first = f.port.submit(sourceBatch(f, "ramp", "ramp:card-1", lines));
  expect(first).toMatchObject({ newCount: 1, overlapCount: 1, duplicateCount: 0 });
  expect(count(f, "app_ingest_items")).toBe(2);

  // Re-submitting both OAuth lines produces 0 new items (1 duplicate by providerId, 1 overlap).
  const resync = f.port.submit(sourceBatch(f, "ramp", "ramp:card-1", lines));
  expect(resync).toMatchObject({ newCount: 0, overlapCount: 1, duplicateCount: 1 });
  expect(count(f, "app_ingest_items")).toBe(2);
});

test("different merchant with same amount within 3 days from another source is NOT falsely flagged, even with generic bank boilerplate", async () => {
  const f = await ingestFixture();
  await importAndPostCsv(f, [
    {
      date: "2026-02-10",
      amount: "-25.00",
      description: "POS DEBIT CARD PURCHASE STARBUCKS #1234",
      counterparty: "Starbucks",
    },
    {
      date: "2026-02-12",
      amount: "-100.00",
      description: "ACH PAYMENT VENDOR ALPHA LLC",
    },
  ]);

  const report = f.port.submit(
    sourceBatch(f, "ramp", "ramp:card-1", [
      {
        providerId: "ramp_diff_1",
        date: "2026-02-11",
        amount: "-25.00",
        description: "POS DEBIT CARD PURCHASE DUNKIN #9999",
        counterparty: "Dunkin",
      },
      {
        providerId: "ramp_diff_2",
        date: "2026-02-13",
        amount: "-100.00",
        description: "ACH PAYMENT VENDOR BETA LLC",
      },
      // Same merchant as Starbucks, but 4 days later (outside ±3 day window).
      {
        providerId: "ramp_far_1",
        date: "2026-02-14",
        amount: "-25.00",
        description: "STARBUCKS #1234",
        counterparty: "Starbucks",
      },
    ]),
  );
  expect(report).toMatchObject({ newCount: 3, overlapCount: 0 });
  for (const d of report.dispositions) {
    const detail = (await f.call("inbox.get", { itemId: d.itemId })).body.data;
    expect(detail.proposals.some((p: Json) => p.proposer === "duplicate")).toBe(false);
  }
});

test("an excluded line from another source does not suppress a later OAuth import", async () => {
  const f = await ingestFixture();
  const csv = f.port.submit(
    batchOf(f.port, [{ date: "2026-02-20", amount: "-75.00", description: "FIGMA SUBSCRIPTION" }], {
      accountKey: "csv:2000",
      sourceKey: "csv:2000",
      ledgerAccountId: "2000",
    }),
  );
  const csvId = csv.dispositions[0]?.itemId as string;
  await act(f, "inbox.exclude", { itemIds: [csvId], reason: "Wrong CSV" });

  const oauth = f.port.submit(
    sourceBatch(f, "ramp", "ramp:card-1", [
      {
        providerId: "ramp_figma_1",
        date: "2026-02-20",
        amount: "-75.00",
        description: "FIGMA SUBSCRIPTION",
      },
    ]),
  );
  expect(oauth).toMatchObject({ newCount: 1, overlapCount: 0 });
  const detail = (await f.call("inbox.get", { itemId: oauth.dispositions[0]?.itemId })).body.data;
  expect(detail.proposals.some((p: Json) => p.proposer === "duplicate")).toBe(false);
});

test("reverse order (CSV arriving after posted OAuth with 2-day offset) also proposes exclude", async () => {
  const f = await ingestFixture();
  const oauth = f.port.submit(
    sourceBatch(f, "ramp", "ramp:card-1", [
      {
        providerId: "ramp_aws_1",
        date: "2026-03-05",
        amount: "-310.45",
        description: "AMAZON WEB SERVICES",
        counterparty: "AWS",
      },
    ]),
  );
  const oauthId = oauth.dispositions[0]?.itemId as string;
  await act(f, "inbox.categorize", { itemIds: [oauthId], accountId: "5000" });
  await act(f, "inbox.post", { itemIds: [oauthId] });

  // CSV has Transaction Date 2 days earlier than settlement date.
  const csv = f.port.submit(
    batchOf(
      f.port,
      [
        {
          date: "2026-03-03",
          amount: "-310.45",
          description: "AWS CLOUD SERVICES",
        },
      ],
      { accountKey: "csv:2000", sourceKey: "csv:2000", ledgerAccountId: "2000" },
    ),
  );
  expect(csv).toMatchObject({ newCount: 1, overlapCount: 0 });
  const csvId = csv.dispositions[0]?.itemId as string;
  const detail = (await f.call("inbox.get", { itemId: csvId })).body.data;
  expect(detail.proposals[0]).toMatchObject({
    proposer: "duplicate",
    kind: "exclude",
    confidence: 88,
  });
  expect(detail.proposals[0].reasons[0]).toContain("Mar 5, 2026");
  expect(detail.proposals[0].reasons[0]).toContain("2 days apart");
});

/** One card's January: a purchase every third day. */
const cardOf = (name: string, cents: number): LineInit[] =>
  Array.from({ length: 8 }, (_unused, index) => ({
    date: `2026-01-${String(2 + index * 3).padStart(2, "0")}`,
    amount: `-${((cents + index * 137) / 100).toFixed(2)}`,
    description: `${name} PURCHASE ${index}`,
  }));
/** The same subscription, paid with each card on the same day. */
const subscription: LineInit = {
  date: "2026-01-11",
  amount: "-20.00",
  description: "OPENAI CHATGPT",
};

test("two cards kept in one chart account: nothing of one is dropped for the other, from one file type or two", async () => {
  const f = await ingestFixture();
  const csv = (lines: readonly LineInit[]) =>
    f.port.submit(
      batchOf(f.port, lines, {
        accountKey: "csv:2000",
        sourceKey: "csv:2000",
        ledgerAccountId: "2000",
      }),
    );
  const first = [...cardOf("NORTHWIND", 1100), subscription];
  const second = [
    ...cardOf("CONTOSO", 5300),
    subscription,
    // Another merchant for an amount the first card also had that day.
    { date: "2026-01-02", amount: "-11.00", description: "FABRIKAM" },
  ];
  expect(csv(first)).toMatchObject({ newCount: 9, overlapCount: 0 });
  expect(csv(second)).toMatchObject({ newCount: 10, overlapCount: 0 });
  // Each file again, in either order, adds nothing.
  expect(csv([...second].reverse())).toMatchObject({ newCount: 0, overlapCount: 10 });
  expect(csv([...first].reverse())).toMatchObject({ newCount: 0, overlapCount: 9 });

  // A third card, from the bank's own file, which gives each line an id.
  const third = [...cardOf("ADATUM", 9100), subscription].map((line, index) => ({
    ...line,
    providerId: `third-${index}`,
  }));
  expect(f.port.submit(sourceBatch(f, "ofx", "ofx:third", third))).toMatchObject({
    newCount: 9,
    overlapCount: 0,
  });
});

test("one account from a file and from a bank feed: every line is recognised, though the feed names them its own way", async () => {
  const f = await ingestFixture();
  const lines = cardOf("AMZN MKTP", 1100);
  f.port.submit(
    batchOf(f.port, lines, {
      accountKey: "csv:2000",
      sourceKey: "csv:2000",
      ledgerAccountId: "2000",
    }),
  );
  const feed = lines.map((line, index) => ({
    ...line,
    description: "Amazon",
    providerId: `fctxn_${index}`,
  }));
  expect(f.port.submit(sourceBatch(f, "bank", "bank:fca_1", feed))).toMatchObject({
    newCount: 0,
    overlapCount: 8,
  });
});

test("a look-alike waits for a person: accepting in bulk leaves it, and a rule asked for by name does not book it twice", async () => {
  const f = await ingestFixture();
  await importAndPostCsv(f, [{ date: "2026-03-10", amount: "-18.50", description: "METRO TAXI" }]);
  await act(f, "rules.create", {
    rule: {
      name: "Taxis",
      conditions: [{ field: "description", operator: "contains", value: "metro taxi" }],
      action: { kind: "categorize", accountId: "5000" },
    },
    madeBy: { kind: "person", name: "Owner" },
  });
  // Another ride for the same fare the next day, from another source.
  const report = f.port.submit(
    sourceBatch(f, "ramp", "ramp:card-1", [
      {
        providerId: "ramp_taxi_2",
        date: "2026-03-11",
        amount: "-18.50",
        description: "METRO TAXI",
      },
    ]),
  );
  const itemId = report.dispositions[0]?.itemId as string;
  const status = async () => (await f.call("inbox.get", { itemId })).body.data.item.status;
  for (const input of [{ filter: { status: ["proposed"] } }, { filter: {}, proposer: "rule" }]) {
    const left = await act(f, "inbox.accept", input);
    expect(left).toMatchObject({ applied: 0, skipped: 1 });
    expect(left.results[0]).toMatchObject({ itemId, code: "guess" });
    expect(await status()).toBe("proposed");
  }
  // The owner says it is a second ride: the rule's suggestion, named, books it.
  const { proposals } = (await f.call("inbox.get", { itemId })).body.data;
  const rule = proposals.find((proposal: Json) => proposal.proposer.startsWith("rule:"));
  const booked = await act(f, "inbox.accept", { itemIds: [itemId], proposalId: rule.id });
  expect(booked.results[0]).toMatchObject({ outcome: "applied", status: "drafted" });
});
