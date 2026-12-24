import {
  isRampApiUrl,
  isSafeRampReceiptUrl,
  RAMP_ALLOWED_RECEIPT_TYPES,
  RAMP_WIRE,
  rampAccountKey,
  type RampBankLinePush,
  type RampEnv,
  type RampPendingLinePush,
  type RampPluginPushInput,
  type RampPluginPushResult,
} from "./ramp-wire.ts";

/** Hosted Ramp sync engine shared between the control Worker (`apps/control-worker/src/ramp-app.ts`)
 * and end-to-end tests. Zero Node-only dependencies so it bundles cleanly into Cloudflare Workers.
 *
 * Pulls settled (`CLEARED`) Ramp corporate card transactions, cardholder memos, and OCR receipts
 * from Ramp's Developer API, archives receipt files (handling both same-origin Ramp URLs and
 * pre-signed S3 URLs without ever sending the Ramp Bearer token off-origin) into the book's
 * content-addressed evidence store (`X-Upload-For: evidence`), archives the raw JSON response
 * (`X-Upload-For: plugin`), and pushes deduplicated batches into `plugins.push`. */

export type RampPullStop =
  | "unauthorized"
  | "forbidden"
  | "rate_limited"
  | "ramp_unreachable"
  | "bad_response"
  | "invalid_money";

export class RampPullError extends Error {
  constructor(
    readonly code: RampPullStop,
    message: string,
    readonly retryAfterSeconds?: number,
    readonly status?: number,
  ) {
    super(message);
    this.name = "RampPullError";
  }
}

export interface RampBusinessInfo {
  readonly id: string;
  readonly name: string | null;
}

interface RampCardHolder {
  readonly first_name?: string;
  readonly last_name?: string;
}

interface RampTransaction {
  readonly id: string;
  /** What it settled for: a signed whole number of the currency's smallest unit. Null when Ramp has no settlement currency. */
  readonly entity_amount?: { readonly value: number; readonly currency: string } | null;
  /** The older way to say it, in decimal, which Ramp has deprecated. */
  readonly amount?: number | string;
  readonly currency_code?: string;
  readonly merchant_name?: string;
  readonly merchant_descriptor?: string;
  readonly sk_category_name?: string;
  readonly memo?: string | null;
  readonly state: string;
  readonly user_transaction_time: string;
  readonly settlement_date?: string | null;
  readonly card_holder?: RampCardHolder | null;
}

interface RampOcrLineItem {
  readonly name?: string;
  readonly description?: string;
  readonly quantity?: number;
  readonly total_price?: number | string;
}

interface RampReceiptOcr {
  readonly merchant_name?: string;
  readonly total?: number | string;
  readonly subtotal?: number | string;
  readonly tax?: number | string;
  readonly line_items?: readonly RampOcrLineItem[];
}

interface RampReceipt {
  readonly id: string;
  readonly transaction_id?: string | null;
  readonly receipt_url?: string | null;
  readonly ocr_data?: RampReceiptOcr | null;
}

interface RampPage<T> {
  readonly data?: readonly T[];
  readonly page?: { readonly next?: string | null };
}

export interface RampSenderDeps {
  /** Upload raw JSON (`plugin`) or a receipt (`evidence`) to the book; returns SHA-256 hex. */
  upload(input: {
    readonly bytes: Uint8Array;
    readonly mediaType: string;
    readonly name: string;
    readonly purpose: "plugin" | "evidence";
  }): Promise<string>;
  /** Push one chunk of Ramp BankLines via `plugins.push`. */
  push(input: RampPluginPushInput): Promise<RampPluginPushResult>;
  /** Network fetch (invoked without receiver for Cloudflare Workers compatibility). */
  fetch: typeof fetch;
  /** Epoch milliseconds. */
  now(): number;
}

export interface RampPullOptions {
  readonly accessToken: string;
  readonly env: RampEnv;
  readonly businessId: string;
  readonly cursor: string | null;
  /** Earliest calendar date (`YYYY-MM-DD`) when no cursor exists yet. */
  readonly startDate?: string | null;
  /** Default book currency (e.g. `"USD"`). */
  readonly bookCurrency?: string;
  /** Stop fetching further pages once this epoch ms deadline is reached. */
  readonly deadlineMs?: number;
  /** Cap total outbound Ramp API requests for one attempt. */
  readonly maxRequests?: number;
  /** Content digest from the previous completed pull; when the overlap window matches, skip receipt downloads and pod pushes. */
  readonly lastWindowDigest?: string | null;
}

