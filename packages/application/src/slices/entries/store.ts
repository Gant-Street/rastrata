/** Product state of the entries slice: the display settings, and the plan of a change of account.
 *
 * Both are kept in one migrated list under the slice's name, so a host that keeps a log of the book
 * makes the tables at one known moment (see `prepareSlices`). A released step is never edited. */
import { ApplicationError } from "../../errors.ts";
import type { ApplicationService } from "../../service.ts";
import type { ApplicationStore } from "../../storage.ts";
import { migrate, sliceState } from "../state.ts";

export const ENTRIES_MIGRATIONS: readonly string[] = [
  // 1: the display settings, one row each, and the record of who changed what.
  `CREATE TABLE app_book_settings (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL
   ) WITHOUT ROWID;
   CREATE TABLE app_book_changes (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     at TEXT NOT NULL,
     actor TEXT NOT NULL,
     setting TEXT NOT NULL,
     before TEXT,
     after TEXT NOT NULL
   );`,
  // 2: the transactions a change of account has taken in hand. One row is written before the first
  // step of a transaction (its old entry is reversed), so that a request that was killed halfway and is
  // sent again under the same identity knows which transactions it had begun, and from where. The row
  // says what was intended; where a transaction has got to is read from the books and the Inbox, never
  // kept here, so the two cannot disagree. Nothing is updated or deleted.
  `CREATE TABLE entries_moves (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     operation_id TEXT NOT NULL,
     item_id TEXT NOT NULL,
     journal_id TEXT NOT NULL,
     from_account_id TEXT NOT NULL,
     to_account_id TEXT NOT NULL,
     generation INTEGER NOT NULL,
     planned_at TEXT NOT NULL,
     UNIQUE (operation_id, item_id)
   );
   CREATE INDEX entries_moves_item ON entries_moves (item_id);`,
  // 3: append-only enrichment annotations and evidence attachments linked to posted journal entries.
  // Posted financial figures (dates, amounts, accounts) never mutate; every note, payee override,
  // tax classification tag, and uploaded receipt is appended with its actor and timestamp.
  `CREATE TABLE entry_annotations (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     operation_id TEXT NOT NULL UNIQUE,
     journal_id TEXT NOT NULL,
     at TEXT NOT NULL,
     actor TEXT NOT NULL,
     workpaper TEXT,
     external_ref TEXT,
     payee_id TEXT,
     payee_cleared INTEGER NOT NULL DEFAULT 0,
     tax_tag TEXT,
     tax_tag_cleared INTEGER NOT NULL DEFAULT 0,
     business_pct INTEGER,
     business_pct_cleared INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX entry_annotations_journal ON entry_annotations (journal_id, seq);
   CREATE TABLE entry_attachments (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     operation_id TEXT NOT NULL,
     journal_id TEXT NOT NULL,
     sha256 TEXT NOT NULL,
     kind TEXT NOT NULL,
     filename TEXT,
     media_type TEXT NOT NULL,
     size INTEGER NOT NULL,
     summary TEXT,
     at TEXT NOT NULL,
     actor TEXT NOT NULL,
     UNIQUE (journal_id, sha256)
   );
   CREATE INDEX entry_attachments_journal ON entry_attachments (journal_id, seq);
   CREATE INDEX entry_attachments_sha256 ON entry_attachments (sha256);`,
];

/** The slice's store, with its tables made. */
export function entriesStore(service: ApplicationService): ApplicationStore {
  return sliceState(service, "entries", (store) => {
    migrate(store, "entries", ENTRIES_MIGRATIONS);
    return store;
  });
}

/** One transaction a change of account has taken in hand. */
export interface MovePlan {
  readonly operationId: string;
  readonly itemId: string;
  /** The entry that was on the old account, and is being replaced. */
  readonly journalId: string;
  readonly fromAccountId: string;
  readonly toAccountId: string;
  /** How many times the transaction had been taken back when the move began (its `source_generation`);
   * a transaction that has been taken back once since is the one this move returned to review. */
  readonly generation: number;
}

interface MoveRow {
  operation_id: string;
  item_id: string;
  journal_id: string;
  from_account_id: string;
  to_account_id: string;
  generation: number;
}

/** The transactions this request had begun, in the order it began them. */
export function plannedMoves(store: ApplicationStore, operationId: string): MovePlan[] {
  return (
    store
      .query(
        "SELECT operation_id, item_id, journal_id, from_account_id, to_account_id, generation FROM entries_moves WHERE operation_id=? ORDER BY seq",
      )
      .all(operationId) as MoveRow[]
  ).map((row) => ({
    operationId: row.operation_id,
    itemId: row.item_id,
    journalId: row.journal_id,
    fromAccountId: row.from_account_id,
    toAccountId: row.to_account_id,
    generation: row.generation,
  }));
}

