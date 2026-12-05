import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mcpApiUrl } from "../src/client.ts";
import {
  createStdioBookkeepingMcp,
  resolveLocalStdioDbPath,
  resolveStdioMode,
} from "../src/stdio.ts";

function parseEnvelope(result: Awaited<ReturnType<Client["callTool"]>>) {
  const first = (result.content as { type: string; text: string }[])[0]?.text ?? "";
  return JSON.parse(first) as {
    ok: boolean;
    data?: Record<string, unknown>;
    error?: { code: string; message: string };
  };
}

test("mcpApiUrl accepts HTTPS origins and loopback/bridge HTTP only", () => {
  expect(mcpApiUrl("https://app.rastrata.com").origin).toBe("https://app.rastrata.com");
  expect(mcpApiUrl("https://books.example.com:8443").origin).toBe("https://books.example.com:8443");
  expect(mcpApiUrl("http://127.0.0.1:7278").origin).toBe("http://127.0.0.1:7278");
  expect(mcpApiUrl("http://host.docker.internal:7278").origin).toBe(
    "http://host.docker.internal:7278",
  );
  expect(() => mcpApiUrl("http://books.example.com")).toThrow();
  expect(() => mcpApiUrl("https://user:pass@app.rastrata.com")).toThrow();
  expect(() => mcpApiUrl("https://app.rastrata.com/subpath")).toThrow();
});

