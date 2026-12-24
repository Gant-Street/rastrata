/** Loopback-only local SQLite backend spawned on demand by `apps/mcp/src/stdio.ts` in zero-auth
 * local mode. Never writes anything to stdout except one JSON handshake line so the parent stdio
 * MCP process can keep its JSON-RPC stream clean. */
import { isAbsolute, resolve } from "node:path";
import { resolveDataPaths } from "./data-directory.ts";
import { startLocalApplicationServer } from "./server.ts";

function resolveBackendDbPath(): string {
  const explicit = process.env.RASTRATA_LOCAL_DB?.trim();
  if (explicit) {
    if (!isAbsolute(explicit)) {
      throw new Error(`RASTRATA_LOCAL_DB must be an absolute path (got "${explicit}")`);
    }
    return resolve(explicit);
  }
  return resolveDataPaths().database;
}

async function main(): Promise<void> {
  const database = resolveBackendDbPath();
  const runtime = await startLocalApplicationServer({
    path: database,
    port: 0,
    backups: false,
    bankfeed: false,
    telemetry: false,
  });

  const url = `http://127.0.0.1:${runtime.server.port}`;
  let stopping = false;
  const shutdown = (code: number) => {
    if (stopping) return;
    stopping = true;
    void runtime.stop().then(
      () => process.exit(code),
      () => process.exit(1),
    );
  };

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => shutdown(0));
  }
  // Exit cleanly if the parent MCP process dies or closes our stdin pipe.
  process.stdin.resume();
  process.stdin.on("end", () => shutdown(0));
  process.stdin.on("close", () => shutdown(0));

  process.stdout.write(`${JSON.stringify({ url, bookId: runtime.service.bookId, database })}\n`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Rastrata local MCP backend failed to start: ${message}`);
  process.exit(1);
});
