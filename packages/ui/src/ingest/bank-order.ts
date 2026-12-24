import { compareCodes, normalBalance } from "../chart/chart-logic";
import type { BankTileData } from "./bank-tile-types";

export type BankKindGroupId = BankTileData["kind"];
export type AccountMarkVariant = "cash" | "reserve" | "card" | "stripe";
export type AccountMarkGlyph = "bank" | "vault" | "card" | "ramp" | "stripe";

const RESERVE_NAME =
  /\b(reserve|savings?|treasury|invest(?:ment)?|fmcd|vault|money\s*market|cd)\b/i;
const RAMP_NAME = /\bramp\b/i;

/** Classify a bank, card, or payment account into its Swiss Polarity surface variant and glyph.
 * Cash/checking/reserve/payments sit on solid ink; credit cards sit on a framed paper cell with a
 * solid top card-band so cash and debt are immediately distinct within Rastrata's 5-color palette. */
export function accountMarkOf(tile: Pick<BankTileData, "kind" | "name">): {
  readonly variant: AccountMarkVariant;
  readonly glyph: AccountMarkGlyph;
} {
  if (tile.kind === "stripe") return { variant: "stripe", glyph: "stripe" };
  if (tile.kind === "card") {
    return {
      variant: "card",
      glyph: RAMP_NAME.test(tile.name) ? "ramp" : "card",
    };
  }
  if (RESERVE_NAME.test(tile.name)) {
    return { variant: "reserve", glyph: "vault" };
  }
  return { variant: "cash", glyph: "bank" };
}

/** Display order of bank/card account types: Cash and banks, then Credit cards, then Payments. */
export const BANK_KIND_ORDER: readonly BankKindGroupId[] = ["bank", "card", "stripe"];

const KIND_RANK: Readonly<Record<BankKindGroupId, number>> = {
  bank: 0,
  card: 1,
  stripe: 2,
};

/** Parse a signed two-place decimal string into exact integer cents (BigInt) for sorting & sums. */
function toCents(value: string | null | undefined): bigint {
  if (!value) return 0n;
  const trimmed = value.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2})\d*)?$/.exec(trimmed);
  if (!match) return 0n;
  const sign = match[1] === "-" ? -1n : 1n;
  const whole = BigInt(match[2] ?? "0");
  const frac = BigInt((match[3] ?? "").padEnd(2, "0"));
  return sign * (whole * 100n + frac);
}

function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/** Format exact integer cents back to Rastrata's canonical two-place decimal string. */
function fromCents(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

/** Stable identifier for a bank, card, or payment account across renames and setup stages. */
export const bankTileKey = (tile: Pick<BankTileData, "kind" | "accountId">): string =>
  tile.kind === "stripe" ? "stripe" : tile.accountId;

/** Sort bank, card, and payment accounts by type (`bank` → `card` → `stripe`). Within each type,
 * accounts with non-zero balances lead (largest magnitude first), followed by code and name order. */
export function sortBankTilesByType(tiles: readonly BankTileData[]): BankTileData[] {
  return [...tiles].sort((left, right) => {
    const byKind = KIND_RANK[left.kind] - KIND_RANK[right.kind];
    if (byKind !== 0) return byKind;
    const leftAbs = absBigInt(toCents(left.bookBalance));
    const rightAbs = absBigInt(toCents(right.bookBalance));
    const leftHas = leftAbs > 0n ? 0 : 1;
    const rightHas = rightAbs > 0n ? 0 : 1;
    if (leftHas !== rightHas) return leftHas - rightHas;
    if (leftAbs !== rightAbs) return rightAbs > leftAbs ? 1 : -1;
    const byCode = compareCodes(left.code, right.code);
    if (byCode !== 0) return byCode;
    return left.name.localeCompare(right.name, "en");
  });
}

/** Filter accounts for Home according to the person's explicit per-account hidden set. Every open
 * account shows by default; if hiding would leave zero accounts visible (for instance after a
 * previously visible account is closed), every account stays visible so Home never empties itself. */
export function visibleBankTiles(
  tiles: readonly BankTileData[],
  hiddenKeys: ReadonlySet<string>,
): BankTileData[] {
  const sorted = sortBankTilesByType(tiles);
  if (hiddenKeys.size === 0) return sorted;
  const shown = sorted.filter((tile) => !hiddenKeys.has(bankTileKey(tile)));
  return shown.length > 0 ? shown : sorted;
}

/** How many of the current open accounts are hidden from Home (ignoring stale keys for closed or
 * removed accounts, and returning 0 if the safety net is keeping all accounts visible). */
export function hiddenBankTileCount(
  tiles: readonly BankTileData[],
  hiddenKeys: ReadonlySet<string>,
): number {
  if (hiddenKeys.size === 0 || tiles.length === 0) return 0;
  const hidden = tiles.filter((tile) => hiddenKeys.has(bankTileKey(tile))).length;
  return hidden < tiles.length ? hidden : 0;
}

export interface BankTileGroup {
  readonly id: BankKindGroupId;
  readonly tiles: readonly BankTileData[];
  /** Normal-balance sum of all accounts in the group that hold a balance, or null if none do. */
  readonly total: string | null;
}

/** Group bank, card, and payment accounts by type with exact normal-balance subtotals. */
export function groupBankTilesByType(tiles: readonly BankTileData[]): BankTileGroup[] {
  const sorted = sortBankTilesByType(tiles);
  return BANK_KIND_ORDER.flatMap((id) => {
    const own = sorted.filter((tile) => tile.kind === id);
    if (own.length === 0) return [];
    const priced = own.filter((tile) => tile.bookBalance !== null);
    let total: string | null = null;
    if (priced.length > 0) {
      let sum = 0n;
      for (const tile of priced) {
        const shown = normalBalance(
          tile.bookBalance as string,
          id === "card" ? "liability" : "asset",
        );
        sum += toCents(shown);
      }
      total = fromCents(sum);
    }
    return [{ id, tiles: own, total }];
  });
}

/** Balanced column count for Home's account tile band at wide viewports: 6 or 9 accounts form
 * complete 3-column rows instead of leaving orphan cells, while 4, 7, and 8 keep 4 columns. */
export function wideTileColumns(count: number): number {
  if (count <= 1) return 1;
  if (count === 2) return 2;
  if (count === 3 || count === 5 || count === 6 || count === 9) return 3;
  return 4;
}
