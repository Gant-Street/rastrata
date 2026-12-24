/** Reading aids for the lines of a statement. Showing an amount is the shared formatter's job
 * (`../format`); this only works on the wire text, so nothing here can round. */

import { transactionName } from "../entries/display";

export const withoutSign = (amount: string): string =>
  amount.startsWith("-") ? amount.slice(1) : amount;

/** What a person reads for a line: the name the books give its entry, or its description without Stripe's ids. */
export const lineName = (line: {
  readonly description: string;
  readonly name?: string | undefined;
}): string => transactionName(line.description, line.name);

/** Does a typed search match a line? Text matches what the line reads as, or its stored description, anywhere;
 * digits match the start of the amount, so "40" and "40.1" narrow down to "40.10" as the person types. */
export function lineMatches(
  line: { description: string; name?: string | undefined; amount: string },
  query: string,
): boolean {
  const text = query.trim().toLowerCase();
  if (!text) return true;
  if (lineName(line).toLowerCase().includes(text)) return true;
  if (line.description.toLowerCase().includes(text)) return true;
  const digits = text.replace(/[$,\s]/g, "").replace(/^[-+]/, "");
  return /^\d+(\.\d*)?$/.test(digits) && withoutSign(line.amount).startsWith(digits);
}