/** Take a transaction in hand. Asking again for one already taken changes nothing. */
export function planMove(store: ApplicationStore, plan: MovePlan, at: string): void {
  store
    .query(
      "INSERT OR IGNORE INTO entries_moves (operation_id, item_id, journal_id, from_account_id, to_account_id, generation, planned_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .run(
      plan.operationId,
      plan.itemId,
      plan.journalId,
      plan.fromAccountId,
      plan.toAccountId,
      plan.generation,
      at,
    );
}

export interface EntryAttachmentRecord {
  readonly sha256: string;
  readonly kind: string;
  readonly filename: string | null;
  readonly mediaType: string;
  readonly size: number;
  readonly summary: string | null;
  readonly attachedAt: string;
  readonly attachedBy: string;
}

export interface EntryAnnotationRecord {
  readonly journalId: string;
  readonly workpaper: string | null;
  readonly externalRef: string | null;
  readonly payeeId: string | null;
  readonly taxTag: string | null;
  readonly businessPct: number | null;
  readonly attachments: readonly EntryAttachmentRecord[];
  readonly updatedAt: string;
  readonly updatedBy: string;
}

interface AnnotationRow {
  journal_id: string;
  at: string;
  actor: string;
  workpaper: string | null;
  external_ref: string | null;
  payee_id: string | null;
  payee_cleared: number;
  tax_tag: string | null;
  tax_tag_cleared: number;
  business_pct: number | null;
  business_pct_cleared: number;
}

interface AttachmentRow {
  journal_id: string;
  sha256: string;
  kind: string;
  filename: string | null;
  media_type: string;
  size: number;
  summary: string | null;
  at: string;
  actor: string;
}

function projectAnnotation(
  journalId: string,
  rows: readonly AnnotationRow[],
  attachments: readonly AttachmentRow[],
): EntryAnnotationRecord | null {
  if (rows.length === 0 && attachments.length === 0) return null;
  let workpaper: string | null = null;
  let externalRef: string | null = null;
  let payeeId: string | null = null;
  let taxTag: string | null = null;
  let businessPct: number | null = null;
  let updatedAt = "";
  let updatedBy = "";
  for (const row of rows) {
    if (row.workpaper !== null) workpaper = row.workpaper === "" ? null : row.workpaper;
    if (row.external_ref !== null) externalRef = row.external_ref === "" ? null : row.external_ref;
    if (row.payee_cleared) payeeId = null;
    else if (row.payee_id !== null) payeeId = row.payee_id;
    if (row.tax_tag_cleared) taxTag = null;
    else if (row.tax_tag !== null) taxTag = row.tax_tag;
    if (row.business_pct_cleared) businessPct = null;
    else if (row.business_pct !== null) businessPct = row.business_pct;
    updatedAt = row.at;
    updatedBy = row.actor;
  }
  const mappedAttachments: EntryAttachmentRecord[] = attachments.map((row) => {
    if (row.at > updatedAt) {
      updatedAt = row.at;
      updatedBy = row.actor;
    }
    return {
      sha256: row.sha256,
      kind: row.kind,
      filename: row.filename,
      mediaType: row.media_type,
      size: row.size,
      summary: row.summary,
      attachedAt: row.at,
      attachedBy: row.actor,
    };
  });
  return {
    journalId,
    workpaper,
    externalRef,
    payeeId,
    taxTag,
    businessPct,
    attachments: mappedAttachments,
    updatedAt,
    updatedBy,
  };
}

export function readEntryAnnotation(
  store: ApplicationStore,
  journalId: string,
): EntryAnnotationRecord | null {
  const rows = store
    .query(
      "SELECT journal_id, at, actor, workpaper, external_ref, payee_id, payee_cleared, tax_tag, tax_tag_cleared, business_pct, business_pct_cleared FROM entry_annotations WHERE journal_id=? ORDER BY seq",
    )
    .all(journalId) as AnnotationRow[];
  const attachments = store
    .query(
      "SELECT journal_id, sha256, kind, filename, media_type, size, summary, at, actor FROM entry_attachments WHERE journal_id=? ORDER BY seq",
    )
    .all(journalId) as AttachmentRow[];
  return projectAnnotation(journalId, rows, attachments);
}

