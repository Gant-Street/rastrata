import { describe, expect, test } from "bun:test";
import {
  accountFlow,
  accountName,
  bankAndCardCount,
  correctionNote,
  entryBankOrCard,
  entryCategory,
  entryDirection,
  outsideFilterSelectionCount,
  plainNarration,
  serverRegisterFilters,
  sideText,
} from "../src/accounting-logic";
import type { AccountChoice, JournalLine, RegisterCorrection } from "../src/accounting-types";

const choice = (value: string, name: string, withName = true, group = "asset"): AccountChoice => ({
  value,
  label: `${value} · ${name}`,
  path: group,
  group,
  ...(withName ? { code: value, name } : {}),
});
const accounts = [
  choice("1000", "Business checking", true, "asset"),
  choice("1010", "Business savings", true, "asset"),
  choice("4000", "Sales", true, "income"),
  choice("6200", "Software and subscriptions", true, "expense"),
  choice("6090", "Office expense", true, "expense"),
  choice("2000", "Business credit card", true, "liability"),
  choice("2400", "Unearned revenue", true, "liability"),
  choice("1300", "Prepaid insurance", true, "asset"),
  choice("6100", "Insurance expense", true, "expense"),
  choice("7000", "Legacy account", false, "asset"),
  choice("3100", "Owner's draw", true, "equity"),
  choice("3000", "Owner's investment", true, "equity"),
];
const line = (accountId: string, debit: string | null, credit: string | null): JournalLine => ({
  id: accountId,
  accountId,
  debit,
  credit,
});

describe("an account is named by its name", () => {
  test("its own name when the application gives one", () => {
    expect(accountName(accounts, "1000")).toBe("Business checking");
  });
  test("what a picker calls it when there is no name, and its identifier when it is unknown", () => {
    expect(accountName(accounts, "7000")).toBe("7000 · Legacy account");
    expect(accountName(accounts, "nope")).toBe("nope");
  });
});

describe("the accounts of an entry read as money moving", () => {
  test("a payment goes from the account credited to the account debited", () => {
    const flow = accountFlow(
      { lines: [line("6200", "19.00", null), line("1000", null, "19.00")] },
      accounts,
    );
    expect(flow).toEqual({
      from: ["Business checking"],
      to: ["Software and subscriptions"],
      open: [],
    });
  });

  test("money received goes from Sales into the bank", () => {
    const flow = accountFlow(
      { lines: [line("1000", "498.75", null), line("4000", null, "498.75")] },
      accounts,
    );
    expect(flow.from).toEqual(["Sales"]);
    expect(flow.to).toEqual(["Business checking"]);
  });

  test("income earned from what was held reads from the liability to the income", () => {
    const flow = accountFlow(
      { lines: [line("2400", "500.00", null), line("4000", null, "500.00")] },
      accounts,
    );
    expect(flow.from).toEqual(["Unearned revenue"]);
    expect(flow.to).toEqual(["Sales"]);
  });

  test("a prepaid cost used up reads from the prepaid account to the expense", () => {
    const flow = accountFlow(
      { lines: [line("6100", "100.00", null), line("1300", null, "100.00")] },
      accounts,
    );
    expect(flow.from).toEqual(["Prepaid insurance"]);
    expect(flow.to).toEqual(["Insurance expense"]);
  });

  test("a split lists each account once, in the order the entry names them", () => {
    const flow = accountFlow(
      {
        lines: [
          line("6090", "118.40", null),
          line("6200", "200.00", null),
          line("6090", "10.00", null),
          line("1000", null, "328.40"),
        ],
      },
      accounts,
    );
    expect(flow.to).toEqual(["Office expense", "Software and subscriptions"]);
    expect(flow.from).toEqual(["Business checking"]);
  });

  test("a line with an amount on neither side is an account still being filled in", () => {
    const flow = accountFlow(
      { lines: [line("1000", "5.00", null), line("4000", "", null), line("6200", null, null)] },
      accounts,
    );
    expect(flow.to).toEqual(["Business checking"]);
    expect(flow.open).toEqual(["Sales", "Software and subscriptions"]);
  });

  test("an entry with no lines names no accounts", () => {
    expect(accountFlow({ lines: [] }, accounts)).toEqual({ from: [], to: [], open: [] });
  });

  test("direction distinguishes income, spending and internal transfers", () => {
    expect(
      entryDirection(
        { lines: [line("1000", "498.75", null), line("4000", null, "498.75")] },
        accounts,
      ),
    ).toBe("in");
    expect(
      entryDirection(
        { lines: [line("6200", "19.00", null), line("1000", null, "19.00")] },
        accounts,
      ),
    ).toBe("out");
    expect(
      entryDirection(
        { lines: [line("6090", "55.00", null), line("2000", null, "55.00")] },
        accounts,
      ),
    ).toBe("out");
    expect(
      entryDirection(
        { lines: [line("1010", "500.00", null), line("1000", null, "500.00")] },
        accounts,
      ),
    ).toBe("neutral");
  });
});

