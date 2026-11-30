/** Formatting and parsing helpers for supporting receipts, connector memos, and provider references.
 * Keeps machine UUID filenames and pipe-delimited connector strings out of primary UI text while
 * preserving every piece of underlying audit data. */
import type { EntryAttachmentKind } from "./entry-notes";

export interface EvidenceFileData {
  readonly blob: Blob;
  readonly mediaType: string;
  readonly filename: string;
}

export type LoadEvidence = (sha256: string) => Promise<EvidenceFileData>;

export interface EvidenceDisplayContext {
  readonly merchant?: string | null | undefined;
  readonly date?: string | null | undefined;
}

export interface EvidenceDisplay {
  /** Clean human title shown on screen (never a raw 36-char UUID filename). */
  readonly label: string;
  /** Short uppercase file format tag when known (e.g. `PDF`, `JPG`, `PNG`). */
  readonly format: string | null;
  /** Clean filename used when saving to disk. */
  readonly downloadName: string;
}

const KIND_NOUN: Readonly<Record<EntryAttachmentKind, string>> = {
  receipt: "receipt",
  invoice: "invoice",
  check_image: "check image",
  contract: "contract",
  other: "document",
};

const KIND_TITLE: Readonly<Record<EntryAttachmentKind, string>> = {
  receipt: "Receipt",
  invoice: "Invoice",
  check_image: "Check image",
  contract: "Contract",
  other: "Document",
};

const EXT_FOR_MEDIA: Readonly<Record<string, string>> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "text/plain": "txt",
  "application/json": "json",
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MACHINE_FILENAME_PATTERN =
  /^(?:ramp-receipt-[a-z0-9_-]{8,}|evidence-[0-9a-f]{10,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24,})(?:\.[a-z0-9]+)?$/i;
const DATED_CONNECTOR_RECEIPT_PATTERN =
  /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+-receipt(?:-\d+)?\.[a-z0-9]+$/i;

function extensionOf(filename?: string | null, mediaType?: string | null): string | null {
  if (filename) {
    const dot = filename.lastIndexOf(".");
    if (dot > 0 && dot < filename.length - 1) {
      const ext = filename.slice(dot + 1).toLowerCase();
      if (/^[a-z0-9]{2,5}$/.test(ext)) return ext;
    }
  }
  if (mediaType) {
    const clean = mediaType.split(";")[0]?.trim().toLowerCase() ?? "";
    return EXT_FOR_MEDIA[clean] ?? null;
  }
  return null;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Build a clean display label, format badge, and download filename for an attached evidence file. */
export function formatEvidenceDisplay(
  att: {
    readonly sha256: string;
    readonly kind: EntryAttachmentKind;
    readonly filename?: string | null | undefined;
    readonly mediaType?: string | null | undefined;
  },
  context?: EvidenceDisplayContext,
): EvidenceDisplay {
  const rawName = att.filename?.trim() ?? "";
  const ext = extensionOf(rawName || null, att.mediaType);
  const format = ext ? ext.toUpperCase() : null;
  const merchant = context?.merchant?.trim() ?? "";
  const date = context?.date?.trim() ?? "";

  const isMachine = rawName.length === 0 || MACHINE_FILENAME_PATTERN.test(rawName);
  const isDatedReceipt = !isMachine && DATED_CONNECTOR_RECEIPT_PATTERN.test(rawName);

  const label =
    isMachine || (isDatedReceipt && merchant.length > 0)
      ? merchant.length > 0
        ? `${merchant} ${KIND_NOUN[att.kind]}`
        : KIND_TITLE[att.kind]
      : rawName;

  let downloadName: string;
  if (!isMachine) {
    downloadName = rawName;
  } else {
    const parts: string[] = [];
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) parts.push(date);
    const merchantSlug = merchant ? slugify(merchant) : "";
    if (merchantSlug) parts.push(merchantSlug);
    parts.push(att.kind === "other" ? "document" : att.kind.replace(/_/g, "-"));
    const stem = parts.join("-") || `evidence-${att.sha256.slice(0, 12)}`;
    downloadName = ext ? `${stem}.${ext}` : stem;
  }

  return { label, format, downloadName };
}

export interface ParsedConnectorMemo {
  /** Human-authored transaction memo (multi-line preserved). */
  readonly note: string | null;
  /** Cardholder name when supplied by a corporate card feed. */
  readonly cardholder: string | null;
  /** Merchant category when supplied by a corporate card feed. */
  readonly category: string | null;
  /** Extracted receipt OCR summary when embedded in the memo. */
  readonly ocr: string | null;
}

