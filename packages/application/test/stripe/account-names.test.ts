import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NEW_ACCOUNT_NAMES, STRIPE_ROLES } from "../../src/stripe/roles.ts";

/** The names of the accounts Rastrata makes are said in two places: the service that makes them, and the Stripe
 * screen that says what it will make before it has. They must be the same names. The screen's words are read as text,
 * because the user interface is not a dependency of the service. */

const WORDS = join(import.meta.dir, "../../../ui/src/stripe/words.ts");

function screenNames(): Record<string, string> {
  const source = readFileSync(WORDS, "utf8");
  const block = /export const newAccountNames[^=]*=\s*\{([^}]*)\}/.exec(source)?.[1];
  if (!block) throw new Error("newAccountNames is not in the Stripe screen's words");
  const names: Record<string, string> = {};
  for (const [, key, name] of block.matchAll(/"?([a-z.-]+)"?\s*:\s*"([^"]+)"/g))
    if (key && name) names[key] = name;
  return names;
}

test("the screen and the service name every account Rastrata makes the same way", () => {
  expect(screenNames()).toEqual({ ...NEW_ACCOUNT_NAMES });
  expect(Object.keys(NEW_ACCOUNT_NAMES).sort()).toEqual([...STRIPE_ROLES].sort());
});
