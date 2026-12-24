/** Which suggestions "Accept N" and an accept by filter take: rules, payees' categories and matches, never
 * a guess. The
 * test in TypeScript and the one in SQL say the same, and the browser's copy
 * (packages/ui/src/ingest/category.ts, fromRuleOrMatch) is checked against the same cases. */
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { isRuleOrMatch, ruleOrMatchSql } from "../src/ingest/suggested-by.ts";

const CASES: readonly [string, string, boolean][] = [
  ["rule:42", "categorize", true],
  ["payee:pay_7", "categorize", true],
  ["payees", "categorize", false],
  ["payee", "categorize", false],
  ["journal-match", "match", true],
  ["transfer", "transfer", true],
  ["duplicate", "exclude", false],
  ["stripe", "categorize", true],
  ["stripe", "event", true],
  ["plugin:shopify", "categorize", true],
  ["example.provider", "event", true],
  ["classifier", "categorize", false],
  ["starter", "categorize", false],
  ["rules", "categorize", false],
  ["rule", "categorize", false],
  ["something-new", "categorize", false],
  ["transfers", "transfer", false],
];

test("a rule, a payee's category, a match or a provider's payout is taken; a guess and anything unnamed waits", () => {
  const db = new Database(":memory:");
  db.run("CREATE TABLE p (proposer TEXT NOT NULL, kind TEXT NOT NULL)");
  for (const [proposer, kind, taken] of CASES) {
    expect(isRuleOrMatch({ proposer, kind }), `${proposer} ${kind}`).toBe(taken);
    db.run("DELETE FROM p");
    db.run("INSERT INTO p VALUES (?, ?)", [proposer, kind]);
    const row = db.query(`SELECT ${ruleOrMatchSql("p")} AS taken FROM p`).get() as {
      taken: number;
    };
    expect(row.taken === 1, `SQL: ${proposer} ${kind}`).toBe(taken);
  }
});