/** Split connector-enriched memos (such as Ramp's `Cardholder: ... | Ramp category: ...` lines)
 * into clean display fields while keeping arbitrary user or bank memos intact. */
export function parseConnectorMemo(raw: string): ParsedConnectorMemo {
  const noteLines: string[] = [];
  const ocrLines: string[] = [];
  let cardholder: string | null = null;
  let category: string | null = null;

  for (const rawLine of raw.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    const ocrMatch = /^Receipt OCR:\s*(.+)$/i.exec(line);
    if (ocrMatch?.[1]) {
      ocrLines.push(ocrMatch[1].trim());
      continue;
    }

    const segments = line.split(/\s*\|\s*/);
    let consumedMeta = false;
    const leftover: string[] = [];
    for (const seg of segments) {
      const holderMatch = /^Cardholder:\s*(.+)$/i.exec(seg);
      if (holderMatch?.[1] && !cardholder) {
        cardholder = holderMatch[1].trim();
        consumedMeta = true;
        continue;
      }
      const catMatch = /^(?:Ramp category|Card category):\s*(.+)$/i.exec(seg);
      if (catMatch?.[1] && !category) {
        category = catMatch[1].trim();
        consumedMeta = true;
        continue;
      }
      leftover.push(seg);
    }
    if (consumedMeta) {
      if (leftover.length > 0) noteLines.push(leftover.join(" | "));
      continue;
    }

    noteLines.push(line);
  }

  return {
    note: noteLines.length > 0 ? noteLines.join("\n") : null,
    cardholder,
    category,
    ocr: ocrLines.length > 0 ? ocrLines.join("\n") : null,
  };
}

/** Whether a reference string is just an opaque provider UUID or duplicates `providerId` and
 * should stay out of primary transaction facts. */
export function isOpaqueProviderReference(
  reference: string | null | undefined,
  providerId?: string | null,
): boolean {
  const clean = reference?.trim() ?? "";
  if (!clean) return true;
  if (providerId && clean === providerId.trim()) return true;
  if (/^ingest:/i.test(clean)) return true;
  return UUID_PATTERN.test(clean);
}

/** Format a structured OCR receipt JSON payload (such as Ramp's OCR fallback when no image/PDF
 * binary exists) into plain human-readable receipt lines, stripping machine IDs and JSON syntax.
 * Returns `null` when the payload is not a recognized receipt structure so raw JSON is never dumped. */
export function formatReceiptOcrJson(rawText: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const root = parsed as Record<string, unknown>;
  const ocr =
    root.ocr && typeof root.ocr === "object" && !Array.isArray(root.ocr)
      ? (root.ocr as Record<string, unknown>)
      : root;

  const lines: string[] = [];
  const merchant =
    typeof ocr.merchant_name === "string"
      ? ocr.merchant_name.trim()
      : typeof ocr.merchant === "string"
        ? ocr.merchant.trim()
        : "";
  if (merchant) lines.push(merchant);

  const date =
    typeof ocr.receipt_date === "string"
      ? ocr.receipt_date.trim()
      : typeof ocr.date === "string"
        ? ocr.date.trim()
        : "";
  if (date) lines.push(`Date: ${date}`);

  if (Array.isArray(ocr.line_items) && ocr.line_items.length > 0) {
    const itemLines: string[] = [];
    for (const entry of ocr.line_items) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const item = entry as Record<string, unknown>;
      const label =
        typeof item.name === "string" && item.name.trim()
          ? item.name.trim()
          : typeof item.description === "string" && item.description.trim()
            ? item.description.trim()
            : "";
      if (!label) continue;
      const qty =
        typeof item.quantity === "number" && item.quantity !== 1 ? `${item.quantity}× ` : "";
      const price =
        item.total_price !== undefined && item.total_price !== null
          ? ` — $${String(item.total_price)}`
          : "";
      itemLines.push(`${qty}${label}${price}`);
    }
    if (itemLines.length > 0) {
      if (lines.length > 0) lines.push("");
      lines.push(...itemLines);
    }
  }

  const totals: string[] = [];
  if (ocr.subtotal !== undefined && ocr.subtotal !== null) {
    totals.push(`Subtotal: $${String(ocr.subtotal)}`);
  }
  if (ocr.tax !== undefined && ocr.tax !== null) {
    totals.push(`Tax: $${String(ocr.tax)}`);
  }
  if (ocr.total !== undefined && ocr.total !== null) {
    totals.push(`Total: $${String(ocr.total)}`);
  }
  if (totals.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(...totals);
  }

  return lines.length > 0 ? lines.join("\n") : null;
}

/** Trigger a browser download for an authenticated in-memory blob. */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
