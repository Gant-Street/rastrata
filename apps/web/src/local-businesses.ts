import type { ApplicationInputs, ApplicationOutputs } from "@rastrata/application/client-contracts";
import { createSignal } from "solid-js";
import { currentAccount } from "./boot";

export interface BusinessChoice {
  readonly id: string;
  readonly name: string;
  readonly slug?: string;
}

export interface BusinessDirectory {
  readonly activeId: string | null;
  readonly businesses: readonly BusinessChoice[];
  readonly localMulti: boolean;
}

const API_VERSION = "rastrata-application-v1";
const READ_TIMEOUT_MS = 20_000;
const RETRY_BACKOFF_MS = [300, 800, 1500] as const;

const [knownBusinessCount, setKnownBusinessCount] = createSignal<number>(0);

/** Synchronously read the last known count of ready businesses in this session (updated by the
 * shell on mount and whenever `listAvailableBusinesses()` runs), so screens like the Reports index
 * know whether the person owns multiple businesses without flashing. */
export const availableBusinessCount = knownBusinessCount;

/** Record the known ready business count when loaded elsewhere (e.g. Shell's workspace switcher). */
export function noteAvailableBusinessCount(count: number): void {
  setKnownBusinessCount(count);
}

/** List all businesses available to this browser session — either from the hosted control plane
 * (`account.workspaces()`) or from local multi-business mode (`/api/local/businesses`). */
export async function listAvailableBusinesses(): Promise<BusinessDirectory> {
  const account = currentAccount();
  if (account) {
    const listed = await account.workspaces();
    if (listed.ok) {
      const ready = listed.value.filter((item) => item.state === "ready");
      setKnownBusinessCount(ready.length);
      return {
        activeId: account.scope(),
        businesses: ready.map((item) => ({
          id: item.id,
          name: item.name,
          ...(item.slug ? { slug: item.slug } : {}),
        })),
        localMulti: false,
      };
    }
    return { activeId: account.scope(), businesses: [], localMulti: false };
  }

  try {
    const res = await fetch("/api/local/businesses", {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return { activeId: null, businesses: [], localMulti: false };
    const data = (await res.json()) as {
      activeId?: string;
      businesses?: readonly { id: string; name: string; slug?: string }[];
    };
    const businesses = Array.isArray(data.businesses) ? data.businesses : [];
    setKnownBusinessCount(businesses.length);
    return {
      activeId: data.activeId ?? businesses[0]?.id ?? null,
      businesses,
      localMulti: businesses.length > 1,
    };
  } catch {
    return { activeId: null, businesses: [], localMulti: false };
  }
}

/** Switch the active business in local multi-business preview mode. */
export async function selectLocalBusiness(id: string): Promise<boolean> {
  try {
    const res = await fetch("/api/local/select", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface ReadBusinessOptions {
  readonly fetchImpl?: typeof fetch;
  readonly sleepImpl?: (ms: number) => Promise<void>;
  readonly tokenFor?: (businessId: string, force?: boolean) => Promise<string | null>;
  readonly timeoutMs?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const retryDelayMs = (response: Response | null, attempt: number): number => {
  const raw = response?.headers.get("retry-after");
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(4_000, seconds * 1000);
  }
  return RETRY_BACKOFF_MS[Math.min(attempt, RETRY_BACKOFF_MS.length - 1)] ?? 1_500;
};

/** Invoke a read-only application operation against a specific business ID without switching the
 * active tab's business. Works identically in hosted mode (cached per-business Bearer token with
 * 401 refresh and 503 cold-book lease retry) and local multi-business preview mode. */
export async function readBusinessOperation<
  K extends keyof ApplicationInputs & keyof ApplicationOutputs,
>(
  businessId: string,
  operation: K,
  input: ApplicationInputs[K],
  options: ReadBusinessOptions = {},
): Promise<ApplicationOutputs[K]> {
  const account = currentAccount();
  const resolveToken =
    options.tokenFor ??
    (account ? (id: string, force?: boolean) => account.tokenFor(id, force) : null);
  const ask =
    options.fetchImpl ?? ((url: RequestInfo | URL, init?: RequestInit) => fetch(url, init));
  const sleep = options.sleepImpl ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? READ_TIMEOUT_MS;

  let retried401 = false;
  let forceToken = false;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (resolveToken) {
      const token = await resolveToken(businessId, forceToken);
      forceToken = false;
      if (!token) throw new Error("Could not authorize read access for that business.");
      headers.authorization = `Bearer ${token}`;
    } else {
      headers["x-rastrata-business"] = businessId;
    }

    let res: Response;
    try {
      res = await ask(`/v1/${operation}`, {
        method: "POST",
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          version: API_VERSION,
          bookId: "local-book",
          input,
        }),
      });
    } catch (cause) {
      lastError =
        cause instanceof Error
          ? cause
          : new Error(`Could not reach ${operation} for that business.`);
      if (attempt < 3) {
        await sleep(retryDelayMs(null, attempt));
        continue;
      }
      throw lastError;
    }

    // Hosted token expired or invalidated: force-refresh once and retry immediately.
    if (res.status === 401 && resolveToken && !retried401) {
      retried401 = true;
      forceToken = true;
      continue;
    }

    // Cold secondary book acquiring its lease (503) or transient upstream error (502/504/429).
    if (
      (res.status === 503 || res.status === 502 || res.status === 504 || res.status === 429) &&
      attempt < 3
    ) {
      await sleep(retryDelayMs(res, attempt));
      continue;
    }

    const rawText = await res.text().catch(() => "");
    interface OpEnvelope {
      ok?: boolean;
      data?: ApplicationOutputs[K];
      error?: { message?: string };
    }
    let body: OpEnvelope | null = null;
    try {
      body = rawText ? (JSON.parse(rawText) as OpEnvelope) : null;
    } catch {
      body = null;
    }
    if (!res.ok || !body?.ok || body.data === undefined) {
      throw new Error(body?.error?.message ?? `Could not read ${operation} (HTTP ${res.status}).`);
    }
    return body.data;
  }

  throw lastError ?? new Error(`Could not read ${operation}.`);
}
