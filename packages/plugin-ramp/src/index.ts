import {
  type BankLine,
  definePlugin,
  type GuardedHttp,
  isPluginError,
  type LineAttachment,
  type Money,
  money,
  type PendingLine,
  PluginError,
  sanitizeMultilineText,
  sanitizeText,
} from "@gantstreet/rastrata-plugin-sdk";

/** Official MIT-licensed Ramp connector for Rastrata (`https://api.ramp.com`).
 *
 * Pulls settled (`CLEARED`) Ramp corporate card transactions, cardholder memos, and OCR receipts
 * using Ramp's official Developer API:
 * - Supports both OAuth 2.0 Client Credentials (`client_id:client_secret` auto-exchanged via
 *   `POST /developer/v1/token`) and direct OAuth 2.0 Bearer access tokens
 * - Fetches only `CLEARED` transactions (never pending holds or declines)
 * - Negates Ramp spend amounts into Rastrata's exact BankLine sign convention (spend negative,
 *   refunds positive) with integer-cent validation
 * - Batch-fetches `/developer/v1/receipts?include_ocr_data=true` (gracefully skipped when the
 *   token omits `receipts:read`), archives receipt files or OCR JSON via `ctx.evidence.upload()`,
 *   and attaches them directly onto each `BankLine` so they carry automatically onto posted entries
 *   and the year-end Accountant Pack (`workpapers.csv` + `evidence.csv`). */

const RAMP_API = "https://api.ramp.com/developer/v1";
const RAMP_HOST = "api.ramp.com";
const CURSOR_OVERLAP_MS = 3 * 86_400_000;
/** The longest a pending charge holds the place back: past this a card network has let it go. */
const PENDING_HOLD_MS = 60 * 86_400_000;
const MAX_PAGES = 500;
/** Charges asked for by themselves in one sync, because a receipt was added after they were last read. */
const MAX_LATE_RECEIPTS = 200;
const ALLOWED_RECEIPT_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

interface RampTokenResponse {
  readonly access_token?: string;
  readonly token_type?: string;
  readonly expires_in?: number;
}

interface RampBusiness {
  readonly id?: string;
  readonly business_name_legal?: string;
}

interface RampCardHolder {
  readonly first_name?: string;
  readonly last_name?: string;
  readonly department_name?: string;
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
  readonly merchant_category_code?: string;
  readonly sk_category_name?: string;
  readonly memo?: string | null;
  readonly state: string;
  readonly user_transaction_time: string;
  readonly settlement_date?: string | null;
  readonly card_id?: string;
  readonly card_holder?: RampCardHolder | null;
  readonly receipts?: readonly string[];
}

interface RampOcrLineItem {
  readonly name?: string;
  readonly description?: string;
  readonly quantity?: number;
  readonly total_price?: number | string;
  readonly unit_price?: number | string;
}

interface RampReceiptOcr {
  readonly merchant_name?: string;
  readonly currency_code?: string;
  readonly total?: number | string;
  readonly subtotal?: number | string;
  readonly tax?: number | string;
  readonly date?: string;
  readonly line_items?: readonly RampOcrLineItem[];
}

interface RampReceipt {
  readonly id: string;
  readonly transaction_id?: string | null;
  readonly receipt_url?: string | null;
  readonly created_at?: string;
  readonly ocr_data?: RampReceiptOcr | null;
}

interface RampPage<T> {
  readonly data: readonly T[];
  readonly page?: {
    readonly next?: string | null;
  };
}

function isForbidden(error: unknown): boolean {
  return isPluginError(error) && error.code === "auth_error" && error.message.includes("(403)");
}

function isNotFound(error: unknown): boolean {
  return (
    isPluginError(error) && error.code === "provider_error" && error.message.includes("HTTP 404")
  );
}

