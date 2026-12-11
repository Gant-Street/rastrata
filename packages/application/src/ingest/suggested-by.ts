/** Which suggestions come from a rule or a match, and which are guesses.
 *
 * A rule decides a line because the owner (or an agent they approved) wrote the rule. A match is the
 * line's own record found elsewhere in the books: an entry already booked (`journal-match`), the
 * other side of a transfer between the owner's own accounts (`transfer`), the same line from another
 * source (`duplicate`), or a payout the provider itself reported (`stripe`, `plugin:<id>`, and any
 * suggestion of kind `event`, booked from the provider's own identifiers, with the bank deposit it
 * pairs with). Each is found by the matchers in ingest/match.ts and the provider lanes, never
 * learned.
 *
 * A guess is anything else: a category learned from how similar lines were booked (`classifier`), a
 * category common merchants usually are (`starter`), and any proposer this list does not name.
 * Accepting in bulk takes rules and matches only; a guess waits until a person accepts it on its own
 * line, or the caller says to take guesses too. */

/** The proposers whose suggestions are matches, besides any whose suggestion is a match. */
const MATCHERS: ReadonlySet<string> = new Set(["journal-match", "transfer", "duplicate", "stripe"]);

/** Whether a suggestion comes from a rule or a match, rather than a guess. */
export function isRuleOrMatch(suggestion: {
  readonly proposer: string;
  readonly kind: string;
}): boolean {
  return (
    suggestion.kind === "match" ||
    suggestion.kind === "event" ||
    suggestion.proposer.startsWith("rule:") ||
    suggestion.proposer.startsWith("plugin:") ||
    MATCHERS.has(suggestion.proposer)
  );
}

/** The same test in SQL, over a row of `app_ingest_proposals` with the given alias. It holds no text
 * from a line or a request: the names are this file's own. */
export function ruleOrMatchSql(alias: string): string {
  const names = [...MATCHERS].map((name) => `'${name}'`).join(", ");
  return `(${alias}.kind IN ('match', 'event') OR ${alias}.proposer LIKE 'rule:%' OR ${alias}.proposer LIKE 'plugin:%' OR ${alias}.proposer IN (${names}))`;
}
