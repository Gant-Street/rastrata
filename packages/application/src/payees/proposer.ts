/** A payee's category, as a suggestion for its transactions waiting for review.
 *
 * A payee can carry a category, as QuickBooks Online's vendors carry one: "Blue Bottle Coffee is always
 * Meals" said once, on the payee, instead of as a rule. It is the owner's own standing choice, so its
 * suggestion is counted with rules and matches (Accept N, `inbox.accept` by filter), never as a guess.
 *
 * Where it stands, in the order a transaction is offered what it could be:
 *
 * 1. a match: an entry already in the books, a transfer between the owner's own accounts, a payout, a
 *    duplicate. The Inbox asks this proposer only for a line none of those, and no rule, has spoken for
 *    (its registration yields to rules and matches), so a transfer or a matched entry never takes a
 *    payee's category;
 * 2. a rule. A line a rule decides is left alone here even when that rule cannot be applied (its account
 *    closed since): a rule is the owner's word about the line and the payee's category does not speak
 *    over it, as the starter list does not;
 * 3. the payee's category: this;
 * 4. a guess, learned from the book's history or from what a merchant usually is. A guess may still be
 *    listed under it, as one is under a rule's suggestion.
 *
 * Which payee a line is: the one the report by payee would give it, by the same matcher (payees/match.ts)
 * over every payee's words, retired ones too. The line's counterparty is tried first, then its
 * description; the longest words win and two payees whose words match equally give the line to neither,
 * so a tie is never a category. A bank line only, on an account in the books, in the book's currency, for
 * an amount; a line booked with its payout is never asked. The category must be open on the line's date,
 * take postings and not be the line's own account, or nothing is suggested. Money in and money out both
 * take it: a refund from the payee goes back to the same category, which is where it belongs.
 *
 * Pure and deterministic; it suggests only. */
import type { IngestItem, Proposal, ProposalContext, Proposer } from "../ingest-types.ts";
import { formatMoney, isMoney, parseMoney } from "../money.ts";
import { compileMatcher } from "./match.ts";

export const PAYEE_PROPOSER = "payees";

/** The version of how a category is suggested. It is part of the proposer's revision, so a change here
 * makes the Inbox suggest again for the lines still open. */
export const PAYEE_PROPOSER_LOGIC = 1;

/** What the proposer is given of each payee. */
export interface PayeeForProposer {
  readonly id: string;
  readonly name: string;
  readonly words: readonly string[];
  readonly categoryAccountId: string | null;
}

export interface PayeeProposerOptions {
  /** True when a rule decides the line, whether or not the rule can be applied. */
  readonly decidedByRule?: (item: IngestItem) => boolean;
}

/** The sentence that says where the suggestion came from, the one a person reads under the category. */
export const payeeReason = (name: string): string => `The payee “${name}” has this category.`;

export function createPayeeProposer(
  payees: readonly PayeeForProposer[],
  options: PayeeProposerOptions = {},
): Proposer {
  const categorised = payees.filter(
    (payee) => payee.categoryAccountId !== null && payee.words.length > 0,
  );
  if (categorised.length === 0) return { name: PAYEE_PROPOSER, propose: () => [] };
  // Every payee's words, not only those with a category: a longer key of another payee wins the line, and
  // equal keys of two payees give it to neither, exactly as the report decides.
  const matcher = compileMatcher(payees.map((payee) => ({ id: payee.id, keys: payee.words })));
  const byId = new Map(payees.map((payee) => [payee.id, payee]));
  return {
    name: PAYEE_PROPOSER,
    propose(item: IngestItem, context: ProposalContext): readonly Proposal[] {
      const line = item.line;
      if (line.kind !== "bankLine" || item.ledgerAccountId === null) return [];
      if (item.status !== "new" && item.status !== "proposed") return [];
      if (item.flags?.includes("foreign_currency") || !isMoney(line.amount)) return [];
      const cents = parseMoney(line.amount);
      if (cents === 0n) return [];
      const found = matcher.match([line.counterparty ?? "", line.description]);
      if (found.kind !== "vendor") return [];
      const payee = byId.get(found.vendorId);
      const categoryId = payee?.categoryAccountId ?? null;
      if (!payee || categoryId === null) return [];
      const account = context.accounts.find((entry) => entry.id === categoryId);
      if (
        !account ||
        account.id === item.ledgerAccountId ||
        account.postingAllowed === false ||
        (account.openedOn !== undefined && line.postedOn < account.openedOn) ||
        (account.closedOn !== null && line.postedOn > account.closedOn)
      )
        return [];
      if (options.decidedByRule?.(item) === true) return [];
      return [
        {
          proposer: `payee:${payee.id}`,
          kind: "categorize",
          confidence: 1,
          reasons: [
            payeeReason(payee.name),
            `Found by “${found.key}”`,
            `Booked to ${account.code} ${account.name}`,
          ],
          legs: [
            { accountId: item.ledgerAccountId, amount: formatMoney(cents) },
            { accountId: account.id, amount: formatMoney(-cents) },
          ],
        },
      ];
    },
  };
}
