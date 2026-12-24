/**
 * Lightweight zero-dependency Sentry error reporter for the hosted API server (`hosted-main.ts` / `hosted.ts`).
 *
 * Strictly hosted-only: never imported by local or self-hosted servers (`main.ts`, `server.ts`, `installed.ts`),
 * and stays completely dormant unless either `RASTRATA_SENTRY_DSN` is set or the hosted control plane's
 * `GET /auth/config` publishes `observability.sentryDsn`. Scrubs emails, bearer tokens, and product keys.
 */

export interface ParsedSentryDsn {
  readonly publicKey: string;
  readonly host: string;
  readonly projectId: string;
  readonly envelopeUrl: string;
}

export function parseSentryDsn(dsn: string | undefined): ParsedSentryDsn | null {
  if (!dsn) return null;
  let parsed: URL;
  try {
    parsed = new URL(dsn.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !parsed.username) return null;
  const projectId = parsed.pathname.replace(/^\/+|\/+$/g, "");
  if (!/^[0-9]+$/.test(projectId)) return null;
  return {
    publicKey: parsed.username,
    host: parsed.host.toLowerCase(),
    projectId,
    envelopeUrl: `https://${parsed.host}/api/${projectId}/envelope/`,
  };
}

export const scrubSentryText = (value: string): string =>
  value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .replace(
      /\b(sk|rk|pk|whsec|phc|phx|rsv|rst|rso|sntry[us])_[A-Za-z0-9_-]{8,}\b/g,
      "[redacted-token]",
    )
    .replace(/\b[0-9a-f]{40,}\b/gi, "[redacted-hex]")
    .slice(0, 600);

export type SentryFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface HostedSentryOptions {
  /** Explicit DSN override (`RASTRATA_SENTRY_DSN`). */
  readonly dsn?: string | undefined;
  /** Hosted control-plane origin (`https://app.rastrata.com`) to read `GET /auth/config` once in the background. */
  readonly configOrigin?: string | undefined;
  /** Release identifier (typically `RASTRATA_REVISION`). */
  readonly release?: string | undefined;
  /** Environment label (`production` or `development`). */
  readonly environment?: string | undefined;
  /** Abort signal to cancel background discovery on shutdown. */
  readonly stop?: AbortSignal | undefined;
  /** Test hooks. */
  readonly fetch?: SentryFetch | undefined;
  readonly now?: (() => number) | undefined;
}

export interface HostedSentryCaptureOptions {
  readonly route?: string | undefined;
  readonly method?: string | undefined;
  readonly level?: "fatal" | "error" | "warning" | undefined;
  readonly fingerprint?: readonly string[] | undefined;
  readonly tags?: Readonly<Record<string, string>> | undefined;
  readonly cooldownMs?: number | undefined;
  /** Bypass rate-limit cooldown (used for fatal crashes and integrity errors). */
  readonly force?: boolean | undefined;
}

const DEFAULT_COOLDOWN_MS = 60_000;
const MAX_COOLDOWN_KEYS = 64;
const CONFIG_TIMEOUT_MS = 3_000;
const SEND_TIMEOUT_MS = 2_000;

export class HostedSentry {
  #dsn: string | null = null;
  #parsed: ParsedSentryDsn | null = null;
  #discovering: Promise<void> | null = null;
  readonly #release: string | undefined;
  readonly #environment: string;
  readonly #fetch: SentryFetch;
  readonly #now: () => number;
  readonly #seen = new Map<string, number>();

  constructor(options: HostedSentryOptions = {}) {
    this.#release = options.release?.trim() || undefined;
    this.#environment =
      options.environment ??
      (options.configOrigin?.includes("app.rastrata.com") ? "production" : "development");
    this.#fetch = options.fetch ?? fetch;
    this.#now = options.now ?? (() => Date.now());

    const explicit = parseSentryDsn(options.dsn);
    if (explicit && options.dsn) {
      this.#dsn = options.dsn.trim();
      this.#parsed = explicit;
      return;
    }

    if (options.configOrigin && /^https:\/\//.test(options.configOrigin)) {
      this.#discovering = this.#discover(options.configOrigin, options.stop);
    }
  }

  get active(): boolean {
    return this.#parsed !== null;
  }

  async ready(): Promise<boolean> {
    if (this.#discovering) await this.#discovering;
    return this.#parsed !== null;
  }

  async #discover(origin: string, stop?: AbortSignal): Promise<void> {
    const url = `${origin.replace(/\/+$/, "")}/auth/config`;
    try {
      const timeout = AbortSignal.timeout(CONFIG_TIMEOUT_MS);
      const signal = stop ? AbortSignal.any([stop, timeout]) : timeout;
      const response = await this.#fetch(url, {
        method: "GET",
        headers: { accept: "application/json" },
        signal,
      });
      if (!response.ok) return;
      const data = (await response.json()) as {
        observability?: { sentryDsn?: unknown } | null;
      };
      const raw =
        typeof data?.observability?.sentryDsn === "string"
          ? data.observability.sentryDsn
          : undefined;
      const parsed = parseSentryDsn(raw);
      if (parsed && raw) {
        this.#dsn = raw.trim();
        this.#parsed = parsed;
      }
    } catch {
      // Discovery failure leaves Sentry cleanly dormant without affecting serving.
    }
  }

  #allow(key: string, cooldownMs: number, force: boolean): boolean {
    if (force) return true;
    const now = this.#now();
    const previous = this.#seen.get(key);
    if (previous !== undefined && now - previous < cooldownMs) return false;
    if (this.#seen.size >= MAX_COOLDOWN_KEYS) this.#seen.clear();
    this.#seen.set(key, now);
    return true;
  }

  async captureException(error: unknown, options: HostedSentryCaptureOptions = {}): Promise<void> {
    if (this.#discovering && !this.#parsed) await this.#discovering;
    const parsed = this.#parsed;
    const dsn = this.#dsn;
    if (!parsed || !dsn) return;

    const err = error instanceof Error ? error : new Error(String(error));
    const errorType = scrubSentryText(err.name || "Error");
    const route = options.route ? options.route.split("?")[0]?.slice(0, 120) : undefined;
    const fingerprint = options.fingerprint
      ? [...options.fingerprint]
      : ["api-exception", errorType, route ?? "unknown"];
    const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    if (!this.#allow(fingerprint.join("|"), cooldownMs, options.force === true)) return;

    const eventId = crypto.randomUUID().replace(/-/g, "");
    const timestamp = this.#now() / 1000;
    const frames = (err.stack ?? "")
      .split("\n")
      .slice(1, 25)
      .map((line) => line.trim())
      .filter(Boolean)
      .reverse()
      .map((line) => ({ function: scrubSentryText(line) }));

    const payload = {
      event_id: eventId,
      timestamp,
      platform: "javascript",
      level: options.level ?? "error",
      environment: this.#environment,
      ...(this.#release ? { release: this.#release } : {}),
      tags: {
        runtime: "bun",
        service: "rastrata-api",
        ...(route ? { route } : {}),
        ...(options.method ? { method: options.method } : {}),
        ...options.tags,
      },
      fingerprint,
      exception: {
        values: [
          {
            type: errorType,
            value: scrubSentryText(err.message || "Unhandled hosted API error"),
            ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
          },
        ],
      },
    };
    await this.#send(parsed, dsn, eventId, payload);
  }

  async captureMessage(message: string, options: HostedSentryCaptureOptions = {}): Promise<void> {
    if (this.#discovering && !this.#parsed) await this.#discovering;
    const parsed = this.#parsed;
    const dsn = this.#dsn;
    if (!parsed || !dsn) return;

    const route = options.route ? options.route.split("?")[0]?.slice(0, 120) : undefined;
    const fingerprint = options.fingerprint
      ? [...options.fingerprint]
      : ["api-message", route ?? "unknown"];
    const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    if (!this.#allow(fingerprint.join("|"), cooldownMs, options.force === true)) return;

    const eventId = crypto.randomUUID().replace(/-/g, "");
    const payload = {
      event_id: eventId,
      timestamp: this.#now() / 1000,
      platform: "javascript",
      level: options.level ?? "error",
      environment: this.#environment,
      ...(this.#release ? { release: this.#release } : {}),
      tags: {
        runtime: "bun",
        service: "rastrata-api",
        ...(route ? { route } : {}),
        ...(options.method ? { method: options.method } : {}),
        ...options.tags,
      },
      fingerprint,
      message: scrubSentryText(message),
    };
    await this.#send(parsed, dsn, eventId, payload);
  }

  async #send(
    parsed: ParsedSentryDsn,
    dsn: string,
    eventId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const envelope =
      `${JSON.stringify({ event_id: eventId, dsn })}\n` +
      `${JSON.stringify({ type: "event" })}\n` +
      `${JSON.stringify(payload)}`;
    try {
      await this.#fetch(parsed.envelopeUrl, {
        method: "POST",
        headers: {
          "content-type": "application/x-sentry-envelope",
          "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=rastrata-api/1.0`,
        },
        body: envelope,
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch {
      // Sentry delivery failure must never disrupt request handling or shutdown.
    }
  }
}
