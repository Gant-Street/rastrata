/** The payee proposer on its own: which lines it speaks for, and what it says. */
import { expect, test } from "bun:test";
import type { IngestItem, ProposalContext } from "../src/ingest-types.ts";
import { createPayeeProposer, payeeReason } from "../src/payees/proposer.ts";

const context: ProposalContext = {
  accounts: [
    { id: "1000", code: "1000", name: "Checking", role: "asset", closedOn: null },
    { id: "5100", code: "5100", name: "Meals", role: "expense", closedOn: null },
    {
      id: "5200",
      code: "5200",
      name: "Fees",
      role: "expense",
      closedOn: "2026-02-28",
    },
    {
      id: "5900",
      code: "5900",
      name: "Other",
      role: "expense",
      closedOn: null,
      postingAllowed: false,
    },
    {
      id: "6000",
      code: "6000",
      name: "Later",
      role: "expense",
      closedOn: null,
      openedOn: "2026-04-01",
    },
  ],
  currency: "USD",
};

const item = (
  overrides: Partial<IngestItem> = {},
  line: Record<string, unknown> = {},
): IngestItem =>
  ({
    id: "it_1",
    provider: "csv",
    accountKey: "csv:1000",
    ledgerAccountId: "1000",
    status: "new",
    flags: [],
    line: {
      kind: "bankLine",
      provider: "csv",
      accountKey: "csv:1000",
      rawIndex: 0,
      postedOn: "2026-03-02",
      amount: "-5.75",
      currency: "USD",
      description: "SQ *BLUE BOTTLE COFFEE",
      ...line,
    },
    ...overrides,
  }) as unknown as IngestItem;

const payee = (categoryAccountId: string | null, words = ["blue bottle"]) => ({
  id: "pay_1",
  name: "Blue Bottle Coffee",
  words,
  categoryAccountId,
});

test("a line of a payee with a category is offered it, with where it came from", () => {
  const [proposal] = createPayeeProposer([payee("5100")]).propose(item(), context);
  expect(proposal).toEqual({
    proposer: "payee:pay_1",
    kind: "categorize",
    confidence: 1,
    reasons: [payeeReason("Blue Bottle Coffee"), "Found by “blue bottle”", "Booked to 5100 Meals"],
    legs: [
      { accountId: "1000", amount: "-5.75" },
      { accountId: "5100", amount: "5.75" },
    ],
  });
  // The counterparty is read before the description.
  expect(
    createPayeeProposer([payee("5100")]).propose(
      item({}, { counterparty: "Blue Bottle", description: "CARD 4411" }),
      context,
    ),
  ).toHaveLength(1);
});

test("it says nothing where it cannot or must not", () => {
  const proposer = createPayeeProposer([payee("5100")]);
  const silent = (value: IngestItem, from = proposer) =>
    expect(from.propose(value, context)).toEqual([]);
  silent(item({ status: "drafted" } as Partial<IngestItem>));
  silent(item({ status: "posted" } as Partial<IngestItem>));
  silent(item({ ledgerAccountId: null } as Partial<IngestItem>));
  silent(item({ flags: ["foreign_currency"] } as Partial<IngestItem>));
  silent(item({}, { amount: "0.00" }));
  silent(item({}, { description: "AWS EMEA" }));
  // The category is closed on the line's date, takes no postings, is not open yet, or is the line's own.
  silent(item(), createPayeeProposer([payee("5200")]));
  silent(item(), createPayeeProposer([payee("5900")]));
  silent(item(), createPayeeProposer([payee("6000")]));
  silent(item(), createPayeeProposer([payee("1000")]));
  silent(item(), createPayeeProposer([payee("gone")]));
  // A rule decides the line.
  silent(item(), createPayeeProposer([payee("5100")], { decidedByRule: () => true }));
  // No payee has a category.
  silent(item(), createPayeeProposer([payee(null)]));
});

test("the longest words win, and a tie gives the line to nobody", () => {
  const longer = {
    id: "pay_2",
    name: "Blue Bottle Roasters",
    words: ["blue bottle coffee"],
    categoryAccountId: null,
  };
  // The longer words belong to a payee with no category: the line is theirs, so nothing is offered.
  expect(createPayeeProposer([payee("5100"), longer]).propose(item(), context)).toEqual([]);
  const tie = {
    id: "pay_3",
    name: "Bottle Shop",
    words: ["bottle shop"],
    categoryAccountId: "5100",
  };
  expect(
    createPayeeProposer([payee("5100"), tie]).propose(
      item({}, { description: "BLUE BOTTLE SHOP" }),
      context,
    ),
  ).toEqual([]);
});
