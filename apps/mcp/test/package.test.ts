import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  REMOTE_BOOKKEEPING_GUIDE_TOOL,
  REMOTE_NEW_OPERATION_TOOL,
  remoteMappedTools,
} from "@rastrata/mcp-tools";
import { packagePlugin } from "../tooling/package-plugin.ts";

async function readZip(path: string): Promise<Record<string, Uint8Array>> {
  const entries = await new Bun.Archive(readFileSync(path)).files();
  const out: Record<string, Uint8Array> = {};
  for (const [name, file] of entries) out[name] = new Uint8Array(await file.arrayBuffer());
  return out;
}

const decoder = new TextDecoder();
const toText = (bytes: Uint8Array | undefined): string => decoder.decode(bytes ?? new Uint8Array());

test("portable packages bind a real registration and preserve every bundled resource", async () => {
  const root = mkdtempSync(join(tmpdir(), "rastrata-plugin-package-"));
  try {
    const local = await packagePlugin({ directory: join(root, "local") });
    expect(local.connection).toBe("local-mcp");
    const localFiles = await readZip(local.archive);
    expect(Object.keys(localFiles).sort()).toEqual([
      "assets/icon.png",
      "assets/logo.png",
      "mcp.json",
      "plugin.json",
      "skills/bookkeeping/SKILL.md",
    ]);
    expect(JSON.parse(toText(localFiles["mcp.json"])).mcpServers.rastrata.type).toBe(
      "streamable-http",
    );

    const appId = "plugin_asdk_app_fixture";
    const chatgpt = await packagePlugin({ directory: join(root, "chatgpt"), appId });
    expect(chatgpt.connection).toBe("registered-chatgpt");
    const files = await readZip(chatgpt.archive);
    expect(Object.keys(files).sort()).toEqual([
      ".app.json",
      "assets/icon.png",
      "assets/logo.png",
      "plugin.json",
      "skills/bookkeeping/SKILL.md",
    ]);
    const manifest = JSON.parse(toText(files["plugin.json"]));
    expect(manifest.$schema).toBe("https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
    expect(manifest.extensions["com.openai"].apps).toBe("./.app.json");
    expect(manifest.extensions["com.openai"].interface.shortDescription.length).toBeLessThanOrEqual(
      30,
    );
    expect(JSON.parse(toText(files[".app.json"])).apps.rastrata.id).toBe(appId);
    expect(toText(files["skills/bookkeeping/SKILL.md"])).toBe(
      readFileSync(join(chatgpt.directory, "skills/bookkeeping/SKILL.md"), "utf8"),
    );

    const repeat = await packagePlugin({ directory: join(root, "repeat"), appId });
    expect(readFileSync(repeat.archive)).toEqual(readFileSync(chatgpt.archive));
    await expect(packagePlugin({ directory: chatgpt.directory, appId })).rejects.toThrow(
      "must be empty",
    );
    await expect(
      packagePlugin({ directory: join(root, "invalid"), appId: "made-up" }),
    ).rejects.toThrow("technical ID");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("remote OpenAI directory package bundles CIMD OAuth, icons, curated remote skill, and 5+3 review cases", async () => {
  const root = mkdtempSync(join(tmpdir(), "rastrata-plugin-remote-"));
  try {
    const demoRecordingUrl = "https://rastrata.com/help/connect-your-agent/";
    const remote = await packagePlugin({
      directory: join(root, "remote"),
      remote: true,
      demoRecordingUrl,
    });
    expect(remote.connection).toBe("remote-oauth");

    const files = await readZip(remote.archive);
    expect(Object.keys(files).sort()).toEqual([
      "assets/icon.png",
      "assets/logo.png",
      "mcp.json",
      "plugin.json",
      "skills/bookkeeping/SKILL.md",
    ]);

    const mcp = JSON.parse(toText(files["mcp.json"]));
    expect(mcp).toEqual({
      $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
      mcpServers: {
        rastrata: {
          type: "streamable-http",
          url: "https://app.rastrata.com/mcp",
          extensions: {
            "com.openai": {
              auth: {
                type: "oauth",
                authorizationUrl: "https://app.rastrata.com/auth/oauth/authorize",
                tokenUrl: "https://app.rastrata.com/auth/oauth/token",
                client: {
                  mode: "cimd",
                },
              },
            },
          },
        },
      },
    });

    const manifest = JSON.parse(toText(files["plugin.json"]));
    const openai = manifest.extensions["com.openai"];
    expect(openai.apps).toBeUndefined();
    expect(openai.interface.displayName).toBe("Rastrata");
    expect(openai.interface.developerName).toBe("Gant Street LLC");
    expect(openai.interface.shortDescription.length).toBeLessThanOrEqual(30);
    expect(openai.interface.brandColor).toBe("#FF6600");
    expect(openai.interface.websiteURL).toBe("https://rastrata.com/");
    expect(openai.interface.supportURL).toBe("https://rastrata.com/help/connect-your-agent/");
    expect(openai.interface.privacyPolicyURL).toBe("https://rastrata.com/privacy/");
    expect(openai.interface.termsOfServiceURL).toBe("https://rastrata.com/terms/");
    expect(openai.interface.logo).toBe("./assets/logo.png");
    expect(openai.interface.composerIcon).toBe("./assets/icon.png");
    expect(openai.interface.defaultPrompt).toHaveLength(3);

    // Review metadata uses snake_case, exactly 5 positive and 3 negative cases, and never embeds credentials.
    expect(openai.review.commerce).toBe(false);
    expect(openai.review.demo_recording_url).toBe(demoRecordingUrl);
    expect(openai.review.test_credentials).toBeUndefined();
    expect(openai.review.reviewer_instructions).toBeUndefined();
    expect(openai.review.test_cases.positive).toHaveLength(5);
    expect(openai.review.test_cases.negative).toHaveLength(3);
    expect(openai.publication.countries).toEqual(["US"]);

    const knownTools = new Set([
      ...remoteMappedTools().map((item) => item.tool.name),
      REMOTE_NEW_OPERATION_TOOL.name,
      REMOTE_BOOKKEEPING_GUIDE_TOOL.name,
    ]);
    for (const tc of openai.review.test_cases.positive as { tools_triggered: string }[]) {
      for (const tool of tc.tools_triggered.split(",").map((s) => s.trim())) {
        expect(knownTools.has(tool), `Unknown remote tool: ${tool}`).toBe(true);
      }
    }

    const skill = toText(files["skills/bookkeeping/SKILL.md"]);
    expect(skill.startsWith("---\nname: bookkeeping\n")).toBe(true);
    expect(skill).toContain("rastrata_get_book");
    expect(skill).not.toContain("rastrata call");

    // Deterministic archive bytes.
    const repeat = await packagePlugin({
      directory: join(root, "remote-repeat"),
      remote: true,
      demoRecordingUrl,
    });
    expect(readFileSync(repeat.archive)).toEqual(readFileSync(remote.archive));

    // Omitting --demo-url omits demo_recording_url cleanly (never writes placeholders).
    const noDemo = await packagePlugin({ directory: join(root, "remote-nodemo"), remote: true });
    const noDemoManifest = JSON.parse(toText((await readZip(noDemo.archive))["plugin.json"]));
    expect(noDemoManifest.extensions["com.openai"].review.demo_recording_url).toBeUndefined();

    // Flag guardrails.
    await expect(
      packagePlugin({
        directory: join(root, "conflict"),
        remote: true,
        appId: "plugin_asdk_app_fixture",
      }),
    ).rejects.toThrow("not both");
    await expect(
      packagePlugin({
        directory: join(root, "bad-demo"),
        demoRecordingUrl: "https://example.com/demo.mp4",
      }),
    ).rejects.toThrow("--remote");
    await expect(
      packagePlugin({
        directory: join(root, "http-demo"),
        remote: true,
        demoRecordingUrl: "http://example.com/demo.mp4",
      }),
    ).rejects.toThrow("HTTPS");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
