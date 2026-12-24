/** What the hosted Ramp connector (in the control Worker) and the book (`plugins.*`) agree on:
 * official Ramp production and sandbox origins, requested read-only scopes, receipt download host
 * safety checks, and the stored plugin manifest (identical to `@rastrata/plugin-ramp` so books move
 * cleanly between Rastrata Cloud and self-hosted CLI with zero duplicate keys). */

export type RampEnv = "production" | "sandbox";

export const RAMP_WIRE = {
  origins: {
    production: {
      auth: "https://app.ramp.com",
      api: "https://api.ramp.com",
    },
    sandbox: {
      auth: "https://demo.ramp.com",
      api: "https://demo-api.ramp.com",
    },
  },
  /** Minimum read-only scopes required to pull cleared card charges, receipts/OCR, and business name. */
  scopes: "transactions:read receipts:read business:read",
  /** How far before its place a read starts again, for a charge that was never seen pending. */
  cursorOverlapMs: 3 * 86_400_000,
  /** The longest a pending charge holds the place back: past this a card network has let it go. */
  pendingHoldMs: 60 * 86_400_000,
  /** Charges asked for by themselves in one pull, because a receipt was added after they were last read. */
  lateReceiptsPerPull: 40,
  /** Maximum lines pushed per `plugins.push` call (well under the 500-line slice cap and 1 MiB tail limit). */
  linesPerPush: 200,
  /** Maximum bytes accepted when downloading a single Ramp receipt binary. */
  maxReceiptBytes: 12 * 1024 * 1024,
} as const;

export const RAMP_ALLOWED_RECEIPT_TYPES: ReadonlySet<string> = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

/** Stored plugin manifest registered in a hosted book when an owner connects Ramp. Matches
 * `@rastrata/plugin-ramp` (`pluginId = "ramp"`) so hosted and self-hosted syncs share one source
 * key, one deduplication table, and one receipt evidence store. */
export const RAMP_HOSTED_MANIFEST = {
  id: "ramp",
  version: "1.0.0",
  name: "Ramp",
  description:
    "Imports settled Ramp corporate card transactions, cardholder memos, and OCR receipts through Ramp's official Developer API.",
  domains: ["api.ramp.com"],
  authKind: "oauth2",
  authLabel: "Ramp OAuth connection",
  roles: [],
} as const;

/** Deterministic account key shared between hosted Ramp OAuth and `@rastrata/plugin-ramp` CLI. */
export function rampAccountKey(businessId: string, currency = "USD"): string {
  const cleanBiz = businessId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) || "default";
  const cleanCcy =
    currency
      .toLowerCase()
      .replace(/[^a-z]/g, "")
      .slice(0, 8) || "usd";
  return `ramp:${cleanBiz}:card:${cleanCcy}`;
}

/** Whether `rawUrl` is strictly on the expected Ramp API origin (production or sandbox). */
export function isRampApiUrl(rawUrl: string, env: RampEnv): boolean {
  try {
    const parsed = new URL(rawUrl);
    const expected = new URL(RAMP_WIRE.origins[env].api);
    return (
      parsed.protocol === "https:" &&
      parsed.origin === expected.origin &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

/** Whether `rawUrl` is a safe HTTPS receipt download host (either Ramp's own API/CDN or Ramp's
 * pre-signed S3 / GCS object storage). Never allows HTTP, credentials in URL, localhost, or IPs. */
export function isSafeRampReceiptUrl(
  rawUrl: string,
  env: RampEnv,
): {
  readonly ok: boolean;
  readonly sameOrigin: boolean;
} {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port !== "") {
      return { ok: false, sameOrigin: false };
    }
    const host = parsed.hostname.toLowerCase();
    const apiHost = new URL(RAMP_WIRE.origins[env].api).hostname.toLowerCase();
    if (host === apiHost) return { ok: true, sameOrigin: true };
    if (
      host.endsWith(".ramp.com") ||
      host.endsWith(".amazonaws.com") ||
      host === "storage.googleapis.com"
    ) {
      return { ok: true, sameOrigin: false };
    }
    return { ok: false, sameOrigin: false };
  } catch {
    return { ok: false, sameOrigin: false };
  }
}

export interface RampBankLinePush {
  readonly accountKey: string;
  readonly providerId: string;
  readonly rawIndex: number;
  readonly postedOn: string;
  readonly amount: string;
  readonly currency: string;
  readonly description: string;
  readonly counterparty?: string;
  readonly reference?: string;
  readonly memo?: string;
  readonly attachments?: readonly {
    readonly sha256: string;
    readonly kind: "receipt";
    readonly filename?: string;
    readonly summary?: string;
  }[];
  readonly excerpt: string;
}

export interface RampPendingLinePush {
  readonly accountKey: string;
  readonly providerId: string;
  readonly transactedOn: string;
  readonly amount: string;
  readonly currency: string;
  readonly description: string;
  readonly counterparty?: string;
}

export interface RampPluginPushInput {
  readonly pluginId: "ramp";
  readonly sourceKey: string;
  readonly rawSha256: string;
  readonly bankLines: readonly RampBankLinePush[];
  readonly pendingLines?: readonly RampPendingLinePush[];
  readonly replacePending?: boolean;
  readonly cursor?: string;
  readonly fetchedAt: string;
}

export interface RampPluginPushResult {
  readonly pluginId: string;
  readonly sourceKey: string;
  readonly batchId: string;
  readonly newCount: number;
  readonly duplicateCount: number;
  readonly overlapCount: number;
  readonly excludedCount: number;
  readonly cursor: string | null;
}
