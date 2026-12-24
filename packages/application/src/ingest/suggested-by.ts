/** Which suggestions come from a rule or a match, and which are guesses.
 *
 * A rule decides a line because the owner (or an agent they approved) wrote the rule. A payee's category
 * (`payee:<id>`, payees/proposer.ts) is the owner's own standing choice too, and is counted with rules:
 * it is suggested only where no rule and no match speaks for the line. A match is the
 * line's own record found elsewhere in the books: an entry already booked (`journal-match`), the
 * other side of a transfer between the owner's own accounts (`transfer`), or a payout the provider itself reported (`stripe`, `plugin:<id>`, and any
 * suggestion of kind `event`, booked from the provider's own identifiers, with the bank deposit it
 * pairs with). Each is found by the matchers in ingest/match.ts and the provider lanes, never
 * learned.
 *
 * A guess is anything else: a category learned from how similar lines were booked (`classifier`), a
 * category common merchants usually are (`starter`), a line that looks like one another source brought in
 * (`duplicate`), and any proposer this list does not name. A look-alike is a guess because all it has is the
 * same amount, a few days and a word in common, which two real purchases have as well (two taxis in a week,
 * one subscription on two cards), and what accepting it does is take the line out of the books.
 * Accepting in bulk takes rules and matches only; a guess waits until a person accepts it on its own
 * line, or the caller says to take guesses too. */

/** The proposers whose suggestions are matches, besides any whose suggestion is a match. */
const MATCHERS: ReadonlySet<string> = new Set(["journal-match", "transfer", "stripe"]);

/** Whether a suggestion comes from a rule or a match, rather than a guess. */
export function isRuleOrMatch(suggestion: {
  readonly proposer: string;
  readonly kind: string;
}): boolean {
  return (
    suggestion.kind === "match" ||
    suggestion.kind === "event" ||
    suggestion.proposer.startsWith("rule:") ||
    suggestion.proposer.startsWith("payee:") ||
    suggestion.proposer.startsWith("plugin:") ||
    MATCHERS.has(suggestion.proposer)
  );
}

/** Whether a suggestion is that another source already brought the line in, so that booking it may count it twice. */
export const isLookAlike = (suggestion: { readonly proposer: string }): boolean =>
  suggestion.proposer === "duplicate";

/** The same test in SQL, over a row of `app_ingest_proposals` with the given alias. It holds no text
 * from a line or a request: the names are this file's own. */
export function ruleOrMatchSql(alias: string): string {
  const names = [...MATCHERS].map((name) => `'${name}'`).join(", ");
  return `(${alias}.kind IN ('match', 'event') OR ${alias}.proposer LIKE 'rule:%' OR ${alias}.proposer LIKE 'payee:%' OR ${alias}.proposer LIKE 'plugin:%' OR ${alias}.proposer IN (${names}))`;
}
