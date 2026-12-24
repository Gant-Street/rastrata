import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startLocalApplicationServer } from "../src/server.ts";

test("a service of one book answers the app's business list with an empty one, not a 404", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rastrata-api-businesses-"));
  const runtime = await startLocalApplicationServer({ path: join(dir, "book.sqlite"), port: 0 });
  try {
    const response = await fetch(`http://127.0.0.1:${runtime.server.port}/api/local/businesses`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ businesses: [] });
  } finally {
    await runtime.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