export function readAllEntryAnnotations(
  store: ApplicationStore,
): Map<string, EntryAnnotationRecord> {
  const byJournal = new Map<string, AnnotationRow[]>();
  const allRows = store
    .query(
      "SELECT journal_id, at, actor, workpaper, external_ref, payee_id, payee_cleared, tax_tag, tax_tag_cleared, business_pct, business_pct_cleared FROM entry_annotations ORDER BY seq",
    )
    .all() as AnnotationRow[];
  for (const row of allRows) {
    const list = byJournal.get(row.journal_id);
    if (list) list.push(row);
    else byJournal.set(row.journal_id, [row]);
  }
  const attachmentsByJournal = new Map<string, AttachmentRow[]>();
  const allAttachments = store
    .query(
      "SELECT journal_id, sha256, kind, filename, media_type, size, summary, at, actor FROM entry_attachments ORDER BY seq",
    )
    .all() as AttachmentRow[];
  for (const row of allAttachments) {
    const list = attachmentsByJournal.get(row.journal_id);
    if (list) list.push(row);
    else attachmentsByJournal.set(row.journal_id, [row]);
  }
  const ids = new Set<string>([...byJournal.keys(), ...attachmentsByJournal.keys()]);
  const result = new Map<string, EntryAnnotationRecord>();
  for (const journalId of ids) {
    const projected = projectAnnotation(
      journalId,
      byJournal.get(journalId) ?? [],
      attachmentsByJournal.get(journalId) ?? [],
    );
    if (projected) result.set(journalId, projected);
  }
  return result;
}

export function findAttachedEvidence(
  store: ApplicationStore,
  sha256: string,
): { readonly filename: string | null; readonly mediaType: string } | null {
  const row = store
    .query("SELECT filename, media_type FROM entry_attachments WHERE sha256=? ORDER BY seq LIMIT 1")
    .get(sha256) as { filename: string | null; media_type: string } | null;
  return row ? { filename: row.filename, mediaType: row.media_type } : null;
}

export interface AppendAnnotationInput {
  readonly operationId: string;
  readonly journalId: string;
  readonly at: string;
  readonly actor: string;
  readonly workpaper?: string | null;
  readonly externalRef?: string | null;
  readonly payeeId?: string | null;
  readonly taxTag?: string | null;
  readonly businessPct?: number | null;
  readonly attachments?: readonly {
    readonly sha256: string;
    readonly kind: string;
    readonly filename: string | null;
    readonly mediaType: string;
    readonly size: number;
    readonly summary: string | null;
  }[];
}

export function appendEntryAnnotation(
  store: ApplicationStore,
  input: AppendAnnotationInput,
): EntryAnnotationRecord {
  store.transaction(() => {
    const existing = store
      .query("SELECT seq, journal_id FROM entry_annotations WHERE operation_id=?")
      .get(input.operationId) as { seq: number; journal_id: string } | null;
    if (existing) {
      if (existing.journal_id !== input.journalId) {
        throw new ApplicationError(
          "operation_conflict",
          "Operation identity was already used to annotate a different journal entry.",
          409,
        );
      }
      return;
    }
    store
      .query(
        `INSERT INTO entry_annotations (
           operation_id, journal_id, at, actor,
           workpaper, external_ref,
           payee_id, payee_cleared,
           tax_tag, tax_tag_cleared,
           business_pct, business_pct_cleared
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.operationId,
        input.journalId,
        input.at,
        input.actor,
        input.workpaper === undefined ? null : (input.workpaper ?? ""),
        input.externalRef === undefined ? null : (input.externalRef ?? ""),
        input.payeeId === undefined || input.payeeId === null ? null : input.payeeId,
        input.payeeId === null ? 1 : 0,
        input.taxTag === undefined || input.taxTag === null ? null : input.taxTag,
        input.taxTag === null ? 1 : 0,
        input.businessPct === undefined || input.businessPct === null ? null : input.businessPct,
        input.businessPct === null ? 1 : 0,
      );
    for (const attachment of input.attachments ?? []) {
      store
        .query(
          `INSERT OR IGNORE INTO entry_attachments (
             operation_id, journal_id, sha256, kind, filename, media_type, size, summary, at, actor
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.operationId,
          input.journalId,
          attachment.sha256,
          attachment.kind,
          attachment.filename,
          attachment.mediaType,
          attachment.size,
          attachment.summary,
          input.at,
          input.actor,
        );
    }
  });
  const projected = readEntryAnnotation(store, input.journalId);
  if (!projected) throw new Error("Appended entry annotation could not be read back");
  return projected;
}