test("resolveStdioMode selects local, explicit-api, or remote cleanly and validates paths", () => {
  const dir = mkdtempSync(join(tmpdir(), "rastrata-stdio-paths-"));
  try {
    expect(resolveStdioMode({ RASTRATA_TOKEN: "rst_example" })).toEqual({
      kind: "remote",
      apiUrl: "https://app.rastrata.com",
      token: "rst_example",
    });
    expect(
      resolveStdioMode({
        RASTRATA_API_URL: "https://books.example.com",
        RASTRATA_TOKEN: "rst_example",
      }),
    ).toEqual({
      kind: "remote",
      apiUrl: "https://books.example.com",
      token: "rst_example",
    });
    expect(resolveStdioMode({ RASTRATA_API_URL: "https://app.rastrata.com" })).toEqual({
      kind: "explicit-api",
      apiUrl: "https://app.rastrata.com",
    });
    expect(resolveStdioMode({ RASTRATA_LOCAL_DB: join(dir, "custom.sqlite") })).toEqual({
      kind: "local",
      dbPath: join(dir, "custom.sqlite"),
    });
    expect(resolveLocalStdioDbPath({ RASTRATA_DATA_DIR: dir })).toBe(join(dir, "book.sqlite"));
    expect(resolveLocalStdioDbPath({}, { containerDataDir: dir, home: "/nonexistent-home" })).toBe(
      join(dir, "book.sqlite"),
    );
    expect(
      resolveLocalStdioDbPath(
        {},
        {
          containerDataDir: "/nonexistent-data-dir",
          home: "/nonexistent-home-dir",
          tempDir: dir,
        },
      ),
    ).toBe(join(dir, "rastrata-mcp", "book.sqlite"));
    expect(() => resolveLocalStdioDbPath({ RASTRATA_LOCAL_DB: "relative.sqlite" })).toThrow();
    expect(() => resolveLocalStdioDbPath({ RASTRATA_DATA_DIR: "relative/dir" })).toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("stdio MCP supports credential-free tool discovery and returns a clear auth error on remote calls", async () => {
  const server = await createStdioBookkeepingMcp({
    RASTRATA_API_URL: "https://app.rastrata.com",
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "stdio-test", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const listed = await client.listTools();
    expect(listed.tools.some((tool) => tool.name === "rastrata_get_book")).toBe(true);
    expect(listed.tools.some((tool) => tool.name === "rastrata_upload_statement")).toBe(true);
    expect(listed.tools.some((tool) => tool.name === "rastrata_get_bookkeeping_guide")).toBe(true);

    const resources = await client.listResources();
    expect(resources.resources.length).toBeGreaterThan(0);

    const prompts = await client.listPrompts();
    expect(prompts.prompts.some((p) => p.name === "rastrata_bookkeeping")).toBe(true);

    // Local helper tool works without credentials.
    const guide = await client.callTool({ name: "rastrata_get_bookkeeping_guide", arguments: {} });
    expect(guide.isError).not.toBe(true);

    // Remote API tools fail cleanly with authentication_required guidance.
    const remoteCall = await client.callTool({ name: "rastrata_get_book", arguments: {} });
    expect(remoteCall.isError).toBe(true);
    const first = (remoteCall.content as { type: string; text: string }[])[0]?.text ?? "";
    expect(first).toContain("authentication_required");
    expect(first).toContain("RASTRATA_TOKEN");

    const remoteUpload = await client.callTool({
      name: "rastrata_upload_statement",
      arguments: {
        filename: "bank.csv",
        content: "Date,Description,Amount\n2026-01-01,Test,10.00\n",
      },
    });
    expect(remoteUpload.isError).toBe(true);
    expect(parseEnvelope(remoteUpload).error?.code).toBe("authentication_required");
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
});

test("zero-auth local SQLite mode stays lazy during discovery and runs end-to-end CSV import with persistence", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rastrata-stdio-local-"));
  const dbPath = join(dir, "book.sqlite");
  const server = await createStdioBookkeepingMcp({ RASTRATA_LOCAL_DB: dbPath });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "stdio-local-test", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  try {
    // Discovery and local guide do not spawn the backend or touch disk.
    const listed = await client.listTools();
    expect(listed.tools.some((tool) => tool.name === "rastrata_upload_statement")).toBe(true);
    const guide = await client.callTool({ name: "rastrata_get_bookkeeping_guide", arguments: {} });
    expect(guide.isError).not.toBe(true);
    expect(existsSync(dbPath)).toBe(false);

    // First API tool call lazily boots the local SQLite backend with zero auth.
    const bookBefore = parseEnvelope(
      await client.callTool({ name: "rastrata_get_book", arguments: {} }),
    );
    expect(bookBefore.ok).toBe(true);
    expect(bookBefore.data?.setup).toBeNull();
    expect(bookBefore.data?.mode).toBe("local");
    expect(existsSync(dbPath)).toBe(true);

    // Set up a fresh book with configure permission (default zero-auth local mode).
    const opSetup = (
      JSON.parse(
        (
          (await client.callTool({ name: "rastrata_new_operation_id", arguments: {} })).content as {
            type: string;
            text: string;
          }[]
        )[0]?.text ?? "{}",
      ) as { operationId: string }
    ).operationId;
    const setupResult = parseEnvelope(
      await client.callTool({
        name: "rastrata_configure_book",
        arguments: {
          operationId: opSetup,
          name: "Acme Local LLC",
          currency: "USD",
          fiscalYear: 2026,
          periodModel: "monthly",
          accounts: [
            { code: "1000", name: "Checking", role: "asset" },
            { code: "3000", name: "Owner Equity", role: "equity" },
            { code: "4000", name: "Sales", role: "income" },
            { code: "6000", name: "Hosting", role: "expense" },
          ],
        },
      }),
    );
    expect(setupResult.ok).toBe(true);

    const accountsRes = parseEnvelope(
      await client.callTool({ name: "rastrata_list_accounts", arguments: {} }),
    );
    const accounts = (accountsRes.data?.accounts ?? []) as { id: string; code: string }[];
    const checkingId = accounts.find((a) => a.code === "1000")?.id;
    expect(checkingId).toBeDefined();

    // Upload a CSV statement directly over MCP, preview it, and commit it to the Inbox.
    const csv = [
      "Date,Description,Amount",
      "2026-01-10,Stripe Payout,1500.00",
      "2026-01-12,Cloudflare Hosting,-45.00",
      "",
    ].join("\n");
    const uploaded = parseEnvelope(
      await client.callTool({
        name: "rastrata_upload_statement",
        arguments: { filename: "jan-2026.csv", content: csv },
      }),
    );
    expect(uploaded.ok).toBe(true);
    const sha256 = uploaded.data?.sha256 as string;
    expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(uploaded.data?.name).toBe("jan-2026.csv");

    const preview = parseEnvelope(
      await client.callTool({
        name: "rastrata_preview_import",
        arguments: { sha256, ledgerAccountId: checkingId },
      }),
    );
    expect(preview.ok).toBe(true);
    expect(preview.data?.valid).toBe(true);
    expect((preview.data?.counts as { new?: number })?.new).toBe(2);

    const opCommit = (
      JSON.parse(
        (
          (await client.callTool({ name: "rastrata_new_operation_id", arguments: {} })).content as {
            type: string;
            text: string;
          }[]
        )[0]?.text ?? "{}",
      ) as { operationId: string }
    ).operationId;
    const committed = parseEnvelope(
      await client.callTool({
        name: "rastrata_commit_import",
        arguments: { operationId: opCommit, sha256, ledgerAccountId: checkingId },
      }),
    );
    expect(committed.ok).toBe(true);

    const inbox = parseEnvelope(
      await client.callTool({ name: "rastrata_list_inbox", arguments: {} }),
    );
    expect(inbox.ok).toBe(true);
    expect((inbox.data?.items as unknown[] | undefined)?.length).toBe(2);
  } finally {
    await Promise.all([client.close(), server.close()]);
  }

  // Re-open on the same SQLite file to verify clean WAL flush & persistence across restarts.
  const server2 = await createStdioBookkeepingMcp({
    RASTRATA_LOCAL_DB: dbPath,
    RASTRATA_MCP_PERMISSIONS: "read",
  });
  const [clientTransport2, serverTransport2] = InMemoryTransport.createLinkedPair();
  const client2 = new Client({ name: "stdio-local-reopen", version: "1.0.0" });
  await Promise.all([server2.connect(serverTransport2), client2.connect(clientTransport2)]);
  try {
    // Read-only mode hides rastrata_upload_statement and refuses calls to it.
    const readTools = await client2.listTools();
    expect(readTools.tools.some((tool) => tool.name === "rastrata_upload_statement")).toBe(false);
    const deniedUpload = parseEnvelope(
      await client2.callTool({
        name: "rastrata_upload_statement",
        arguments: {
          filename: "bank.csv",
          content: "Date,Description,Amount\n2026-01-01,Test,1.00\n",
        },
      }),
    );
    expect(deniedUpload.ok).toBe(false);
    expect(deniedUpload.error?.code).toBe("permission_denied");

    const bookAfter = parseEnvelope(
      await client2.callTool({ name: "rastrata_get_book", arguments: {} }),
    );
    expect(bookAfter.ok).toBe(true);
    expect((bookAfter.data?.setup as { name?: string })?.name).toBe("Acme Local LLC");
  } finally {
    await Promise.all([client2.close(), server2.close()]);
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