export interface RampPullSummary {
  readonly finished: boolean;
  readonly transactions: number;
  readonly receipts: number;
  readonly newCount: number;
  readonly duplicateCount: number;
  readonly cursor: string | null;
  readonly accountKey: string;
  readonly windowDigest?: string | null;
  readonly unchanged?: boolean;
}

async function computeWindowDigest(
  transactions: readonly RampTransaction[],
  receiptsByTx: ReadonlyMap<string, readonly RampReceipt[]>,
  pendingTransactions: readonly RampTransaction[],
  late: readonly string[],
): Promise<string> {
  const sortedTxs = [...transactions]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((tx) => ({
      id: tx.id,
      amount: String(tx.amount),
      currency: tx.currency_code ?? "",
      entity: tx.entity_amount ? [tx.entity_amount.value, tx.entity_amount.currency] : null,
      merchant: tx.merchant_name ?? "",
      descriptor: tx.merchant_descriptor ?? "",
      category: tx.sk_category_name ?? "",
      memo: tx.memo ?? null,
      state: tx.state,
      time: tx.user_transaction_time,
      settled: tx.settlement_date ?? null,
      holder: [tx.card_holder?.first_name ?? "", tx.card_holder?.last_name ?? ""],
      receipts: [...(receiptsByTx.get(tx.id) ?? [])]
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((r) => ({
          id: r.id,
          // Hash presence of a downloadable file rather than the volatile pre-signed S3 query params.
          hasUrl: Boolean(r.receipt_url),
          ocr: r.ocr_data ?? null,
        })),
    }));
  const sortedPending = [...pendingTransactions]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((tx) => ({
      id: tx.id,
      amount: String(tx.amount),
      currency: tx.currency_code ?? "",
      entity: tx.entity_amount ? [tx.entity_amount.value, tx.entity_amount.currency] : null,
      merchant: tx.merchant_name ?? "",
      descriptor: tx.merchant_descriptor ?? "",
      time: tx.user_transaction_time,
    }));
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      cleared: sortedTxs,
      pending: sortedPending,
      ...(late.length > 0
        ? {
            late: [...late]
              .sort()
              .map((id) => [id, ...(receiptsByTx.get(id) ?? []).map((r) => r.id).sort()]),
          }
        : {}),
    }),
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function stripControlChars(value: string, keepNewlines: boolean): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (keepNewlines && code === 10) {
      out += "\n";
    } else if (code < 32 || code === 127) {
      out += " ";
    } else {
      out += value[i];
    }
  }
  return out;
}