describe("the category of an entry is what the money was for", () => {
  test("a payment's category is its expense, from a bank or a card", () => {
    expect(
      entryCategory(
        { lines: [line("6200", "19.00", null), line("1000", null, "19.00")] },
        accounts,
      ),
    ).toEqual({ kind: "account", name: "Software and subscriptions" });
    expect(
      entryCategory(
        { lines: [line("6090", "55.00", null), line("2000", null, "55.00")] },
        accounts,
      ),
    ).toEqual({ kind: "account", name: "Office expense" });
  });

  test("money received is its income, and a refund of an expense is the expense", () => {
    expect(
      entryCategory(
        { lines: [line("1000", "498.75", null), line("4000", null, "498.75")] },
        accounts,
      ),
    ).toEqual({ kind: "account", name: "Sales" });
    expect(
      entryCategory(
        { lines: [line("1000", "75.00", null), line("6090", null, "75.00")] },
        accounts,
      ),
    ).toEqual({ kind: "account", name: "Office expense" });
  });

  test("an owner's draw or investment is the equity account, and income earned from a deposit is the income", () => {
    expect(
      entryCategory(
        { lines: [line("3100", "48.76", null), line("1000", null, "48.76")] },
        accounts,
      ),
    ).toEqual({ kind: "account", name: "Owner's draw" });
    expect(
      entryCategory(
        { lines: [line("1000", "500.00", null), line("3000", null, "500.00")] },
        accounts,
      ),
    ).toEqual({ kind: "account", name: "Owner's investment" });
    expect(
      entryCategory(
        { lines: [line("2400", "500.00", null), line("4000", null, "500.00")] },
        accounts,
      ),
    ).toEqual({ kind: "account", name: "Sales" });
  });

  test("a move between two accounts of the same kind names both, in the order the money went", () => {
    expect(
      entryCategory(
        { lines: [line("1010", "500.00", null), line("1000", null, "500.00")] },
        accounts,
      ),
    ).toEqual({ kind: "between", from: "Business checking", to: "Business savings" });
    expect(
      entryCategory(
        { lines: [line("2000", "300.00", null), line("1000", null, "300.00")] },
        accounts,
      ),
    ).toEqual({ kind: "between", from: "Business checking", to: "Business credit card" });
  });

  test("an entry booked to more than two accounts is a split", () => {
    expect(
      entryCategory(
        {
          lines: [
            line("6090", "118.40", null),
            line("1300", "200.00", null),
            line("1000", null, "318.40"),
          ],
        },
        accounts,
      ),
    ).toEqual({ kind: "split" });
  });

  test("with an account being looked at, the category is the other side of the entry from it", () => {
    const transfer = { lines: [line("1010", "500.00", null), line("1000", null, "500.00")] };
    expect(entryCategory(transfer, accounts, "1000")).toEqual({
      kind: "account",
      name: "Business savings",
    });
    expect(entryCategory(transfer, accounts, "1010")).toEqual({
      kind: "account",
      name: "Business checking",
    });
    const split = {
      lines: [
        line("6090", "118.40", null),
        line("6200", "200.00", null),
        line("1000", null, "318.40"),
      ],
    };
    expect(entryCategory(split, accounts, "1000")).toEqual({ kind: "split" });
    expect(entryCategory(split, accounts, "6090")).toEqual({ kind: "split" });
    // An account the entry does not touch says nothing about it.
    expect(entryCategory(transfer, accounts, "6200")).toEqual({
      kind: "between",
      from: "Business checking",
      to: "Business savings",
    });
  });

  test("an entry still being filled in lists the accounts it names", () => {
    expect(
      entryCategory({ lines: [line("1000", "5.00", null), line("4000", null, null)] }, accounts),
    ).toEqual({ kind: "accounts", names: ["Business checking", "Sales"] });
    expect(entryCategory({ lines: [] }, accounts)).toEqual({ kind: "accounts", names: [] });
  });
});

describe("the bank or card an entry went through", () => {
  const banks = accounts.map((account) =>
    account.value === "1000" || account.value === "1010"
      ? { ...account, kind: "bank" as const }
      : account.value === "2000"
        ? { ...account, kind: "card" as const }
        : account,
  );

  test("a book counts its bank accounts and cards", () => {
    expect(bankAndCardCount(banks)).toBe(3);
    expect(bankAndCardCount(new Map(banks.map((account) => [account.value, account])))).toBe(3);
    expect(bankAndCardCount(accounts)).toBe(0);
  });

  test("a payment names the bank or card it was paid from, and a deposit the bank it went into", () => {
    expect(
      entryBankOrCard({ lines: [line("6200", "19.00", null), line("1000", null, "19.00")] }, banks),
    ).toBe("Business checking");
    expect(
      entryBankOrCard({ lines: [line("6090", "55.00", null), line("2000", null, "55.00")] }, banks),
    ).toBe("Business credit card");
    expect(
      entryBankOrCard({ lines: [line("1010", "80.00", null), line("4000", null, "80.00")] }, banks),
    ).toBe("Business savings");
  });

  test("a split from one bank names it", () => {
    expect(
      entryBankOrCard(
        {
          lines: [
            line("6200", "10.00", null),
            line("6090", "5.00", null),
            line("1000", null, "15.00"),
          ],
        },
        banks,
      ),
    ).toBe("Business checking");
  });

  test("nothing when the category already names both, none is touched, or several are", () => {
    // A transfer between two banks, and a card paid off from checking: the category says both.
    expect(
      entryBankOrCard(
        { lines: [line("1010", "500.00", null), line("1000", null, "500.00")] },
        banks,
      ),
    ).toBeUndefined();
    expect(
      entryBankOrCard({ lines: [line("2000", "90.00", null), line("1000", null, "90.00")] }, banks),
    ).toBeUndefined();
    // A prepaid expense used up touches no bank or card.
    expect(
      entryBankOrCard({ lines: [line("6100", "40.00", null), line("1300", null, "40.00")] }, banks),
    ).toBeUndefined();
    // Opening balances into two banks are a split with no one bank to name.
    expect(
      entryBankOrCard(
        {
          lines: [
            line("1000", "100.00", null),
            line("1010", "50.00", null),
            line("3000", null, "150.00"),
          ],
        },
        banks,
      ),
    ).toBeUndefined();
  });
});

