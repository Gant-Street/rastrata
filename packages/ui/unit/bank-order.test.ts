import { expect, test } from "bun:test";
import {
  accountMarkOf,
  bankTileKey,
  groupBankTilesByType,
  hiddenBankTileCount,
  sortBankTilesByType,
  visibleBankTiles,
  wideTileColumns,
} from "../src/ingest/bank-order";
import type { BankTileData } from "../src/ingest/bank-tile-types";

const tile = (
  patch: Partial<BankTileData> & Pick<BankTileData, "name" | "kind">,
): BankTileData => ({
  accountId: patch.accountId ?? patch.name.toLowerCase().replace(/\s+/g, "-"),
  code: patch.code ?? "1000",
  bookBalance: "0.00",
  toReview: 0,
  imported: false,
  ...patch,
});

test("accountMarkOf assigns Swiss Polarity marks automatically from kind and account name", () => {
  expect(accountMarkOf({ kind: "bank", name: "Checking Account 0730" })).toEqual({
    variant: "cash",
    glyph: "bank",
  });
  expect(accountMarkOf({ kind: "bank", name: "Reserve Account 0960" })).toEqual({
    variant: "reserve",
    glyph: "vault",
  });
  expect(accountMarkOf({ kind: "bank", name: "Ramp Investment FMCD" })).toEqual({
    variant: "reserve",
    glyph: "vault",
  });
  expect(accountMarkOf({ kind: "bank", name: "Business savings" })).toEqual({
    variant: "reserve",
    glyph: "vault",
  });
  expect(accountMarkOf({ kind: "card", name: "United Club Business 5134" })).toEqual({
    variant: "card",
    glyph: "card",
  });
  expect(accountMarkOf({ kind: "card", name: "Ramp Card" })).toEqual({
    variant: "card",
    glyph: "ramp",
  });
  expect(accountMarkOf({ kind: "stripe", name: "Stripe" })).toEqual({
    variant: "stripe",
    glyph: "stripe",
  });
});

test("sortBankTilesByType orders bank -> card -> stripe with active balances first inside each type", () => {
  const input: BankTileData[] = [
    tile({ kind: "stripe", name: "Stripe", code: "1100", bookBalance: "2070.84" }),
    tile({ kind: "card", name: "United", code: "2000", bookBalance: "-5.20" }),
    tile({ kind: "bank", name: "Zero Checking", code: "1000", bookBalance: "0.00" }),
    tile({ kind: "card", name: "E. LAWSON", code: "2010", bookBalance: "-4280.98" }),
    tile({ kind: "bank", name: "Checking 0730", code: "1010", bookBalance: "3591.85" }),
    tile({ kind: "bank", name: "Ramp Investment FMCD", code: "1040", bookBalance: "34483.87" }),
    tile({ kind: "card", name: "Ramp Card", code: "2020", bookBalance: "-118.43" }),
  ];

  expect(sortBankTilesByType(input).map((t) => t.name)).toEqual([
    "Ramp Investment FMCD",
    "Checking 0730",
    "Zero Checking",
    "E. LAWSON",
    "Ramp Card",
    "United",
    "Stripe",
  ]);
});

test("groupBankTilesByType computes exact normal-balance subtotals per type", () => {
  const groups = groupBankTilesByType([
    tile({ kind: "bank", name: "Checking", code: "1000", bookBalance: "3591.85" }),
    tile({ kind: "bank", name: "Treasury", code: "1010", bookBalance: "34483.87" }),
    tile({ kind: "card", name: "Card A", code: "2000", bookBalance: "-4280.98" }),
    tile({ kind: "card", name: "Card B", code: "2010", bookBalance: "-118.43" }),
    tile({ kind: "card", name: "Card C", code: "2020", bookBalance: "-5.20" }),
    tile({
      kind: "stripe",
      name: "Stripe",
      code: "",
      bookBalance: null,
      connection: { kind: "stripe", state: "not_connected" },
    }),
  ]);

  expect(groups.map((g) => ({ id: g.id, count: g.tiles.length, total: g.total }))).toEqual([
    { id: "bank", count: 2, total: "38075.72" },
    { id: "card", count: 3, total: "4404.61" },
    { id: "stripe", count: 1, total: null },
  ]);
});

test("visibleBankTiles and hiddenBankTileCount handle per-account Show/hide, stale keys, and never hide every account", () => {
  const checking = tile({
    accountId: "acc_1",
    kind: "bank",
    name: "Checking",
    bookBalance: "100.00",
  });
  const reserve = tile({
    accountId: "acc_2",
    kind: "bank",
    name: "Reserve",
    bookBalance: "0.00",
  });
  const card = tile({
    accountId: "acc_3",
    kind: "card",
    name: "Backup Card",
    bookBalance: "-5.20",
  });
  const stripe = tile({
    accountId: "",
    kind: "stripe",
    name: "Stripe",
    bookBalance: "50.00",
  });
  const all = [checking, reserve, card, stripe];

  expect(bankTileKey(checking)).toBe("acc_1");
  expect(bankTileKey(stripe)).toBe("stripe");

  // Default: empty hidden set shows all open accounts including $0.00 ones.
  expect(visibleBankTiles(all, new Set()).map((t) => t.name)).toEqual([
    "Checking",
    "Reserve",
    "Backup Card",
    "Stripe",
  ]);
  expect(hiddenBankTileCount(all, new Set())).toBe(0);

  // Hiding specific accounts works regardless of balance, and ignores stale keys for closed accounts.
  const hidden = new Set(["acc_2", "acc_3", "acc_closed_stale"]);
  expect(visibleBankTiles(all, hidden).map((t) => t.name)).toEqual(["Checking", "Stripe"]);
  expect(hiddenBankTileCount(all, hidden)).toBe(2);

  // Safety net: if every open account is in hidden, fall back to showing all so Home never empties.
  const allHidden = new Set(["acc_1", "acc_2", "acc_3", "stripe"]);
  expect(visibleBankTiles(all, allHidden)).toHaveLength(4);
  expect(hiddenBankTileCount(all, allHidden)).toBe(0);
});

test("wideTileColumns chooses balanced grid widths", () => {
  expect(wideTileColumns(1)).toBe(1);
  expect(wideTileColumns(2)).toBe(2);
  expect(wideTileColumns(3)).toBe(3);
  expect(wideTileColumns(4)).toBe(4);
  expect(wideTileColumns(5)).toBe(3);
  expect(wideTileColumns(6)).toBe(3);
  expect(wideTileColumns(7)).toBe(4);
  expect(wideTileColumns(8)).toBe(4);
  expect(wideTileColumns(9)).toBe(3);
});
