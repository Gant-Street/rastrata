#!/usr/bin/env bun
/** Stdio MCP server for desktop and coding agents (Claude Desktop, Cursor, Codex, Claude Code,
 * Docker Desktop MCP Toolkit) and automated container registries (Glama, Docker MCP Registry).
 *
 * Modes (selected automatically from environment variables):
 *   1. Authenticated API mode (RASTRATA_TOKEN or RASTRATA_TOKEN_FILE set):
 *      Connects to RASTRATA_API_URL (default: https://app.rastrata.com) over HTTPS/loopback
 *      with Bearer auth and narrows tools to the token's exact permissions.
 *   2. Explicit API target mode (RASTRATA_API_URL set without a token):
 *      For HTTPS origins, allows credential-free tool/resource/prompt discovery and returns
 *      authentication_required on API tool calls. For loopback / host.docker.internal HTTP,
 *      connects directly to a running local Rastrata API.
 *   3. Zero-auth local SQLite mode (neither RASTRATA_API_URL nor RASTRATA_TOKEN* set):
 *      Default for local and Docker runs. Answers discovery requests with zero disk I/O and
 *      lazily starts an isolated loopback SQLite Rastrata backend on the first book tool call.
 *
 * Optional environment variables:
 *   RASTRATA_LOCAL_DB         Absolute path to local SQLite book file (local mode)
 *   RASTRATA_DATA_DIR         Absolute path to local data folder (local mode)
 *   RASTRATA_BOOK_ID          Target book id (default: local-book)
 *   RASTRATA_MCP_PERMISSIONS  Comma-separated permission list for discovery / local mode
 *                             (default: read,draft,post,configure,correct,close)
 *
 * Never writes anything to stdout except MCP JSON-RPC frames. */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ApplicationError,
  BUSINESS_PERMISSIONS,
  type BusinessPermission,
} from "@rastrata/application/schema";
import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { ApplicationClient } from "./client.ts";
import { createBookkeepingMcp } from "./server.ts";
import { loadBookkeepingSkill } from "./skill.ts";

const DEFAULT_API_URL = "https://app.rastrata.com";
const DEFAULT_PERMISSIONS: readonly BusinessPermission[] = [
  "read",
  "draft",
  "post",
  "configure",
  "correct",
  "close",
];

type Environment = Readonly<Record<string, string | undefined>>;

export type StdioMode =
  | { readonly kind: "remote"; readonly apiUrl: string; readonly token: string }
  | { readonly kind: "explicit-api"; readonly apiUrl: string }
  | { readonly kind: "local"; readonly dbPath: string };

interface LocalPathOptions {
  readonly platform?: string;
  readonly home?: string;
  readonly containerDataDir?: string;
  readonly tempDir?: string;
}

function readToken(env: Environment): string | undefined {
  const direct = env.RASTRATA_TOKEN?.trim();
  const file = env.RASTRATA_TOKEN_FILE?.trim();
  if (direct && file) throw new Error("Set either RASTRATA_TOKEN or RASTRATA_TOKEN_FILE, not both");
  if (file) {
    if (!isAbsolute(file)) throw new Error("RASTRATA_TOKEN_FILE must be an absolute path");
    const secret = readFileSync(file, "utf8").trim();
    return secret.length > 0 ? secret : undefined;
  }
  return direct && direct.length > 0 ? direct : undefined;
}

function parsePermissions(raw: string | undefined): readonly BusinessPermission[] {
  if (!raw || raw.trim() === "") return DEFAULT_PERMISSIONS;
  const parsed = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (
    !parsed.includes("read") ||
    parsed.some((item) => !BUSINESS_PERMISSIONS.includes(item as BusinessPermission))
  )
    throw new Error(
      "RASTRATA_MCP_PERMISSIONS must include read and contain only supported business permissions",
    );
  return parsed as BusinessPermission[];
}

