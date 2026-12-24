import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

// A toast with no tone is calm: a black rule, no warning mark, gone after five seconds (kit/toast-options.ts).
// A failure must not vanish before it is read, so a toast shown where a call failed says so with the problem
// tone, which keeps it on screen until it is dismissed. This reads every source file of the web app and
// fails on a `toast.show` inside a `catch` block that names no tone.

const SRC = join(import.meta.dir, "../../src");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

/** The text from `open` (an opening bracket) to its matching closing bracket. Comments, strings and
 * template literals are skipped so a bracket or a quote inside one does not count. */
function balanced(text: string, open: number): string {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  const stack: string[] = [];
  for (let at = open; at < text.length; at += 1) {
    const char = text[at] as string;
    if (char === "/" && text[at + 1] === "/") {
      at = text.indexOf("\n", at);
      if (at === -1) break;
      continue;
    }
    if (char === "/" && text[at + 1] === "*") {
      at = text.indexOf("*/", at + 2) + 1;
      if (at === 0) break;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      for (at += 1; at < text.length && text[at] !== char; at += 1) if (text[at] === "\\") at += 1;
      continue;
    }
    if (pairs[char]) stack.push(pairs[char]);
    else if (char === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return text.slice(open, at + 1);
    }
  }
  return text.slice(open);
}

/** Every `toast.show(...)` inside a `catch` block of `text`, as written. */
function toastsInCatch(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/\bcatch\s*(\([^)]*\))?\s*\{/g)) {
    const block = balanced(text, (match.index ?? 0) + match[0].length - 1);
    for (const call of block.matchAll(/\btoast\.show\(/g))
      found.push(balanced(block, (call.index ?? 0) + call[0].length - 1));
  }
  return found;
}

test("the check finds a toast in a catch block and reads whether it names a tone", () => {
  const code = `try { a(); } catch (cause) { // the book's own words
    toast.show({ message: "x" }); } finally { toast.show({ message: "y" }); }
    try { b(); } catch { if (c) toast.show({ message: \`{\${d}}\`, tone: "problem" }); }`;
  const calls = toastsInCatch(code);
  expect(calls).toHaveLength(2);
  expect(calls[0]).not.toContain("tone:");
  expect(calls[1]).toContain('tone: "problem"');
});

test("a toast shown where a call failed is never calm: it names its tone", () => {
  const calm = sources(SRC).flatMap((file) =>
    toastsInCatch(readFileSync(file, "utf8"))
      .filter((call) => !/\btone\s*:/.test(call))
      .map((call) => `${relative(SRC, file)}: ${call.replace(/\s+/g, " ")}`),
  );
  expect(calm).toEqual([]);
});
