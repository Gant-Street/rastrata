import { expect, test } from "bun:test";
import { operationCatalog, type BusinessPermission } from "@rastrata/application/schema";
import {
  REMOTE_BOOKKEEPING_GUIDE_TOOL,
  REMOTE_CURATED_OPERATIONS,
  REMOTE_LIST_BUSINESSES_TOOL,
  REMOTE_NEW_OPERATION_TOOL,
  REMOTE_SERVER_INSTRUCTIONS,
  REMOTE_SEVERAL_INSTRUCTIONS,
  hiddenOperations,
  mappedTools,
  remoteAvailableTools,
  remoteBookkeepingGuideText,
  remoteMappedTools,
} from "../src/index.ts";

const READ_ONLY: readonly BusinessPermission[] = ["read"];
const PREPARE: readonly BusinessPermission[] = ["read", "draft"];
const AUTO: readonly BusinessPermission[] = [
  "read",
  "draft",
  "post",
  "configure",
  "correct",
  "close",
];

test("curated remote operations exist in the catalog, are never hidden, and never require provision", () => {
  const catalogByName = new Map(operationCatalog.map((op) => [op.name, op]));
  for (const name of REMOTE_CURATED_OPERATIONS) {
    const op = catalogByName.get(name);
    expect(op, `${name} must exist in operationCatalog`).toBeDefined();
    expect(hiddenOperations.has(name), `${name} must not be hidden`).toBe(false);
    expect(op?.permission, `${name} must never require provision`).not.toBe("provision");
  }
  const remote = remoteMappedTools();
  expect(remote).toHaveLength(REMOTE_CURATED_OPERATIONS.size);
  // Unique MCP tool names.
  expect(new Set(remote.map((item) => item.tool.name)).size).toBe(remote.length);
});

test("remote tools omit outputSchema and stay strictly within chat-client size budgets", () => {
  const remote = remoteMappedTools();
  for (const item of remote) {
    expect(item.tool.outputSchema).toBeUndefined();
    expect(item.tool.title?.trim().length).toBeGreaterThan(0);
    expect(item.tool.description?.trim().length).toBeGreaterThan(0);
    expect(item.tool.annotations?.openWorldHint).toBe(false);
    expect(item.tool.annotations?.readOnlyHint).toBe(!item.operation.writes);
  }
  const readTools = remoteAvailableTools(READ_ONLY, remote);
  const prepareTools = remoteAvailableTools(PREPARE, remote);
  const autoTools = remoteAvailableTools(AUTO, remote);

  // Read-only connections never see write helper `rastrata_new_operation_id`.
  expect(readTools.some((tool) => tool.name === REMOTE_NEW_OPERATION_TOOL.name)).toBe(false);
  expect(readTools.some((tool) => tool.name === REMOTE_BOOKKEEPING_GUIDE_TOOL.name)).toBe(true);
  expect(prepareTools.some((tool) => tool.name === REMOTE_NEW_OPERATION_TOOL.name)).toBe(true);
  expect(autoTools.some((tool) => tool.name === REMOTE_NEW_OPERATION_TOOL.name)).toBe(true);

  // Guard against accidental context bloat in chat clients.
  expect(readTools.length).toBeLessThanOrEqual(30);
  expect(prepareTools.length).toBeLessThanOrEqual(43);
  expect(autoTools.length).toBeLessThanOrEqual(52);
  expect(JSON.stringify(readTools).length).toBeLessThan(40_000);
  // 70,000 until every tool took `business`, at eighty characters a tool (2026-12-23).
  expect(JSON.stringify(prepareTools).length).toBeLessThan(74_000);
  expect(JSON.stringify(autoTools).length).toBeLessThan(90_000);

  const periodsTool = readTools.find((tool) => tool.name === "rastrata_list_periods");
  expect(periodsTool?.inputSchema.properties).toMatchObject({
    fiscalYear: { type: "integer" },
    includeBeforeBooks: { type: "boolean" },
  });
});

test("remote server instructions only name tools present in the curated Auto remote set", () => {
  const names = new Set(remoteAvailableTools(AUTO).map((tool) => tool.name));
  for (const instructions of [REMOTE_SERVER_INSTRUCTIONS, REMOTE_SEVERAL_INSTRUCTIONS]) {
    const mentioned = [...instructions.matchAll(/\brastrata_[a-z0-9_]+\b/g)].map((m) => m[0]);
    expect(mentioned.length).toBeGreaterThanOrEqual(4);
    for (const name of mentioned) {
      expect(names.has(name), `Instruction mentions ${name} which is missing from remote set`).toBe(
        true,
      );
    }
    // Past this some applications cut a server's instructions off, and the last lines are rules.
    expect(instructions.length).toBeLessThanOrEqual(2048);
  }
});

