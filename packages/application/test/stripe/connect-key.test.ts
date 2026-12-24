import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { localStripeKeySource } from "../../src/local/stripe-key.ts";
import { configureStripeRuntime } from "../../src/slices/stripe/runtime.ts";
import { KEY_FILE_NAME } from "../../src/stripe/credentials.ts";
import { fakeStripe } from "./fake-stripe.ts";
import { ACCOUNT_ID, fakeKey } from "./fixtures.ts";
import { KEY, type World, uuid, world } from "./slice-support.ts";

/** `stripe.connectKey`: the owner pastes a key, Rastrata asks Stripe once whose it is, and keeps it in a private file
 * beside the book. The key is never in an answer, in the book, or anywhere but that file. */

const open: World[] = [];
afterEach(() => {
  for (const w of open.splice(0)) w.close();
});

/** A book whose key comes from the local runtime's source: the file beside it, or the variable in `env`. */
async function local(
  env: Record<string, string> = {},
  options: Parameters<typeof world>[0] = {},
): Promise<World> {
  const w = await world({
    ...options,
    keySource: (directory) => localStripeKeySource(directory, env),
  });
  open.push(w);
  return w;
}

const keyFile = (w: World): string => join(dirname(w.path), KEY_FILE_NAME);

/** Every byte the book keeps on disk (the database and its journal), as text. */
const everythingKept = (w: World): string =>
  readdirSync(dirname(w.path))
    .filter((name) => name.startsWith("book.sqlite"))
    .map((name) => readFileSync(join(dirname(w.path), name)).toString("latin1"))
    .join("\n");

test("a pasted key is checked with one read of Stripe, kept in a file only the service's user can read, and never echoed", async () => {
  const w = await local();
  expect((await w.call("stripe.status")).body.data.key).toMatchObject({
    present: false,
    ending: null,
  });
  const id = uuid();
  const connected = await w.call("stripe.connectKey", { key: `  ${KEY}\n` }, id);
  expect(connected.status, JSON.stringify(connected.body.error ?? null)).toBe(200);
  expect(connected.body.data).toEqual({
    key: {
      present: true,
      source: "file",
      ending: KEY.slice(-4),
      mode: "live",
      restricted: true,
      problem: null,
      warning: null,
    },
    account: {
      id: ACCOUNT_ID,
      displayName: "Example Co",
      defaultCurrency: "USD",
      timeZone: "America/Denver",
    },
  });
  // One request, for the account, with the key in the header and never in the address.
  expect(w.stripe.seen.map((s) => `${s.method} ${s.path}`)).toEqual(["GET /v1/account"]);
  expect(w.stripe.seen.every((s) => s.authorised && !s.keyInUrl)).toBe(true);
  // The file holds the key, trimmed, and only its owner may read or write it.
  expect(readFileSync(keyFile(w), "utf8").trim()).toBe(KEY);
  expect(statSync(keyFile(w)).mode & 0o777).toBe(0o600);
  // No answer and nothing in the book holds it: only how it ends.
  expect(JSON.stringify(connected.body)).not.toContain(KEY);
  const status = await w.call("stripe.status");
  expect(JSON.stringify(status.body)).not.toContain(KEY);
  expect(status.body.data.key).toMatchObject({
    present: true,
    source: "file",
    ending: KEY.slice(-4),
  });
  expect(everythingKept(w)).not.toContain(KEY);
  // The same request again is answered from what was kept, without asking Stripe again.
  const again = await w.call("stripe.connectKey", { key: `  ${KEY}\n` }, id);
  expect(again.body).toEqual(connected.body);
  expect(w.stripe.seen).toHaveLength(1);
  // Nothing was imported or made; the reading is a sync, and it reads the key from the file.
  expect(w.port.items.size).toBe(0);
  const sync = await w.call("stripe.sync", {}, uuid());
  expect(sync.body.ok, JSON.stringify(sync.body.error ?? null)).toBe(true);
  expect(sync.body.data.run.payouts).toBe(6);
});

