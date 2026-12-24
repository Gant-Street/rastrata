/**
 * Lazy-loaded hosted observability runtime (`PostHog` + `Sentry`), imported strictly after
 * `window.load` + idle ONLY on hosted Rastrata sessions configured via `GET /auth/config`.
 *
 * Privacy & security guarantees:
 * - Both PostHog (`/auth/_r`) and Sentry (`/auth/_s`) route exclusively through same-origin
 *   first-party endpoints (zero third-party hosts in CSP; `control-worker` strips cookies/auth).
 * - Fintech "mask first, allow explicitly" replay policy: `maskAllText: true`, `maskAllInputs: true`,
 *   `recordCanvas: false`. ONLY static UI chrome explicitly annotated with `.ph-unmask` (and never
 *   inside `.ph-mask` or form inputs) renders unmasked. Zero balances, payees, emails, or memos
 *   ever leave the browser.
 * - Sentry Session Replay is OFF (zero duplicate DOM recorders); every Sentry event carries
 *   `posthog_session_id` + `posthog_session_url` so autonomous triage agents jump straight from
 *   stack trace to exact masked user session.
 */

import * as Sentry from "@sentry/browser";
import posthog from "posthog-js/full/no-external";
import { installObservabilitySinks, type ObservabilityConfig } from "./observability-hook";

const SENSITIVE_SELECTOR =
  ".ph-mask, input, textarea, select, [contenteditable], .gate-foot-who, .gate-choice-name";

/** Strict fintech text masker: masks everything except static chrome explicitly opted into `.ph-unmask`. */
export function maskFinancialText(text: string, element?: HTMLElement | null): string {
  if (!element) return "*".repeat(Math.min(text.trim().length || 3, 24));
  if (element.closest(SENSITIVE_SELECTOR)) {
    return "*".repeat(Math.min(text.trim().length || 3, 24));
  }
  if (element.closest(".ph-unmask")) {
    return text;
  }
  return "*".repeat(Math.min(text.trim().length || 3, 24));
}

const scrubText = (value: string): string =>
  value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(
      /\b(sk|rk|pk|whsec|phc|phx|rsv|rst|sntry[us])_[A-Za-z0-9_-]{8,}\b/g,
      "[redacted-token]",
    );

const API_ERROR_COOLDOWN_MS = 60_000;
const API_ERROR_CACHE_LIMIT = 50;

export function createErrorCooldown(windowMs = API_ERROR_COOLDOWN_MS) {
  const seen = new Map<string, number>();
  return (key: string, nowMs = Date.now()): boolean => {
    const previous = seen.get(key);
    if (previous !== undefined && nowMs - previous < windowMs) return false;
    if (seen.size >= API_ERROR_CACHE_LIMIT) seen.clear();
    seen.set(key, nowMs);
    return true;
  };
}

let started = false;

export function startHostedObservability(
  config: ObservabilityConfig,
  initialUserId: string | null,
): void {
  if (started) return;
  started = true;

  const host = window.location.hostname.toLowerCase();
  const isProd = host === "app.rastrata.com" || host.endsWith(".rastrata.com");

  let posthogActive = false;
  if (config.posthogKey) {
    posthog.init(config.posthogKey, {
      api_host: "/auth/_r",
      ui_host: "https://us.posthog.com",
      persistence: "localStorage+cookie",
      cross_subdomain_cookie: isProd,
      secure_cookie: isProd,
      person_profiles: "identified_only",
      capture_pageview: true,
      capture_pageleave: true,
      autocapture: true,
      rageclick: true,
      capture_dead_clicks: true,
      capture_performance: { web_vitals: true },
      disable_surveys: true,
      mask_all_text: true,
      mask_all_element_attributes: false,
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: "*",
        maskTextFn: maskFinancialText,
      },
    });
    posthogActive = true;
    if (initialUserId) {
      posthog.identify(initialUserId);
    }
  }

  let sentryActive = false;
  if (config.sentryDsn) {
    Sentry.init({
      dsn: config.sentryDsn,
      tunnel: "/auth/_s",
      environment: isProd ? "production" : "development",
      tracesSampleRate: 0,
      beforeSend(event) {
        if (event.user) {
          event.user = event.user.id ? { id: String(event.user.id) } : {};
        }
        if (event.message) event.message = scrubText(event.message);
        if (event.exception?.values) {
          for (const ex of event.exception.values) {
            if (ex.value) ex.value = scrubText(ex.value);
          }
        }
        if (event.request?.url) {
          try {
            const u = new URL(event.request.url);
            event.request.url = `${u.origin}${u.pathname}`;
          } catch {
            // ignore malformed URL
          }
        }
        if (posthogActive) {
          const sid = posthog.get_session_id();
          if (sid) {
            event.tags = {
              ...event.tags,
              runtime: "browser",
              posthog_session_id: sid,
            };
            const replayUrl = posthog.get_session_replay_url({ withTimestamp: true });
            if (replayUrl) {
              event.contexts = {
                ...event.contexts,
                posthog: { session_id: sid, replay_url: replayUrl },
              };
            }
          }
        }
        return event;
      },
    });
    sentryActive = true;
    if (initialUserId) {
      Sentry.setUser({ id: initialUserId });
    }
  }

  const shouldCaptureApiError = createErrorCooldown();

  installObservabilitySinks({
    onIdentify(userId) {
      if (posthogActive) posthog.identify(userId);
      if (sentryActive) Sentry.setUser({ id: userId });
    },
    onRenderError(error) {
      if (sentryActive) {
        Sentry.captureException(error instanceof Error ? error : new Error(String(error)));
      }
    },
    onApiError(signal) {
      if (posthogActive) {
        posthog.capture("api_error", {
          operation: signal.operation,
          status: signal.status,
          error_code: signal.code,
          pathname: window.location.pathname,
        });
      }
      if (sentryActive && (signal.status >= 500 || signal.code === "service_unavailable")) {
        Sentry.addBreadcrumb({
          category: "api",
          level: "error",
          message: `${signal.operation} (${signal.status} ${signal.code})`,
        });
        const key = `${signal.operation}|${signal.status}|${signal.code}`;
        if (shouldCaptureApiError(key)) {
          Sentry.withScope((scope) => {
            scope.setLevel("error");
            scope.setTag("api_operation", signal.operation);
            scope.setTag("http_status", String(signal.status));
            scope.setTag("error_code", signal.code);
            scope.setFingerprint([
              "api-error",
              signal.operation,
              String(signal.status),
              signal.code,
            ]);
            Sentry.captureMessage(
              `API ${signal.operation} failed (${signal.status} ${signal.code})`,
              "error",
            );
          });
        }
      }
    },
  });
}