function isWritableExistingDir(dir: string): boolean {
  try {
    if (!existsSync(dir)) return false;
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function isWritableOrCreatableDir(targetDir: string): boolean {
  let current = resolve(targetDir);
  for (;;) {
    if (existsSync(current)) {
      try {
        accessSync(current, constants.W_OK);
        return true;
      } catch {
        return false;
      }
    }
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

/** Resolve the SQLite database file path for zero-auth local stdio mode. Pure aside from checking
 * directory writability; never creates files or directories on its own. */
export function resolveLocalStdioDbPath(
  env: Environment = process.env,
  options: LocalPathOptions = {},
): string {
  const explicitDb = env.RASTRATA_LOCAL_DB?.trim();
  if (explicitDb) {
    if (!isAbsolute(explicitDb)) {
      throw new Error(`RASTRATA_LOCAL_DB must be an absolute path (got "${explicitDb}")`);
    }
    return resolve(explicitDb);
  }
  const explicitDir = env.RASTRATA_DATA_DIR?.trim();
  if (explicitDir) {
    if (!isAbsolute(explicitDir)) {
      throw new Error(`RASTRATA_DATA_DIR must be an absolute path (got "${explicitDir}")`);
    }
    return join(resolve(explicitDir), "book.sqlite");
  }
  const containerDataDir = options.containerDataDir ?? "/data";
  if (isWritableExistingDir(containerDataDir)) {
    return join(containerDataDir, "book.sqlite");
  }
  const platform = options.platform ?? process.platform;
  const home = options.home ?? env.HOME?.trim() ?? homedir();
  if (home && isAbsolute(home)) {
    const xdg = env.XDG_DATA_HOME?.trim();
    const userDir =
      platform === "darwin"
        ? join(resolve(home), "Library", "Application Support", "Rastrata")
        : join(
            xdg && isAbsolute(xdg) ? resolve(xdg) : join(resolve(home), ".local", "share"),
            "rastrata",
          );
    if (isWritableOrCreatableDir(userDir)) {
      return join(userDir, "book.sqlite");
    }
  }
  return join(options.tempDir ?? tmpdir(), "rastrata-mcp", "book.sqlite");
}

export function resolveStdioMode(
  env: Environment = process.env,
  options: LocalPathOptions = {},
): StdioMode {
  const token = readToken(env);
  const explicitUrl = env.RASTRATA_API_URL?.trim();
  if (token) {
    return { kind: "remote", apiUrl: explicitUrl || DEFAULT_API_URL, token };
  }
  if (explicitUrl) {
    return { kind: "explicit-api", apiUrl: explicitUrl };
  }
  return { kind: "local", dbPath: resolveLocalStdioDbPath(env, options) };
}

interface LocalBackendHandle {
  readonly client: ApplicationClient;
  readonly stop: () => Promise<void>;
}

async function readFirstLine(
  stream: ReadableStream<Uint8Array>,
  timeoutMs: number,
): Promise<{ readonly line: string; readonly drain: () => void }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  const timer = new Promise<never>((_, reject) => {
    const id = setTimeout(
      () => reject(new Error("Timed out waiting for local backend")),
      timeoutMs,
    );
    if (typeof id.unref === "function") id.unref();
  });

  try {
    for (;;) {
      const chunk = await Promise.race([reader.read(), timer]);
      if (chunk.done) {
        throw new Error(
          buffer.trim()
            ? `Local backend exited before ready: ${buffer.trim()}`
            : "Local backend exited before reporting its loopback port",
        );
      }
      buffer += decoder.decode(chunk.value, { stream: true });
      const newline = buffer.indexOf("\n");
      if (newline !== -1) {
        const line = buffer.slice(0, newline).trim();
        const drain = () => {
          void (async () => {
            try {
              while (!(await reader.read()).done) {}
            } catch {
              // Ignore pipe close on shutdown.
            } finally {
              reader.releaseLock();
            }
          })();
        };
        return { line, drain };
      }
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
    throw error;
  }
}

async function drainStream(stream: ReadableStream<Uint8Array>, chunks: string[]): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8");
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      if (chunks.length < 32) chunks.push(decoder.decode(next.value, { stream: true }));
    }
  } catch {
    // Ignore pipe close on shutdown.
  } finally {
    reader.releaseLock();
  }
}

async function startLocalStdioBackend(options: {
  readonly dbPath: string;
  readonly permissions: readonly BusinessPermission[];
  readonly backendScript: string;
}): Promise<LocalBackendHandle> {
  if (!existsSync(options.backendScript)) {
    throw new ApplicationError(
      "service_unavailable",
      "Local SQLite backend is not bundled in this checkout. Set RASTRATA_API_URL and RASTRATA_TOKEN, or run rastrata-service locally.",
      503,
    );
  }
  const child = Bun.spawn([process.execPath, options.backendScript], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      RASTRATA_LOCAL_DB: options.dbPath,
    },
  });

  const stderrChunks: string[] = [];
  void drainStream(child.stderr, stderrChunks);

  const stop = async () => {
    try {
      await child.stdin.end();
    } catch {
      // Already closed.
    }
    try {
      child.kill("SIGTERM");
    } catch {
      // Already exited.
    }
    const deadline = new Promise<void>((resolveTimer) => {
      const id = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // Already exited.
        }
        resolveTimer();
      }, 5000);
      if (typeof id.unref === "function") id.unref();
    });
    await Promise.race([child.exited.then(() => {}), deadline]);
  };

  try {
    const { line, drain } = await readFirstLine(child.stdout, 15000);
    drain();
    const handshake = JSON.parse(line) as { url?: string; bookId?: string };
    if (typeof handshake.url !== "string" || typeof handshake.bookId !== "string") {
      throw new Error("Local backend handshake missing url or bookId");
    }
    const client = new ApplicationClient(
      handshake.url,
      handshake.bookId,
      options.permissions,
      undefined,
      { allowRemote: true },
    );
    return { client, stop };
  } catch (error) {
    await stop();
    const stderr = stderrChunks.join("").trim();
    const detail = error instanceof Error ? error.message : String(error);
    throw new ApplicationError(
      "service_unavailable",
      stderr
        ? `Could not start local SQLite book: ${stderr}`
        : `Could not start local SQLite book: ${detail}`,
      503,
      [],
      true,
    );
  }
}

