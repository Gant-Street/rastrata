import type { AccountTagMap } from "../account-tags.ts";

/** Stripe reads as one place (ruling of 2026-12-11). The books keep two accounts for it, the Stripe balance and the
 * payouts on their way to the bank, and nothing about them is merged, renamed or moved. A statement only lists the
 * second as a detail line under the first: right after it, marked `detailOf` with the first's account id, each line
 * keeping its own figure. The key is the role key a detail's account carries; the value, the role key of the account
 * it is listed under. Packages/ui's chart folds the same pair (`DETAIL_ROLE_KEYS` in chart-logic.ts). */
export const DETAIL_ROLE_KEYS: Readonly<Record<string, string>> = {
  "payouts.in-transit": "stripe.balance",
};

/** Which account each detail is listed under, by account id, from the role keys in force on `asOf`. A pair is only
 * placed when exactly one of the accounts reads each key, so nothing is guessed. Without tags, nothing is placed. */
export function detailPlaces(
  accountIds: readonly string[],
  tags: AccountTagMap | undefined,
  asOf: string,
): ReadonlyMap<string, string> {
  const places = new Map<string, string>();
  if (!tags) return places;
  const holders = new Map<string, string[]>();
  for (const id of accountIds) {
    const key = tags.tagsFor(id, asOf).roleKey;
    if (key !== undefined) holders.set(key, [...(holders.get(key) ?? []), id]);
  }
  for (const [detailKey, placeKey] of Object.entries(DETAIL_ROLE_KEYS)) {
    const [detail, ...moreDetails] = holders.get(detailKey) ?? [];
    const [place, ...morePlaces] = holders.get(placeKey) ?? [];
    if (detail && place && detail !== place && moreDetails.length === 0 && morePlaces.length === 0)
      places.set(detail, place);
  }
  return places;
}

/** `rows` in the order a statement reads them: every detail whose place is among the rows right after it, and every
 * other row where it was. A detail whose place is not listed, or is itself a detail, stays where it is. */
export function placeDetailRows<T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
  placeOf: (row: T) => string | undefined,
): T[] {
  const byKey = new Map(rows.map((row) => [keyOf(row), row]));
  const listedUnder = (row: T): string | undefined => {
    const place = placeOf(row);
    if (place === undefined || place === keyOf(row)) return undefined;
    const found = byKey.get(place);
    return found !== undefined && placeOf(found) === undefined ? place : undefined;
  };
  const details = new Map<string, T[]>();
  for (const row of rows) {
    const place = listedUnder(row);
    if (place !== undefined) details.set(place, [...(details.get(place) ?? []), row]);
  }
  const placed: T[] = [];
  for (const row of rows) {
    if (listedUnder(row) !== undefined) continue;
    placed.push(row, ...(details.get(keyOf(row)) ?? []));
  }
  return placed;
}
