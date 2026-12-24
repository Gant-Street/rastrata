/** Money in whose bank text names Stripe and a transfer or a payout, in one field (the description or the
 * counterparty, each read on its own): what the book counts for `inbox.summary`'s connectStripe, with the starter
 * rule's words (`packages/application/src/rules/starter/merchants.ts`, "stripe + transfer|stripe + payout"). */
export function looksLikeStripePayout(line: {
  readonly amount: string;
  readonly description: string;
  readonly counterparty?: string;
}): boolean {
  if (line.amount.trim().startsWith("-") || Number(line.amount) === 0) return false;
  return [line.description, line.counterparty ?? ""].some((field) => {
    const text = field.toLowerCase();
    return /\bstripe\b/.test(text) && /\b(transfer|payout)\b/.test(text);
  });
}

/** Connecting Stripe, offered on a deposit that looks like a Stripe payout while the book says Stripe is not
 * connected: where to connect it, and Not now, which the book keeps so nothing offers it again. */
export interface StripeNudge {
  readonly href: string;
  readonly onNotNow: () => void;
}
