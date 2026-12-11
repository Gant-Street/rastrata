/** The Account condition is no longer offered: a rule is limited to accounts by its scope. A saved
 * rule whose condition can become its scope without changing a line it matches is moved there by the
 * rules lane's migration, with a revision Rastrata made; any other keeps the condition exactly as it
 * was, and it can be removed but not changed. */
import { afterEach, expect, test } from "bun:test";
import { moveAccountConditions, newAccountConditions } from "../src/rules/account-scope.ts";
import { compileRule, prepareLine } from "../src/rules/engine.ts";
import type { RuleCondition, RuleConditionGroup, RuleDefinition } from "../src/rules/types.ts";
import { validateRule } from "../src/rules/validate.ts";
import {
  appendRevision,
  MOVED_ACCOUNT_NOTE,
  rulesState,
  saveRule,
} from "../src/slices/rules/store.ts";
import {
  bankLine,
  CARD,
  CHECKING,
  contains,
  context,
  group,
  random,
  rule,
  SAVINGS,
  SOFTWARE,
} from "./fixtures/rules-kit.ts";
import {
  batchOf,
  closeFixtures,
  type Fixture,
  ingestFixture,
  type Json,
} from "./support/ingest-fixture.ts";

afterEach(() => closeFixtures());

const chart = new Map(context.accounts.map((account) => [account.id, account]));
const on = (value: string, negate = false): RuleCondition => ({
  field: "account",
  operator: "is",
  value,
  ...(negate ? { negate: true } : {}),
});
const out: RuleCondition = { field: "direction", operator: "is", value: "out" };

test("a condition every match must meet becomes the rule's scope", () => {
  expect(moveAccountConditions(rule({ conditions: [contains("github"), on(CHECKING)] }))).toEqual(
    rule({ accountIds: [CHECKING], conditions: [contains("github")] }),
  );
  // Intersected with the scope already set.
  expect(
    moveAccountConditions(
      rule({ accountIds: [CARD, CHECKING], conditions: [contains("coffee"), on(CARD)] }),
    ),
  ).toEqual(rule({ accountIds: [CARD], conditions: [contains("coffee")] }));
  // The same account twice is one account.
  expect(
    moveAccountConditions(rule({ conditions: [contains("slack"), on(CHECKING), on(CHECKING)] })),
  ).toEqual(rule({ accountIds: [CHECKING], conditions: [contains("slack")] }));
  // From an "all of" group inside an "all of" rule; a group left empty goes.
  const amount: RuleCondition = { field: "amount", operator: "range", min: "10.00" };
  expect(
    moveAccountConditions(
      rule({ conditions: [contains("zoom")], groups: [group("all", on(CHECKING), amount)] }),
    ),
  ).toEqual(
    rule({
      accountIds: [CHECKING],
      conditions: [contains("zoom")],
      groups: [group("all", amount)],
    }),
  );
  expect(
    moveAccountConditions(
      rule({ conditions: [contains("zoom")], groups: [group("any", on(CARD))] }),
    ),
  ).toEqual(rule({ accountIds: [CARD], conditions: [contains("zoom")], groups: [] }));
  // A negated one stays beside the one that moves.
  expect(
    moveAccountConditions(rule({ conditions: [contains("x"), on(CARD), on(SAVINGS, true)] })),
  ).toEqual(rule({ accountIds: [CARD], conditions: [contains("x"), on(SAVINGS, true)] }));
});