function parseIsoDate(iso: string | null | undefined): string | null {
  if (!iso || iso.length < 10) return null;
  const date = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

/** Convert Ramp's decimal dollar amount (positive = spend, negative = refund) into exact integer
 * cents in Rastrata's BankLine sign convention (negative = money out, positive = money in). */
function rampAmountToBankLineMoney(amount: number | string | undefined, txId: string): Money {
  let decimal: string;
  if (typeof amount === "string") {
    const trimmed = amount.trim();
    if (!/^-?\d+(?:\.\d{1,2})?$/.test(trimmed)) {
      throw new PluginError({
        code: "invalid_money",
        message: `Ramp transaction "${txId}" has invalid amount "${amount}".`,
        hint: "Expected a decimal string with at most two decimal places.",
      });
    }
    const [whole, frac = ""] = trimmed.split(".");
    decimal = `${whole}.${frac.padEnd(2, "0")}`;
  } else if (typeof amount === "number" && Number.isFinite(amount)) {
    const scaled = amount * 100;
    const rounded = Math.round(scaled);
    if (Math.abs(scaled - rounded) > 1e-4) {
      throw new PluginError({
        code: "invalid_money",
        message: `Ramp transaction "${txId}" amount (${String(amount)}) has sub-cent precision.`,
        hint: "Expected a currency amount with at most two decimal places.",
      });
    }
    decimal = money.fromCents(BigInt(rounded));
  } else {
    throw new PluginError({
      code: "invalid_money",
      message: `Ramp transaction "${txId}" has non-numeric amount.`,
      hint: "Expected a finite decimal amount.",
    });
  }
  const cents = money.toCents(decimal);
  // Ramp positive spend -> negative BankLine; Ramp negative refund -> positive BankLine.
  return money.fromCents(-cents);
}

/** What a transaction settled for, in the books' sign, and its currency. Ramp says it in `entity_amount`; the deprecated
 * `amount` and `currency_code` are read only when that is empty. */
function rampMoney(
  tx: Pick<RampTransaction, "id" | "entity_amount" | "amount" | "currency_code">,
  bookCurrency: string,
): { readonly amount: Money; readonly currency: string } {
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
        amount: money.fromCents((units / extra) * 10n ** BigInt(Math.max(2 - digits, 0))),
        currency,
      };
  }
  return {
    amount: rampAmountToBankLineMoney(tx.amount, tx.id),
    currency: (tx.currency_code ?? bookCurrency).toUpperCase(),
  };
}

/** Resolve a Ramp Bearer access token: exchanges `client_id:client_secret` via OAuth 2.0 Client
 * Credentials (`POST /developer/v1/token`), or uses a pre-minted Bearer token directly. */
