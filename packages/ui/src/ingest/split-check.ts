import { centsToMoney, formatMoney, moneyToCents } from "../format";
import { parseAmount } from "./cents";
import { words } from "./words";

export interface SplitPart {
  readonly accountId: string;
  /** As typed. Read with `parseAmount`: never converted to a number. */
  readonly amount: string;
}

export type SplitCheck =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly problem: "amount" | "account" | "over" | "under";
      readonly message: string;
    };

/** Whether the parts add up to the line exactly. Every amount is read as whole cents; a third
 * decimal is refused, not rounded. `left` is what is still to assign (negative when over). */
export function checkSplit(
  total: string,
  parts: readonly SplitPart[],
): SplitCheck & { readonly left: string } {
  const whole = moneyToCents(total);
  let sum = 0n;
  let bad = false;
  let missing = false;
  for (const part of parts) {
    const cents = parseAmount(part.amount);
    if (cents === null || cents <= 0n) bad = true;
    else sum += cents;
    if (part.accountId === "") missing = true;
  }
  const left = whole - sum;
  const shown = centsToMoney(left);
  if (bad) return { ok: false, problem: "amount", message: words.splitBad, left: shown };
  if (missing)
    return { ok: false, problem: "account", message: words.splitNeedAccount, left: shown };
  if (left < 0n)
    return {
      ok: false,
      problem: "over",
      message: words.splitOver(formatMoney(centsToMoney(-left))),
      left: shown,
    };
  if (left > 0n)
    return {
      ok: false,
      problem: "under",
      message: words.splitUnder(formatMoney(shown)),
      left: shown,
    };
  return { ok: true, left: shown };
}

/** What is wrong with one part's amount as typed: nothing while it is empty (it is not done yet), and a
 * sentence when it is not an amount with at most two decimals or is not more than zero. */
export function partFault(amount: string): string | undefined {
  if (amount.trim() === "") return undefined;
  const cents = parseAmount(amount);
  return cents === null || cents <= 0n ? words.splitAmountBad : undefined;
}

/** What the editor says under the parts, if anything: nothing before a part is begun, nothing while an
 * amount is marked wrong on its own field, then how far the parts are from the transaction, then a part
 * with no amount or no category. */
export function splitSaid(total: string, parts: readonly SplitPart[]): string | undefined {
  const begun = parts.some((part) => part.amount.trim() !== "" || part.accountId !== "");
  if (!begun) return undefined;
  if (parts.some((part) => partFault(part.amount) !== undefined)) return undefined;
  const check = checkSplit(total, parts);
  if (check.ok) return undefined;
  const left = moneyToCents(check.left);
  if (left < 0n) return words.splitOver(formatMoney(centsToMoney(-left)));
  if (left > 0n) return words.splitUnder(formatMoney(check.left));
  if (parts.some((part) => part.amount.trim() === "")) return words.splitEmptyPart;
  return check.message;
}