test("a condition that cannot move without changing what the rule matches stays as it is", () => {
  const kept: RuleDefinition[] = [
    // "any of": the account is one way to match, not a limit.
    rule({ match: "any", conditions: [contains("aws"), on(CARD)] }),
    rule({ conditions: [out], groups: [group("any", on(CHECKING), on(CARD))] }),
    // Negated.
    rule({ conditions: [contains("rent"), on(CHECKING, true)] }),
    // Contradicts the scope, or another account condition: the rule matches nothing today, and an
    // empty scope would mean every account.
    rule({ accountIds: [CARD], conditions: [contains("uber"), on(CHECKING)] }),
    rule({ conditions: [contains("notion"), on(CHECKING), on(CARD)] }),
    // Nothing else to test.
    rule({ conditions: [on(SAVINGS)] }),
    // It books to the same account.
    rule({
      conditions: [contains("sweep"), on(SAVINGS)],
      action: { kind: "transfer", accountId: SAVINGS },
    }),
    // No account condition at all.
    rule(),
  ];
  for (const definition of kept) expect(moveAccountConditions(definition)).toBeNull();
});

/** A random rule over three accounts: text, direction and account conditions in random places. */
function randomRule(next: () => number): RuleDefinition {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;
  const accounts = [CHECKING, SAVINGS, CARD];
  const condition = (): RuleCondition =>
    pick<() => RuleCondition>([
      () => contains(pick(["github", "coffee", "x"])),
      () => out,
      () => on(pick(accounts), next() < 0.25),
      () => on(pick(accounts)),
    ])();
  const list = (size: number) => Array.from({ length: size }, condition);
  const groups: RuleConditionGroup[] = Array.from({ length: Math.floor(next() * 3) }, () =>
    group(pick(["all", "any"] as const), ...list(1 + Math.floor(next() * 3))),
  );
  return rule({
    match: pick(["all", "any"] as const),
    accountIds: accounts.filter(() => next() < 0.3),
    conditions: list(Math.floor(next() * 4)),
    groups,
    action: { kind: "categorize", accountId: pick([SOFTWARE, SOFTWARE, SAVINGS]) },
  });
}

test("a moved rule matches exactly the lines it matched before, on every account", () => {
  const next = random(18);
  const lines = [CHECKING, SAVINGS, CARD, null].flatMap((account) =>
    ["GITHUB INC", "BLUE BOTTLE COFFEE", "X", "OTHER"].flatMap((description) =>
      ["-12.00", "40.00"].map((amount) => prepareLine(bankLine({ description, amount }), account)),
    ),
  );
  let moved = 0;
  for (let run = 0; run < 4000; run++) {
    const before = randomRule(next);
    const after = moveAccountConditions(before);
    if (after === null) continue;
    moved++;
    const was = compileRule(before);
    const now = compileRule(after);
    for (const line of lines)
      expect(now.matches(line), JSON.stringify(before)).toBe(was.matches(line));
    // Nothing is wrong with it that was not wrong before.
    expect(validateRule(after, chart, after).length).toBeLessThanOrEqual(
      validateRule(before, chart, before).length,
    );
  }
  expect(moved).toBeGreaterThan(300);
});

test("an account condition can be kept or removed, never added, changed or moved", () => {
  const saved = rule({
    match: "any",
    conditions: [contains("aws"), on(CARD)],
    groups: [group("any", on(SAVINGS), out)],
  });
  expect(newAccountConditions(saved, saved)).toEqual([]);
  expect(validateRule(saved, chart, saved)).toEqual([]);
  // Removed, with the rest edited.
  const trimmed = { ...saved, name: "Renamed", conditions: [contains("aws")] };
  expect(newAccountConditions(trimmed, saved)).toEqual([]);
  // A new rule, a changed account, a negation, a second copy, a move into a group.
  expect(newAccountConditions(saved, null)).toEqual([
    "conditions[1].field",
    "groups[0].conditions[0].field",
  ]);
  expect(
    newAccountConditions({ ...saved, conditions: [contains("aws"), on(CHECKING)] }, saved),
  ).toEqual(["conditions[1].field"]);
  expect(
    newAccountConditions({ ...saved, conditions: [contains("aws"), on(CARD, true)] }, saved),
  ).toEqual(["conditions[1].field"]);
  expect(
    newAccountConditions({ ...saved, conditions: [contains("aws"), on(CARD), on(CARD)] }, saved),
  ).toEqual(["conditions[2].field"]);
  expect(
    newAccountConditions(
      { ...saved, conditions: [contains("aws")], groups: [group("any", on(CARD), on(SAVINGS))] },
      saved,
    ),
  ).toEqual(["groups[0].conditions[0].field"]);
  expect(validateRule(rule({ conditions: [contains("x"), on(CARD)] }), chart)[0]).toEqual({
    path: "conditions[1].field",
    message: "Limit a rule to accounts with Applies to (accountIds), not with a condition",
  });
});

