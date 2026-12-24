import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APPLICATION_API_VERSION } from "@rastrata/application/schema";
import { DataDirectoryError, resolvePort } from "../src/data-directory.ts";
import { INSECURE_SESSION_COOKIE, SESSION_COOKIE } from "../src/hosted-session.ts";
import { resolveInstalledNetwork, startInstalledService } from "../src/installed.ts";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), "rastrata-network-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const webDir = join(dir, "web");
  mkdirSync(join(webDir, "help-content"), { recursive: true });
  writeFileSync(join(webDir, "index.html"), "<!doctype html><title>App</title><div id=app></div>");
  writeFileSync(
    join(webDir, "signin.html"),
    "<!doctype html><title>Sign in</title><div id=signin></div>",
  );
  writeFileSync(join(webDir, "help-content", "guide.md"), "# Secret help");
  return { dir, dataDir: join(dir, "data"), webDir };
}

test("network config refuses non-loopback bind without a strong password and handles secrets files, PORT, and Railway origin", () => {
  expect(() => resolveInstalledNetwork({ RASTRATA_BIND: "0.0.0.0" })).toThrow(DataDirectoryError);
  expect(() =>
    resolveInstalledNetwork({ RASTRATA_BIND: "0.0.0.0", RASTRATA_PASSWORD: "short" }),
  ).toThrow("at least 12 characters");
  expect(() =>
    resolveInstalledNetwork({
      RASTRATA_BIND: "0.0.0.0",
      RASTRATA_PASSWORD: "long-enough-password-1",
      RASTRATA_PASSWORD_FILE: "/tmp/pw",
    }),
  ).toThrow("not both");
  expect(() =>
    resolveInstalledNetwork({ RASTRATA_BIND: "0.0.0.0", RASTRATA_PASSWORD_FILE: "relative.txt" }),
  ).toThrow("absolute path");

  const { dir } = makeWorkspace();
  const secretPath = join(dir, "pw.txt");
  writeFileSync(secretPath, "my-super-secret-passphrase\n");
  const fromFile = resolveInstalledNetwork({
    RASTRATA_BIND: "0.0.0.0",
    RASTRATA_PASSWORD_FILE: secretPath,
    RAILWAY_PUBLIC_DOMAIN: "books-demo.up.railway.app",
  });
  expect(fromFile.options?.password).toBe("my-super-secret-passphrase");
  expect(fromFile.options?.serving.publicOrigin?.origin).toBe("https://books-demo.up.railway.app");
  expect(fromFile.options?.serving.hosts.has("books-demo.up.railway.app")).toBe(true);
  expect(fromFile.options?.secureCookie).toBe(true);
  expect(fromFile.insecureHttpWarning).toBeUndefined();

  // Default Docker local run: 0.0.0.0 + password without explicit hosts allows loopback names only.
  const localDocker = resolveInstalledNetwork({
    RASTRATA_BIND: "0.0.0.0",
    RASTRATA_PASSWORD: "my-super-secret-passphrase",
  });
  expect(localDocker.options?.serving.hosts.has("localhost")).toBe(true);
  expect(localDocker.options?.serving.hosts.has("127.0.0.1")).toBe(true);
  expect(localDocker.options?.secureCookie).toBe(true);

  // Explicit plain-HTTP non-loopback LAN origin drops Secure cookie with a warning.
  const lan = resolveInstalledNetwork({
    RASTRATA_BIND: "0.0.0.0",
    RASTRATA_PASSWORD: "my-super-secret-passphrase",
    RASTRATA_PUBLIC_ORIGIN: "http://192.168.1.50:7278",
  });
  expect(lan.options?.secureCookie).toBe(false);
  expect(lan.insecureHttpWarning).toContain("plain HTTP");

  // Port precedence: RASTRATA_API_PORT > config.json > PORT > 7278.
  expect(resolvePort({ PORT: "8080" })).toBe(8080);
  expect(resolvePort({ PORT: "8080" }, { port: 7300 })).toBe(7300);
  expect(resolvePort({ RASTRATA_API_PORT: "7400", PORT: "8080" }, { port: 7300 })).toBe(7400);
});

