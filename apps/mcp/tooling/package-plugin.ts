import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  REMOTE_BOOKKEEPING_GUIDE_TOOL,
  REMOTE_NEW_OPERATION_TOOL,
  REMOTE_SKILL_DESCRIPTION,
  REMOTE_SKILL_NAME,
  remoteBookkeepingGuideText,
  remoteMappedTools,
} from "@rastrata/mcp-tools";
import { z } from "zod";
import { loadBookkeepingSkill } from "../src/skill.ts";

const encoder = new TextEncoder();
const toBytes = (text: string): Uint8Array => encoder.encode(text);
const DETERMINISTIC_MTIME = Date.UTC(1980, 0, 1);

const DEFAULT_REMOTE_ORIGIN = "https://app.rastrata.com";
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

const singleLine = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !/[\r\n]/.test(value), "Must be a single line");

const httpsUrl = z
  .string()
  .url()
  .refine((value) => value.startsWith("https://"), "Must be an HTTPS URL");

const relativeAssetPath = z
  .string()
  .regex(/^\.\/assets\/[A-Za-z0-9._-]+\.png$/, "Must reference a PNG under ./assets/");

const interfaceSchema = z
  .object({
    displayName: singleLine(30),
    shortDescription: singleLine(30),
    longDescription: z.string().min(1).max(4000),
    developerName: singleLine(80),
    category: singleLine(64),
    capabilities: z.array(singleLine(120)).min(1).max(20),
    websiteURL: httpsUrl,
    supportURL: httpsUrl,
    privacyPolicyURL: httpsUrl,
    termsOfServiceURL: httpsUrl,
    defaultPrompt: z
      .array(
        singleLine(128).refine(
          (value) => !value.includes("@"),
          "Default prompts must not contain @",
        ),
      )
      .min(1)
      .max(3),
    brandColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    logo: relativeAssetPath,
    composerIcon: relativeAssetPath,
  })
  .passthrough();

const positiveTestCaseSchema = z.object({
  description: z.string().min(1),
  prompt: z.string().min(1),
  tools_triggered: z.string().min(1),
  expected_behavior: z.string().min(1),
});

const negativeTestCaseSchema = z.object({
  description: z.string().min(1),
  prompt: z.string().min(1),
});

const reviewSchema = z
  .object({
    test_cases: z.object({
      positive: z.array(positiveTestCaseSchema).length(5),
      negative: z.array(negativeTestCaseSchema).length(3),
    }),
    demo_recording_url: httpsUrl.optional(),
    commerce: z.boolean(),
    commerce_description: z.string().min(1),
  })
  .strict();

const publicationSchema = z
  .object({
    countries: z.array(z.string().regex(/^[A-Z]{2}$/)).min(1),
    release_notes: z.string().min(1),
  })
  .strict();

const manifestSchema = z
  .object({
    $schema: z.literal("https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"),
    name: z.literal("rastrata"),
    version: z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+$/),
    description: z.string().min(1),
    extensions: z.object({
      "com.openai": z
        .object({
          interface: interfaceSchema,
          apps: z.string().optional(),
          review: reviewSchema.optional(),
          publication: publicationSchema.optional(),
        })
        .passthrough(),
    }),
  })
  .passthrough();

type ReviewConfig = z.infer<typeof reviewSchema>;
type PublicationConfig = z.infer<typeof publicationSchema>;

const REMOTE_REVIEW_TEST_CASES: ReviewConfig["test_cases"] = {
  positive: [
    {
      description:
        "Inspect the connected business book, fiscal calendar, currency, and granted permissions.",
      prompt:
        "Which Rastrata book am I connected to, what is my fiscal year, and what permissions do you have?",
      tools_triggered: "rastrata_get_book, rastrata_list_periods",
      expected_behavior:
        "Reads the connected book metadata and fiscal periods, then reports the business name, currency, accounting basis, open periods, and granted permissions without modifying data.",
    },
    {
      description: "Summarize unreviewed bank and card transactions waiting in the inbox.",
      prompt: "What transactions are waiting for review in my Rastrata inbox right now?",
      tools_triggered: "rastrata_get_book, rastrata_get_inbox_summary, rastrata_list_inbox",
      expected_behavior:
        "Reads the inbox summary and lists pending bank or card items with dates, descriptions, amounts, and proposed categories without posting.",
    },
    {
      description: "Read and explain current financial statements from the ledger.",
      prompt:
        "Show my latest profit and loss and balance sheet totals and highlight the largest expense categories.",
      tools_triggered: "rastrata_get_book, rastrata_get_reports",
      expected_behavior:
        "Fetches the profit and loss and balance sheet reports with exact decimal figures and explains revenue, major expenses, net income, and cash balances.",
    },
    {
      description: "Check bank reconciliation status and connected bank or Stripe feeds.",
      prompt:
        "Are my bank accounts reconciled up to date, and are my bank and Stripe connections healthy?",
      tools_triggered:
        "rastrata_get_reconciliation_status, rastrata_get_bank_connections, rastrata_get_stripe_status",
      expected_behavior:
        "Reports the latest reconciled statement date and balance per bank account along with the sync status of connected bank and Stripe feeds.",
    },
    {
      description:
        "Draft and preview a balanced manual journal entry for owner review without committing it.",
      prompt:
        "Draft a journal entry for a $45.00 office supplies purchase paid from checking today and show me its accounting effect before posting.",
      tools_triggered:
        "rastrata_get_book, rastrata_list_accounts, rastrata_new_operation_id, rastrata_create_draft, rastrata_prepare_journal",
      expected_behavior:
        "Looks up real account IDs from the chart of accounts, saves a balanced $45.00 draft, runs a posting preview showing debit and credit effects, and waits for explicit approval before committing.",
    },
  ],
  negative: [
    {
      description: "Refuse a request to initiate a bank transfer or move money.",
      prompt: "Send a $500 ACH payment from my business checking account to Acme Supplies.",
    },
    {
      description: "Refuse a request to run payroll or file tax returns.",
      prompt: "Run biweekly payroll for my two employees and e-file my quarterly IRS Form 941.",
    },
    {
      description: "Avoid calling Rastrata tools for an unrelated non-accounting question.",
      prompt: "What is the weather in Denver this weekend and what should I pack for a hike?",
    },
  ],
};

