import { ApplicationError } from "@rastrata/application/schema";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mappedTools } from "./tools.ts";

export const SKILL_URI = "skill://rastrata/bookkeeping/SKILL.md";

/** Short, memorable topic slugs mirroring `apps/terminal/internal/agentkit/guide.go` so MCP
 * (`rastrata_get_bookkeeping_guide({ topic })`) and CLI (`rastrata agent guide --topic`) match. */
const SHORT_SLUGS: Readonly<Record<string, string>> = {
  "Running the books with Rastrata": "runbook",
  "What changed in the books": "changes",
  "Record an economic event": "journals",
  "Recover safely": "recovery",
  "Correct, configure and close": "correct",
  "Bringing in earlier years": "history",
  "Explain figures": "explain",
  "Basis and fiscal calendar": "calendar",
  "Charts, templates and tags": "chart",
  "Reconcile an account to its statement": "reconcile",
  "When an accountant asks for support for a bank balance": "reconcile-report",
  "Stripe: every charge, fee, refund, dispute and payout": "stripe",
  "Bank feed: SimpleFIN Bridge": "bankfeed",
  "Import a bank statement file": "import",
  "Rules and the local classifier": "rules",
  "Work the Inbox (bank, card and Stripe lines)": "inbox",
  "Take a posted line back, and the business name": "undo",
  "Clean up a catch-all account, and fix a category in bulk": "catchall",
  "Back up, verify and export the books": "backups",
  "Read the financial statements": "reports",
  "A line as a share of income": "share",
  "Check period-over-period variances before closing": "variance",
  "Move a business from another system": "cutover",
  "Move a business in with the files its owner has": "intake",
  "Get the books ready for tax time": "tax",
  "See who the books paid and who paid them": "payees",
  "Monthly schedules: prepaids, depreciation and deferred revenue": "schedules",
  "Multi-company consolidation": "consolidation",
  "Tools and operations": "tools",
};

export interface GuideSection {
  readonly slug: string;
  readonly title: string;
  readonly bytes: number;
  readonly text: string;
}

function sha256Digest(text: string): string {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
}

function slugForTitle(title: string, used: Set<string>): string {
  let base = SHORT_SLUGS[title];
  if (!base) {
    base = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!base) base = "section";
  }
  let candidate = base;
  for (let n = 2; used.has(candidate); n++) {
    candidate = `${base}-${n}`;
  }
  used.add(candidate);
  return candidate;
}

export function parseGuideSections(text: string): readonly GuideSection[] {
  const lines = text.split(/(?<=\n)/);
  const used = new Set<string>();
  const sections: GuideSection[] = [];
  let currentTitle = "";
  let current = "";
  const flush = () => {
    if (!currentTitle) return;
    const body = `${current.trim()}\n`;
    const slug = slugForTitle(currentTitle, used);
    sections.push({
      slug,
      title: currentTitle,
      bytes: Buffer.byteLength(body, "utf8"),
      text: body,
    });
  };
  for (const line of lines) {
    if (line.startsWith("## ")) {
      flush();
      currentTitle = line.slice(3).trim();
      current = line;
      continue;
    }
    if (currentTitle) current += line;
  }
  flush();
  return sections;
}

/** Concise bookkeeping guide returned by `rastrata_get_bookkeeping_guide({})` so local MCP clients
 * receive the complete core runbook plus a topic index inline without overflowing context limits. */
export function bookkeepingGuideOverview(skill: BookkeepingSkill): {
  readonly uri: string;
  readonly text: string;
  readonly digest: string;
} {
  const frontmatterMatch = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(skill.text);
  const frontmatter = frontmatterMatch?.[0] ?? "";
  const afterFrontmatter = skill.text.slice(frontmatter.length);
  const markerIndex = afterFrontmatter.indexOf("<!-- agent lane: begin");
  const preamble = markerIndex > 0 ? afterFrontmatter.slice(0, markerIndex).trim() : "";
  const runbookMatch = /<!-- agent lane: begin[^\n]*-->\n([\s\S]*?)<!-- agent lane: end -->/.exec(
    skill.text,
  );
  const runbook = runbookMatch?.[1]?.trim() ?? "";

  const sections = parseGuideSections(skill.text);
  const topicRows = sections
    .filter((section) => section.slug !== "runbook")
    .map((section) => `| \`${section.slug}\` | ${section.title} | ${section.bytes} B |`);

  const parts = [
    frontmatter.trimEnd(),
    preamble,
    runbook,
    [
      "## Detailed topics",
      "",
      'Call `rastrata_get_bookkeeping_guide` with `{ "topic": "<slug>" }` to read one topic (or `{ "topic": "full" }` for the complete guide).',
      "",
      "| Topic | Section | Size |",
      "| --- | --- | --- |",
      ...topicRows,
      `| \`full\` | Complete bookkeeping guide and tool table | ${Buffer.byteLength(skill.text, "utf8")} B |`,
    ].join("\n"),
  ].filter(Boolean);

  const text = `${parts.join("\n\n")}\n`;
  return { uri: SKILL_URI, text, digest: sha256Digest(text) };
}

