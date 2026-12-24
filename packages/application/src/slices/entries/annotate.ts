/** Append-only substantiation and enrichment on posted journal entries: workpaper rationale,
 * external invoice/order/check references, explicit canonical payee attribution, tax classification
 * tags, business-use percentage, and SHA-256 verified receipt/invoice attachments.
 *
 * Posted financial figures (dates, amounts, accounts) never change and completed bank
 * reconciliations are never disturbed. Every call appends an immutable audit row keyed by
 * `operationId`. */
import type {
  EntryAnnotateInput,
  EntryAnnotationReadInput,
  EntryAnnotationReadResult,
  EntryAnnotationView,
} from "../../client-contracts.gen.ts";
import { ApplicationError } from "../../errors.ts";
import { sanitizeMultilineText, sanitizeText } from "../../ingest/text.ts";
import type { ApplicationService } from "../../service.ts";
import { blobInfo, getBlob } from "../ingest/blobs.ts";
import { findDraftAttachedEvidence } from "./draft-files.ts";
import { findInboxAttachedEvidence, ingestRuntime } from "../ingest/store.ts";
import { payeesRuntime, readPayeeState } from "../payees/store.ts";
import { EVIDENCE_MEDIA_TYPES } from "../statements/uploads.ts";
import {
  appendEntryAnnotation,
  type EntryAnnotationRecord,
  entriesStore,
  findAttachedEvidence,
  readEntryAnnotation,
} from "./store.ts";

function toView(record: EntryAnnotationRecord): EntryAnnotationView {
  return {
    journalId: record.journalId,
    workpaper: record.workpaper,
    externalRef: record.externalRef,
    payeeId: record.payeeId,
    taxTag: record.taxTag as EntryAnnotationView["taxTag"],
    businessPct: record.businessPct,
    attachments: record.attachments.map((item) => ({
      sha256: item.sha256,
      kind: item.kind as EntryAnnotationView["attachments"][number]["kind"],
      filename: item.filename,
      mediaType: item.mediaType,
      size: item.size,
      summary: item.summary,
      attachedAt: item.attachedAt,
      attachedBy: item.attachedBy,
    })),
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy,
  };
}

