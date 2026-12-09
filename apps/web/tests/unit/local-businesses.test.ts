import { describe, expect, test } from "bun:test";
import { Account } from "../../src/account";
import { readBusinessOperation } from "../../src/local-businesses";

describe("Account.tokenFor and readBusinessOperation", () => {
  test("caches peer workspace tokens until the 15s expiry buffer and refreshes on force", async () => {
    let now = 1_000_000;
    let calls = 0;
    const account = new Account({
      now: () => now,
      sleep: async () => {},
      storage: null,
      ask: async (input, init) => {
        expect(String(input)).toBe("/auth/workspace-token");
        const body = JSON.parse(String(init?.body)) as { workspace: string };
        calls += 1;
        return new Response(
          JSON.stringify({ token: `tok-${body.workspace}-${calls}`, expiresIn: 120 }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });

    const first = await account.tokenFor("wsp-b");
    const second = await account.tokenFor("wsp-b");
    expect(first).toBe("tok-wsp-b-1");
    expect(second).toBe("tok-wsp-b-1");
    expect(calls).toBe(1);

    // Within 15s of expiry -> refreshes automatically.
    now += 110_000;
    const refreshed = await account.tokenFor("wsp-b");
    expect(refreshed).toBe("tok-wsp-b-2");
    expect(calls).toBe(2);

    // Explicit force=true after a 401 -> bypasses cache and re-mints.
    const forced = await account.tokenFor("wsp-b", true);
    expect(forced).toBe("tok-wsp-b-3");
    expect(calls).toBe(3);
  });

  test("retries once on 401 with forced token refresh and retries 503 cold-book lease handover", async () => {
    const tokenForces: boolean[] = [];
    let attempt = 0;
    const sleeps: number[] = [];

    let currentToken = "stale-token";
    const result = await readBusinessOperation(
      "wsp-cold",
      "accounts.list",
      {},
      {
        tokenFor: async (_id, force = false) => {
          tokenForces.push(force);
          if (force) currentToken = "fresh-token";
          return currentToken;
        },
        sleepImpl: async (ms) => {
          sleeps.push(ms);
        },
        fetchImpl: (async (_url, init) => {
          attempt += 1;
          const headers = init?.headers as Record<string, string>;
          if (attempt === 1) {
            expect(headers.authorization).toBe("Bearer stale-token");
            return new Response(JSON.stringify({ ok: false }), { status: 401 });
          }
          if (attempt === 2) {
            expect(headers.authorization).toBe("Bearer fresh-token");
            return new Response("cold book waking up", {
              status: 503,
              headers: { "retry-after": "1" },
            });
          }
          return new Response(JSON.stringify({ ok: true, data: { accounts: [] } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }) as typeof fetch,
      },
    );

    expect(result).toEqual({ accounts: [] } as unknown as typeof result);
    expect(tokenForces).toEqual([false, true, false]);
    expect(sleeps).toEqual([1000]);
    expect(attempt).toBe(3);
  });
});