// ---- On rules stored by the release before this one ----------------------------------------------

/** Rules exactly as the release before this one stored them (the bodies are copied from a book it
 * wrote), on the ingest fixture's chart: 1000 Checking, 1100 Savings, 2000 Card. */
const STORED: readonly { readonly body: string; readonly status?: "deleted" }[] = [
  {
    body: '{"name":"GitHub on checking","enabled":true,"accountIds":[],"match":"all","conditions":[{"field":"description","operator":"contains","value":"github"},{"field":"account","operator":"is","value":"1000"}],"groups":[],"action":{"kind":"categorize","accountId":"5000"}}',
  },
  {
    body: '{"name":"Coffee on the card","enabled":true,"accountIds":["2000","1000"],"match":"all","conditions":[{"field":"description","operator":"contains","value":"coffee"},{"field":"account","operator":"is","value":"2000"}],"groups":[],"action":{"kind":"categorize","accountId":"5100"}}',
  },
  {
    body: '{"name":"Uber that contradicts","enabled":true,"accountIds":["2000"],"match":"all","conditions":[{"field":"description","operator":"contains","value":"uber"},{"field":"account","operator":"is","value":"1000"}],"groups":[],"action":{"kind":"categorize","accountId":"5200"}}',
  },
  {
    body: '{"name":"AWS or the card","enabled":true,"accountIds":[],"match":"any","conditions":[{"field":"description","operator":"contains","value":"aws"},{"field":"account","operator":"is","value":"2000"}],"groups":[],"action":{"kind":"categorize","accountId":"5000"}}',
  },
  {
    body: '{"name":"Rent off checking","enabled":true,"accountIds":[],"match":"all","conditions":[{"field":"description","operator":"contains","value":"rent"},{"field":"account","operator":"is","value":"1000","negate":true}],"groups":[],"action":{"kind":"categorize","accountId":"5200"}}',
  },
  {
    body: '{"name":"Zoom in an all group","enabled":true,"accountIds":[],"match":"all","conditions":[{"field":"description","operator":"contains","value":"zoom"}],"groups":[{"mode":"all","conditions":[{"field":"account","operator":"is","value":"1000"},{"field":"amount","operator":"range","min":"10.00"}]}],"action":{"kind":"categorize","accountId":"5000"}}',
  },
  {
    body: '{"name":"Only savings","enabled":true,"accountIds":[],"match":"all","conditions":[{"field":"account","operator":"is","value":"1100"}],"groups":[],"action":{"kind":"categorize","accountId":"4000"}}',
  },
  {
    body: '{"name":"Plain lunch","enabled":true,"accountIds":[],"match":"all","conditions":[{"field":"description","operator":"contains","value":"lunch"}],"groups":[],"action":{"kind":"categorize","accountId":"5100"}}',
  },
  {
    body: '{"name":"Gone with checking","enabled":true,"accountIds":[],"match":"all","conditions":[{"field":"description","operator":"contains","value":"figma"},{"field":"account","operator":"is","value":"1000"}],"groups":[],"action":{"kind":"categorize","accountId":"5000"}}',
    status: "deleted",
  },
];

async function ok(f: Fixture, name: string, input: unknown = {}, write = false): Promise<Json> {
  const reply = await f.call(name, input, write ? crypto.randomUUID() : undefined);
  expect(reply.body.ok, JSON.stringify(reply.body)).toBe(true);
  return reply.body.data;
}

