import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mcpApiUrl } from "../src/client.ts";
import { createStdioBookkeepingMcp } from "../src/stdio.ts";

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
    expect(listed.tools.some((tool) => tool.name === "rastrata_get_bookkeeping_guide")).toBe(true);

    const resources = await client.listResources();
    expect(resources.resources.length).toBeGreaterThan(0);

    const prompts = await client.listPrompts();
    expect(prompts.prompts.some((p) => p.name === "rastrata_bookkeeping")).toBe(true);

    // Local helper tool works without credentials.
    const guide = await client.callTool({ name: "rastrata_get_bookkeeping_guide", arguments: {} });
    expect(guide.isError).not.toBe(true);

    // Remote API tool fails cleanly with authentication_required guidance.
    const remoteCall = await client.callTool({ name: "rastrata_get_book", arguments: {} });
    expect(remoteCall.isError).toBe(true);
    const first = (remoteCall.content as { type: string; text: string }[])[0]?.text ?? "";
    expect(first).toContain("authentication_required");
    expect(first).toContain("RASTRATA_TOKEN");
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
});
