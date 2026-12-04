import { afterEach, expect, test } from "bun:test";
import { baseSetup, fixture } from "./calendar-support.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const work of cleanup.splice(0)) work();
});

test("accounts.export returns formula-neutralized CSV matching the chart of accounts", async () => {
  const f = await fixture({
    cleanup: (work) => cleanup.push(work),
    now: () => new Date(2026, 3, 10, 12, 0, 0),
  });
  await f.setup(baseSetup);

  // Add an account whose name starts with a spreadsheet formula character and has a comma.
  const prep = (
    await f.call(
      "accounts.prepareCreate",
      { code: "6999", name: "=SUM(A1:A2), ops", role: "expense", effectiveOn: "2026-01-02" },
      crypto.randomUUID(),
    )
  ).body.data;
  expect(prep.valid).toBe(true);
  await f.call(
    "operations.commit",
    { planId: prep.planId, planHash: prep.planHash },
    crypto.randomUUID(),
  );

  // Read-only permission is sufficient for accounts.export.
  const exported = await f.call("accounts.export", {}, undefined, ["read"]);
  expect(exported.status).toBe(200);
  const file = exported.body.data as {
    filename: string;
    mediaType: string;
    content: string;
    count: number;
  };
  expect(file.filename).toBe("chart-of-accounts.csv");
  expect(file.mediaType).toBe("text/csv; charset=utf-8");
  expect(file.count).toBeGreaterThan(0);

  const lines = file.content.split("\r\n");
  expect(lines[0]).toBe(
    "Code,Name,Type,Parent code,Status,Balance,Opened on,Closed on,Cash flow,Tax line,Role",
  );
  expect(lines.at(-1)).toBe("");
  const injected = lines.find((line) => line.startsWith("6999,"));
  expect(injected).toBeDefined();
  // Leading '=' is neutralized with a single quote and the comma causes RFC 4180 quoting.
  expect(injected).toContain('"\'=SUM(A1:A2), ops"');
  expect(injected).toContain(",expense,,Active,0.00,");
});
