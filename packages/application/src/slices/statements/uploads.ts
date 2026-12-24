import { ApplicationError } from "../../errors.ts";
import { sha256Hex } from "../../ingest/hash.ts";
import type { ApplicationService } from "../../service.ts";
import { BLOB_CHUNK_BYTES, blobInfo, putBlobChunk, putBlobFinish } from "../ingest/blobs.ts";
import { ingestRuntime } from "../ingest/store.ts";
import { checkedReceipt, ingestFor } from "./ports.ts";

/** The most a statement upload may carry. Operations keep their 128 KiB JSON limit; only this one
 * route takes a raw body. */
export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024;
/** Generous for a loopback transfer, short enough that a stalled client does not hold the route. */
const UPLOAD_TIMEOUT_MS = 60_000;
const MAX_NAME_CODE_POINTS = 200;

/** Media types a statement file arrives as. Browsers and operating systems label the same CSV
 * `text/csv`, `application/vnd.ms-excel` or nothing at all, and Intuit files carry their own types,
 * so detection looks at the bytes. This list only turns away what can never be a statement. */
const ACCEPTED = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
  "text/comma-separated-values",
  "text/tab-separated-values",
  "text/ofx",
  "text/x-ofx",
  "text/xml",
  "application/csv",
  "application/xml",
  "application/ofx",
  "application/x-ofx",
  "application/vnd.intu.qfx",
  "application/vnd.intu.qbo",
  "application/x-qfx",
  "application/x-qbo",
  "application/vnd.ms-excel",
  "application/octet-stream",
]);

const PLUGIN_ACCEPTED = new Set([
  ...ACCEPTED,
  "application/json",
  "application/gzip",
  "application/x-gzip",
]);

/** Media types accepted as supporting evidence (receipts, invoices, check images, plain notes). */
export const EVIDENCE_MEDIA_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
  "application/json",
]);

type UploadPurpose = "statement" | "stripe" | "plugin" | "evidence";

/** What an upload is for. A statement file is the default. A Stripe pull delivers its answers in a
 * bundle (`X-Upload-For: stripe`, `application/gzip`). An ingestion plugin archives raw payloads
 * with `X-Upload-For: plugin`. Supporting receipts, invoices and check images use `X-Upload-For: evidence`. */
function purposeOf(header: string | null): UploadPurpose {
  if (header === null || header === "") return "statement";
  const value = header.trim().toLowerCase();
  if (value === "stripe" || value === "plugin" || value === "evidence") return value;
  throw new ApplicationError(
    "invalid_input",
    "X-Upload-For must be stripe, plugin, evidence, or omitted for a statement file.",
  );
}