export async function createStdioBookkeepingMcp(env: Environment = process.env) {
  const mode = resolveStdioMode(env);
  const bookId = env.RASTRATA_BOOK_ID?.trim() || "local-book";
  const permissions = parsePermissions(env.RASTRATA_MCP_PERMISSIONS);
  const cleanupTasks: (() => Promise<void>)[] = [];

  let client: ApplicationClient;

  if (mode.kind === "remote") {
    const authorization = `Bearer ${mode.token}`;
    client = new ApplicationClient(mode.apiUrl, bookId, permissions, authorization, {
      allowRemote: true,
    });
    // Narrow advertised tools to what the presented token actually grants when the API is reachable.
    const probed = await client.asCaller(authorization).catch(() => null);
    if (probed?.ok) client = probed.client;
  } else if (mode.kind === "explicit-api") {
    const unauthenticated = new ApplicationClient(mode.apiUrl, bookId, permissions, undefined, {
      allowRemote: true,
    });
    // Allow credential-free tool/resource/prompt discovery (Glama / registry CI),
    // while failing fast with a clear guidance message if a remote HTTPS tool is actually invoked.
    const originalCall = unauthenticated.call.bind(unauthenticated);
    const originalUpload = unauthenticated.uploadStatement.bind(unauthenticated);
    unauthenticated.call = async (operation, input, operationId, raw) => {
      if (unauthenticated.url.protocol === "https:") {
        return unauthenticated.failure(
          new ApplicationError(
            "authentication_required",
            "Set RASTRATA_TOKEN (or RASTRATA_TOKEN_FILE) to call Rastrata tools, or unset RASTRATA_API_URL to use zero-auth local SQLite mode.",
            401,
          ),
          operationId,
        );
      }
      return originalCall(operation, input, operationId, raw);
    };
    unauthenticated.uploadStatement = async (input) => {
      if (unauthenticated.url.protocol === "https:") {
        return unauthenticated.failure(
          new ApplicationError(
            "authentication_required",
            "Set RASTRATA_TOKEN (or RASTRATA_TOKEN_FILE) to upload statements, or unset RASTRATA_API_URL to use zero-auth local SQLite mode.",
            401,
          ),
        );
      }
      return originalUpload(input);
    };
    client = unauthenticated;
  } else {
    // Zero-auth local SQLite mode: lazy-boot an isolated loopback Rastrata backend on first API call.
    const backendScript =
      env.RASTRATA_STDIO_BACKEND?.trim() ||
      resolve(import.meta.dir, "../../api/src/stdio-backend.ts");
    const lazyClient = new ApplicationClient("http://127.0.0.1:1", bookId, permissions, undefined, {
      allowRemote: true,
    });
    let backendPromise: Promise<LocalBackendHandle> | null = null;
    let activeHandle: LocalBackendHandle | null = null;

    const ensureBackend = async (): Promise<LocalBackendHandle> => {
      if (activeHandle) return activeHandle;
      if (!backendPromise) {
        backendPromise = startLocalStdioBackend({
          dbPath: mode.dbPath,
          permissions,
          backendScript,
        }).then(
          (handle) => {
            activeHandle = handle;
            return handle;
          },
          (error) => {
            backendPromise = null;
            throw error;
          },
        );
      }
      return backendPromise;
    };

    cleanupTasks.push(async () => {
      const handle =
        activeHandle ?? (backendPromise ? await backendPromise.catch(() => null) : null);
      activeHandle = null;
      backendPromise = null;
      if (handle) await handle.stop();
    });

    lazyClient.call = async (operation, input, operationId, raw) => {
      try {
        const handle = await ensureBackend();
        return handle.client.call(operation, input, operationId, raw);
      } catch (error) {
        if (error instanceof ApplicationError) return lazyClient.failure(error, operationId);
        return lazyClient.failure(
          new ApplicationError(
            "service_unavailable",
            "Could not reach the local SQLite accounting backend.",
            503,
            [],
            true,
          ),
          operationId,
        );
      }
    };
    lazyClient.uploadStatement = async (input) => {
      try {
        const handle = await ensureBackend();
        return handle.client.uploadStatement(input);
      } catch (error) {
        if (error instanceof ApplicationError) return lazyClient.failure(error);
        return lazyClient.failure(
          new ApplicationError(
            "service_unavailable",
            "Could not reach the local SQLite accounting backend.",
            503,
            [],
            true,
          ),
        );
      }
    };
    client = lazyClient;
  }

  const skill = loadBookkeepingSkill();
  const server = createBookkeepingMcp(client, skill);

  if (cleanupTasks.length > 0) {
    const originalClose = server.close.bind(server);
    server.close = async () => {
      try {
        await originalClose();
      } finally {
        await Promise.all(cleanupTasks.map((task) => task().catch(() => {})));
      }
    };
  }

  return server;
}

if (import.meta.main) {
  const server = await createStdioBookkeepingMcp(process.env);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      void server.close().finally(() => process.exit(0));
    });
  }
}