test("a connection to several businesses is told to name one, and one to a single business is told as before", () => {
  expect(REMOTE_SERVER_INSTRUCTIONS).toContain("for one fixed business book.");
  expect(REMOTE_SEVERAL_INSTRUCTIONS).not.toContain("one fixed business book");
  expect(REMOTE_SEVERAL_INSTRUCTIONS).toContain("send `business` on every call");
  // Apart from that and the sentence that made room for it, not a rule is missing.
  for (const sentence of REMOTE_SERVER_INSTRUCTIONS.split(/(?<=[.:]) /).slice(1))
    if (!sentence.startsWith("Reopen durably rejected drafts"))
      expect(REMOTE_SEVERAL_INSTRUCTIONS).toContain(sentence);
  expect(remoteBookkeepingGuideText()).toContain("rastrata_recover_draft");
});

test("every tool about a book takes the business, and needs it only when the connection has several", () => {
  const mapped = remoteMappedTools();
  // No operation has an input of that name, which the connector would take for its own.
  for (const item of mapped)
    expect(Object.keys(item.input.properties ?? {}), item.tool.name).not.toContain("business");
  const books = new Set(mapped.map((item) => item.tool.name));
  const one = remoteAvailableTools(AUTO, mapped);
  const several = remoteAvailableTools(AUTO, mapped, true);
  expect(several.map((tool) => tool.name)).toEqual(one.map((tool) => tool.name));
  for (const [at, tool] of one.entries()) {
    const same = several[at];
    const takes = Object.hasOwn(tool.inputSchema.properties ?? {}, "business");
    expect(takes, tool.name).toBe(books.has(tool.name));
    expect(tool.inputSchema.required ?? [], tool.name).not.toContain("business");
    expect((same?.inputSchema.required ?? []).includes("business"), tool.name).toBe(takes);
    expect(same?.inputSchema.properties).toEqual(tool.inputSchema.properties);
  }
  expect(one.some((tool) => tool.name === REMOTE_LIST_BUSINESSES_TOOL.name)).toBe(true);
  expect(JSON.stringify(several).length).toBeLessThan(90_000);
});

test("every remote tool description only names tools present in the curated Auto remote set", () => {
  const tools = remoteAvailableTools(AUTO);
  const names = new Set(tools.map((tool) => tool.name));
  for (const tool of tools) {
    const mentioned = [...(tool.description ?? "").matchAll(/\brastrata_[a-z0-9_]+\b/g)].map(
      (m) => m[0],
    );
    for (const ref of mentioned) {
      expect(
        names.has(ref),
        `${tool.name} description mentions ${ref} which is missing from the curated remote set`,
      ).toBe(true);
    }
  }
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  for (const name of [
    "rastrata_get_reports",
    "rastrata_get_cash_flow",
    "rastrata_get_general_ledger",
    "rastrata_get_largest_entries",
    "rastrata_get_money_by_payee",
    "rastrata_get_tax_worksheet",
    "rastrata_list_1099_vendors",
  ]) {
    expect(byName.get(name)?.inputSchema.required ?? []).toEqual([]);
  }
  expect(byName.get("rastrata_get_account_activity")?.inputSchema.required).toEqual(["accountId"]);
});

test("remote bookkeeping guide only names tools present in the curated Auto remote set", () => {
  const names = new Set(remoteAvailableTools(AUTO).map((tool) => tool.name));
  const guide = remoteBookkeepingGuideText();
  const mentioned = [...guide.matchAll(/\brastrata_[a-z0-9_]+\b/g)].map((m) => m[0]);
  expect(mentioned.length).toBeGreaterThanOrEqual(20);
  for (const name of mentioned) {
    expect(names.has(name), `Remote guide mentions ${name} which is missing from remote set`).toBe(
      true,
    );
  }
});

test("full mappedTools covers every non-hidden catalog operation with outputSchema preserved", () => {
  const full = mappedTools();
  const expectedCount = operationCatalog.filter((op) => !hiddenOperations.has(op.name)).length;
  expect(full).toHaveLength(expectedCount);
  for (const item of full) {
    expect(item.tool.outputSchema).toBeDefined();
  }
});
