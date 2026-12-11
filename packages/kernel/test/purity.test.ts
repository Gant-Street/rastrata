import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * The kernel's functions only compute: the same inputs give the same result on every machine,
 * which is what the Lean model in `proofs/` assumes. `tsconfig.json` compiles `src/` without
 * host types, so network, file, process, console, timer and Web Crypto calls do not compile
 * there (see `environment.d.ts`). The language itself still offers a clock, randomness and the
 * host's locale and time zone, and `globalThis`, `eval` and `Function` reach around the type
 * check, so this test refuses those, and any import other than the kernel's own files and
 * `node:crypto`.
 */

const SOURCE_DIR = join(import.meta.dir, "../src");
const ALLOWED_PACKAGES: ReadonlySet<string> = new Set(["node:crypto"]);

const FORBIDDEN: readonly { readonly reason: string; readonly pattern: RegExp }[] = [
  { reason: "reads the clock: Date.now", pattern: /\bDate\s*\.\s*now\b/ },
  { reason: "reads the clock: new Date without an argument", pattern: /\bnew\s+Date\b(?!\s*\(\s*[^\s)])/ },
  { reason: "reads the clock: Date called without new", pattern: /(?<!\bnew\s+)(?<![\w$.])Date\s*\(/ },
  { reason: "reads randomness: Math.random", pattern: /\bMath\s*\.\s*random\b/ },
  { reason: "reads the host's locale or time zone: Intl", pattern: /\bIntl\b/ },
  { reason: "reads the host's locale: toLocale*", pattern: /\.toLocale\w*\s*\(/ },
  { reason: "reads the host's locale: localeCompare", pattern: /\.localeCompare\s*\(/ },
  {
    reason: "reads the host's time zone: local-time Date method",
    pattern: /\.(?:get|set)(?:FullYear|Month|Date|Day|Hours|Minutes|Seconds|Milliseconds|TimezoneOffset)\s*\(|\.to(?:Date|Time)String\s*\(/,
  },
  { reason: "reaches around the type check: globalThis", pattern: /\bglobalThis\b/ },
  { reason: "reaches around the type check: eval", pattern: /(?<![\w$.])eval\s*\(/ },
  { reason: "reaches around the type check: Function", pattern: /(?<![\w$.])(?:new\s+)?Function\s*\(/ },
];

const transpiler = new Bun.Transpiler({ loader: "ts" });

/** What in this TypeScript breaks determinism. Comments and types are removed first. */
function impurities(source: string): string[] {
  const code = transpiler.transformSync(source);
  const found = FORBIDDEN.filter(({ pattern }) => pattern.test(code)).map(({ reason }) => reason);
  for (const { path } of transpiler.scanImports(source)) {
    if (!path.startsWith("./") && !ALLOWED_PACKAGES.has(path)) found.push(`imports ${path}`);
  }
  return found;
}

describe("kernel purity", () => {
  const files = readdirSync(SOURCE_DIR).filter((name) => name.endsWith(".ts")).sort();

  test("finds the kernel's source files", () => {
    expect(files).toContain("book.ts");
    expect(files).toContain("canonical.ts");
  });

  for (const file of files) {
    test(`${file} never reads the clock, randomness, the host locale or another module`, () => {
      expect(impurities(readFileSync(join(SOURCE_DIR, file), "utf8"))).toEqual([]);
    });
  }

  test("the check refuses each way of breaking determinism", () => {
    const refused = [
      "export const a = () => Date.now();",
      "export const a = () => new Date();",
      "export const a = () => new Date;",
      "export const a = () => Date();",
      "export const a = () => Math.random();",
      "export const a = () => new Intl.DateTimeFormat().format(0);",
      "export const a = (d: Date) => d.toLocaleDateString();",
      "export const a = (x: string, y: string) => x.localeCompare(y);",
      "export const a = (d: Date) => d.getHours();",
      "export const a = (d: Date) => d.getTimezoneOffset();",
      "export const a = (d: Date) => d.toDateString();",
      "export const a = () => (globalThis as { fetch?: unknown }).fetch;",
      "export const a = (s: string) => eval(s);",
      "export const a = (s: string) => new Function(s);",
      'import { readFileSync } from "node:fs"; export const a = readFileSync;',
      'export const a = () => import("node:fs");',
      'export { createHash } from "node:crypto"; export * from "node:fs";',
    ];
    for (const source of refused) expect({ source, impurities: impurities(source) }).not.toEqual({ source, impurities: [] });
  });

  test("the check allows computing with dates the caller supplies", () => {
    const allowed = [
      'export const a = (s: string) => new Date(Date.parse(`${s}T00:00:00Z`) + 86_400_000).toISOString();',
      "export const a = (d: Date) => [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];",
      'import { createHash } from "node:crypto"; export const a = () => createHash("sha256");',
      'import { b } from "./b.ts"; export const a = b;',
      "// Date.now() and Math.random() are fine in a comment.\nexport const a = 1;",
    ];
    for (const source of allowed) expect({ source, impurities: impurities(source) }).toEqual({ source, impurities: [] });
  });
});
