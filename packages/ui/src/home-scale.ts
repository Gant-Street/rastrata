/** The scale of "Money in and out": where the top of the plot is, the lines across it, and how tall
 * each bar stands. Pure and exact: integer cents in a bigint, so a bar is never drawn from a rounded
 * figure, and the scale is the one place a figure is rounded (up, to an easy number). */
import { moneyToCents } from "./format";

/** The plot is cut in four, so its lines read 0, a quarter, half, three quarters and the top. */
export const SCALE_STEPS = 4;

/** The easy steps between two lines, in tenths of a power of ten: 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 and 10.
 * Close enough together that the tallest bar fills at least three fifths of the plot. */
const EASY_TENTHS = [10n, 15n, 20n, 25n, 30n, 40n, 50n, 60n, 80n, 100n] as const;

/** The step between two lines of the grid for the tallest bar, in cents: an easy, whole number of
 * dollars, and four of them reach at or above the bar. Nothing to draw has a step of one dollar. */
export function niceStep(cents: bigint): bigint {
  const units = (cents + 99n) / 100n;
  if (units <= 0n) return 100n;
  const least = (units + BigInt(SCALE_STEPS) - 1n) / BigInt(SCALE_STEPS);
  const magnitude = 10n ** BigInt(String(least).length - 1);
  for (const tenths of EASY_TENTHS) {
    const scaled = tenths * magnitude;
    // A step of a dollar and a half is not a whole dollar: the lines are labelled in whole dollars.
    if (scaled % 10n !== 0n) continue;
    if (scaled / 10n >= least) return (scaled / 10n) * 100n;
  }
  return 10n * magnitude * 100n;
}

/** The top of the scale for the tallest bar, in cents: four easy steps. */
export function niceTop(cents: bigint): bigint {
  return niceStep(cents) * BigInt(SCALE_STEPS);
}

/** The lines of the grid for a top, from zero up, in cents: five of them, each a whole dollar. */
export function scaleLines(top: bigint): readonly bigint[] {
  const steps = BigInt(SCALE_STEPS);
  return Array.from({ length: SCALE_STEPS + 1 }, (_, index) => (top * BigInt(index)) / steps);
}

/** How tall a bar is, as a share of the plot, in percent to one decimal. A negative or missing amount
 * has no bar: the table says what it was. */
export function barHeight(amount: string | null, top: bigint): number {
  if (amount === null) return 0;
  const cents = moneyToCents(amount);
  if (cents <= 0n) return 0;
  const tenths = (cents * 1000n) / top;
  return Number(tenths > 1000n ? 1000n : tenths) / 10;
}

/** The largest figure in the months, in cents; negative figures draw nothing and so count for nothing. */
export function tallest(
  months: readonly { readonly income: string | null; readonly expenses: string | null }[],
): bigint {
  let most = 0n;
  for (const month of months)
    for (const amount of [month.income, month.expenses]) {
      if (amount === null) continue;
      const cents = moneyToCents(amount);
      if (cents > most) most = cents;
    }
  return most;
}