export async function annotateEntry(
  service: ApplicationService,
  input: EntryAnnotateInput,
  operationId: string,
  actor: string,
): Promise<EntryAnnotationView> {
  const hasField =
    input.workpaper !== undefined ||
    input.externalRef !== undefined ||
    input.payeeId !== undefined ||
    input.taxTag !== undefined ||
    input.businessPct !== undefined ||
    (input.attachments !== undefined && input.attachments.length > 0);
  if (!hasField) {
    throw new ApplicationError(
      "invalid_input",
      "Provide at least one annotation field or attachment.",
      400,
    );
  }

  // Verify the journal entry exists in the posted ledger.
  const { aggregate } = await service.readAggregate();
  const booked = aggregate.state.journals.find(
    (entry) => (entry.journal.id as string) === input.journalId,
  );
  if (!booked) {
    throw new ApplicationError(
      "not_found",
      `Journal entry ${input.journalId} was not found in this book.`,
      404,
      [{ path: "input.journalId", message: "Unknown journal entry" }],
    );
  }

  // Validate explicit payee override when supplied (null clears the override).
  if (input.payeeId !== undefined && input.payeeId !== null) {
    const payees = readPayeeState(payeesRuntime(service).store);
    if (!payees.payees.some((payee) => payee.id === input.payeeId)) {
      throw new ApplicationError("payee_not_found", "That payee was not found in this book.", 404, [
        { path: "input.payeeId", message: "Unknown payee" },
      ]);
    }
  }

  // Validate business percentage bounds.
  if (
    input.businessPct !== undefined &&
    input.businessPct !== null &&
    (!Number.isInteger(input.businessPct) || input.businessPct < 0 || input.businessPct > 100)
  ) {
    throw new ApplicationError(
      "invalid_input",
      "Business-use percentage must be a whole number from 0 to 100.",
      400,
      [{ path: "input.businessPct", message: "Must be an integer between 0 and 100" }],
    );
  }

  // Validate every attached blob exists in this book's content-addressed archive with an allowed evidence type.
  const blobStore = ingestRuntime(service).store;
  const resolvedAttachments: {
    readonly sha256: string;
    readonly kind: string;
    readonly filename: string | null;
    readonly mediaType: string;
    readonly size: number;
    readonly summary: string | null;
  }[] = [];

  for (const [index, attachment] of (input.attachments ?? []).entries()) {
    const info = blobInfo(blobStore, attachment.sha256);
    if (!info) {
      throw new ApplicationError(
        "evidence_not_uploaded",
        "That supporting file has not been uploaded to this book yet. Upload it first, then attach it.",
        400,
        [{ path: `input.attachments[${index}].sha256`, message: "File not uploaded" }],
      );
    }
    if (!EVIDENCE_MEDIA_TYPES.has(info.mediaType)) {
      throw new ApplicationError(
        "media_type_unsupported",
        `That file (${info.mediaType}) cannot be attached as supporting evidence.`,
        415,
        [{ path: `input.attachments[${index}].sha256`, message: "Not an evidence media type" }],
      );
    }
    const rawName = attachment.filename ?? info.name ?? null;
    const filename = rawName === null ? null : sanitizeText(rawName, 200) || null;
    const summary =
      attachment.summary === undefined || attachment.summary === null
        ? null
        : sanitizeMultilineText(attachment.summary, 2000) || null;
    resolvedAttachments.push({
      sha256: info.sha256,
      kind: attachment.kind,
      filename,
      mediaType: info.mediaType,
      size: info.size,
      summary,
    });
  }

  const cleanWorkpaper =
    input.workpaper === undefined
      ? undefined
      : input.workpaper === null
        ? null
        : sanitizeMultilineText(input.workpaper, 16_000);
  const cleanExternalRef =
    input.externalRef === undefined
      ? undefined
      : input.externalRef === null
        ? null
        : sanitizeText(input.externalRef, 200);

  const record = appendEntryAnnotation(entriesStore(service), {
    operationId,
    journalId: input.journalId,
    at: service.now(),
    actor,
    ...(cleanWorkpaper !== undefined ? { workpaper: cleanWorkpaper } : {}),
    ...(cleanExternalRef !== undefined ? { externalRef: cleanExternalRef } : {}),
    ...(input.payeeId !== undefined ? { payeeId: input.payeeId } : {}),
    ...(input.taxTag !== undefined ? { taxTag: input.taxTag } : {}),
    ...(input.businessPct !== undefined ? { businessPct: input.businessPct } : {}),
    ...(resolvedAttachments.length > 0 ? { attachments: resolvedAttachments } : {}),
  });
  return toView(record);
}

export function readEntryAnnotationView(
  service: ApplicationService,
  journalId: string,
): EntryAnnotationView | null {
  const record = readEntryAnnotation(entriesStore(service), journalId);
  return record ? toView(record) : null;
}

export function getEntryAnnotation(
  service: ApplicationService,
  input: EntryAnnotationReadInput,
): EntryAnnotationReadResult {
  return { annotation: readEntryAnnotationView(service, input.journalId) };
}

export interface EvidenceDownload {
  readonly bytes: Uint8Array;
  readonly mediaType: string;
  readonly filename: string;
}

const DEFAULT_EXT: Readonly<Record<string, string>> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "text/plain": "txt",
  "application/json": "json",
};

/** Loads hash-verified bytes for an evidence SHA-256 attached to an entry, an inbox item or a draft that has
 * not posted in this book. */
export function resolveEvidenceDownload(
  service: ApplicationService,
  sha256: string,
): EvidenceDownload | null {
  if (!/^[0-9a-f]{64}$/.test(sha256)) return null;
  const ingest = ingestRuntime(service).store;
  const attached =
    findAttachedEvidence(entriesStore(service), sha256) ??
    findInboxAttachedEvidence(ingest, sha256) ??
    findDraftAttachedEvidence(service, sha256);
  if (!attached) return null;
  const blob = getBlob(ingest, sha256);
  if (!blob) return null;
  if (!EVIDENCE_MEDIA_TYPES.has(blob.mediaType)) return null;
  const ext = DEFAULT_EXT[blob.mediaType] ?? "bin";
  const rawName = attached.filename ?? blob.name ?? `evidence-${sha256.slice(0, 12)}.${ext}`;
  // Strip quotes/semicolons/newlines for safe Content-Disposition header framing.
  const filename =
    rawName.replace(/["\\;\r\n/]/g, "_").trim() || `evidence-${sha256.slice(0, 12)}.${ext}`;
  return { bytes: blob.bytes, mediaType: blob.mediaType, filename };
}
