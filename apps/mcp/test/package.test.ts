import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  REMOTE_BOOKKEEPING_GUIDE_TOOL,
  REMOTE_NEW_OPERATION_TOOL,
  remoteMappedTools,
} from "@rastrata/mcp-tools";
import { strFromU8, unzipSync } from "fflate";
import { packagePlugin } from "../tooling/package-plugin.ts";

test("portable packages bind a real registration and preserve every bundled resource", () => {
  const root = mkdtempSync(join(tmpdir(), "rastrata-plugin-package-"));
  try {
    const local = packagePlugin({ directory: join(root, "local") });
    expect(local.connection).toBe("local-mcp");
    const localFiles = unzipSync(readFileSync(local.archive));
    expect(Object.keys(localFiles).sort()).toEqual([
      "assets/icon.png",
      "assets/logo.png",
      "mcp.json",
      "plugin.json",
      "skills/bookkeeping/SKILL.md",
    ]);
    expect(
      JSON.parse(strFromU8(localFiles["mcp.json"] ?? new Uint8Array())).mcpServers.rastrata.type,
    ).toBe("streamable-http");

    const appId = "plugin_asdk_app_fixture";
    const chatgpt = packagePlugin({ directory: join(root, "chatgpt"), appId });
    expect(chatgpt.connection).toBe("registered-chatgpt");
    const files = unzipSync(readFileSync(chatgpt.archive));
    expect(Object.keys(files).sort()).toEqual([
      ".app.json",
      "assets/icon.png",
      "assets/logo.png",
      "plugin.json",
      "skills/bookkeeping/SKILL.md",
    ]);
    const manifest = JSON.parse(strFromU8(files["plugin.json"] ?? new Uint8Array()));
    expect(manifest.$schema).toBe("https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
    expect(manifest.extensions["com.openai"].apps).toBe("./.app.json");
    expect(manifest.extensions["com.openai"].interface.shortDescription.length).toBeLessThanOrEqual(
      30,
    );
    expect(JSON.parse(strFromU8(files[".app.json"] ?? new Uint8Array())).apps.rastrata.id).toBe(
      appId,
    );
    expect(strFromU8(files["skills/bookkeeping/SKILL.md"] ?? new Uint8Array())).toBe(
      readFileSync(join(chatgpt.directory, "skills/bookkeeping/SKILL.md"), "utf8"),
    );

    const repeat = packagePlugin({ directory: join(root, "repeat"), appId });
    expect(readFileSync(repeat.archive)).toEqual(readFileSync(chatgpt.archive));
    expect(() => packagePlugin({ directory: chatgpt.directory, appId })).toThrow("must be empty");
    expect(() => packagePlugin({ directory: join(root, "invalid"), appId: "made-up" })).toThrow(
      "technical ID",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("remote OpenAI directory package bundles CIMD OAuth, icons, curated remote skill, and 5+3 review cases", () => {
  const root = mkdtempSync(join(tmpdir(), "rastrata-plugin-remote-"));
  try {
    const demoRecordingUrl = "https://rastrata.com/help/connect-your-agent/";
    const remote = packagePlugin({
      directory: join(root, "remote"),
      remote: true,
      demoRecordingUrl,
    });
    expect(remote.connection).toBe("remote-oauth");

    const files = unzipSync(readFileSync(remote.archive));
    expect(Object.keys(files).sort()).toEqual([
      "assets/icon.png",
      "assets/logo.png",
      "mcp.json",
      "plugin.json",
      "skills/bookkeeping/SKILL.md",
    ]);

    const mcp = JSON.parse(strFromU8(files["mcp.json"] ?? new Uint8Array()));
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

    const manifest = JSON.parse(strFromU8(files["plugin.json"] ?? new Uint8Array()));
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

    const skill = strFromU8(files["skills/bookkeeping/SKILL.md"] ?? new Uint8Array());
    expect(skill.startsWith("---\nname: bookkeeping\n")).toBe(true);
    expect(skill).toContain("rastrata_get_book");
    expect(skill).not.toContain("rastrata call");

    // Deterministic archive bytes.
    const repeat = packagePlugin({
      directory: join(root, "remote-repeat"),
      remote: true,
      demoRecordingUrl,
    });
    expect(readFileSync(repeat.archive)).toEqual(readFileSync(remote.archive));

    // Omitting --demo-url omits demo_recording_url cleanly (never writes placeholders).
    const noDemo = packagePlugin({ directory: join(root, "remote-nodemo"), remote: true });
    const noDemoManifest = JSON.parse(
      strFromU8(unzipSync(readFileSync(noDemo.archive))["plugin.json"] ?? new Uint8Array()),
    );
    expect(noDemoManifest.extensions["com.openai"].review.demo_recording_url).toBeUndefined();

    // Flag guardrails.
    expect(() =>
      packagePlugin({
        directory: join(root, "conflict"),
        remote: true,
        appId: "plugin_asdk_app_fixture",
      }),
    ).toThrow("not both");
    expect(() =>
      packagePlugin({
        directory: join(root, "bad-demo"),
        demoRecordingUrl: "https://example.com/demo.mp4",
      }),
    ).toThrow("--remote");
    expect(() =>
      packagePlugin({
        directory: join(root, "http-demo"),
        remote: true,
        demoRecordingUrl: "http://example.com/demo.mp4",
      }),
    ).toThrow("HTTPS");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
