/**
 * Tiny (~0.5 KB) zero-dependency shim for hosted-only observability (`PostHog` + `Sentry`).
 *
 * - Completely dormant on local and self-hosted Rastrata installations (never loads any SDK when
 *   `config` is null or omitted).
 * - Dynamically imports `./observability` ONLY after `window.load` + idle so initial `signin.html`
 *   and `index.html` critical bundles stay untouched (`Under 100 ms` budget).
 */

export interface ObservabilityConfig {
  readonly posthogKey: string | null;
  readonly sentryDsn: string | null;
}

export interface ApiErrorSignal {
  readonly operation: string;
  readonly status: number;
  readonly code: string;
}

type ApiErrorSink = (signal: ApiErrorSignal) => void;
type IdentifySink = (userId: string) => void;
type RenderErrorSink = (error: unknown) => void;

let apiErrorSink: ApiErrorSink | null = null;
let identifySink: IdentifySink | null = null;
let renderErrorSink: RenderErrorSink | null = null;
let pendingUserId: string | null = null;
let scheduled = false;
const bufferedErrors: ApiErrorSignal[] = [];
const bufferedRenderErrors: unknown[] = [];

export function installObservabilitySinks(sinks: {
  readonly onApiError: ApiErrorSink;
  readonly onIdentify: IdentifySink;
  readonly onRenderError?: RenderErrorSink;
}): void {
  apiErrorSink = sinks.onApiError;
  identifySink = sinks.onIdentify;
  renderErrorSink = sinks.onRenderError ?? null;
  if (pendingUserId) {
    identifySink(pendingUserId);
    pendingUserId = null;
  }
  while (bufferedErrors.length > 0) {
    const next = bufferedErrors.shift();
    if (next) apiErrorSink(next);
  }
  while (renderErrorSink && bufferedRenderErrors.length > 0) {
    renderErrorSink(bufferedRenderErrors.shift());
  }
}

export function reportHostedApiError(signal: ApiErrorSignal): void {
  if (apiErrorSink) {
    apiErrorSink(signal);
  } else if (bufferedErrors.length < 20) {
    bufferedErrors.push(signal);
  }
}

export function reportHostedRenderError(error: unknown): void {
  if (renderErrorSink) {
    renderErrorSink(error);
  } else if (bufferedRenderErrors.length < 10) {
    bufferedRenderErrors.push(error);
  }
}

export function identifyHostedUser(userId: string): void {
  if (!userId) return;
  if (identifySink) {
    identifySink(userId);
  } else {
    pendingUserId = userId;
  }
}

export function scheduleHostedObservability(options: {
  readonly getConfig: () => Promise<ObservabilityConfig | null>;
  readonly getUserId?: () => Promise<string | null>;
}): void {
  if (scheduled || typeof window === "undefined" || navigator.webdriver) return;
  scheduled = true;

  const boot = () => {
    void (async () => {
      try {
        const config = await options.getConfig();
        if (!config || (!config.posthogKey && !config.sentryDsn)) return;
        const userId = options.getUserId ? await options.getUserId().catch(() => null) : null;
        const mod = await import("./observability");
        mod.startHostedObservability(config, userId);
      } catch {
        // Observability never disrupts the application.
      }
    })();
  };

  const afterLoad = () => {
    const ric = (
      window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
      }
    ).requestIdleCallback;
    if (typeof ric === "function") {
      ric(boot, { timeout: 2500 });
    } else {
      window.setTimeout(boot, 1200);
    }
  };

  if (document.readyState === "complete") {
    afterLoad();
  } else {
    window.addEventListener("load", afterLoad, { once: true });
  }
}
