import { expect, test } from "bun:test";
import { operationCatalog, type BusinessPermission } from "@rastrata/application/schema";
import {
  REMOTE_BOOKKEEPING_GUIDE_TOOL,
  REMOTE_CURATED_OPERATIONS,
  REMOTE_NEW_OPERATION_TOOL,
  REMOTE_SERVER_INSTRUCTIONS,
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
  expect(prepareTools.length).toBeLessThanOrEqual(42);
  expect(autoTools.length).toBeLessThanOrEqual(52);
  expect(JSON.stringify(readTools).length).toBeLessThan(40_000);
  expect(JSON.stringify(prepareTools).length).toBeLessThan(70_000);
  expect(JSON.stringify(autoTools).length).toBeLessThan(90_000);
});

test("remote server instructions only name tools present in the curated Auto remote set", () => {
  const names = new Set(remoteAvailableTools(AUTO).map((tool) => tool.name));
  const mentioned = [...REMOTE_SERVER_INSTRUCTIONS.matchAll(/\brastrata_[a-z0-9_]+\b/g)].map(
    (m) => m[0],
  );
  expect(mentioned.length).toBeGreaterThanOrEqual(4);
  for (const name of mentioned) {
    expect(names.has(name), `Instruction mentions ${name} which is missing from remote set`).toBe(
      true,
    );
  }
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