async function resolveAccessToken(credential: string, http: GuardedHttp): Promise<string> {
  const trimmed = credential.trim();
  const sep = trimmed.indexOf(":");
  if (sep <= 0) return trimmed;
  const clientId = trimmed.slice(0, sep);
  const clientSecret = trimmed.slice(sep + 1);
  if (!clientId || !clientSecret) {
    throw new PluginError({
      code: "auth_error",
      message: "Invalid Ramp client credentials format.",
      hint: 'Provide "client_id:client_secret" or a Ramp OAuth Bearer access token.',
    });
  }
  const encoded = btoa(`${clientId}:${clientSecret}`);
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    scope: "transactions:read receipts:read business:read",
  });
  let response: Response | null = null;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await http.fetch(`${RAMP_API}/token`, {
        method: "POST",
        headers: {
          authorization: `Basic ${encoded}`,
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
        },
        body: body.toString(),
      });
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const waitMs =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 10_000)
            : 250 * 2 ** (attempt - 1);
        void res.body?.cancel().catch(() => {});
        await new Promise<void>((done) => setTimeout(done, waitMs));
        continue;
      }
      response = res;
      break;
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await new Promise<void>((done) => setTimeout(done, 250 * 2 ** (attempt - 1)));
        continue;
      }
      throw error;
    }
  }
  if (!response) {
    throw new PluginError({
      code: "provider_error",
      message: `Ramp OAuth token exchange failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
      hint: "Check network connectivity and retry.",
    });
  }
  if (!response.ok) {
    throw new PluginError({
      code:
        response.status === 401 || response.status === 403 || response.status === 400
          ? "auth_error"
          : "provider_error",
      message: `Ramp OAuth token exchange failed (${response.status}).`,
      hint: "Verify your Ramp client_id, client_secret, and read scopes (transactions:read, receipts:read).",
    });
  }
  const parsed = (await response.json()) as RampTokenResponse;
  if (!parsed.access_token) {
    throw new PluginError({
      code: "auth_error",
      message: "Ramp OAuth token response did not include an access_token.",
      hint: "Check your Ramp Developer App OAuth grant settings.",
    });
  }
  return parsed.access_token;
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
  if (ocr.merchant_name) parts.push(sanitizeText(ocr.merchant_name, 120));
  if (ocr.line_items && ocr.line_items.length > 0) {
    const items = ocr.line_items.slice(0, 8).map((item) => {
      const label = sanitizeText(item.name ?? item.description ?? "Item", 80);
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
  return sanitizeMultilineText(parts.join("\n"), 2000);
}

function buildTransactionMemo(
  tx: RampTransaction,
  ocrSummaries: readonly string[],
): string | undefined {
  const lines: string[] = [];
  if (tx.memo?.trim()) lines.push(sanitizeMultilineText(tx.memo, 1000));
  const holder = tx.card_holder
    ? [tx.card_holder.first_name, tx.card_holder.last_name].filter(Boolean).join(" ").trim()
    : "";
  const metaParts: string[] = [];
  if (holder) metaParts.push(`Cardholder: ${sanitizeText(holder, 80)}`);
  if (tx.sk_category_name)
    metaParts.push(`Ramp category: ${sanitizeText(tx.sk_category_name, 80)}`);
  if (metaParts.length > 0) lines.push(metaParts.join(" | "));
  for (const summary of ocrSummaries) {
    if (summary) lines.push(`Receipt OCR: ${summary}`);
  }
  const combined = sanitizeMultilineText(lines.join("\n"), 2000);
  return combined || undefined;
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

function isSameRampOrigin(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" && parsed.hostname === RAMP_HOST;
  } catch {
    return false;
  }
}

export const rampManifest = {
  id: "ramp",
  version: "1.2.0",
  name: "Ramp",
  description:
    "Imports cleared and pending Ramp corporate card transactions, cardholder memos, and OCR receipts through Ramp's official Developer API.",
  capabilities: ["ingest"],
  domains: [RAMP_HOST],
  auth: {
    kind: "api_key",
    label: "Ramp API credentials (client_id:client_secret or OAuth access token)",
    envVar: "RASTRATA_PLUGIN_RAMP_KEY",
    hint: "Create a read-only Developer App in Ramp (Settings -> Developers) with transactions:read and receipts:read scopes, then pass client_id:client_secret or a Bearer token.",
  },
  fields: [
    {
      key: "startDate",
      label: "Start importing transactions from",
      kind: "date",
      hint: "Optional earliest transaction date (YYYY-MM-DD).",
    },
    {
      key: "includeReceipts",
      label: "Archive receipts and OCR data",
      kind: "boolean",
      default: true,
      hint: "Fetch Ramp receipts with OCR line items and attach them to imported transactions.",
    },
  ],
  roles: [],
} as const;

export const rampPlugin = definePlugin({
  manifest: rampManifest,

  async *pull(ctx) {
    const accessToken = await resolveAccessToken(ctx.auth.apiKey, ctx.http);
    const headers = {
      authorization: `Bearer ${accessToken}`,
      accept: "application/json",
    };

    // Resolve stable Ramp business ID (graceful fallback when business:read scope is omitted).
    let businessId = "default";
    try {
      const bizRes = await ctx.http.getJson<RampBusiness>(`${RAMP_API}/business`, { headers });
      if (bizRes.data.id) businessId = sanitizeText(bizRes.data.id, 64);
    } catch (error) {
      if (!isForbidden(error)) throw error;
    }

    // Determine incremental start timestamp (3-day overlap for late-settling card charges).
    let fromIso: string | undefined;
    if (ctx.cursor && Number.isFinite(Date.parse(ctx.cursor))) {
      fromIso = new Date(Math.max(0, Date.parse(ctx.cursor) - CURSOR_OVERLAP_MS)).toISOString();
    } else if (ctx.config.startDate) {
      fromIso = `${ctx.config.startDate}T00:00:00Z`;
    }

    // 1. Paginate cleared Ramp transactions.
    const transactions: RampTransaction[] = [];
    const rawPages: Uint8Array[] = [];
    let nextUrl: string | null = (() => {
      const params = new URLSearchParams({ state: "CLEARED", page_size: "100" });
      if (fromIso) params.set("from_date", fromIso);
      return `${RAMP_API}/transactions?${params.toString()}`;
    })();
    for (let pages = 0; nextUrl && pages < MAX_PAGES; pages += 1) {
      const currentUrl: string = nextUrl;
      const page = await ctx.http.getJson<RampPage<RampTransaction>>(currentUrl, {
        headers,
        name: `ramp-transactions-${rawPages.length + 1}.json`,
      });
      rawPages.push(page.raw.bytes);
      for (const tx of page.data.data) {
        if (tx.state === "CLEARED") transactions.push(tx);
      }
      const next: string | null = page.data.page?.next ?? null;
      nextUrl = next && next !== currentUrl && isSameRampOrigin(next) ? next : null;
    }

    // 1b. Fetch currently pending Ramp authorizations (shown read-only above For review until cleared).
    const pendingTxs: RampTransaction[] = [];
    let pendingFetched = false;
    try {
      let pendingUrl: string | null = `${RAMP_API}/transactions?state=PENDING&page_size=100`;
      for (let pages = 0; pendingUrl && pages < MAX_PAGES; pages += 1) {
        const currentUrl: string = pendingUrl;
        const page = await ctx.http.getJson<RampPage<RampTransaction>>(currentUrl, {
          headers,
          name: `ramp-pending-${rawPages.length + 1}.json`,
        });
        pendingFetched = true;
        if (transactions.length === 0) rawPages.push(page.raw.bytes);
        for (const tx of page.data.data) {
          if (tx.state === "PENDING") pendingTxs.push(tx);
        }
        const next: string | null = page.data.page?.next ?? null;
        pendingUrl = next && next !== currentUrl && isSameRampOrigin(next) ? next : null;
      }
    } catch (error) {
      if (!isForbidden(error) && !isNotFound(error)) throw error;
    }

    if (transactions.length === 0 && !pendingFetched) return;

    // 2. Optionally batch-fetch Ramp receipts with OCR data (single paginated pass, never N+1).
    const receiptsByTx = new Map<string, RampReceipt[]>();
    if ((transactions.length > 0 || ctx.cursor) && ctx.config.includeReceipts !== false) {
      try {
        let receiptUrl: string | null = (() => {
          const params = new URLSearchParams({ include_ocr_data: "true", page_size: "100" });
          if (fromIso) params.set("created_after", fromIso);
          return `${RAMP_API}/receipts?${params.toString()}`;
        })();
        for (let pages = 0; receiptUrl && pages < MAX_PAGES; pages += 1) {
          const currentUrl: string = receiptUrl;
          const page = await ctx.http.getJson<RampPage<RampReceipt>>(currentUrl, { headers });
          for (const receipt of page.data.data) {
            if (!receipt.transaction_id) continue;
            const list = receiptsByTx.get(receipt.transaction_id);
            if (list) list.push(receipt);
            else receiptsByTx.set(receipt.transaction_id, [receipt]);
          }
          const next: string | null = page.data.page?.next ?? null;
          receiptUrl = next && next !== currentUrl && isSameRampOrigin(next) ? next : null;
        }
      } catch (error) {
        if (!isForbidden(error)) throw error;
      }
    }

    // 2b. A receipt is often added days after the purchase, when the charge is no longer in what is read again. Each such
    // charge is asked for by itself, so that its receipt reaches the line the books already have.
    const earlier: RampTransaction[] = [];
    if (ctx.cursor) {
      const read = new Set(transactions.map((tx) => tx.id));
      const late = [...receiptsByTx.keys()].filter(
        (id) => !read.has(id) && /^[A-Za-z0-9_-]{1,64}$/.test(id),
      );
      for (const id of late.slice(0, MAX_LATE_RECEIPTS)) {
        try {
          const one = await ctx.http.getJson<RampTransaction>(`${RAMP_API}/transactions/${id}`, {
            headers,
          });
          const day =
            parseIsoDate(one.data.settlement_date) ?? parseIsoDate(one.data.user_transaction_time);
          const first = ctx.config.startDate;
          if (one.data.id !== id || one.data.state !== "CLEARED" || day === null) continue;
          if (typeof first === "string" && day < first) continue;
          earlier.push(one.data);
        } catch (error) {
          if (!isForbidden(error) && !isNotFound(error)) throw error;
        }
      }
    }

    // Deterministic oldest-first order by (postedOn, id).
    const ordered = [...transactions, ...earlier].sort((a, b) => {
      const aDate = parseIsoDate(a.settlement_date) ?? parseIsoDate(a.user_transaction_time) ?? "";
      const bDate = parseIsoDate(b.settlement_date) ?? parseIsoDate(b.user_transaction_time) ?? "";
      if (aDate !== bDate) return aDate < bDate ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    const bookCurrency = ctx.bookCurrency.toUpperCase();
    const lines: BankLine[] = [];
    let latestCursor = ctx.cursor ?? undefined;

    for (let index = 0; index < ordered.length; index += 1) {
      const tx = ordered[index];
      if (!tx) continue;
      const postedOn = parseIsoDate(tx.settlement_date) ?? parseIsoDate(tx.user_transaction_time);
      if (!postedOn) continue;

      if (!latestCursor || tx.user_transaction_time > latestCursor) {
        latestCursor = tx.user_transaction_time;
      }

      const { amount, currency } = rampMoney(tx, bookCurrency);
      const accountKey = `ramp:${businessId}:card:${currency.toLowerCase()}`;

      const txReceipts = [...(receiptsByTx.get(tx.id) ?? [])].sort((a, b) =>
        a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
      );
      const attachments: LineAttachment[] = [];
      const ocrSummaries: string[] = [];

      for (const [receiptIdx, receipt] of txReceipts.slice(0, 10).entries()) {
        const summary = receipt.ocr_data ? formatOcrSummary(receipt.ocr_data) : undefined;
        if (summary) ocrSummaries.push(summary);

        let archived: LineAttachment | null = null;
        if (receipt.receipt_url && isSameRampOrigin(receipt.receipt_url)) {
          try {
            const fileRes = await ctx.http.fetch(receipt.receipt_url, {
              headers: { authorization: `Bearer ${accessToken}` },
            });
            if (fileRes.ok) {
              const rawType =
                (fileRes.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ??
                "";
              if (ALLOWED_RECEIPT_TYPES.has(rawType)) {
                const bytes = new Uint8Array(await fileRes.arrayBuffer());
                if (bytes.byteLength > 0) {
                  const ext = extForMediaType(rawType);
                  const filename = rampReceiptFilename(
                    postedOn,
                    tx.merchant_name || tx.merchant_descriptor,
                    ext,
                    receiptIdx,
                  );
                  const sha256 = await ctx.evidence.upload({
                    bytes,
                    mediaType: rawType,
                    name: filename,
                  });
                  archived = {
                    sha256,
                    kind: "receipt",
                    filename,
                    ...(summary ? { summary } : {}),
                  };
                }
              }
            }
          } catch (error) {
            if (!isForbidden(error)) throw error;
          }
        }

        // Fall back to archiving structured OCR receipt JSON when the binary image is unavailable.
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
          const sha256 = await ctx.evidence.upload({
            bytes,
            mediaType: "application/json",
            name: filename,
          });
          archived = {
            sha256,
            kind: "receipt",
            filename,
            ...(summary ? { summary } : {}),
          };
        }

        if (archived) attachments.push(archived);
      }

      const memo = buildTransactionMemo(tx, ocrSummaries);
      const description =
        tx.merchant_descriptor?.trim() || tx.merchant_name?.trim() || `Ramp transaction ${tx.id}`;

      lines.push(
        ctx.emit.bankLine({
          accountKey,
          providerId: tx.id,
          rawIndex: index,
          postedOn,
          amount,
          currency,
          description,
          ...(tx.merchant_name ? { counterparty: tx.merchant_name } : {}),
          reference: tx.id,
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
        }),
      );
    }

    const clearedIds = new Set(lines.map((line) => line.providerId).filter(Boolean));
    const orderedPending = [...pendingTxs]
      .filter((tx) => !clearedIds.has(tx.id))
      .sort((a, b) => {
        const aDate = parseIsoDate(a.user_transaction_time) ?? "";
        const bDate = parseIsoDate(b.user_transaction_time) ?? "";
        if (aDate !== bDate) return aDate < bDate ? -1 : 1;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
    const pendingLines: PendingLine[] = [];
    for (const tx of orderedPending) {
      const date = parseIsoDate(tx.user_transaction_time);
      if (!date) continue;
      const { amount, currency } = rampMoney(tx, bookCurrency);
      const accountKey = `ramp:${businessId}:card:${currency.toLowerCase()}`;
      const description =
        tx.merchant_descriptor?.trim() || tx.merchant_name?.trim() || `Ramp transaction ${tx.id}`;
      pendingLines.push(
        ctx.emit.pendingLine({
          accountKey,
          providerId: tx.id,
          date,
          amount,
          currency,
          description,
          ...(tx.merchant_name ? { counterparty: tx.merchant_name } : {}),
        }),
      );
    }

    // Emit empty batch when pending authorizations were fetched so `replacePending: true` clears
    // any previously stored authorizations that settled or expired.
    if (lines.length === 0 && pendingLines.length === 0 && !pendingFetched) return;

    const rawBytes =
      rawPages.length === 0
        ? new TextEncoder().encode('{"data":[]}')
        : rawPages.length === 1 && rawPages[0]
          ? rawPages[0]
          : new TextEncoder().encode(
              rawPages.map((page) => new TextDecoder().decode(page)).join("\n"),
            );

    yield {
      sourceKey: `ramp:${businessId}:card`,
      raw: {
        bytes: rawBytes,
        mediaType: "application/json",
        name: `ramp-transactions-${ctx.now().slice(0, 10)}.json`,
      },
      lines,
      ...(pendingFetched ? { pendingLines, replacePending: true } : {}),
      ...(latestCursor !== undefined ? { cursor: holdForPending(latestCursor, pendingTxs) } : {}),
    };
  },
});

/** The place to go on from: never past the oldest charge still pending. Ramp finds charges by the day of the purchase,
 * so one that takes weeks to clear would otherwise be behind the place by the time it does. */
function holdForPending(cursor: string, pending: readonly RampTransaction[]): string {
  const at = Date.parse(cursor);
  const oldest = pending
    .map((charge) => Date.parse(charge.user_transaction_time))
    .filter((time) => Number.isFinite(time) && time < at)
    .sort((left, right) => left - right)[0];
  if (!Number.isFinite(at) || oldest === undefined) return cursor;
  return new Date(Math.max(oldest, at - PENDING_HOLD_MS)).toISOString();
}

export default rampPlugin;