function mediaTypeOf(header: string | null, purpose: UploadPurpose): string {
  const base = (header ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (purpose === "stripe") {
    if (base !== "application/gzip" && base !== "application/x-gzip")
      throw new ApplicationError(
        "media_type_unsupported",
        "Answers from Stripe are delivered in a gzip bundle: send it with the content type application/gzip.",
        415,
      );
    return "application/gzip";
  }
  if (purpose === "plugin") {
    if (base === "") return "application/octet-stream";
    if (!PLUGIN_ACCEPTED.has(base))
      throw new ApplicationError(
        "media_type_unsupported",
        "Plugin raw payloads must use JSON, CSV, plain text, XML, gzip, or application/octet-stream.",
        415,
      );
    return base;
  }
  if (purpose === "evidence") {
    if (!EVIDENCE_MEDIA_TYPES.has(base))
      throw new ApplicationError(
        "media_type_unsupported",
        "Evidence attachments must be PDF, JPEG, PNG, WebP, plain text, or JSON.",
        415,
      );
    return base;
  }
  if (base === "") return "application/octet-stream";
  if (!ACCEPTED.has(base))
    throw new ApplicationError(
      "media_type_unsupported",
      "Upload a CSV, OFX, QFX, QBO or Excel (.xlsx) file as the raw request body. PDF statements, images and JSON are not supported.",
      415,
    );
  return base;
}

const startsWith = (bytes: Uint8Array, prefix: readonly number[]): boolean =>
  bytes.byteLength >= prefix.length && prefix.every((byte, index) => bytes[index] === byte);

/** Rejects spoofed Content-Type headers and active HTML/SVG payloads on evidence uploads. */
function verifyEvidenceBytes(bytes: Uint8Array, mediaType: string): void {
  const mismatch = (expected: string): never => {
    throw new ApplicationError(
      "media_type_unsupported",
      `File bytes do not match declared content type ${mediaType} (expected ${expected}).`,
      415,
    );
  };
  if (mediaType === "application/pdf") {
    if (!startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) mismatch("%PDF- header");
    return;
  }
  if (mediaType === "image/jpeg") {
    if (!startsWith(bytes, [0xff, 0xd8, 0xff])) mismatch("JPEG header");
    return;
  }
  if (mediaType === "image/png") {
    if (!startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      mismatch("PNG header");
    return;
  }
  if (mediaType === "image/webp") {
    if (
      bytes.byteLength < 12 ||
      !startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) ||
      bytes[8] !== 0x57 ||
      bytes[9] !== 0x45 ||
      bytes[10] !== 0x42 ||
      bytes[11] !== 0x50
    )
      mismatch("RIFF/WEBP header");
    return;
  }
  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    mismatch("valid UTF-8");
    return;
  }
  if (decoded.includes("\u0000")) mismatch("UTF-8 without NUL bytes");
  if (mediaType === "application/json") {
    try {
      JSON.parse(decoded);
    } catch {
      mismatch("valid JSON");
    }
    return;
  }
  const head = decoded.trimStart().slice(0, 32).toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html") || head.startsWith("<svg")) {
    throw new ApplicationError(
      "media_type_unsupported",
      "HTML and SVG documents are not accepted as evidence attachments.",
      415,
    );
  }
}

/** A file name is attacker-controlled text. Keep the last path segment, drop control and
 * direction-changing characters, and bound its length. It is a label, never a path. */
export function cleanFileName(header: string | null): string | undefined {
  if (header === null || header === "") return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(header);
  } catch {
    decoded = header;
  }
  const segment = decoded.split(/[\\/]/).pop() ?? "";
  let cleaned = "";
  for (const symbol of segment) {
    const point = symbol.codePointAt(0) ?? 0;
    const unsafe =
      point < 0x20 ||
      (point >= 0x7f && point <= 0x9f) ||
      (point >= 0x200b && point <= 0x200f) ||
      (point >= 0x202a && point <= 0x202e) ||
      (point >= 0x2066 && point <= 0x2069) ||
      point === 0x2028 ||
      point === 0x2029 ||
      point === 0xfeff;
    cleaned += unsafe ? " " : symbol;
  }
  const name = [...cleaned.replace(/\s+/g, " ").trim()].slice(0, MAX_NAME_CODE_POINTS).join("");
  return name === "" || name === "." || name === ".." ? undefined : name;
}

/** Read the whole body, bounded in bytes and in time, with or without a Content-Length. */
async function readBody(request: Request): Promise<Uint8Array> {
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^[0-9]+$/.test(declared) || Number(declared) > MAX_UPLOAD_BYTES))
    throw tooLarge();
  if (!request.body)
    throw new ApplicationError("invalid_input", "Send the statement file as the request body");
  const reader = request.body.getReader();
  const interrupted = Promise.withResolvers<never>();
  // Prevent unhandledRejection if signal aborts before `Promise.race` attaches.
  interrupted.promise.catch(() => {});
  const abort = () =>
    interrupted.reject(
      new ApplicationError(
        "request_aborted",
        "Upload was interrupted; send it again",
        408,
        [],
        true,
      ),
    );
  request.signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(
    () =>
      interrupted.reject(
        new ApplicationError("request_timeout", "Upload timed out; send it again", 408, [], true),
      ),
    UPLOAD_TIMEOUT_MS,
  );
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    if (request.signal.aborted) abort();
    for (;;) {
      const chunk = await Promise.race([reader.read(), interrupted.promise]);
      if (chunk.done) break;
      total += chunk.value.byteLength;
      if (total > MAX_UPLOAD_BYTES) throw tooLarge();
      chunks.push(chunk.value);
    }
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener("abort", abort);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (total === 0) throw new ApplicationError("invalid_input", "The file is empty");
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