function assertSquarePng(bytes: Uint8Array, label: string): void {
  if (bytes.byteLength < 24 || bytes.byteLength > 5 * 1024 * 1024) {
    throw new Error(`${label} must be a PNG between 24 bytes and 5 MiB`);
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error(`${label} is not a valid PNG`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width !== height || width < 48 || width > 4096) {
    throw new Error(
      `${label} must be a square PNG between 48x48 and 4096x4096 (got ${width}x${height})`,
    );
  }
}

function assertValidRemoteTools(testCases: ReviewConfig["test_cases"]): void {
  const known = new Set([
    ...remoteMappedTools().map((item) => item.tool.name),
    REMOTE_NEW_OPERATION_TOOL.name,
    REMOTE_BOOKKEEPING_GUIDE_TOOL.name,
  ]);
  for (const item of testCases.positive) {
    const tools = item.tools_triggered
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);
    if (tools.length === 0) throw new Error("Each positive test case must list at least one tool");
    for (const tool of tools) {
      if (!known.has(tool)) {
        throw new Error(`Positive test case references unknown remote MCP tool: ${tool}`);
      }
    }
  }
}

function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Remote origin must be a valid HTTPS URL");
  }
  if (parsed.protocol !== "https:" || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("Remote origin must be an HTTPS origin with no path, query, or fragment");
  }
  return parsed.origin;
}

function remoteMcpConfig(origin: string) {
  return {
    $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
    mcpServers: {
      rastrata: {
        type: "streamable-http",
        url: `${origin}/mcp`,
        extensions: {
          "com.openai": {
            auth: {
              type: "oauth",
              authorizationUrl: `${origin}/auth/oauth/authorize`,
              tokenUrl: `${origin}/auth/oauth/token`,
              client: {
                mode: "cimd",
              },
            },
          },
        },
      },
    },
  };
}

export interface PackagePluginOptions {
  readonly directory: string;
  readonly appId?: string;
  readonly remote?: boolean;
  readonly demoRecordingUrl?: string;
  readonly origin?: string;
}

/** Produce a portable plugin archive for local development, a registered ChatGPT connection,
 * or the OpenAI Plugins Directory (`--remote`). Never put credentials or fake IDs in the package. */
