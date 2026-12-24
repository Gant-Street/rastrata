/** The rules a review offers. A line the owner has booked to one account three times or more, and never to another,
 * is a question that has been answered: the rule that would answer it from now on is written here, tried against
 * the books, and offered whole, so that nobody has to think of asking for it.
 *
 * `rules.suggest` writes it and `rules.test` tries it, as the Rules screen does. One that matches a line booked
 * anywhere else is not offered: it would answer a question the owner answers in more than one way. */
import type {
  AccountList,
  ReviewLine,
  ReviewRule,
  RuleSuggestion,
  RuleTestResult,
} from "../../client-contracts.gen.ts";
import { ApplicationError } from "../../errors.ts";
import { callOperation } from "../shadow/operations.ts";
import type { SliceContext } from "../types.ts";
import { MAX_REVIEW_RULES } from "./schema.ts";

/** Twice may be chance. */
const ALWAYS = 3;
/** As far back as a test looks: a rule is held to everything the books say. */
const ALL_DAYS = 3650;

/** The one account every line like this has been booked to, when it says what the money was for. Money moved
 * between the owner's own accounts is a transfer, which has another line to be matched with. */
function settled(line: ReviewLine, purposes: ReadonlySet<string>): string | null {
  const [before, ...others] = line.earlier ?? [];
  if (!before || others.length > 0 || before.times < ALWAYS || before.accounts.length !== 1)
    return null;
  const accountId = before.accounts[0]?.accountId;
  return accountId !== undefined && purposes.has(accountId) ? accountId : null;
}

/** The rule for a line: on who was paid, or on what the line says, whichever more of the past agrees with. The same
 * merchant is named by one bank and only described by another. */
async function bestRule(
  context: SliceContext,
  line: ReviewLine,
  categoryAccountId: string,
): Promise<Pick<ReviewRule, "rule" | "times" | "itemIds"> | null> {
  const describe = (counterparty: string | undefined) =>
    callOperation<RuleSuggestion>(context, "rules.suggest", {
      description: line.description.slice(0, 1000),
      ...(counterparty ? { counterparty: counterparty.slice(0, 300) } : {}),
      amount: line.amount,
      categoryAccountId,
    });
  const named = line.counterparty ? (await describe(line.counterparty)).rule : null;
  const described = (await describe(undefined)).rule;
  let best: Pick<ReviewRule, "rule" | "times" | "itemIds"> | null = null;
  for (const candidate of [named, described]) {
    if (candidate === null) continue;
    const rule = named ? { ...candidate, name: named.name } : candidate;
    const tried = await callOperation<RuleTestResult>(context, "rules.test", {
      rule,
      days: ALL_DAYS,
      samples: 50,
    });
    const { agreed, differed, notComparable } = tried.agreement;
    if (tried.problems.length > 0 || differed + notComparable > 0 || agreed < ALWAYS) continue;
    const itemIds = tried.inbox.samples.flatMap((sample) =>
      sample.outcome === "applies" && sample.itemId !== undefined ? [sample.itemId] : [],
    );
    if (itemIds.includes(line.itemId) && agreed > (best?.times ?? 0))
      best = { rule, times: agreed, itemIds };
  }
  return best;
}

export async function rulesWorthMaking(
  context: SliceContext,
  decide: readonly ReviewLine[],
  chart: AccountList,
  nameOf: (accountId: string) => string,
): Promise<ReviewRule[]> {
  const purposes = new Set(
    chart.accounts
      .filter((row) => row.closedOn === null && !["asset", "liability"].includes(row.role))
      .map((row) => row.id),
  );
  const found: ReviewRule[] = [];
  const answered = new Set<string>();
  for (const line of decide) {
    if (found.length >= MAX_REVIEW_RULES) break;
    // A line whose text asks for care is no pattern to make a rule from.
    if (answered.has(line.itemId) || line.otherSide || line.flags) continue;
    const categoryAccountId = settled(line, purposes);
    if (categoryAccountId === null) continue;
    try {
      const best = await bestRule(context, line, categoryAccountId);
      if (best === null) continue;
      for (const itemId of best.itemIds) answered.add(itemId);
      found.push({ ...best, accountId: categoryAccountId, account: nameOf(categoryAccountId) });
    } catch (error) {
      // An offer is a kindness: a line no rule can be written for is still a line to decide.
      if (!(error instanceof ApplicationError)) throw error;
    }
  }
  return found;
}