const tooLarge = () =>
  new ApplicationError(
    "request_too_large",
    "The file exceeds 16 MiB. Export a shorter date range and import it in parts.",
    413,
  );

/** What a successful upload returns: the content address the import operations take. */
export interface UploadReceipt {
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  readonly name?: string;
}

/** `POST /v1/uploads`: archive the raw bytes once, addressed by their SHA-256, and hand back the
 * reference. Uploading the same bytes again returns the same reference and stores nothing new, so
 * a client that lost the reply simply sends the file again. Nothing is parsed here. */
export async function receiveUpload(
  service: ApplicationService,
  request: Request,
): Promise<UploadReceipt> {
  const purpose = purposeOf(request.headers.get("x-upload-for"));
  const mediaType = mediaTypeOf(request.headers.get("content-type"), purpose);
  const name = cleanFileName(request.headers.get("x-upload-name"));
  const bytes = await readBody(request);
  if (purpose === "evidence") verifyEvidenceBytes(bytes, mediaType);
  // Multi-chunk hosted uploads (> 512 KiB): commit chunks in separate bounded tail entries so
  // incompressible PDFs, images, spreadsheets and Stripe bundles up to 16 MiB never exceed the
  // 1 MiB Durable Object entry cap.
  if (service.supportsMultiCommit && bytes.byteLength > BLOB_CHUNK_BYTES) {
    const sha256 = sha256Hex(bytes);
    const existing = await service.runBackgroundRead(() => {
      const rt = ingestRuntime(service);
      return blobInfo(rt.store, sha256);
    });
    if (existing) {
      const checked = checkedReceipt(bytes, existing);
      return {
        sha256: checked.sha256,
        size: checked.size,
        mediaType: checked.mediaType,
        ...(checked.name !== undefined ? { name: checked.name } : {}),
      };
    }
    const chunks = Math.ceil(bytes.byteLength / BLOB_CHUNK_BYTES);
    for (let seq = 0; seq < chunks - 1; seq += 1) {
      const part = bytes.subarray(seq * BLOB_CHUNK_BYTES, (seq + 1) * BLOB_CHUNK_BYTES);
      await service.runBackgroundWrite(() => {
        const rt = ingestRuntime(service);
        putBlobChunk(rt.store, sha256, seq, part);
      }, "uploads.chunk");
    }
    const lastSeq = chunks - 1;
    const lastPart = bytes.subarray(lastSeq * BLOB_CHUNK_BYTES);
    const stored = await service.runBackgroundWrite(() => {
      const rt = ingestRuntime(service);
      return putBlobFinish(
        rt.store,
        rt.now(),
        sha256,
        bytes.byteLength,
        mediaType,
        name,
        chunks,
        lastSeq,
        lastPart,
      );
    }, "uploads");
    const receipt = checkedReceipt(bytes, stored);
    return {
      sha256: receipt.sha256,
      size: receipt.size,
      mediaType: receipt.mediaType,
      ...(receipt.name !== undefined ? { name: receipt.name } : {}),
    };
  }
  const port = ingestFor(service);
  const receipt = checkedReceipt(bytes, port.archive(bytes, mediaType, name));
  return {
    sha256: receipt.sha256,
    size: receipt.size,
    mediaType: receipt.mediaType,
    ...(receipt.name !== undefined ? { name: receipt.name } : {}),
  };
}
