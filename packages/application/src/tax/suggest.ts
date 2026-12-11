/** The tax line the book suggests for an account that has none on a form.
 *
 * A suggestion is evidence the book already holds, never a guess: the accounts of the chart template
 * for the same form, whose lines are verified against the IRS form (see chart/templates.ts), and the
 * captions of the form's own lines. An account whose name is close to one of them (the same words,
 * once words that say only "this is an expense" are set aside) is suggested that line. An income
 * account that names nothing more specific is suggested the form's gross receipts line, which is what
 * the template's Sales account feeds; one whose name says it is other income or returns is suggested
 * that line instead. An expense account that matches nothing is suggested nothing: the person chooses.
 *
 * A suggestion is only ever shown. It becomes the account's tax line when a person (or an agent with
 * the configure grant) saves it, with `accounts.setTaxLines`.
 *
 * Pure and portable: a function of the account and the form. */
import type { AccountRole } from "../contracts.ts";
import { ADD_ONS, resolveTax, TEMPLATES } from "../chart/templates.ts";
import type { TaxForm, TaxLine } from "../chart/tax-lines.ts";
import { normalizeForKey, tokens } from "../ingest/text.ts";
import type { WorksheetFormId } from "./forms.ts";

/** Words that say what kind of account it is, not what it holds. */
const GENERIC = new Set([
  "and",
  "the",
  "for",
  "from",
  "with",
  "account",
  "accounts",
  "expense",
  "expenses",
  "exp",
  "income",
  "revenue",
  "revenues",
  "general",
]);

function words(name: string): Set<string> {
  return new Set(tokens(name, 12).filter((word) => !GENERIC.has(word)));
}

/** How alike two account names are: a score from 0 to 1, by the words they share once the generic ones
 * are set aside (equal is 1; one name's words all inside the other's is 0.8 at most), and how many words
 * they share, which settles a tie. */
function closeness(a: string, b: string): { readonly score: number; readonly shared: number } {
  if (normalizeForKey(a) === normalizeForKey(b))
    return { score: 1, shared: Number.MAX_SAFE_INTEGER };
  const left = words(a);
  const right = words(b);
  if (left.size === 0 || right.size === 0) return { score: 0, shared: 0 };
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  if (shared === 0) return { score: 0, shared: 0 };
  const union = left.size + right.size - shared;
  const jaccard = shared / union;
  const contained = shared === left.size || shared === right.size;
  return { score: contained ? Math.max(jaccard, 0.8) : jaccard, shared };
}

/** 0 to 1: how alike two account names are (see `closeness`). */
export const nameScore = (a: string, b: string): number => closeness(a, b).score;

/** The least score a name needs to be suggested a line. */
const CLOSE = 0.8;

/** Words that mark income as other income, or as returns, rather than gross receipts. */
const OTHER_INCOME = new Set([
  "other",
  "interest",
  "dividend",
  "dividends",
  "gain",
  "gains",
  "misc",
  "miscellaneous",
  "royalty",
  "royalties",
]);
const RETURNS = new Set(["return", "returns", "refund", "refunds", "allowance", "allowances"]);

interface Reference {
  readonly name: string;
  readonly role: AccountRole;
  readonly line: string;
}

/** The named accounts of the template for a form, each with the line it feeds in the tax year. */
function templateReferences(form: WorksheetFormId, taxYear: number): Reference[] {
  const spec = TEMPLATES.find((template) => template.form === form);
  if (!spec) return [];
  const out: Reference[] = [];
  for (const account of [...spec.accounts, ...ADD_ONS.flatMap((addOn) => addOn.accounts)]) {
    const line = resolveTax(account.tax, form, taxYear);
    if (line) out.push({ name: account.name, role: account.role, line });
  }
  return out;
}

export interface TaxLineSuggester {
  /** The line suggested for an account of this name and role, or undefined when nothing suggests one. */
  suggest(account: { readonly name: string; readonly role: AccountRole }): string | undefined;
}

/** A suggester for one worksheet: its form, the forms it draws lines from, and the tax year. Only a
 * line of those forms that takes the account's role is ever suggested. */
export function taxLineSuggester(
  form: WorksheetFormId,
  forms: readonly TaxForm[],
  taxYear: number,
): TaxLineSuggester {
  const catalog = new Map<string, TaxLine>(
    forms.flatMap((each) => each.lines.map((line) => [line.id, line] as const)),
  );
  const takes = (lineId: string, role: AccountRole) =>
    catalog.get(lineId)?.roles.includes(role) === true;
  const references: Reference[] = [
    ...templateReferences(form, taxYear),
    // The form's own captions, for a line the template has no account for.
    ...[...catalog.values()].flatMap((line) =>
      line.roles.map((role) => ({ name: line.label, role, line: line.id })),
    ),
  ].filter((reference) => takes(reference.line, reference.role));
  const templateLine = (name: string) =>
    references.find((reference) => normalizeForKey(reference.name) === normalizeForKey(name))?.line;
  const sales = templateLine("Sales");
  const returns = templateLine("Returns and allowances");
  const other = templateLine("Other income");

  return {
    suggest(account) {
      let best: { line: string; score: number; shared: number } | undefined;
      for (const reference of references) {
        if (reference.role !== account.role) continue;
        const { score, shared } = closeness(account.name, reference.name);
        if (score < CLOSE) continue;
        // More shared words win a tie; then the first reference keeps it, and the template's own
        // accounts come before the captions.
        if (!best || score > best.score || (score === best.score && shared > best.shared))
          best = { line: reference.line, score, shared };
      }
      if (best) return best.line;
      if (account.role !== "income") return undefined;
      const said = new Set(tokens(account.name, 12));
      if ([...said].some((word) => RETURNS.has(word))) return returns;
      if ([...said].some((word) => OTHER_INCOME.has(word))) return other;
      return sales;
    },
  };
}
