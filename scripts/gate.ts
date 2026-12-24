/** The everyday check, in under a minute: the static checks and every fast test, side by side on every core.
 *
 *   bun run gate             everything fast (scripts/test-tiers.ts says what is fast)
 *   bun run gate --changed   only the tests that what changed since the last commit can affect
 *                            (and always every screen test)
 *
 * The static checks (types, lint, format, the generated contracts and legal pages) run while the tests do. The tests
 * are one `bun test --parallel` pool, slowest files first (the durations of the last run are kept in
 * .bun-test-timings.json), and the screens' tests (happy-dom) are a second pool after it. The slow tier
 * (`bun run test:slow`) and the real browsers (`bun run test:browser`) are not part of it. */
import { join, resolve } from "node:path";
import { failedFiles } from "./gate-retry.ts";
import { FAST_ROOTS, SLOW_FILES } from "./test-tiers.ts";
import { toolPath } from "./tool-env.ts";

const root = resolve(import.meta.dir, "..");
const changedArg = process.argv.find((arg) => arg === "--changed" || arg.startsWith("--changed="));
const changed = changedArg !== undefined;
const changedBase = changedArg?.includes("=") ? changedArg.slice("--changed=".length) : undefined;
const changedFlag = changed ? (changedBase ? `--changed=${changedBase}` : "--changed") : undefined;
const timings = join(root, ".bun-test-timings.json");

// Go and Node where this computer keeps them (scripts/tool-env.ts); CLAUDECODE keeps the runner's output to the failures.
const env = { ...process.env, PATH: toolPath(), CLAUDECODE: "1" };

/** `again` makes the command that runs only the named files, for a second run of the files that failed. */
type Step = {
  name: string;
  command: string[];
  cwd?: string;
  again?: (files: string[]) => string[];
};
type Result = { step: Step; ok: boolean; seconds: number; output: string; note?: string };

const tests: Step = {
  name: "tests",
  command: [
    "bun",
    "test",
    "--parallel",
    "--timeout",
    "120000",
    `--timings=${timings}`,
    "--update-timings",
    ...(changedFlag ? [changedFlag] : []),
    ...SLOW_FILES.map((file) => `--path-ignore-patterns=${file}`),
    ...FAST_ROOTS,
  ],
  again: (files) => ["bun", "test", "--parallel", "--timeout", "120000", ...files],
};
const screens: Step = {
  name: "screens",
  cwd: "apps/web",
  // Always all of them, also with --changed: `bun test --changed` does not follow an import from one workspace package
  // into another, so a change to shared code ran none of these (20 to 40 seconds).
  // Bun 1.5's `--isolate=modules` shares one Happy DOM module load per worker while giving each file fresh
  // modules, mocks, and DOM window (~1.9 GiB peak RSS at --parallel=4, well within the 11 GiB runner pod).
  command: [
    "bun",
    "test",
    "--isolate=modules",
    "--parallel=4",
    "--conditions",
    "browser",
    "--preload",
    "./tests/support/dom-preload.ts",
    "--timings=.cache/dom-timings.json",
    "--update-timings",
    "./tests/dom",
    "./tests/registry",
  ],
  again: (files) => [
    "bun",
    "test",
    "--isolate=modules",
    "--parallel=4",
    "--conditions",
    "browser",
    "--preload",
    "./tests/support/dom-preload.ts",
    ...files,
  ],
};
// The static checks take a core or two for about fifteen seconds; they run at a lower priority, so the tests (which
// decide how long the gate takes) have the fast cores first and the checks fill the gaps. In `--changed` mode,
// Turborepo filters typecheck to packages changed since the base ref and all their dependents (the full unfiltered
// typecheck runs asynchronously in CI on every push to main).
const typecheckCommand = changed
  ? [
      "nice",
      "-n",
      "10",
      "sh",
      "-c",
      `bun run check:contracts && bun run check:legal && bun run check:help && bunx turbo run typecheck --filter='...[${changedBase ?? "HEAD"}]' && bun check --no-script -p tsconfig.json`,
    ]
  : ["nice", "-n", "10", "bun", "run", "typecheck"];
const statics: Step[] = [
  { name: "lint", command: ["nice", "-n", "10", "bun", "run", "lint"] },
  { name: "format", command: ["nice", "-n", "10", "bun", "run", "format:check"] },
  { name: "types", command: typecheckCommand },
];

async function run(step: Step): Promise<Result> {
  const started = performance.now();
  const child = Bun.spawn(step.command, {
    cwd: join(root, step.cwd ?? "."),
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { step, ok: code === 0, seconds: (performance.now() - started) / 1000, output: out + err };
}

/** A test pool that fails is run once more, for the files that failed: on this shared computer a test can miss a deadline
 * because of what else is running, and a file that passes on its own a moment later did not fail because of the change.
 * A file that fails twice has failed. The second run is named in the result, so a test that needs it twice gets looked at. */
async function runAgain(step: Step): Promise<Result> {
  const first = await run(step);
  if (first.ok || !step.again) return first;
  const files = failedFiles(first.output);
  if (files.length === 0) return first;
  const second = await run({ ...step, command: step.again(files) });
  const seconds = first.seconds + second.seconds;
  if (!second.ok) return { ...second, seconds };
  return {
    ...second,
    seconds,
    note: `${files.length} file(s) passed on a second run: ${files.join(", ")}`,
  };
}

const started = performance.now();
// The screens' tests read the application's style sheet; it is built once here, not by each of their workers.
// Run `screens` after `tests` finishes so Happy DOM workers never overlap with the main test worker pool on
// memory-constrained runners (11 GiB Linux pods / 16 GiB dev laptops).
const css: Step = { name: "css", cwd: "apps/web", command: ["bun", "tooling/dom-css.ts"] };
const builtCss = run(css);
const results = await Promise.all([
  ...statics.map(run),
  runAgain(tests).then(async (tested) => {
    const built = await builtCss;
    return [tested, built, await runAgain(screens)] as const;
  }),
]);
const all = results.flat();
for (const result of all) {
  const line = `${result.ok ? "ok  " : "FAIL"} ${result.step.name.padEnd(8)} ${result.seconds.toFixed(1)}s${result.note ? `  (${result.note})` : ""}`;
  console.log(line);
  if (!result.ok) {
    // Each failing test by name (the runner lists them as it goes), then the end of what it said.
    const lines = result.output.split("\n");
    const failed = lines.filter((text) => text.startsWith("(fail)"));
    console.log([...failed, "", ...lines.slice(-40)].join("\n"));
  }
}
console.log(`gate ${((performance.now() - started) / 1000).toFixed(1)}s`);
process.exit(all.every((result) => result.ok) ? 0 : 1);