describe("a reversal and the entry it cancels", () => {
  const original = "0f1c9a0e-5d3b-4c8f-9e2a-1b6d4c7e8f90";
  const reversal = "7b2d6e41-93a8-4f10-8c55-2e0a6d9b3c17";
  const links: RegisterCorrection[] = [
    {
      kind: "reversal",
      originalJournalId: original,
      correctionJournalId: reversal,
      originalPostingSequence: "18",
      correctionPostingSequence: "24",
    },
  ];
  const number = (sequence: string) => `No. ${sequence}`;

  test("each says which entry it is paired with, by number", () => {
    expect(correctionNote(original, links)).toEqual({
      kind: "reversedBy",
      journalId: reversal,
      number: "24",
    });
    expect(correctionNote(reversal, links)).toEqual({
      kind: "reverses",
      journalId: original,
      number: "18",
    });
  });

  test("an entry no reversal links has no note", () => {
    expect(correctionNote("something-else", links)).toBeUndefined();
    expect(correctionNote(original, undefined)).toBeUndefined();
  });

  test("a reversal's narration names the entry it cancels by its number, not its identifier", () => {
    const narration = `Reversal of ${original}: Entered twice by mistake`;
    expect(plainNarration(narration, reversal, links, number)).toBe(
      "Reversal of No. 18: Entered twice by mistake",
    );
  });

  test("any other narration is left as it is", () => {
    expect(plainNarration("Coworking, March", reversal, links, number)).toBe("Coworking, March");
    // The original is not a reversal: its narration is its own.
    expect(plainNarration(`Reversal of ${original}: x`, original, links, number)).toBe(
      `Reversal of ${original}: x`,
    );
    // Without the other entry's number there is nothing better to say.
    const bare: RegisterCorrection[] = [
      { originalJournalId: original, correctionJournalId: reversal },
    ];
    expect(plainNarration(`Reversal of ${original}: x`, reversal, bare, number)).toBe(
      `Reversal of ${original}: x`,
    );
  });
});

describe("a side of an entry is a short list", () => {
  const more = (count: number) => `${count} more`;
  test("names up to the limit and says how many more", () => {
    expect(sideText(["A", "B", "C"], 3, more)).toBe("A, B, C");
    expect(sideText(["A", "B", "C", "D", "E"], 3, more)).toBe("A, B, C, 2 more");
    expect(sideText([], 3, more)).toBe("");
  });
});

describe("server-mode register filter chips and selection counts", () => {
  test("derives active non-search filter entries from server props", () => {
    expect(
      serverRegisterFilters({ from: "", to: "", accountId: "", status: "", type: "" }),
    ).toEqual([]);
    expect(
      serverRegisterFilters({
        from: "2026-01-01",
        to: "2026-01-31",
        accountId: "6200",
        type: "bank",
        status: "Posted",
      }),
    ).toEqual([
      { id: "isoDate", value: ["2026-01-01", "2026-01-31"] },
      { id: "accounts", value: ["6200"] },
      { id: "type", value: "bank" },
      { id: "status", value: "Posted" },
    ]);
  });

  test("omits outside-filter count when zero or across multiple server pages, and counts accurately otherwise", () => {
    expect(outsideFilterSelectionCount(["e1", "e2"], ["e1", "e2"])).toBe(0);
    expect(outsideFilterSelectionCount(["e1", "e2", "e3"], ["e1"])).toBe(2);
    // Single-page server response: all matches are visible, so excluded selections are known.
    expect(outsideFilterSelectionCount(["e1", "e2"], ["e1"], { page: 1, count: 1 })).toBe(1);
    expect(outsideFilterSelectionCount(["e1"], [], { page: 1, count: 0 })).toBe(1);
    // Multi-page server response: rows on other pages are not reported as outside current filters.
    expect(outsideFilterSelectionCount(["e1", "e2"], ["e1"], { page: 1, count: 20 })).toBe(0);
    expect(outsideFilterSelectionCount(["e1", "e2"], ["e2"], { page: 2, count: 2 })).toBe(0);
  });
});
