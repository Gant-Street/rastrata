import { expect, test } from "bun:test";
import {
  firstDayFor,
  likelyFirst,
  likelyKind,
  likelyKindOf,
  likelyPlace,
  sourceName,
} from "../src/ingest/new-account";
import type { AccountOption, InboxSourceView } from "../src/ingest/types";

// A category field lists the likely kind first; a connected account not in the books yet is named from its
// file, placed where an account's name holds its last digits, and read from the day after what that account
// already holds.

const accounts: AccountOption[] = [
  { value: "a-1000", label: "Harbor checking 4417", code: "1000", group: "Assets", role: "asset" },
  { value: "a-1100", label: "Savings", code: "1100", group: "Assets", role: "asset" },
  {
    value: "a-2000",
    label: "Business card",
    code: "2000",
    group: "Liabilities",
    role: "liability",
  },
  { value: "a-4000", label: "Sales", code: "4000", group: "Income", role: "income" },
  { value: "a-5000", label: "Software", code: "5000", group: "Expenses", role: "expense" },
  { value: "a-5100", label: "Meals 4417", code: "5100", group: "Expenses", role: "expense" },
];

const source = (patch: Partial<InboxSourceView> = {}): InboxSourceView => ({
  provider: "ofx",
  accountKey: "ofx:011000138:4417-1c9a2b7e",
  ledgerAccountId: null,
  startOn: null,
  counts: {
    total: 3,
    new: 0,
    proposed: 3,
    drafted: 0,
    posted: 0,
    excluded: 0,
    toReview: 3,
    beforeCutover: 0,
  },
  ...patch,
});

test("money out is likely an expense and money in likely income", () => {
  expect(likelyKind("-12.00")).toBe("expense");
  expect(likelyKind("250.00")).toBe("income");
  expect(likelyKindOf(["-1.00", "-2.00"])).toBe("expense");
  expect(likelyKindOf(["-1.00", "2.00"])).toBeUndefined();
  expect(likelyKindOf([])).toBeUndefined();
});

test("the likely kind is listed first, each kind in the chart's order", () => {
  const out = likelyFirst(accounts, "expense").map((account) => account.value);
  expect(out).toEqual(["a-5000", "a-5100", "a-1000", "a-1100", "a-2000", "a-4000"]);
  const into = likelyFirst(accounts, "income").map((account) => account.value);
  expect(into[0]).toBe("a-4000");
  expect(likelyFirst(accounts, undefined)).toBe(accounts);
});

test("a connected account is named from its file, never by its key", () => {
  expect(sourceName(source())).toEqual({
    text: "Bank account 4417",
    name: "Bank account",
    ending: "4417",
    kind: "bank",
  });
  expect(sourceName(source({ accountKey: "ofx:card:1005-0a1b2c3d" })).text).toBe("Card 1005");
  expect(sourceName(source({ accountKey: "ofx:AMEX:1005-0a1b2c3d" }))).toMatchObject({
    text: "AMEX 1005",
    kind: "card",
  });
  expect(sourceName(source({ accountKey: "ofx:bank:none-0a1b2c3d" })).text).toBe("Bank account");
  expect(sourceName(source({ accountKey: "csv-upload-7" })).text).toBe("csv-upload-7");
  expect(sourceName(source({ accountKey: "simplefin:Demo%20Checking" })).text).toBe(
    "Demo Checking",
  );
});

test("it is placed only where one bank or card account's name holds its last digits", () => {
  expect(likelyPlace(source(), accounts)).toBe("a-1000");
  expect(likelyPlace(source({ accountKey: "ofx:011000138:9999-1c9a2b7e" }), accounts)).toBe("");
  const two = [...accounts, { ...accounts[1], value: "a-1200", label: "Reserve 4417" }];
  expect(likelyPlace(source(), two as AccountOption[])).toBe("");
  const closed = accounts.map((account) =>
    account.value === "a-1000" ? { ...account, disabled: true } : account,
  );
  expect(likelyPlace(source(), closed)).toBe("");
});

test("it is read from the day after what its account already holds, else the books' first day", () => {
  const other = source({
    provider: "bankfeed",
    accountKey: "feed-1",
    ledgerAccountId: "a-1000",
    lastLineOn: "2026-10-31",
    batches: 2,
  });
  expect(firstDayFor(source(), "a-1000", [other], "2026-01-01")).toBe("2026-11-01");
  expect(firstDayFor(source(), "a-1100", [other], "2026-01-01")).toBe("2026-01-01");
  expect(firstDayFor(source(), "", [other], "2026-01-01")).toBe("2026-01-01");
  expect(firstDayFor(source({ startOn: "2026-06-01" }), "a-1000", [other], "2026-01-01")).toBe(
    "2026-06-01",
  );
  expect(firstDayFor(source(), "a-1100", [], undefined)).toBe("");
});