/** Resolve one guide topic (exact slug, unambiguous prefix, substring, or "full"). */
export function bookkeepingGuideTopic(
  skill: BookkeepingSkill,
  query: string,
): {
  readonly uri: string;
  readonly text: string;
  readonly digest: string;
} {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    throw new ApplicationError("invalid_input", "Topic must be a non-empty string.");
  }
  if (needle === "full" || needle === "all") {
    return { uri: SKILL_URI, text: skill.text, digest: skill.digest };
  }
  const sections = parseGuideSections(skill.text);
  const exact = sections.find((section) => section.slug === needle);
  if (exact) {
    return { uri: SKILL_URI, text: exact.text, digest: sha256Digest(exact.text) };
  }
  const prefix = sections.filter((section) => section.slug.startsWith(needle));
  if (prefix.length === 1 && prefix[0]) {
    return { uri: SKILL_URI, text: prefix[0].text, digest: sha256Digest(prefix[0].text) };
  }
  const matches = sections.filter(
    (section) => section.slug.includes(needle) || section.title.toLowerCase().includes(needle),
  );
  if (matches.length === 1 && matches[0]) {
    return { uri: SKILL_URI, text: matches[0].text, digest: sha256Digest(matches[0].text) };
  }
  if (matches.length > 1) {
    throw new ApplicationError(
      "invalid_input",
      `Topic "${query}" matches more than one section: ${matches.map((item) => item.slug).join(", ")}.`,
    );
  }
  throw new ApplicationError(
    "invalid_input",
    `Unknown topic "${query}"; available topics: ${sections.map((item) => item.slug).join(", ")}, full.`,
  );
}

/** Pairs every tool with its operation, so an agent that reads a lane's section in terms of tools
 * (or the runbook in terms of operations) can find the other name, and so a command-line agent can
 * call any tool's operation with `rastrata call`. It is derived from the operation catalog and the
 * tool metadata, never written by hand, so it cannot go stale. */
export function toolTable(): string {
  const rows = mappedTools().map(
    (item) =>
      `| \`${item.tool.name}\` | \`${item.operation.name}\` | ${item.operation.permission} | ${item.operation.writes ? "yes" : "no"} |`,
  );
  return [
    "## Tools and operations",
    "",
    "Each tool is one operation of the application. From the command line, `rastrata call OPERATION --input -` runs any of them with a JSON object on standard input, and `rastrata schema OPERATION` shows its exact input and output; many also have a shorter command (see `rastrata help`). `Needs` is the permission the connection must hold; `Writes` says whether the operation can change the book. Agent token management (`tokens.*`) belongs to the owner and has no tool.",
    "",
    "| Tool | Operation | Needs | Writes |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

export function loadBookkeepingSkill() {
  const text = `${readFileSync(
    resolve(import.meta.dir, "../../../plugins/rastrata/skills/bookkeeping/SKILL.md"),
    "utf8",
  ).replace(/\n*$/, "\n")}\n${toolTable()}`;
  const frontmatterText = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)?.[1];
  if (!frontmatterText) throw new Error("Bookkeeping skill requires YAML frontmatter");
  const parsed: unknown = Bun.YAML.parse(frontmatterText);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("Invalid skill frontmatter");
  const frontmatter = parsed as Record<string, unknown>;
  if (
    frontmatter.name !== "bookkeeping" ||
    typeof frontmatter.description !== "string" ||
    !frontmatter.description.trim()
  )
    throw new Error("Invalid bookkeeping skill identity");
  const digest = sha256Digest(text);
  return {
    text,
    digest,
    entry: {
      uri: SKILL_URI,
      frontmatter,
      resources: [{ uri: SKILL_URI, digest }],
    },
  };
}

export type BookkeepingSkill = ReturnType<typeof loadBookkeepingSkill>;