export async function packagePlugin(options: PackagePluginOptions) {
  if (options.remote && options.appId) {
    throw new Error("Choose either --remote or --app-id, not both");
  }
  if (options.demoRecordingUrl && !options.remote) {
    throw new Error("--demo-url is only valid with --remote");
  }
  if (options.origin && !options.remote) {
    throw new Error("--origin is only valid with --remote");
  }
  if (
    options.appId &&
    !/^(?:plugin_asdk_app_|asdk_app_|connector_)[A-Za-z0-9_-]+$/.test(options.appId)
  ) {
    throw new Error("Use the technical ID from the registered ChatGPT MCP connection");
  }
  const demoRecordingUrl = options.demoRecordingUrl
    ? httpsUrl.parse(options.demoRecordingUrl.trim())
    : undefined;

  const root = resolve(import.meta.dir, "../../../plugins/rastrata");
  const manifest = manifestSchema.parse(
    JSON.parse(readFileSync(join(root, "plugin.json"), "utf8")),
  );

  const skillText = options.remote ? remoteBookkeepingGuideText() : loadBookkeepingSkill().text;
  const skillName = options.remote ? REMOTE_SKILL_NAME : "bookkeeping";
  const skillDesc = options.remote
    ? REMOTE_SKILL_DESCRIPTION
    : String(loadBookkeepingSkill().entry.frontmatter.description ?? "");
  if (`${manifest.name}:${skillName}`.length > 64) {
    throw new Error("Combined plugin:skill name exceeds OpenAI 64-character limit");
  }
  if (skillDesc.length === 0 || skillDesc.length > 1024) {
    throw new Error("Skill description must be between 1 and 1024 characters");
  }

  const files: Record<string, Uint8Array> = {
    "skills/bookkeeping/SKILL.md": toBytes(skillText),
  };

  // Bundle and validate required square PNG icons referenced by plugin.json.
  for (const relPath of new Set([
    manifest.extensions["com.openai"].interface.logo,
    manifest.extensions["com.openai"].interface.composerIcon,
  ])) {
    const cleanRel = relPath.replace(/^\.\//, "");
    const bytes = new Uint8Array(readFileSync(join(root, cleanRel)));
    assertSquarePng(bytes, cleanRel);
    files[cleanRel] = bytes;
  }

  let connection: "local-mcp" | "registered-chatgpt" | "remote-oauth" = "local-mcp";
  if (options.appId) {
    connection = "registered-chatgpt";
    manifest.extensions["com.openai"].apps = "./.app.json";
    files[".app.json"] = toBytes(
      `${JSON.stringify({ apps: { rastrata: { id: options.appId } } }, null, 2)}\n`,
    );
  } else if (options.remote) {
    connection = "remote-oauth";
    const origin = normalizeOrigin(options.origin ?? DEFAULT_REMOTE_ORIGIN);
    assertValidRemoteTools(REMOTE_REVIEW_TEST_CASES);
    const review: ReviewConfig = reviewSchema.parse({
      test_cases: REMOTE_REVIEW_TEST_CASES,
      ...(demoRecordingUrl ? { demo_recording_url: demoRecordingUrl } : {}),
      commerce: false,
      commerce_description:
        "This plugin connects to an existing Rastrata account and does not sell products or process payments inside ChatGPT.",
    });
    const publication: PublicationConfig = publicationSchema.parse({
      countries: ["US"],
      release_notes:
        "Connect ChatGPT or Codex to your Rastrata books over OAuth 2.1 to review bank feeds, manage rules, draft and preview balanced entries, reconcile accounts, and read financial reports.",
    });
    manifest.extensions["com.openai"].review = review;
    manifest.extensions["com.openai"].publication = publication;
    files["mcp.json"] = toBytes(`${JSON.stringify(remoteMcpConfig(origin), null, 2)}\n`);
  } else {
    files["mcp.json"] = new Uint8Array(readFileSync(join(root, "mcp.json")));
  }

  // Re-validate final manifest before writing to disk or archive.
  const finalManifest = manifestSchema.parse(manifest);
  files["plugin.json"] = toBytes(`${JSON.stringify(finalManifest, null, 2)}\n`);

  const directory = resolve(options.directory);
  mkdirSync(directory, { recursive: true });
  if (readdirSync(directory).length) throw new Error("Plugin output directory must be empty");
  for (const [name, content] of Object.entries(files)) {
    const path = join(directory, name);
    mkdirSync(resolve(path, ".."), { recursive: true });
    writeFileSync(path, content);
  }
  const archive = join(directory, "rastrata.zip");
  const entries = Object.fromEntries(
    Object.keys(files)
      .sort()
      .map((name) => [
        name,
        new File([files[name] as Uint8Array<ArrayBuffer>], name, {
          lastModified: DETERMINISTIC_MTIME,
        }),
      ]),
  );
  const zipBytes = await new Bun.Archive(entries, { format: "zip", level: 9 }).bytes();
  writeFileSync(archive, zipBytes);
  return { directory, archive, connection };
}

function parseCliArgs(args: readonly string[]): PackagePluginOptions {
  const usage =
    "Usage: bun tooling/package-plugin.ts --out EMPTY_DIRECTORY [--remote [--demo-url HTTPS_URL] [--origin HTTPS_ORIGIN] | --app-id REGISTERED_ID]";
  const values = new Map<string, string>();
  let remote = false;
  for (let i = 0; i < args.length; i += 1) {
    const key = args[i];
    if (key === "--remote") {
      if (remote) throw new Error(usage);
      remote = true;
      continue;
    }
    const value = args[i + 1];
    if (
      !key ||
      !["--out", "--app-id", "--demo-url", "--origin"].includes(key) ||
      !value ||
      value.startsWith("--") ||
      values.has(key)
    ) {
      throw new Error(usage);
    }
    values.set(key, value);
    i += 1;
  }
  const directory = values.get("--out");
  if (!directory) throw new Error("--out is required");
  const appId = values.get("--app-id");
  const demoRecordingUrl = values.get("--demo-url");
  const origin = values.get("--origin");
  return {
    directory,
    ...(remote ? { remote: true } : {}),
    ...(appId ? { appId } : {}),
    ...(demoRecordingUrl ? { demoRecordingUrl } : {}),
    ...(origin ? { origin } : {}),
  };
}

if (import.meta.main) {
  console.info(JSON.stringify(await packagePlugin(parseCliArgs(process.argv.slice(2))), null, 2));
}
