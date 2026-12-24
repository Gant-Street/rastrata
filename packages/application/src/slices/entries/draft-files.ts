/** The receipts and invoices kept with a journal draft, before there is an entry to annotate.
 *
 * A draft names each file by the SHA-256 of an upload (POST /v1/uploads with X-Upload-For: evidence), with
 * its kind and the name to show. The files live in the book's content-addressed archive, which never
 * deletes; the draft only names them. So a discarded draft takes its list with it and leaves the bytes,
 * which another entry may share. When the draft posts, its files are attached to the entry exactly as
 * `entries.annotate` attaches them, under the posting's operation, and from then on they are the entry's.
 * Nothing here touches the ledger. */
import type { DraftAttachment } from "../../contracts.ts";
import { ApplicationError } from "../../errors.ts";
import { sanitizeText } from "../../ingest/text.ts";
import type { ApplicationService } from "../../service.ts";
import { blobInfo } from "../ingest/blobs.ts";
import { ingestRuntime } from "../ingest/store.ts";
import { EVIDENCE_MEDIA_TYPES } from "../statements/uploads.ts";
import { ATTACHMENT_KINDS } from "./schema.ts";
import { entriesStore } from "./store.ts";

const SHA256 = /^[0-9a-f]{64}$/;

/** At most this many files are kept with one draft, as `entries.annotate` takes in one call. */
export const MAX_DRAFT_ATTACHMENTS = 20;

/** Whether `value` has the shape of a draft's list of files (the contract's `DraftAttachment[]`). What a
 * caller says of `mediaType` and `size` is checked for shape only: the books fill both in. */
export function draftAttachmentsShapeOk(value: unknown): boolean {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length > MAX_DRAFT_ATTACHMENTS) return false;
  return value.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const file = item as Record<string, unknown>;
    return (
      Object.keys(file).every((key) =>
        ["sha256", "kind", "filename", "mediaType", "size"].includes(key),
      ) &&
      typeof file.sha256 === "string" &&
      SHA256.test(file.sha256) &&
      typeof file.kind === "string" &&
      (ATTACHMENT_KINDS as readonly string[]).includes(file.kind) &&
      (file.filename === undefined ||
        (typeof file.filename === "string" && file.filename.length <= 200)) &&
      (file.mediaType === undefined ||
        (typeof file.mediaType === "string" && file.mediaType.length <= 100)) &&
      (file.size === undefined ||
        (typeof file.size === "number" && Number.isSafeInteger(file.size) && file.size >= 0))
    );
  });
}

/** The files as the draft keeps them: each one uploaded to this book and of a kind a receipt can be, named
 * in plain text, with its media type and size read from the upload, and each file once. A file that was
 * never uploaded, or is not evidence, is refused by its place in the list. */
export function resolveDraftAttachments(
  service: ApplicationService,
  files: readonly DraftAttachment[],
): DraftAttachment[] {
  if (files.length === 0) return [];
  const store = ingestRuntime(service).store;
  const kept: DraftAttachment[] = [];
  for (const [index, file] of files.entries()) {
    const info = blobInfo(store, file.sha256);
    if (!info)
      throw new ApplicationError(
        "evidence_not_uploaded",
        "That supporting file has not been uploaded to this book yet. Upload it first, then attach it.",
        400,
        [{ path: `input.data.attachments[${index}].sha256`, message: "File not uploaded" }],
      );
    if (!EVIDENCE_MEDIA_TYPES.has(info.mediaType))
      throw new ApplicationError(
        "media_type_unsupported",
        `That file (${info.mediaType}) cannot be attached as supporting evidence.`,
        415,
        [
          {
            path: `input.data.attachments[${index}].sha256`,
            message: "Not an evidence media type",
          },
        ],
      );
    if (kept.some((item) => item.sha256 === info.sha256)) continue;
    const name = sanitizeText(file.filename ?? info.name ?? "", 200);
    kept.push({
      sha256: info.sha256,
      kind: file.kind,
      ...(name ? { filename: name } : {}),
      mediaType: info.mediaType,
      size: info.size,
    });
  }
  return kept;
}

/** Attach a posted draft's files to the entry it became, under the posting's operation. Run again for the
 * same posting, it adds nothing: a file is attached to an entry once. */
export function attachDraftFiles(
  service: ApplicationService,
  input: {
    readonly journalId: string;
    readonly operationId: string;
    readonly actor: string;
    readonly at: string;
    readonly files: readonly DraftAttachment[];
  },
): void {
  if (input.files.length === 0) return;
  const store = entriesStore(service);
  for (const file of input.files)
    store
      .query(
        `INSERT OR IGNORE INTO entry_attachments (
           operation_id, journal_id, sha256, kind, filename, media_type, size, summary, at, actor
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        input.operationId,
        input.journalId,
        file.sha256,
        file.kind,
        file.filename ?? null,
        file.mediaType ?? "application/octet-stream",
        file.size ?? 0,
        input.at,
        input.actor,
      );
}

/** A file kept with a draft that has not posted, so the people writing it can look at it. A posted draft's
 * files are the entry's, found by `findAttachedEvidence`; a discarded draft's are found by nothing. */
export function findDraftAttachedEvidence(
  service: ApplicationService,
  sha256: string,
): { readonly filename: string | null; readonly mediaType: string } | null {
  if (!SHA256.test(sha256)) return null;
  const rows = service.store
    .query(
      "SELECT body FROM app_drafts WHERE status IN ('draft', 'posting') AND instr(body, ?) > 0 ORDER BY rowid DESC",
    )
    .all(sha256) as { body: string }[];
  for (const row of rows) {
    const data = JSON.parse(row.body) as { attachments?: readonly DraftAttachment[] };
    const file = data.attachments?.find((item) => item.sha256 === sha256);
    if (file)
      return {
        filename: file.filename ?? null,
        mediaType: file.mediaType ?? "application/octet-stream",
      };
  }
  return null;
}
