import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? resolve(import.meta.dir, ".."));
const config = resolve(import.meta.dir, "async-lint.json");

/** UI/marketing packages pass async callbacks to JSX attributes (`onClick={async () => ...}`);
 * check every backend/runtime package and service `src/` directory with type-aware async safety rules. */
const SKIP = new Set(["apps/marketing", "apps/web", "packages/ui"]);

const targets = ["packages", "apps"].flatMap((base) =>
  existsSync(join(root, base))
    ? readdirSync(join(root, base))
        .sort()
        .map((name) => `${base}/${name}`)
        .filter((pkg) => !SKIP.has(pkg) && existsSync(join(root, pkg, "src")))
        .map((pkg) => `${pkg}/src`)
    : [],
);

if (targets.length === 0) throw new Error("No backend source directories discovered");

const result = Bun.spawnSync(
  [process.execPath, "lint", "--no-script", "--type-aware", "--config", config, ...targets],
  { cwd: root, stdout: "inherit", stderr: "inherit" },
);

process.exit(result.exitCode ?? 1);