test("a key in RASTRATA_STRIPE_KEY wins: nothing is pasted over it, and status says where the key comes from", async () => {
  const w = await local({ RASTRATA_STRIPE_KEY: KEY });
  const status = (await w.call("stripe.status")).body.data;
  expect(status.key).toMatchObject({ present: true, source: "environment", ending: KEY.slice(-4) });
  const refused = await w.call("stripe.connectKey", { key: fakeKey("OTHER") }, uuid());
  expect(refused.status).toBe(409);
  expect(refused.body.error.code).toBe("stripe_key_from_environment");
  expect(refused.body.error.message).toContain("RASTRATA_STRIPE_KEY");
  expect(JSON.stringify(refused.body)).not.toContain(fakeKey("OTHER"));
  expect(existsSync(keyFile(w))).toBe(false);
  expect(w.stripe.seen).toEqual([]);
});

test("a key that is not one, or one Stripe refuses, is not kept, and the answer never repeats it", async () => {
  const w = await local();
  const notAKey = "pk_live_ThisIsAPublishableKeyNotASecret";
  const shape = await w.call("stripe.connectKey", { key: notAKey }, uuid());
  expect(shape.status).toBe(400);
  expect(shape.body.error.code).toBe("stripe_key_invalid");
  expect(JSON.stringify(shape.body)).not.toContain(notAKey);
  expect(w.stripe.seen).toEqual([]);
  // The right shape, but not a key Stripe knows.
  const stranger = fakeKey("STRANGER");
  const rejected = await w.call("stripe.connectKey", { key: stranger }, uuid());
  expect(rejected.body.error.code).toBe("stripe_key_rejected");
  expect(rejected.body.error.message).toContain("Nothing was saved.");
  expect(JSON.stringify(rejected.body)).not.toContain(stranger);
  // A key Stripe knows but that may not read the account.
  w.stripe.intercept(() =>
    Response.json(
      { error: { type: "invalid_request_error", message: "The key lacks rak_account_read." } },
      { status: 403 },
    ),
  );
  const denied = await w.call("stripe.connectKey", { key: KEY }, uuid());
  expect(denied.body.error.code).toBe("stripe_permission_denied");
  expect(existsSync(keyFile(w))).toBe(false);
  expect(everythingKept(w)).not.toContain(stranger);
});

test("a key for another Stripe account, or for the other mode, than these books read is refused before it is kept", async () => {
  const w = await local({}, { key: KEY });
  // These books have read the fixture's account in live mode.
  expect((await w.call("stripe.connectKey", { key: KEY }, uuid())).body.ok).toBe(true);
  expect((await w.call("stripe.sync", {}, uuid())).body.ok).toBe(true);
  const kept = readFileSync(keyFile(w), "utf8");

  const test = ["rk", "test", "FIXTUREThisIsNotARealKey000000"].join("_");
  const mode = await w.call("stripe.connectKey", { key: test }, uuid());
  expect(mode.status).toBe(409);
  expect(mode.body.error.code).toBe("stripe_mode_changed");

  const other = fakeKey("OTHER");
  const elsewhere = fakeStripe(
    { ...w.scenario, account: { ...w.scenario.account, id: "acct_1SomebodyElse0001" } },
    { key: other },
  );
  configureStripeRuntime(w.service, { fetch: elsewhere.fetch });
  const changed = await w.call("stripe.connectKey", { key: other }, uuid());
  expect(changed.status).toBe(409);
  expect(changed.body.error.code).toBe("stripe_account_changed");
  expect(readFileSync(keyFile(w), "utf8")).toBe(kept);
});

test("connecting a key needs the configure permission, and a service that keeps no key says how Stripe gets in", async () => {
  const w = await local();
  const drafting = await w.call("stripe.connectKey", { key: KEY }, uuid(), ["read", "draft"]);
  expect(drafting.body.error.code).toBe("permission_denied");
  expect(w.stripe.seen).toEqual([]);

  const hosted = await world({ key: null, senderFetches: true });
  open.push(hosted);
  const refused = await hosted.call("stripe.connectKey", { key: KEY }, uuid());
  expect(refused.status).toBe(409);
  expect(refused.body.error.code).toBe("stripe_key_not_kept");
  expect(refused.body.error.message).toContain("Connect Stripe");
  expect(hosted.stripe.seen).toEqual([]);
});
