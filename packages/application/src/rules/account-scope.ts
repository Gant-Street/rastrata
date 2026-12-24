import type { RuleCondition, RuleConditionGroup, RuleDefinition } from "./types.ts";

/** A rule is limited to accounts in one place: its scope (`accountIds`, "Applies to"). The Account
 * condition ("the transaction is on") did the same job and the two could contradict each other (a
 * condition on Checking in a rule that applies only to the card matches nothing), so it is no longer
 * offered: a rule cannot gain one, and an account condition it holds cannot be changed.
 *
 * A rule saved with one keeps working. Where the condition can become the rule's scope without
 * changing a single line the rule matches, the rules lane's migration moves it there and records the
 * change in the rule's history (slices/rules/store.ts). Where it cannot (inside an "any of" group,
 * negated, contradicting the scope already set, or the only condition the rule has), the rule keeps
 * it exactly as it was: it may be removed, never changed. Pure and portable. */

export const isAccountCondition = (condition: RuleCondition): boolean =>
  condition.field === "account";

/** Whether the rule holds an account condition anywhere. */
export const hasAccountCondition = (rule: RuleDefinition): boolean =>
  rule.conditions.some(isAccountCondition) ||
  rule.groups.some((group) => group.conditions.some(isAccountCondition));

/** A condition that says "the line is on this account" and nothing else: not negated, on one id. */
const plainAccount = (condition: RuleCondition): condition is RuleCondition & { value: string } =>
  isAccountCondition(condition) &&
  condition.operator === "is" &&
  condition.negate !== true &&
  typeof condition.value === "string" &&
  condition.value !== "";

/** Every part of a list joined by "all of", or a list of one (where "any of" means the same). */
const allOf = (mode: "all" | "any", size: number): boolean => mode === "all" || size === 1;

/** The rule with its account conditions moved into its scope, when that changes nothing the rule
 * matches, or null when it would (and then the rule is kept as it is).
 *
 * A condition moves when every line the rule matches must be on that account: it is not negated, and
 * it sits in the rule's own list joined by "all of" (or in a group joined by "all of" inside it). The
 * scope becomes that account, intersected with any scope already set. Nothing moves when:
 * - two account conditions name different accounts, or the account is not in the scope already set
 *   (the rule matches nothing today, and an empty scope would mean every account);
 * - the rule books to that same account (the scope would make the rule unusable on paper, where today
 *   it only fails on the lines it matches);
 * - nothing else would be left to test (a rule needs a condition).
 * An account condition that cannot move (negated, inside "any of") stays where it is, and the ones
 * that can still move: the rule matches exactly the same lines either way. */
export function moveAccountConditions(rule: RuleDefinition): RuleDefinition | null {
  if (!hasAccountCondition(rule)) return null;
  const top = rule.conditions.length + rule.groups.length;
  if (!allOf(rule.match, top)) return null;
  const moving = new Set<string>();
  const conditions = rule.conditions.filter((condition) => {
    if (!plainAccount(condition)) return true;
    moving.add(condition.value);
    return false;
  });
  const groups: RuleConditionGroup[] = [];
  for (const group of rule.groups) {
    if (!allOf(group.mode, group.conditions.length)) {
      groups.push(group);
      continue;
    }
    const rest = group.conditions.filter((condition) => {
      if (!plainAccount(condition)) return true;
      moving.add(condition.value);
      return false;
    });
    if (rest.length > 0)
      groups.push(rest.length === group.conditions.length ? group : { ...group, conditions: rest });
  }
  if (moving.size !== 1) return null;
  const [account] = [...moving] as [string];
  if (rule.accountIds.length > 0 && !rule.accountIds.includes(account)) return null;
  const action = rule.action;
  if (
    action.accountId === account ||
    (action.allocations ?? []).some((part) => part.accountId === account)
  )
    return null;
  if (conditions.length + groups.length === 0) return null;
  return { ...rule, accountIds: [account], conditions, groups };
}

const keyOf = (condition: RuleCondition): string =>
  JSON.stringify([condition.operator, condition.value ?? null, condition.negate === true]);

/** The paths of the account conditions in `rule` that the saved rule it was edited from (`kept`) did
 * not hold: in a new rule, every one. An account condition is allowed only as it was saved, at the
 * same level (the rule's own list, or a group), and each saved one once: it can be removed, never
 * added, changed or moved. */
export function newAccountConditions(
  rule: RuleDefinition,
  kept: RuleDefinition | null | undefined,
): string[] {
  const available = (conditions: readonly RuleCondition[]) => {
    const counts = new Map<string, number>();
    for (const condition of conditions)
      if (isAccountCondition(condition))
        counts.set(keyOf(condition), (counts.get(keyOf(condition)) ?? 0) + 1);
    return counts;
  };
  const topKept = available(kept?.conditions ?? []);
  const groupKept = available((kept?.groups ?? []).flatMap((group) => group.conditions));
  const take = (counts: Map<string, number>, condition: RuleCondition): boolean => {
    const left = counts.get(keyOf(condition)) ?? 0;
    if (left === 0) return false;
    counts.set(keyOf(condition), left - 1);
    return true;
  };
  const paths: string[] = [];
  for (const [index, condition] of rule.conditions.entries())
    if (isAccountCondition(condition) && !take(topKept, condition))
      paths.push(`conditions[${index}].field`);
  for (const [at, group] of rule.groups.entries())
    for (const [index, condition] of group.conditions.entries())
      if (isAccountCondition(condition) && !take(groupKept, condition))
        paths.push(`groups[${at}].conditions[${index}].field`);
  return paths;
}
