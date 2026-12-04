#!/usr/bin/env bun
/** Stdio MCP server for desktop agents (Claude Desktop, Cursor, Docker Desktop MCP Toolkit) and
 * automated container registries (Docker MCP Registry, Glama).
 *
 * Configuration via environment variables:
 *   RASTRATA_API_URL          HTTPS origin or loopback / host.docker.internal HTTP origin
 *                             (default: https://app.rastrata.com)
 *   RASTRATA_TOKEN            Agent token (rst_...) or owner key (rso_...)
 *   RASTRATA_TOKEN_FILE       Absolute path to a file containing RASTRATA_TOKEN (Docker Secrets)
 *   RASTRATA_BOOK_ID          Target book id (default: local-book)
 *   RASTRATA_MCP_PERMISSIONS  Comma-separated permission list for tool discovery when probing
 *                             is skipped or offline (default: read,draft,post,configure,correct,close)
 *
 * Never writes anything to stdout except MCP JSON-RPC frames. */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ApplicationError,
  BUSINESS_PERMISSIONS,
  type BusinessPermission,
} from "@rastrata/application/schema";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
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

export async function createStdioBookkeepingMcp(env: Environment = process.env) {
  const apiUrl = env.RASTRATA_API_URL?.trim() || DEFAULT_API_URL;
  const bookId = env.RASTRATA_BOOK_ID?.trim() || "local-book";
  const permissions = parsePermissions(env.RASTRATA_MCP_PERMISSIONS);
  const token = readToken(env);
  const authorization = token ? `Bearer ${token}` : undefined;

  let client = new ApplicationClient(apiUrl, bookId, permissions, authorization, {
    allowRemote: true,
  });

  if (authorization) {
    // Narrow advertised tools to what the presented token actually grants when the API is reachable.
    const probed = await client.asCaller(authorization).catch(() => null);
    if (probed?.ok) client = probed.client;
  } else {
    // Allow credential-free tool/resource/prompt discovery (Glama / Docker MCP Registry CI),
    // while failing fast with a clear guidance message if a remote API tool is actually invoked.
    const unauthenticated = client;
    const originalCall = unauthenticated.call.bind(unauthenticated);
    unauthenticated.call = async (operation, input, operationId, raw) => {
      if (unauthenticated.url.protocol === "https:") {
        return unauthenticated.failure(
          new ApplicationError(
            "authentication_required",
            "Set RASTRATA_TOKEN (or RASTRATA_TOKEN_FILE) to call Rastrata tools.",
            401,
          ),
          operationId,
        );
      }
      return originalCall(operation, input, operationId, raw);
    };
  }

  const skill = loadBookkeepingSkill();
  return createBookkeepingMcp(client, skill);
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