function cleanLine(value: string, max: number): string {
  return stripControlChars(value, false).replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanMultiline(value: string, max: number): string {
  return stripControlChars(value.replace(/\r\n?/g, "\n"), true)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n")
    .slice(0, max);
}

function parseIsoDate(iso: string | null | undefined): string | null {
  if (!iso || iso.length < 10) return null;
  const day = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

function formatCents(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

/** Convert Ramp's decimal dollar amount (positive = spend, negative = refund) into Rastrata's
 * BankLine sign convention (negative = spend/outflow, positive = refund/inflow). */
export function rampAmountToBankMoney(amount: number | string | undefined, txId: string): string {
  let cents: bigint;
  if (typeof amount === "string") {
    const trimmed = amount.trim();
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
    if (!match) {
      throw new RampPullError("invalid_money", `Ramp transaction ${txId} has invalid amount.`);
    }
    const neg = match[1] === "-";
    const whole = BigInt(match[2] as string);
    const frac = BigInt((match[3] ?? "").padEnd(2, "0"));
    cents = (whole * 100n + frac) * (neg ? -1n : 1n);
  } else if (typeof amount === "number" && Number.isFinite(amount)) {
    const scaled = amount * 100;
    const rounded = Math.round(scaled);
    if (Math.abs(scaled - rounded) > 1e-4) {
      throw new RampPullError("invalid_money", `Ramp transaction ${txId} has sub-cent precision.`);
    }
    cents = BigInt(rounded);
  } else {
    throw new RampPullError("invalid_money", `Ramp transaction ${txId} has non-numeric amount.`);
  }
  // Ramp spend (+) -> BankLine (-); Ramp refund (-) -> BankLine (+).
  const signed = -cents;
  return signed === 0n ? "0.00" : formatCents(signed);
}

/** What a transaction settled for, in the books' sign, and its currency. Ramp says it in `entity_amount`; the deprecated
 * `amount` and `currency_code` are read only when that is empty. */
export function rampMoney(
  tx: Pick<RampTransaction, "id" | "entity_amount" | "amount" | "currency_code">,
  bookCurrency: string,
): { readonly amount: string; readonly currency: string } {
  const settled = tx.entity_amount;
  const currency = settled?.currency?.toUpperCase() ?? "";
  if (settled && Number.isSafeInteger(settled.value) && /^[A-Z]{3}$/.test(currency)) {
    const digits =
      new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
    const units = -BigInt(settled.value);
    const extra = 10n ** BigInt(Math.max(digits - 2, 0));
    if (units % extra === 0n)
      return {
        amount: formatCents((units / extra) * 10n ** BigInt(Math.max(2 - digits, 0))),
        currency,
      };
  }
  return {
    amount: rampAmountToBankMoney(tx.amount, tx.id),
    currency: (tx.currency_code ?? bookCurrency).toUpperCase(),
  };
}

function extForMediaType(mediaType: string): string {
  switch (mediaType) {
    case "application/pdf":
      return "pdf";
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return "json";
  }
}

function rampReceiptFilename(
  postedOn: string,
  merchant: string | null | undefined,
  ext: string,
  index: number,
): string {
  const slug = (merchant ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = index > 0 ? `-${index + 1}` : "";
  return slug
    ? `${postedOn}-${slug}-receipt${suffix}.${ext}`
    : `${postedOn}-ramp-receipt${suffix}.${ext}`;
}

function formatOcrSummary(ocr: RampReceiptOcr): string {
  const parts: string[] = [];
  if (ocr.merchant_name) parts.push(cleanLine(ocr.merchant_name, 120));
  if (ocr.line_items && ocr.line_items.length > 0) {
    const items = ocr.line_items.slice(0, 8).map((item) => {
      const label = cleanLine(item.name ?? item.description ?? "Item", 80);
      const qty = item.quantity !== undefined && item.quantity !== 1 ? `${item.quantity}x ` : "";
      const price = item.total_price !== undefined ? ` $${String(item.total_price)}` : "";
      return `${qty}${label}${price}`;
    });
    parts.push(items.join("; "));
  }
  const totals: string[] = [];
  if (ocr.subtotal !== undefined) totals.push(`Subtotal $${String(ocr.subtotal)}`);
  if (ocr.tax !== undefined) totals.push(`Tax $${String(ocr.tax)}`);
  if (ocr.total !== undefined) totals.push(`Total $${String(ocr.total)}`);
  if (totals.length > 0) parts.push(totals.join(", "));
  return cleanMultiline(parts.join("\n"), 2000);
}

function buildMemo(tx: RampTransaction, ocrSummaries: readonly string[]): string | undefined {
  const lines: string[] = [];
  if (tx.memo?.trim()) lines.push(cleanMultiline(tx.memo, 1000));
  const holder = tx.card_holder
    ? [tx.card_holder.first_name, tx.card_holder.last_name].filter(Boolean).join(" ").trim()
    : "";
  const meta: string[] = [];
  if (holder) meta.push(`Cardholder: ${cleanLine(holder, 80)}`);
  if (tx.sk_category_name) meta.push(`Ramp category: ${cleanLine(tx.sk_category_name, 80)}`);
  if (meta.length > 0) lines.push(meta.join(" | "));
  for (const summary of ocrSummaries) {
    if (summary) lines.push(`Receipt OCR: ${summary}`);
  }
  const combined = cleanMultiline(lines.join("\n"), 2000);
  return combined || undefined;
}

const RAMP_HTTP_TIMEOUT_MS = 15_000;
const RAMP_MAX_JSON_BYTES = 16 * 1024 * 1024;
const RAMP_JSON_ATTEMPTS = 3;

const sleepMs = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Stream-read a response body with a strict byte ceiling so oversized payloads never OOM a Worker isolate. */
async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.byteLength <= maxBytes ? bytes : null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function rampJsonGet<T>(
  url: string,
  env: RampEnv,
  accessToken: string,
  fetcher: typeof fetch,
  deadlineMs?: number,
  now?: () => number,
): Promise<{ readonly data: T; readonly rawBytes: Uint8Array }> {
  if (!isRampApiUrl(url, env)) {
    throw new RampPullError("bad_response", "Refused non-Ramp API URL.");
  }
  const clock = now ?? (() => Date.now());
  for (let attempt = 1; attempt <= RAMP_JSON_ATTEMPTS; attempt += 1) {
    let response: Response;
    try {
      response = await fetcher(url, {
        method: "GET",
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: "application/json",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(RAMP_HTTP_TIMEOUT_MS),
      });
    } catch {
      if (
        attempt < RAMP_JSON_ATTEMPTS &&
        (deadlineMs === undefined || clock() + 1_000 < deadlineMs)
      ) {
        await sleepMs(250 * 2 ** (attempt - 1));
        continue;
      }
      throw new RampPullError("ramp_unreachable", "Could not reach Ramp.");
    }
    if (response.status >= 300 && response.status < 400) {
      throw new RampPullError("bad_response", "Ramp returned an unexpected redirect.");
    }
    if (response.status === 401) {
      throw new RampPullError("unauthorized", "Ramp access token was rejected (401).");
    }
    if (response.status === 403) {
      throw new RampPullError("forbidden", "Ramp refused access to this resource (403).");
    }
    if (response.status === 429) {
      const retry = Number(response.headers.get("retry-after"));
      const retryAfterSeconds = Number.isFinite(retry) && retry > 0 ? Math.min(retry, 300) : 60;
      const waitMs = Math.min(retryAfterSeconds * 1000, 5_000);
      if (
        attempt < RAMP_JSON_ATTEMPTS &&
        retryAfterSeconds <= 10 &&
        (deadlineMs === undefined || clock() + waitMs + 500 < deadlineMs)
      ) {
        await sleepMs(waitMs);
        continue;
      }
      throw new RampPullError("rate_limited", "Ramp rate limit reached (429).", retryAfterSeconds);
    }
    if (response.status >= 500) {
      const waitMs = 300 * 2 ** (attempt - 1);
      if (
        attempt < RAMP_JSON_ATTEMPTS &&
        (deadlineMs === undefined || clock() + waitMs + 500 < deadlineMs)
      ) {
        await sleepMs(waitMs);
        continue;
      }
      throw new RampPullError("ramp_unreachable", `Ramp API returned HTTP ${response.status}.`);
    }
    if (!response.ok) {
      throw new RampPullError(
        "ramp_unreachable",
        `Ramp API returned HTTP ${response.status}.`,
        undefined,
        response.status,
      );
    }
    const rawBytes = await readBoundedBytes(response, RAMP_MAX_JSON_BYTES);
    if (rawBytes === null) {
      throw new RampPullError("bad_response", "Ramp API response exceeded size limit.");
    }
    try {
      const data = JSON.parse(new TextDecoder().decode(rawBytes)) as T;
      return { data, rawBytes };
    } catch {
      throw new RampPullError("bad_response", "Ramp API returned invalid JSON.");
    }
  }
  throw new RampPullError("ramp_unreachable", "Could not reach Ramp.");
}

/** Read the connected Ramp business identity (`GET /developer/v1/business`). */
export async function fetchRampBusiness(options: {
  readonly accessToken: string;
  readonly env: RampEnv;
  readonly fetch: typeof fetch;
}): Promise<RampBusinessInfo> {
  const apiBase = `${RAMP_WIRE.origins[options.env].api}/developer/v1`;
  const { data } = await rampJsonGet<{
    readonly id?: unknown;
    readonly business_name_legal?: unknown;
    readonly business_name_on_card?: unknown;
  }>(`${apiBase}/business`, options.env, options.accessToken, options.fetch);
  const id = typeof data.id === "string" && data.id.trim().length > 0 ? cleanLine(data.id, 64) : "";
  if (!id) {
    throw new RampPullError("bad_response", "Ramp business response did not include an id.");
  }
  const rawName =
    typeof data.business_name_legal === "string" && data.business_name_legal.trim().length > 0
      ? data.business_name_legal
      : typeof data.business_name_on_card === "string" &&
          data.business_name_on_card.trim().length > 0
        ? data.business_name_on_card
        : null;
  return {
    id,
    name: rawName ? cleanLine(rawName, 120) : null,
  };
}

/** The place to go on from: `cursor`, or the time of the oldest charge still pending when that is earlier. */
export function holdForPending(
  cursor: string | null,
  pending: readonly { readonly user_transaction_time: string }[],
): string | null {
  if (cursor === null) return null;
  const at = Date.parse(cursor);
  const oldest = pending
    .map((charge) => Date.parse(charge.user_transaction_time))
    .filter((time) => Number.isFinite(time) && time < at)
    .sort((left, right) => left - right)[0];
  if (!Number.isFinite(at) || oldest === undefined) return cursor;
  return new Date(Math.max(oldest, at - RAMP_WIRE.pendingHoldMs)).toISOString();
}

/** One charge by its identifier, or null when Ramp no longer has it or will not show it: its receipt then has no line to go to. */
async function lateTransaction(
  url: string,
  options: Pick<RampPullOptions, "env" | "accessToken">,
  deps: Pick<RampSenderDeps, "fetch" | "now">,
  deadline: number,
): Promise<RampTransaction | null> {
  try {
    const answer = await rampJsonGet<RampTransaction>(
      url,
      options.env,
      options.accessToken,
      deps.fetch,
      deadline,
      deps.now,
    );
    return answer.data;
  } catch (error) {
    if (error instanceof RampPullError && (error.code === "forbidden" || error.status === 404))
      return null;
    throw error;
  }
}

/** Pull cleared Ramp card transactions and receipts, archive evidence, and push into `plugins.push`. */
export async function pullRamp(
  deps: RampSenderDeps,
  options: RampPullOptions,
): Promise<RampPullSummary> {
  const apiBase = `${RAMP_WIRE.origins[options.env].api}/developer/v1`;
  const bookCurrency = (options.bookCurrency ?? "USD").toUpperCase();
  const defaultAccountKey = rampAccountKey(options.businessId, bookCurrency);
  const deadline = options.deadlineMs ?? deps.now() + 60_000;
  const maxRequests = options.maxRequests ?? 120;
  let requests = 0;

  let fromIso: string | undefined;
  if (options.cursor && Number.isFinite(Date.parse(options.cursor))) {
    fromIso = new Date(
      Math.max(0, Date.parse(options.cursor) - RAMP_WIRE.cursorOverlapMs),
    ).toISOString();
  } else if (options.startDate && /^\d{4}-\d{2}-\d{2}$/.test(options.startDate)) {
    fromIso = `${options.startDate}T00:00:00Z`;
  }

  // 1. Paginate cleared transactions within attempt budget.
  const transactions: RampTransaction[] = [];
  const rawPages: Uint8Array[] = [];
  let finished = true;
  let nextUrl: string | null = (() => {
    const params = new URLSearchParams({
      state: "CLEARED",
      page_size: "100",
      order_by_date_asc: "true",
    });
    if (fromIso) params.set("from_date", fromIso);
    return `${apiBase}/transactions?${params.toString()}`;
  })();

  let pagesAscending = true;
  let prevFirstTime: string | null = null;
  while (nextUrl) {
    if (requests >= maxRequests || deps.now() >= deadline) {
      finished = false;
      break;
    }
    requests += 1;
    const currentUrl: string = nextUrl;
    const page = await rampJsonGet<RampPage<RampTransaction>>(
      currentUrl,
      options.env,
      options.accessToken,
      deps.fetch,
      deadline,
      deps.now,
    );
    rawPages.push(page.rawBytes);
    let pageFirstTime: string | null = null;
    for (const tx of page.data.data ?? []) {
      if (tx && tx.state === "CLEARED" && typeof tx.id === "string") {
        if (pageFirstTime === null) pageFirstTime = tx.user_transaction_time;
        transactions.push(tx);
      }
    }
    if (pageFirstTime !== null) {
      if (prevFirstTime !== null && pageFirstTime < prevFirstTime) pagesAscending = false;
      prevFirstTime = pageFirstTime;
    }
    const next: string | null = page.data.page?.next ?? null;
    nextUrl = typeof next === "string" && isRampApiUrl(next, options.env) ? next : null;
  }

  // 1b. Fetch live unsettled (`PENDING`) card authorizations for read-only inline visibility.
  const pendingTransactions: RampTransaction[] = [];
  const pendingRawPages: Uint8Array[] = [];
  let pendingComplete = true;
  let pendingUrl: string | null = `${apiBase}/transactions?${new URLSearchParams({
    state: "PENDING",
    page_size: "100",
    order_by_date_asc: "true",
  }).toString()}`;
  let pendingPages = 0;
  while (pendingUrl && pendingPages < 2) {
    if (requests >= maxRequests || deps.now() >= deadline) {
      pendingComplete = false;
      break;
    }
    requests += 1;
    pendingPages += 1;
    const currentUrl: string = pendingUrl;
    const page = await rampJsonGet<RampPage<RampTransaction>>(
      currentUrl,
      options.env,
      options.accessToken,
      deps.fetch,
      deadline,
      deps.now,
    );
    pendingRawPages.push(page.rawBytes);
    for (const tx of page.data.data ?? []) {
      if (
        tx &&
        tx.state === "PENDING" &&
        typeof tx.id === "string" &&
        pendingTransactions.length < 200
      ) {
        pendingTransactions.push(tx);
      }
    }
    const next: string | null = page.data.page?.next ?? null;
    pendingUrl = typeof next === "string" && isRampApiUrl(next, options.env) ? next : null;
  }
  if (pendingUrl !== null) pendingComplete = false;

  // 2. Batch-fetch Ramp receipts + OCR when cleared transactions exist (gracefully skipped on 403).
  const receiptsByTx = new Map<string, RampReceipt[]>();
  let receiptsComplete = true;
  if (transactions.length > 0 || options.cursor) {
    try {
      let receiptUrl: string | null = (() => {
        const params = new URLSearchParams({ include_ocr_data: "true", page_size: "100" });
        if (fromIso) params.set("created_after", fromIso);
        return `${apiBase}/receipts?${params.toString()}`;
      })();
      while (receiptUrl) {
        if (requests >= maxRequests || deps.now() >= deadline) {
          receiptsComplete = false;
          break;
        }
        requests += 1;
        const currentUrl: string = receiptUrl;
        const page = await rampJsonGet<RampPage<RampReceipt>>(
          currentUrl,
          options.env,
          options.accessToken,
          deps.fetch,
          deadline,
          deps.now,
        );
        for (const receipt of page.data.data ?? []) {
          if (!receipt?.transaction_id) continue;
          const list = receiptsByTx.get(receipt.transaction_id);
          if (list) list.push(receipt);
          else receiptsByTx.set(receipt.transaction_id, [receipt]);
        }
        const next: string | null = page.data.page?.next ?? null;
        receiptUrl = typeof next === "string" && isRampApiUrl(next, options.env) ? next : null;
      }
    } catch (error) {
      if (!(error instanceof RampPullError && error.code === "forbidden")) throw error;
    }
  }

  const read = new Set(transactions.map((tx) => tx.id));
  const late = options.cursor
    ? [...receiptsByTx.keys()].filter((id) => !read.has(id) && /^[A-Za-z0-9_-]{1,64}$/.test(id))
    : [];
  let windowDigest =
    finished && receiptsComplete && pendingComplete
      ? await computeWindowDigest(transactions, receiptsByTx, pendingTransactions, late)
      : null;
  if (windowDigest !== null && options.lastWindowDigest === windowDigest) {
    return {
      finished: true,
      transactions: 0,
      receipts: 0,
      newCount: 0,
      duplicateCount: 0,
      cursor: options.cursor,
      accountKey: defaultAccountKey,
      windowDigest,
      unchanged: true,
    };
  }

  // 2b. A receipt is often added days after the purchase, when the charge is no longer in what is read again. Each such
  // charge is asked for by itself, so that its receipt reaches the line the book already has. With more of them than one
  // pull takes, the next pulls start further along, and nothing is called unchanged until all of them fit.
  const more = late.length > RAMP_WIRE.lateReceiptsPerPull;
  const from = more
    ? (Math.floor(deps.now() / 900_000) * RAMP_WIRE.lateReceiptsPerPull) % late.length
    : 0;
  if (more) windowDigest = null;
  const earlier: RampTransaction[] = [];
  for (const id of [...late.slice(from), ...late.slice(0, from)].slice(
    0,
    RAMP_WIRE.lateReceiptsPerPull,
  )) {
    if (requests >= maxRequests || deps.now() >= deadline) {
      windowDigest = null;
      break;
    }
    requests += 1;
    const tx = await lateTransaction(`${apiBase}/transactions/${id}`, options, deps, deadline);
    if (tx === null || tx.id !== id || tx.state !== "CLEARED") continue;
    // One from before the first day the books read Ramp from stays out, as it did then.
    const day = parseIsoDate(tx.settlement_date) ?? parseIsoDate(tx.user_transaction_time);
    if (day === null || (options.startDate && day < options.startDate)) continue;
    earlier.push(tx);
  }

  const pendingLines: RampPendingLinePush[] = [];
  for (const tx of pendingTransactions) {
    const transactedOn = parseIsoDate(tx.user_transaction_time);
    if (!transactedOn) continue;
    const { amount, currency } = rampMoney(tx, bookCurrency);
    const accountKey = rampAccountKey(options.businessId, currency);
    const description =
      cleanLine(tx.merchant_descriptor?.trim() || tx.merchant_name?.trim() || "", 200) ||
      `Ramp transaction ${tx.id}`;
    pendingLines.push({
      accountKey,
      providerId: tx.id,
      transactedOn,
      amount,
      currency,
      description,
      ...(tx.merchant_name?.trim() ? { counterparty: cleanLine(tx.merchant_name, 160) } : {}),
    });
  }

  if (
    transactions.length === 0 &&
    earlier.length === 0 &&
    pendingLines.length === 0 &&
    !options.lastWindowDigest
  ) {
    return {
      finished,
      transactions: 0,
      receipts: 0,
      newCount: 0,
      duplicateCount: 0,
      cursor: options.cursor,
      accountKey: defaultAccountKey,
      windowDigest,
    };
  }

  // Deterministic oldest-first ordering by (postedOn, id).
  const ordered = [...transactions, ...earlier].sort((a, b) => {
    const aDate = parseIsoDate(a.settlement_date) ?? parseIsoDate(a.user_transaction_time) ?? "";
    const bDate = parseIsoDate(b.settlement_date) ?? parseIsoDate(b.user_transaction_time) ?? "";
    if (aDate !== bDate) return aDate < bDate ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const lines: RampBankLinePush[] = [];
  let receiptsArchived = 0;
  let receiptBudgetHit = false;
  let latestCursor = options.cursor;

  for (let index = 0; index < ordered.length; index += 1) {
    const tx = ordered[index];
    if (!tx) continue;
    const postedOn = parseIsoDate(tx.settlement_date) ?? parseIsoDate(tx.user_transaction_time);
    if (!postedOn) continue;

    if (!latestCursor || tx.user_transaction_time > latestCursor) {
      latestCursor = tx.user_transaction_time;
    }

    const { amount, currency } = rampMoney(tx, bookCurrency);
    const accountKey = rampAccountKey(options.businessId, currency);

    const txReceipts = [...(receiptsByTx.get(tx.id) ?? [])].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    const attachments: {
      readonly sha256: string;
      readonly kind: "receipt";
      readonly filename: string;
      readonly summary?: string;
    }[] = [];
    const ocrSummaries: string[] = [];

    for (const [receiptIdx, receipt] of txReceipts.slice(0, 10).entries()) {
      const summary = receipt.ocr_data ? formatOcrSummary(receipt.ocr_data) : undefined;
      if (summary) ocrSummaries.push(summary);

      let archived: (typeof attachments)[number] | null = null;
      if (receipt.receipt_url) {
        const check = isSafeRampReceiptUrl(receipt.receipt_url, options.env);
        if (check.ok) {
          if (requests >= maxRequests || deps.now() >= deadline) {
            receiptBudgetHit = true;
          } else {
            requests += 1;
            try {
              // IMPORTANT: Pre-signed S3 receipt URLs reject Authorization headers (signature mismatch);
              // only send Bearer auth on same-origin Ramp API URLs.
              const res = await deps.fetch(receipt.receipt_url, {
                method: "GET",
                headers: check.sameOrigin ? { authorization: `Bearer ${options.accessToken}` } : {},
                redirect: "manual",
                signal: AbortSignal.timeout(RAMP_HTTP_TIMEOUT_MS),
              });
              if (res.ok) {
                const rawType =
                  (res.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
                if (RAMP_ALLOWED_RECEIPT_TYPES.has(rawType)) {
                  const bytes = await readBoundedBytes(res, RAMP_WIRE.maxReceiptBytes);
                  if (bytes !== null && bytes.byteLength > 0) {
                    const filename = rampReceiptFilename(
                      postedOn,
                      tx.merchant_name || tx.merchant_descriptor,
                      extForMediaType(rawType),
                      receiptIdx,
                    );
                    const sha256 = await deps.upload({
                      bytes,
                      mediaType: rawType,
                      name: filename,
                      purpose: "evidence",
                    });
                    archived = {
                      sha256,
                      kind: "receipt",
                      filename,
                      ...(summary ? { summary } : {}),
                    };
                    receiptsArchived += 1;
                  }
                } else {
                  await res.body?.cancel().catch(() => {});
                }
              } else {
                await res.body?.cancel().catch(() => {});
              }
            } catch {
              // Fall through to structured OCR receipt archive when binary download fails transiently.
            }
          }
        }
      }

      if (!archived && receipt.ocr_data) {
        const filename = rampReceiptFilename(
          postedOn,
          tx.merchant_name || tx.merchant_descriptor,
          "json",
          receiptIdx,
        );
        const bytes = new TextEncoder().encode(
          JSON.stringify({
            receiptId: receipt.id,
            transactionId: tx.id,
            ocr: receipt.ocr_data,
          }),
        );
        const sha256 = await deps.upload({
          bytes,
          mediaType: "application/json",
          name: filename,
          purpose: "evidence",
        });
        archived = {
          sha256,
          kind: "receipt",
          filename,
          ...(summary ? { summary } : {}),
        };
        receiptsArchived += 1;
      }

      if (archived) attachments.push(archived);
    }

    const memo = buildMemo(tx, ocrSummaries);
    const description =
      cleanLine(tx.merchant_descriptor?.trim() || tx.merchant_name?.trim() || "", 200) ||
      `Ramp transaction ${tx.id}`;

    lines.push({
      accountKey,
      providerId: tx.id,
      rawIndex: index,
      postedOn,
      amount,
      currency,
      description,
      ...(tx.merchant_name?.trim() ? { counterparty: cleanLine(tx.merchant_name, 160) } : {}),
      reference: cleanLine(tx.id, 80),
      ...(memo ? { memo } : {}),
      ...(attachments.length > 0 ? { attachments } : {}),
      excerpt: JSON.stringify({
        id: tx.id,
        amount: tx.amount ?? null,
        entityAmount: tx.entity_amount ?? null,
        currency,
        merchant: tx.merchant_name ?? null,
        category: tx.sk_category_name ?? null,
        state: tx.state,
        settledOn: postedOn,
      }),
    });
  }

  // 3. Archive raw JSON payload and push chunks (plus current pending snapshot) to the book.
  const fetchedAt = new Date(deps.now()).toISOString();
  const cleanBiz = options.businessId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) || "default";
  const sourceKey = `ramp:${cleanBiz}:card`;
  const archiveSource = rawPages.length > 0 ? rawPages : pendingRawPages;
  const rawBytes =
    archiveSource.length === 1 && archiveSource[0]
      ? archiveSource[0]
      : archiveSource.length > 1
        ? new TextEncoder().encode(
            archiveSource.map((page) => new TextDecoder().decode(page)).join("\n"),
          )
        : new TextEncoder().encode('{"data":[]}');
  const rawSha256 = await deps.upload({
    bytes: rawBytes,
    mediaType: "application/json",
    name: `ramp-transactions-${fetchedAt.slice(0, 10)}.json`,
    purpose: "plugin",
  });

  // Ramp finds charges by the day of the purchase, and a hotel or a car can take weeks to clear. The place never moves
  // past the oldest charge still pending, so the read after it clears finds it, whatever cleared in the meantime.
  const heldCursor = holdForPending(latestCursor, pendingTransactions);

  if (lines.length === 0) {
    await deps.push({
      pluginId: "ramp",
      sourceKey,
      rawSha256,
      bankLines: [],
      pendingLines,
      replacePending: pendingComplete,
      ...(finished && heldCursor ? { cursor: heldCursor } : {}),
      fetchedAt,
    });
    return {
      finished,
      transactions: 0,
      receipts: receiptsArchived,
      newCount: 0,
      duplicateCount: 0,
      cursor: finished ? heldCursor : options.cursor,
      accountKey: defaultAccountKey,
      windowDigest: finished ? windowDigest : null,
    };
  }

  let newCount = 0;
  let duplicateCount = 0;

  const fullyFinished = finished && receiptsComplete && !receiptBudgetHit;
  // Advance cursor when finished OR when ascending partial pagination completed all receipts for this slice,
  // preventing an infinite re-scan loop on histories larger than one cron attempt budget.
  const canAdvanceCursor =
    latestCursor !== null &&
    (fullyFinished ||
      (pagesAscending && receiptsComplete && !receiptBudgetHit && lines.length > 0));
  // A read that ran out of time goes on from where it stopped; the hold is for one that saw everything.
  const nextCursor = canAdvanceCursor
    ? fullyFinished
      ? heldCursor
      : latestCursor
    : options.cursor;

  for (let offset = 0; offset < lines.length; offset += RAMP_WIRE.linesPerPush) {
    const chunk = lines.slice(offset, offset + RAMP_WIRE.linesPerPush);
    const isLast = offset + RAMP_WIRE.linesPerPush >= lines.length;
    const result = await deps.push({
      pluginId: "ramp",
      sourceKey,
      rawSha256,
      bankLines: chunk,
      ...(isLast && pendingComplete
        ? { pendingLines, replacePending: true }
        : isLast && pendingLines.length > 0
          ? { pendingLines }
          : {}),
      ...(isLast && canAdvanceCursor && nextCursor ? { cursor: nextCursor } : {}),
      fetchedAt,
    });
    newCount += result.newCount;
    duplicateCount += result.duplicateCount + result.overlapCount;
  }

  return {
    finished: fullyFinished,
    transactions: lines.length,
    receipts: receiptsArchived,
    newCount,
    duplicateCount,
    cursor: nextCursor,
    accountKey: defaultAccountKey,
    windowDigest: fullyFinished ? windowDigest : null,
  };
}
