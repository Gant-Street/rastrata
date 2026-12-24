/** What a Stripe payout is called where a person reads it: by what it carried ("Stripe payout, 4 sales") or, for
 * its bank deposit, by where the money went ("Stripe payout to Business checking"). Never by Stripe's id, which
 * stays on the line (`providerId`, its links and evidence) for agents, the CLI and the API.
 *
 * Payouts written down before they were named in words carry Stripe's id in their stored text; `storedPayout`
 * reads that text back so the books can name them when they are shown. Nothing stored is rewritten. */

/** The kinds of transaction a payout is named by, in the order they are said. Fees, adjustments and the
 * like are left out of the name: they make it longer without saying more about the payout. */
const NAMED_KINDS: readonly { category: string; one: string; many: string }[] = [
  { category: "charge", one: "sale", many: "sales" },
  { category: "refund", one: "refund", many: "refunds" },
  { category: "dispute", one: "dispute", many: "disputes" },
];

const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "a", "a and b", "a, b and c". */
function spokenList(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** A payout's name from the Stripe reporting categories of the transactions it paid out: "Stripe payout,
 * 7 sales, 1 refund and 1 dispute". One that carried none of those is named by how many transactions it
 * carried ("Stripe payout, 2 transactions"), and one with none at all is "Stripe payout". */
export function payoutName(categories: readonly string[], provider = "Stripe"): string {
  const parts = NAMED_KINDS.flatMap(({ category, one, many }) => {
    const n = categories.filter((c) => c === category).length;
    return n === 0 ? [] : [counted(n, one, many)];
  });
  if (parts.length > 0) return `${provider} payout, ${spokenList(parts)}`;
  return categories.length === 0
    ? `${provider} payout`
    : `${provider} payout, ${counted(categories.length, "transaction", "transactions")}`;
}

/** The name of a payout's bank deposit: where the money went. */
export function payoutDepositName(accountName: string, provider = "Stripe"): string {
  return `${provider} payout to ${accountName}`;
}

/** Text written down before payouts were named in words: a payout's own line or entry ("Stripe payout po_X
 * (4 transactions)"), and its bank deposit ("Stripe payout po_X deposited", or "... bank deposit" from the Stripe
 * plugin's 1.0.0). */
const STORED_PAYOUT = /^Stripe payout (po_[A-Za-z0-9_]+)(?: \(\d+ transactions?\))?$/;
const STORED_DEPOSIT = /^Stripe payout (po_[A-Za-z0-9_]+) (?:deposited|bank deposit)$/;

export type StoredPayoutText =
  | { readonly kind: "payout"; readonly payout: string }
  | { readonly kind: "deposit"; readonly payout: string };

/** Reads text written down by Stripe's id before payouts were named in words, or null for any other text
 * (including anything a person typed over it). */
export function storedPayout(text: string): StoredPayoutText | null {
  const trimmed = text.trim();
  const payout = STORED_PAYOUT.exec(trimmed);
  if (payout?.[1]) return { kind: "payout", payout: payout[1] };
  const deposit = STORED_DEPOSIT.exec(trimmed);
  if (deposit?.[1]) return { kind: "deposit", payout: deposit[1] };
  return null;
}
