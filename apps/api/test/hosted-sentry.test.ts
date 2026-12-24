import { expect, test } from "bun:test";
import { HostedSentry, parseSentryDsn, scrubSentryText } from "../src/hosted-sentry.ts";

const TEST_DSN = "https://0123456789abcdef0123456789abcdef@o123456.ingest.us.sentry.io/987654321";

test("HostedSentry stays completely dormant with zero network calls when unconfigured", async () => {
  let called = 0;
  const sentry = new HostedSentry({
    fetch: async () => {
      called += 1;
      return new Response("{}", { status: 200 });
    },
  });
  expect(await sentry.ready()).toBe(false);
  await sentry.captureException(new Error("local error"));
  await sentry.captureMessage("local message");
  expect(called).toBe(0);
});

test("HostedSentry discovers DSN from /auth/config in hosted mode and stays dormant when observability is null", async () => {
  const calls: string[] = [];
  const off = new HostedSentry({
    configOrigin: "https://selfhosted.example",
    fetch: async (input) => {
      calls.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      return Response.json({ observability: null });
    },
  });
  expect(await off.ready()).toBe(false);
  await off.captureMessage("should not send");
  expect(calls).toEqual(["https://selfhosted.example/auth/config"]);

  const sent: Array<{ url: string; auth: string | null; body: string }> = [];
  const on = new HostedSentry({
    configOrigin: "https://app.rastrata.com",
    release: "abc1234",
    fetch: async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/auth/config")) {
        return Response.json({ observability: { posthogKey: null, sentryDsn: TEST_DSN } });
      }
      sent.push({
        url,
        auth: new Headers(init?.headers).get("x-sentry-auth"),
        body: String(init?.body ?? ""),
      });
      return new Response("{}", { status: 200 });
    },
  });
  expect(await on.ready()).toBe(true);
  await on.captureException(
    new Error("failure for founder@acme.com with rso_1234567890abcdef and Bearer jwt.secret.tok"),
    { route: "/v1/journal.list?token=secret", method: "POST" },
  );
  expect(sent).toHaveLength(1);
  expect(sent[0]?.url).toBe("https://o123456.ingest.us.sentry.io/api/987654321/envelope/");
  expect(sent[0]?.auth).toContain("sentry_client=rastrata-api/1.0");
  expect(sent[0]?.body).toContain('"service":"rastrata-api"');
  expect(sent[0]?.body).toContain('"release":"abc1234"');
  expect(sent[0]?.body).toContain('"environment":"production"');
  expect(sent[0]?.body).toContain('"route":"/v1/journal.list"');
  expect(sent[0]?.body).not.toContain("token=secret");
  expect(sent[0]?.body).not.toContain("founder@acme.com");
  expect(sent[0]?.body).not.toContain("rso_1234567890abcdef");
  expect(sent[0]?.body).not.toContain("jwt.secret.tok");
});

test("HostedSentry deduplicates identical fingerprints inside the cooldown window unless forced", async () => {
  let now = 1_000;
  let sends = 0;
  const sentry = new HostedSentry({
    dsn: TEST_DSN,
    now: () => now,
    fetch: async () => {
      sends += 1;
      return new Response("{}", { status: 200 });
    },
  });
  await sentry.captureMessage("store timeout", {
    fingerprint: ["hosted-store-timeout"],
    cooldownMs: 60_000,
  });
  now = 20_000;
  await sentry.captureMessage("store timeout", {
    fingerprint: ["hosted-store-timeout"],
    cooldownMs: 60_000,
  });
  expect(sends).toBe(1);

  // Forced capture (fatal crash / ledger mismatch) bypasses cooldown.
  await sentry.captureMessage("store timeout", {
    fingerprint: ["hosted-store-timeout"],
    cooldownMs: 60_000,
    force: true,
  });
  expect(sends).toBe(2);

  // After cooldown window, regular captures resume.
  now = 70_000;
  await sentry.captureMessage("store timeout", {
    fingerprint: ["hosted-store-timeout"],
    cooldownMs: 60_000,
  });
  expect(sends).toBe(3);
});

test("parseSentryDsn and scrubSentryText reject insecure DSNs and redact secrets", () => {
  expect(parseSentryDsn("http://key@example.com/1")).toBeNull();
  expect(parseSentryDsn(TEST_DSN)?.projectId).toBe("987654321");
  expect(scrubSentryText("rsv_abcdef1234567890")).toBe("[redacted-token]");
});