/** What the Inbox suggests for each line, and what each rule matches over it. */
async function behaviour(f: Fixture) {
  const page = await ok(f, "inbox.list", { pageSize: 200 });
  const suggested = Object.fromEntries(
    page.items.map((item: Json) => [item.line.description, item.suggestion?.proposer ?? null]),
  );
  const tested: Record<string, unknown> = {};
  for (const stored of (await ok(f, "rules.list")).rules) {
    const result = await ok(f, "rules.test", {
      ruleId: stored.id,
      days: 365,
      asOf: "2026-12-31",
      samples: 0,
    });
    tested[stored.name] = [result.inbox.matched, result.inbox.applies, result.problems];
  }
  return { suggested, tested };
}

test("the migration moves stored account conditions where nothing changes, and records it", async () => {
  const f = await ingestFixture();
  const at = "2026-11-02T10:00:00.000Z";
  // The book as the release before this one left it: its rules stored, the rules lane at step 7.
  rulesState(f.service);
  STORED.forEach((entry, index) => {
    const definition = JSON.parse(entry.body) as RuleDefinition;
    const stored = {
      ...definition,
      id: `rule-${index + 1}`,
      status: entry.status ?? ("active" as const),
      priority: entry.status ? 0 : index + 1,
      revision: 1,
      createdBy: { kind: "person" as const },
      createdAt: at,
      updatedBy: { kind: "person" as const },
      updatedAt: at,
    };
    saveRule(f.service.store, stored);
    appendRevision(f.service.store, stored, ["created"], null);
  });
  const lines = [
    "GITHUB INC",
    "BLUE BOTTLE COFFEE",
    "UBER TRIP",
    "AWS EMEA",
    "RENT MARCH",
    "ZOOM VIDEO",
    "LUNCH SPOT",
    "FIGMA",
    "INTEREST",
  ];
  for (const [code, key] of [
    ["1000", "csv:1000"],
    ["1100", "csv:1100"],
    ["2000", "csv:2000"],
  ] as const)
    f.port.submit(
      batchOf(
        f.port,
        lines.map((text, at) => ({
          date: `2026-03-${String(at + 2).padStart(2, "0")}`,
          amount: "-14.99",
          description: `${text} ${code}`,
        })),
        { sourceKey: key, accountKey: key, ledgerAccountId: code },
      ),
    );
  const before = await behaviour(f);
  f.service.store.query("UPDATE app_slice_migrations SET version = 7 WHERE slice = 'rules'").run();
  await f.restart();

  const after = await behaviour(f);
  expect(after).toEqual(before);
  const rules = (await ok(f, "rules.list")).rules as Json[];
  const named = (name: string) => rules.find((item) => item.name === name) as Json;
  expect(named("GitHub on checking")).toMatchObject({
    revision: 2,
    accountIds: ["1000"],
    conditions: [{ field: "description", operator: "contains", value: "github" }],
    updatedBy: { kind: "service", name: "Rastrata" },
    problems: [],
  });
  expect(named("Coffee on the card")).toMatchObject({ revision: 2, accountIds: ["2000"] });
  expect(named("Zoom in an all group")).toMatchObject({
    revision: 2,
    accountIds: ["1000"],
    groups: [{ mode: "all", conditions: [{ field: "amount", operator: "range", min: "10.00" }] }],
  });
  // Kept exactly as they were, and still usable.
  for (const name of [
    "Uber that contradicts",
    "AWS or the card",
    "Rent off checking",
    "Only savings",
    "Plain lunch",
  ]) {
    const kept = named(name);
    expect(kept.revision, name).toBe(1);
    expect(JSON.stringify({ ...kept, problems: undefined }), name).toContain(
      name === "Plain lunch" ? "lunch" : '"field":"account"',
    );
    expect(kept.problems, name).toEqual([]);
  }
  // A deleted rule is history.
  const deleted = (await ok(f, "rules.list", { status: "deleted" })).rules as Json[];
  expect(deleted[0]).toMatchObject({ revision: 1, conditions: [{}, { field: "account" }] });

  const detail = await ok(f, "rules.get", { ruleId: named("GitHub on checking").id });
  expect(detail.history[1]).toMatchObject({
    revision: 2,
    madeBy: { kind: "service", name: "Rastrata" },
    changed: ["accountIds", "conditions"],
    note: MOVED_ACCOUNT_NOTE,
  });
  // The changes list shows it, made by Rastrata, with why.
  const changes = (await ok(f, "changes.list", { pageSize: 100 })).changes as Json[];
  const moves = changes.filter((change) => change.kind === "rule.changed");
  expect(moves.map((change) => change.summary).sort()).toEqual([
    'Updated rule "Coffee on the card" (accounts, conditions).',
    'Updated rule "GitHub on checking" (accounts, conditions).',
    'Updated rule "Zoom in an all group" (accounts, condition groups).',
  ]);
  for (const change of moves) {
    expect(change.by).toEqual({ kind: "service", label: "Rastrata" });
    expect(change.how).toBe(MOVED_ACCOUNT_NOTE);
  }

  // It runs once: opening the book again changes nothing.
  await f.restart();
  expect(((await ok(f, "rules.list")).rules as Json[]).map((item) => item.revision)).toEqual(
    rules.map((item) => item.revision),
  );

  // A kept condition can be removed, not changed; a new rule cannot have one.
  const aws = named("AWS or the card");
  const changed = await f.call(
    "rules.update",
    {
      ruleId: aws.id,
      expectedRevision: 1,
      rule: {
        name: aws.name,
        match: "any",
        conditions: [aws.conditions[0], { field: "account", operator: "is", value: "1000" }],
        action: aws.action,
      },
    },
    crypto.randomUUID(),
  );
  expect(changed.status).toBe(400);
  expect(changed.body.error.details[0]).toEqual({
    path: "input.rule.conditions[1].field",
    message: "Limit a rule to accounts with Applies to (accountIds), not with a condition",
  });
  await ok(
    f,
    "rules.update",
    {
      ruleId: aws.id,
      expectedRevision: 1,
      rule: { name: "AWS, renamed", match: "any", conditions: aws.conditions, action: aws.action },
    },
    true,
  );
  await ok(
    f,
    "rules.update",
    {
      ruleId: aws.id,
      expectedRevision: 2,
      rule: { name: "AWS, renamed", conditions: [aws.conditions[0]], action: aws.action },
    },
    true,
  );
  const created = await f.call(
    "rules.create",
    {
      rule: {
        name: "New",
        conditions: [
          { field: "description", operator: "contains", value: "x" },
          { field: "account", operator: "is", value: "1000" },
        ],
        action: { kind: "categorize", accountId: "5000" },
      },
    },
    crypto.randomUUID(),
  );
  expect(created.status).toBe(400);
  // A draft is tested as it would be saved.
  const tried = await ok(f, "rules.test", {
    rule: {
      name: "New",
      conditions: [
        { field: "description", operator: "contains", value: "x" },
        { field: "account", operator: "is", value: "1000" },
      ],
      action: { kind: "categorize", accountId: "5000" },
    },
  });
  expect(tried.problems[0].path).toBe("conditions[1].field");
  expect(tried.notes).toEqual(["Fix the problems above to see what the rule matches."]);
});

test("no caller can say it is Rastrata", async () => {
  const f = await ingestFixture();
  const reply = await f.call(
    "rules.create",
    {
      rule: {
        name: "GitHub",
        conditions: [contains("github")],
        action: { kind: "categorize", accountId: "5000" },
      },
      madeBy: { kind: "service", name: "Rastrata" },
    },
    crypto.randomUUID(),
  );
  expect(reply.status).toBe(400);
});