test("network password mode blocks same-origin auto-elevation, gates signin.html, supports session cookie and Bearer tokens, and exposes /live and /ready", async () => {
  const { dataDir, webDir } = makeWorkspace();
  const password = "correct-horse-battery-staple";
  const installed = await startInstalledService({
    webDirectory: webDir,
    env: {
      RASTRATA_DATA_DIR: dataDir,
      RASTRATA_API_PORT: "0",
      RASTRATA_BIND: "0.0.0.0",
      RASTRATA_PASSWORD: password,
      RASTRATA_PUBLIC_ORIGIN: "https://books.example.com",
      RASTRATA_ALLOWED_HOSTS: "books.example.com,127.0.0.1",
      RASTRATA_BACKUPS: "off",
    },
  });
  cleanup.push(() => installed.stop());
  const base = `http://127.0.0.1:${installed.port}`;
  const host = `127.0.0.1:${installed.port}`;
  const origin = `https://${host}`;

  // /live and /ready answer on ANY Host (container orchestrator / Docker HEALTHCHECK).
  for (const path of ["/live", "/ready"]) {
    const probe = await fetch(`${base}${path}`, { headers: { host: "10.0.0.99:9999" } });
    expect(probe.status).toBe(200);
    expect(await probe.json()).toEqual({ ok: true });
  }

  // Untrusted Host is denied before routing.
  const evilHost = await fetch(`${base}/health`, { headers: { host: "evil.example" } });
  expect(evilHost.status).toBe(421);

  // /health advertises password-locked self-hosted capabilities + HSTS on HTTPS publicOrigin.
  const health = await fetch(`${base}/health`, { headers: { host } });
  expect(health.status).toBe(200);
  expect(health.headers.get("strict-transport-security")).toContain("max-age=");
  const healthBody = (await health.json()) as { hosted: Record<string, unknown> };
  expect(healthBody.hosted).toEqual({
    accounts: false,
    password: true,
    connections: true,
    agents: true,
    backups: false,
  });

  // Unauthenticated browser gets signin.html (never index.html) and cannot read help-content.
  const page = await fetch(`${base}/`, { headers: { host, accept: "text/html" } });
  expect(page.status).toBe(200);
  expect(await page.text()).toContain("id=signin");
  const help = await fetch(`${base}/help-content/guide.md`, { headers: { host } });
  expect(help.status).toBe(404);

  // CRITICAL: Sec-Fetch-Site: same-origin MUST NOT elevate to owner in network mode!
  const unauthedApi = await fetch(`${base}/v1/book.get`, {
    method: "POST",
    headers: {
      host,
      origin,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    },
    body: JSON.stringify({ version: APPLICATION_API_VERSION, bookId: "local-book", input: {} }),
  });
  expect(unauthedApi.status).toBe(401);

  // Cross-origin sign-in attempt is refused.
  const crossOrigin = await fetch(`${base}/session/owner`, {
    method: "POST",
    headers: {
      host,
      origin: "https://evil.example",
      "content-type": "application/json",
    },
    body: JSON.stringify({ key: password }),
  });
  expect(crossOrigin.status).toBe(403);

  // Wrong password is refused with 401.
  const wrong = await fetch(`${base}/session/owner`, {
    method: "POST",
    headers: { host, origin, "sec-fetch-site": "same-origin", "content-type": "application/json" },
    body: JSON.stringify({ key: "wrong-password-123" }),
  });
  expect(wrong.status).toBe(401);

  // Correct password issues __Host-rastrata_session Secure HttpOnly SameSite=Strict cookie.
  const signIn = await fetch(`${base}/session/owner`, {
    method: "POST",
    headers: { host, origin, "sec-fetch-site": "same-origin", "content-type": "application/json" },
    body: JSON.stringify({ key: password }),
  });
  expect(signIn.status).toBe(200);
  const setCookie = signIn.headers.get("set-cookie") ?? "";
  expect(setCookie).toContain(`${SESSION_COOKIE}=`);
  expect(setCookie).toContain("Secure");
  expect(setCookie).toContain("HttpOnly");
  expect(setCookie).toContain("SameSite=Strict");
  const cookiePair = setCookie.split(";")[0] as string;

  // Authenticated browser now receives index.html and can call /v1/book.get.
  const appPage = await fetch(`${base}/`, {
    headers: { host, accept: "text/html", cookie: cookiePair },
  });
  expect(appPage.status).toBe(200);
  expect(await appPage.text()).toContain("id=app");

  const authedApi = await fetch(`${base}/v1/book.get`, {
    method: "POST",
    headers: {
      host,
      origin,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      cookie: cookiePair,
    },
    body: JSON.stringify({ version: APPLICATION_API_VERSION, bookId: "local-book", input: {} }),
  });
  expect(authedApi.status).toBe(200);

  // Cross-site request carrying the cookie is refused.
  const csrfApi = await fetch(`${base}/v1/book.get`, {
    method: "POST",
    headers: {
      host,
      "sec-fetch-site": "cross-site",
      "content-type": "application/json",
      cookie: cookiePair,
    },
    body: JSON.stringify({ version: APPLICATION_API_VERSION, bookId: "local-book", input: {} }),
  });
  expect(csrfApi.status).toBe(401);

  // Sign out revokes the session cookie.
  const signOut = await fetch(`${base}/session`, {
    method: "DELETE",
    headers: { host, origin, "sec-fetch-site": "same-origin", cookie: cookiePair },
  });
  expect(signOut.status).toBe(200);
  const afterSignOut = await fetch(`${base}/v1/book.get`, {
    method: "POST",
    headers: {
      host,
      origin,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      cookie: cookiePair,
    },
    body: JSON.stringify({ version: APPLICATION_API_VERSION, bookId: "local-book", input: {} }),
  });
  expect(afterSignOut.status).toBe(401);

  // Remote CLI / agent Bearer token still works without any cookie.
  const ownerKey = (await Bun.file(installed.paths.ownerKey).text()).trim();
  const bearerApi = await fetch(`${base}/v1/book.get`, {
    method: "POST",
    headers: {
      host,
      authorization: `Bearer ${ownerKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ version: APPLICATION_API_VERSION, bookId: "local-book", input: {} }),
  });
  expect(bearerApi.status).toBe(200);
});

test("explicit plain-HTTP non-loopback publicOrigin issues non-Secure cookie for homelab LAN installs", async () => {
  const { dataDir, webDir } = makeWorkspace();
  const password = "homelab-lan-password-123";
  const installed = await startInstalledService({
    webDirectory: webDir,
    env: {
      RASTRATA_DATA_DIR: dataDir,
      RASTRATA_API_PORT: "0",
      RASTRATA_BIND: "0.0.0.0",
      RASTRATA_PASSWORD: password,
      RASTRATA_PUBLIC_ORIGIN: "http://192.168.1.50:7278",
      RASTRATA_ALLOWED_HOSTS: "192.168.1.50,127.0.0.1",
      RASTRATA_BACKUPS: "off",
    },
  });
  cleanup.push(() => installed.stop());
  const base = `http://127.0.0.1:${installed.port}`;
  const host = `127.0.0.1:${installed.port}`;
  const signIn = await fetch(`${base}/session/owner`, {
    method: "POST",
    headers: {
      host,
      origin: `http://${host}`,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    },
    body: JSON.stringify({ key: password }),
  });
  expect(signIn.status).toBe(200);
  const setCookie = signIn.headers.get("set-cookie") ?? "";
  expect(setCookie).toContain(`${INSECURE_SESSION_COOKIE}=`);
  expect(setCookie).not.toContain("Secure");
  expect(setCookie).toContain("HttpOnly");
});
