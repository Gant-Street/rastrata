/** Posting the Inbox's drafts, and taking decisions back.
 *
 * `inbox.post` is the only thing in the pipeline that touches the ledger, and it does so the way
 * every entry is posted: the saved draft is prepared (which seals the exact command under a durable
 * identity and previews its effects) and then committed with the plan hash that was reviewed. Three
 * things make it safe to run again after any interruption, and beside other writers:
 *
 * - The identity of a posting is derived from its draft (`ingest.post` + draft id + version), never
 *   invented per call, so a retry finds the retained operation and resumes it: a committed posting
 *   is recognised and not repeated, a rejected one stays rejected, an uncertain one is committed
 *   again under the same identity (the ledger answers a repeated command with its first outcome).
 * - The ledger itself refuses a second journal for the same source identity
 *   (`ingest-<provider>-<hash>`), so even a bug here could not post a line twice.
 * - A refusal that says only that the book moved on after the entry was evaluated
 *   (`stale_book_revision`, see `OUTRUN_BY_THE_BOOK`) is not a verdict on the entry. The ledger
 *   keeps it against that posting's identity for good, so the draft is reopened (its version moves,
 *   and with it the identity) and the entry is evaluated again against the book as it is, a few
 *   times in one call.
 *   Refusals about the entry itself stay refusals, with the ledger's words. Postings of one book
 *   take turns to prepare and commit, so the Inbox's own clients do not make each other's plans
 *   stale; a write from anywhere else still can, and is met the same way.
 *
 * A call works for a bounded time and number of items and says how many remain. A selection by
 * filter leaves alone the lines an earlier attempt failed on in a way that will not change until the
 * books do (see `forgetFailuresThatMayHavePassed`), and says so; a selection by ids tries them again. */
import { ApplicationError } from "../../errors.ts";
import type {
  EntryAttachmentInput,
  InboxActionReport,
  InboxActionResult,
  InboxEnrichment,
  InboxPostInput,
  InboxRefreshReport,
  InboxRestoreInput,
} from "../../client-contracts.gen.ts";
import type { SavedDraft } from "../../contracts.ts";
import { lockedPeriodForDate } from "../../calendar/periods.ts";
import { formatMoney, parseMoney } from "../../money.ts";
import { chartOf } from "./ledger-view.ts";
import { deriveUuid } from "../../ingest/hash.ts";
import { sanitizeMultilineText, sanitizeText, shortDate } from "../../ingest/text.ts";
import type { BankLine, IngestLine } from "../../ingest-types.ts";
import type { ApplicationService } from "../../service.ts";
import type { ApplicationStore } from "../../storage.ts";
import { appendEntryAnnotation, entriesStore, readEntryAnnotation } from "../entries/store.ts";
import { EVIDENCE_MEDIA_TYPES } from "../statements/uploads.ts";
import { blobInfo } from "./blobs.ts";
import { ensureProposals, invalidateNeighbours, invalidateProposals } from "./proposing.ts";
import { syncCovered } from "./covers.ts";
import {
  MAX_LIMIT,
  type Resolved,
  failed,
  report,
  resolveSelection,
  skipped,
} from "./selection.ts";
import { type IngestRuntime, type ItemRow, ingestRuntime, recordEvent, rowById } from "./store.ts";

const POST_LIMIT = 25;
/** How many times one call evaluates and commits a line whose plan the book outran. */
const POST_ATTEMPTS = 4;
/** What the kernel says of a command made for a book that has since moved. An entry is stamped with
 * the book's revision and the time it was sealed. A write that lands after that is a different
 * revision (`stale_book_revision`), and if it was sealed later than this entry it is also a commit
 * time the entry's own time is before (`temporal_semantics_violation`, which is checked first). The
 * Inbox stamps all three of a command's times with one instant, so for its commands that is the
 * only way to meet the second. */
const OUTRUN_BY_THE_BOOK = new Set(["stale_book_revision", "temporal_semantics_violation"]);

interface ResolvedAttachment {
  readonly sha256: string;
  readonly kind: string;
  readonly filename: string | null;
  readonly mediaType: string;
  readonly size: number;
  readonly summary: string | null;
}

/** The files of a line as an entry keeps them: each once, and only what the book holds and can show. */
function resolveAttachments(
  store: ApplicationStore,
  attachments: readonly EntryAttachmentInput[],
): ResolvedAttachment[] {
  const seen = new Set<string>();
  const resolved: ResolvedAttachment[] = [];
  for (const att of attachments) {
    if (seen.has(att.sha256)) continue;
    const info = blobInfo(store, att.sha256);
    if (!info || !EVIDENCE_MEDIA_TYPES.has(info.mediaType)) continue;
    seen.add(att.sha256);
    const rawName = att.filename ?? info.name ?? null;
    resolved.push({
      sha256: info.sha256,
      kind: att.kind,
      filename: rawName === null ? null : sanitizeText(rawName, 200) || null,
      mediaType: info.mediaType,
      size: info.size,
      summary: att.summary === undefined ? null : sanitizeMultilineText(att.summary, 2000) || null,
    });
  }
  return resolved;
}

/** At most this many files are kept with one line, as one line may bring in. */
const LINE_ATTACHMENTS = 10;

/** A line that was already imported arrives again with a receipt or a note it did not have then: people add receipts days
 * after they pay. The line gains them, and so does the entry it was posted as. The date and the amount are never touched
 * here (a line that comes back with other figures is a conflict), and a note a person wrote on the entry is never replaced. */
export function addLateEvidence(
  service: ApplicationService,
  store: ApplicationStore,
  now: string,
  itemId: string,
  incoming: BankLine,
  read: { readonly search: string; readonly flags: readonly string[] },
): void {
  const row = store
    .query(
      "SELECT line, flags, journal_id, matched_journal_id FROM app_ingest_items WHERE id=? AND kind='bankLine'",
    )
    .get(itemId) as {
    line: string;
    flags: string;
    journal_id: string | null;
    matched_journal_id: string | null;
  } | null;
  if (!row) return;
  const line = JSON.parse(row.line) as BankLine;
  const known = new Set((line.attachments ?? []).map((att) => att.sha256));
  const files = (incoming.attachments ?? [])
    .filter((att) => !known.has(att.sha256))
    .slice(0, Math.max(0, LINE_ATTACHMENTS - known.size));
  const memo = incoming.memo !== undefined && incoming.memo !== line.memo ? incoming.memo : null;
  if (files.length === 0 && memo === null) return;
  const next: BankLine = {
    ...line,
    ...(memo !== null ? { memo } : {}),
    ...(files.length > 0 ? { attachments: [...(line.attachments ?? []), ...files] } : {}),
  };
  // What the new note says is flagged as it would be on a new line: a note is outside text like any other.
  const flags = [...new Set([...(JSON.parse(row.flags) as string[]), ...read.flags])];
  store
    .query("UPDATE app_ingest_items SET line=?, search=?, flags=? WHERE id=?")
    .run(JSON.stringify(next), read.search, JSON.stringify(flags), itemId);
  recordEvent(store, itemId, now, "evidence", "import", {
    ...(files.length > 0 ? { files: String(files.length) } : {}),
    ...(memo !== null ? { memo: "changed" } : {}),
  });
  const journalId = row.journal_id ?? row.matched_journal_id;
  if (journalId === null) return;
  const entries = entriesStore(service);
  const attachments = resolveAttachments(store, files);
  const written = readEntryAnnotation(entries, journalId)?.workpaper ?? null;
  const untouched = written === null || written === "" || written === line.memo;
  if (attachments.length === 0 && (memo === null || !untouched)) return;
  appendEntryAnnotation(entries, {
    operationId: deriveUuid([
      "ingest.annotate.late",
      journalId,
      memo ?? "",
      ...files.map((att) => att.sha256),
    ]),
    journalId,
    at: now,
    actor: "import",
    ...(memo !== null && untouched ? { workpaper: sanitizeMultilineText(memo, 16_000) } : {}),
    ...(attachments.length > 0 ? { attachments } : {}),
  });
}

/** Carry connector enrichment (memo, reference, attachments) and manual categorization enrichment
 * onto the newly posted journal entry's append-only annotation table. Idempotent per journalId. */
function carryPostedEnrichment(
  service: ApplicationService,
  store: ApplicationStore,
  now: string,
  journalId: string,
  by: string,
  lineJson: string,
  decisionJson: string | null,
): void {
  const line = JSON.parse(lineJson) as IngestLine;
  const bank = line.kind === "bankLine" ? (line as BankLine) : null;
  const decision = decisionJson
    ? (JSON.parse(decisionJson) as { enrichment?: InboxEnrichment })
    : null;
  const manual = decision?.enrichment;

  const hasConnectorEnrichment = Boolean(
    bank?.memo || (bank?.attachments && bank.attachments.length > 0),
  );
  const hasManualEnrichment = Boolean(manual && Object.keys(manual).length > 0);
  if (!hasConnectorEnrichment && !hasManualEnrichment) return;

  const workpaper = manual?.workpaper ?? bank?.memo;
  const externalRef = manual?.externalRef ?? bank?.reference;
  const rawAttachments: EntryAttachmentInput[] = [
    ...(bank?.attachments ?? []),
    ...(manual?.attachments ?? []),
  ];
  const resolvedAttachments = resolveAttachments(store, rawAttachments);

  const hasAny =
    Boolean(workpaper) ||
    Boolean(externalRef) ||
    manual?.payeeId !== undefined ||
    manual?.taxTag !== undefined ||
    manual?.businessPct !== undefined ||
    resolvedAttachments.length > 0;
  if (!hasAny) return;

  appendEntryAnnotation(entriesStore(service), {
    operationId: deriveUuid(["ingest.annotate", journalId]),
    journalId,
    at: now,
    actor: by,
    ...(workpaper ? { workpaper: sanitizeMultilineText(workpaper, 16_000) } : {}),
    ...(externalRef ? { externalRef: sanitizeText(externalRef, 200) } : {}),
    ...(manual?.payeeId !== undefined ? { payeeId: manual.payeeId } : {}),
    ...(manual?.taxTag !== undefined ? { taxTag: manual.taxTag } : {}),
    ...(manual?.businessPct !== undefined ? { businessPct: manual.businessPct } : {}),
    ...(resolvedAttachments.length > 0 ? { attachments: resolvedAttachments } : {}),
  });
}

/** Record that the draft's journal exists: every line sharing the draft (a transfer's two sides)
 * becomes posted with the journal and the identity it was posted under. */
function markPosted(
  service: ApplicationService,
  store: ApplicationStore,
  now: string,
  draftId: string,
  journalId: string,
  operationId: string | null,
  by: string,
): void {
  // The lines that are decided themselves: the line, and the other side of a transfer. Lines a
  // payout books follow it below.
  const rows = store
    .query(
      "SELECT id, kind, amount, posted_on, line, decision FROM app_ingest_items WHERE draft_id=? AND status='drafted' AND covered_by IS NULL",
    )
    .all(draftId) as {
    id: string;
    kind: string;
    amount: string;
    posted_on: string;
    line: string;
    decision: string | null;
  }[];
  for (const row of rows) {
    store
      .query(
        "UPDATE app_ingest_items SET status='posted', journal_id=?, post_operation_id=?, post_error=NULL, post_error_code=NULL WHERE id=?",
      )
      .run(journalId, operationId, row.id);
    recordEvent(store, row.id, now, "post", by, { draftId, journalId });
    carryPostedEnrichment(service, store, now, journalId, by, row.line, row.decision);
    if (row.kind === "event") {
      const posted = rowById(store, row.id);
      if (posted) syncCovered(store, now, posted);
    }
  }
  invalidateNeighbours(store, rows);
}

/** Remember why a line's last posting failed, for whoever looks at the line. `lasting` is the code of
 * a failure that trying again will not change (a post by filter then leaves the line alone); it is
 * null for one that may pass by itself. */
const noteFailure = (
  store: ApplicationStore,
  id: string,
  message: string,
  lasting: string | null = null,
): void => {
  store
    .query(
      "UPDATE app_ingest_items SET post_error=?, post_error_code=? WHERE id=? AND status='drafted'",
    )
    .run(sanitizeText(message, 500), lasting ? lasting.slice(0, 80) : null, id);
};

const problemText = (problems: readonly { code: string; message: string }[], fallback: string) =>
  problems.length > 0 ? problems.map((problem) => problem.message).join("; ") : fallback;

/** Whether a refusal says only that the book moved on after the entry was evaluated. */
const staleOnly = (problems: readonly { code: string }[] | undefined): boolean =>
  problems !== undefined &&
  problems.length > 0 &&
  problems.every((problem) => OUTRUN_BY_THE_BOOK.has(problem.code));

/** Failures of the service that pass when the call is made again: the book or the draft moved under
 * the posting. Every other failure of the service stands until someone does something about it. */
const PASSES_BY_ITSELF = new Set([
  "read_conflict",
  "source_claim_conflict",
  "draft_version_conflict",
]);

/** The identity a draft's posting has: its draft and version, so a retry finds what it left. */
const postingIdentity = (draft: SavedDraft): string =>
  deriveUuid(["ingest.post", draft.id, String(draft.version)]);

type Prior = Awaited<ReturnType<ApplicationService["operation"]>> | null;

/** What the books hold for a posting identity, or null when it was never prepared. */
async function lookup(service: ApplicationService, operationId: string): Promise<Prior> {
  try {
    return await service.operation(operationId);
  } catch (error) {
    if (error instanceof ApplicationError && error.code === "operation_not_found") return null;
    throw error;
  }
}

/** Run `work` when the postings ahead of it have prepared and committed, and not before. */
async function alone<T>(runtime: IngestRuntime, work: () => Promise<T>): Promise<T> {
  const before = runtime.postingTurn;
  let done = () => {};
  runtime.postingTurn = new Promise<void>((resolve) => {
    done = resolve;
  });
  await before;
  try {
    return await work();
  } finally {
    done();
  }
}

/** The lines of a draft keep its version in step, for whoever reads the record. */
const noteVersion = (store: ApplicationStore, draft: SavedDraft): void => {
  store
    .query("UPDATE app_ingest_items SET draft_version=? WHERE draft_id=? AND status='drafted'")
    .run(draft.version, draft.id);
};

/** A posting the ledger refused because the book had moved on: open its draft again. The ledger keeps
 * the refusal against the posting's identity, so the draft gets the next version and with it the next
 * identity; the entry is the same. If another caller already did this, the draft as it is now. */
async function reopen(
  service: ApplicationService,
  store: ApplicationStore,
  draft: SavedDraft,
  refusedId: string,
): Promise<SavedDraft | null> {
  try {
    const reopened = await service.recoverDraft(
      draft.id,
      draft.version,
      refusedId,
      deriveUuid(["ingest.repost", draft.id, String(draft.version)]),
    );
    noteVersion(store, reopened);
    return reopened;
  } catch (error) {
    if (
      error instanceof ApplicationError &&
      (error.code === "draft_version_conflict" || error.code === "draft_recovery_unavailable")
    )
      return service.draft(draft.id);
    throw error;
  }
}

/** A plan that was made and never sent, for a book that has moved on since: it can never commit.
 * The draft gets the next version, and with it a posting identity that has no plan yet. */
function remake(
  service: ApplicationService,
  store: ApplicationStore,
  draft: SavedDraft,
): SavedDraft | null {
  try {
    const saved = service.saveDraft(draft.id, draft.version, draft.data);
    noteVersion(store, saved);
    return saved;
  } catch (error) {
    if (error instanceof Error && /^Draft changed/.test(error.message))
      return service.draft(draft.id);
    throw error;
  }
}

/** Post one drafted line. Never throws for a refused posting: the refusal is the result. `operation` is
 * the operation the commit is recorded under, for the book's record of who changed it; a change of
 * account that posts the new entry says so. */
export async function postOne(
  service: ApplicationService,
  store: ApplicationStore,
  now: string,
  stale: ItemRow,
  principal: string,
  operation = "inbox.post",
): Promise<InboxActionResult & { readonly stop?: boolean }> {
  const row = rowById(store, stale.id);
  if (row?.status !== "drafted" || row.draft_id === null)
    return skipped(
      row ?? stale,
      "wrong_status",
      row?.status === "posted"
        ? "This line was posted together with its transfer pair."
        : "This item is not waiting to be posted.",
    );
  const runtime = ingestRuntime(service);
  /** A refusal of this line: kept on the line, and reported. */
  const refuse = (
    code: string,
    message: string,
    lasting: boolean,
    details?: readonly { path: string; message: string }[],
  ) => {
    noteFailure(store, row.id, message, lasting ? code : null);
    return failed(row, code, message, details);
  };
  const applied = (
    draft: SavedDraft,
    journalId: string,
    operationId: string,
    outcomeSequence: string | null | undefined,
  ): InboxActionResult => {
    markPosted(service, store, now, draft.id, journalId, operationId, principal);
    return {
      itemId: row.id,
      outcome: "applied",
      status: "posted",
      draftId: draft.id,
      journalId,
      operationId,
      ...(outcomeSequence ? { outcomeSequence } : {}),
    };
  };
  let draft = service.draft(row.draft_id);
  try {
    for (let attempt = 1; ; attempt += 1) {
      if (!draft) {
        noteFailure(
          store,
          row.id,
          "The draft was discarded. Restore the item and categorize it again.",
          "draft_missing",
        );
        return failed(
          row,
          "draft_missing",
          "The draft for this line was discarded. Restore the item and categorize it again.",
        );
      }
      const current: SavedDraft = draft;
      if (current.status === "posted" && current.journalId) {
        markPosted(
          service,
          store,
          now,
          current.id,
          current.journalId,
          current.postingOperationId ?? null,
          principal,
        );
        return {
          itemId: row.id,
          outcome: "applied",
          status: "posted",
          draftId: current.id,
          journalId: current.journalId,
          ...(current.postingOperationId ? { operationId: current.postingOperationId } : {}),
          ...(current.outcomeSequence ? { outcomeSequence: current.outcomeSequence } : {}),
        };
      }
      // Whether this was the last evaluation of the line this call will make.
      const lastTry = attempt >= POST_ATTEMPTS;
      const busy = () =>
        refuse(
          "posting_conflict",
          "The books kept changing while this line was being posted (other entries were being written at the same moments), so it was not posted. Nothing was lost: post it again.",
          false,
        );
      const operationId = postingIdentity(current);
      const prior = await lookup(service, operationId);
      if (prior?.disposition === "committed") {
        // A posting that went through and whose answer was lost left its draft in posting. Bring the
        // draft in line with the books: the action is already sent and its outcome known, so this
        // sends nothing.
        if (current.status !== "posted" && prior.planHash)
          await service.commitAction(operationId, prior.planHash, {
            by: principal,
            operation,
          });
        return applied(
          current,
          service.draft(current.id)?.journalId ?? current.journalId ?? current.id,
          operationId,
          prior.outcomeSequence,
        );
      }
      if (prior?.disposition === "rejected") {
        if (!staleOnly(prior.problems)) {
          const message = problemText(prior.problems ?? [], "The ledger refused this entry.");
          return refuse("posting_rejected", `The ledger refused this entry: ${message}`, true);
        }
        // The book moved on after the entry was evaluated: that says nothing about the entry.
        draft = await reopen(service, store, current, operationId);
        if (lastTry) return busy();
        continue;
      }
      // Prepared and committed in turn with the other postings of this book.
      const turn = await alone(runtime, async () => {
        const prepared = await service.prepareDraft(current.id, current.version, operationId, {
          by: principal,
          operation,
        });
        if (!prepared.valid && prior?.disposition !== "unresolved")
          return { prepared, receipt: null };
        return {
          prepared,
          receipt: await service.commitAction(operationId, prepared.planHash, {
            by: principal,
            operation,
          }),
        };
      });
      const { prepared, receipt } = turn;
      if (receipt === null) {
        if (staleOnly(prepared.problems)) {
          // The plan was made for a book that has moved on and was never sent: make a new one.
          draft = remake(service, store, current);
          if (lastTry) return busy();
          continue;
        }
        return refuse(
          "posting_invalid",
          problemText(prepared.problems, "The entry did not pass the ledger's checks."),
          true,
        );
      }
      if (receipt.disposition === "committed")
        return applied(
          current,
          service.draft(current.id)?.journalId ?? current.journalId ?? current.id,
          operationId,
          receipt.outcomeSequence,
        );
      if (staleOnly(receipt.problems)) {
        draft = await reopen(service, store, current, operationId);
        if (lastTry) return busy();
        continue;
      }
      const message = problemText(receipt.problems, "The ledger refused this entry.");
      return refuse("posting_rejected", `The ledger refused this entry: ${message}`, true);
    }
  } catch (error) {
    if (error instanceof ApplicationError) {
      noteFailure(
        store,
        row.id,
        error.message,
        error.retryable || PASSES_BY_ITSELF.has(error.code) ? null : error.code,
      );
      return failed(row, error.code, error.message, error.details);
    }
    // The ledger did not answer, or answered in a way we cannot read. The command may or may not
    // have committed: say so, and let the same call resume it under the same identity.
    runtime.lastUnexpected = error;
    return {
      ...failed(
        row,
        "posting_uncertain",
        "The ledger did not confirm this posting. Run post again: it resumes the same posting and cannot repeat it.",
      ),
      stop: true,
    };
  }
}

/** The lines a post by filter left alone because an earlier attempt failed on them in a way that
 * does not change: each as a skipped result with its reason, as many as a report may name. */
function refusedEarlier(settled: Resolved["settled"], room: number): InboxActionResult[] {
  const results = settled.rows
    .slice(0, room)
    .map((row) =>
      skipped(
        row,
        "refused_earlier",
        sanitizeText(
          `Left alone because it was refused before: ${row.post_error ?? "no reason was kept"} It is tried again when the calendar, a month or the chart changes; post this line by itself to try it now, or restore it and decide it again.`,
          500,
        ),
      ),
    );
  const unnamed = settled.count - results.length;
  const last = results.at(-1);
  if (unnamed > 0 && last)
    results[results.length - 1] = {
      ...last,
      message: sanitizeText(
        `${unnamed} more lines that were refused before were left alone and are not listed. ${last.message ?? ""}`,
        500,
      ),
    };
  return results;
}

/** A failure that trying again will not change stands only while the books are as they were. What
 * posting an entry asks of the books is that its date is inside the calendar, its month open and its
 * accounts able to take it, and those change when the calendar is extended, a month is closed or
 * reopened, or the chart is changed: the configuration revision and the month closes and reopens.
 * When either has moved since the last post by filter, the lines that were left alone are put back in
 * the queue (behind the lines that have not failed), so that "fix the cause, then post again" works
 * without naming them. The first call on a book only notes where the books stand. */
async function forgetFailuresThatMayHavePassed(
  service: ApplicationService,
  store: ApplicationStore,
): Promise<void> {
  const { aggregate } = await service.readAggregate();
  const state = aggregate.state;
  const standing = `${state.configurationRevision}.${state.periodTransitions.length}`;
  const known = store
    .query("SELECT value FROM app_ingest_settings WHERE key='post_standing'")
    .get() as {
    value: string;
  } | null;
  if (known?.value === standing) return;
  store.transaction(() => {
    store
      .query("UPDATE app_ingest_items SET post_error_code=NULL WHERE post_error_code IS NOT NULL")
      .run();
    store
      .query(
        "INSERT INTO app_ingest_settings (key, value) VALUES ('post_standing', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(standing);
  });
}

/** Validate selected drafted items against the current ledger without committing anything, and
 * return exact per-account debit/credit/net deltas so an agent or person can inspect financial
 * impact before calling `inbox.post` for real. */
async function postDryRun(
  service: ApplicationService,
  input: InboxPostInput,
): Promise<InboxActionReport> {
  const runtime = ingestRuntime(service);
  const store = runtime.store;
  const resolved = resolveSelection(
    store,
    input,
    {
      statuses: ["drafted"],
      sql: "i.draft_id IS NOT NULL",
      later: "i.post_error IS NOT NULL",
      settled: "i.post_error IS NOT NULL AND i.post_error_code IS NOT NULL",
    },
    POST_LIMIT,
  );
  const { aggregate } = await service.readAggregate();
  const state = aggregate.state;
  const chart = chartOf(state);
  const postedSources = new Set<string>();
  for (const booked of state.journals)
    for (const derivation of booked.derivations)
      for (const evidence of derivation.evidence)
        if (evidence.sourceSystem === "rastrata-source-v1")
          postedSources.add(evidence.sourceRecordId);
  const regular = state.periods.filter((period) => period.kind === "regular");
  const calendarStart = regular.map((p) => p.startsOn as string).sort()[0] ?? "";
  const calendarEnd =
    regular
      .map((p) => p.endsOn as string)
      .sort()
      .at(-1) ?? "";

  const seenDrafts = new Set<string>();
  const results = [...resolved.results];
  const totals = new Map<string, { debit: bigint; credit: bigint }>();

  for (const stale of resolved.rows) {
    const row = rowById(store, stale.id);
    if (row?.status !== "drafted" || row.draft_id === null) {
      results.push(skipped(row ?? stale, "wrong_status", "This item is not waiting to be posted."));
      continue;
    }
    if (seenDrafts.has(row.draft_id)) {
      results.push(
        skipped(row, "wrong_status", "This line would be posted together with its transfer pair."),
      );
      continue;
    }
    seenDrafts.add(row.draft_id);
    const draft = service.draft(row.draft_id);
    if (!draft) {
      results.push(
        failed(
          row,
          "draft_missing",
          "The draft for this line was discarded. Restore the item and categorize it again.",
        ),
      );
      continue;
    }
    if (draft.status === "posted" && draft.journalId) {
      results.push(skipped(row, "already_posted", "This line's draft is already posted."));
      continue;
    }
    const day = draft.data.date;
    const locked = lockedPeriodForDate(state, day);
    if (locked) {
      results.push(
        failed(
          row,
          "fiscal_period_admission",
          `${locked.label} is closed. Reopen it before posting an entry dated ${shortDate(day)}.`,
        ),
      );
      continue;
    }
    if (calendarStart !== "" && day < calendarStart) {
      results.push(
        failed(
          row,
          "calendar_not_configured",
          `${shortDate(day)} is before the book's fiscal calendar (${shortDate(calendarStart)} to ${shortDate(calendarEnd)}).`,
        ),
      );
      continue;
    }
    if (draft.data.source?.id && postedSources.has(draft.data.source.id)) {
      results.push(
        failed(
          row,
          "source_already_posted",
          "An entry with this source identity is already posted in the ledger.",
        ),
      );
      continue;
    }
    let debits = 0n;
    let credits = 0n;
    let lineError: string | null = null;
    const parsedLines: { accountId: string; debit: bigint; credit: bigint }[] = [];
    for (const line of draft.data.lines) {
      const account = chart.get(line.accountId);
      if (!account) {
        lineError = `Account ${line.accountId} does not exist in the chart.`;
        break;
      }
      if (!account.postingAllowed) {
        lineError = `Account ${account.code} ${account.name} does not accept postings.`;
        break;
      }
      if (day < account.openedOn) {
        lineError = `${account.code} ${account.name} opened on ${shortDate(account.openedOn)}.`;
        break;
      }
      if (account.closedOn !== null && day >= account.closedOn) {
        lineError = `${account.code} ${account.name} closed on ${shortDate(account.closedOn)}.`;
        break;
      }
      const d = line.debit ? parseMoney(line.debit) : 0n;
      const c = line.credit ? parseMoney(line.credit) : 0n;
      debits += d;
      credits += c;
      parsedLines.push({ accountId: line.accountId, debit: d, credit: c });
    }
    if (lineError) {
      results.push(failed(row, "posting_invalid", lineError));
      continue;
    }
    if (parsedLines.length < 2 || debits <= 0n || debits !== credits) {
      results.push(failed(row, "posting_invalid", "The draft does not balance."));
      continue;
    }
    for (const entry of parsedLines) {
      const current = totals.get(entry.accountId) ?? { debit: 0n, credit: 0n };
      current.debit += entry.debit;
      current.credit += entry.credit;
      totals.set(entry.accountId, current);
    }
    results.push({ itemId: row.id, outcome: "applied", status: "drafted", draftId: draft.id });
  }

  if (resolved.remaining === 0)
    results.push(...refusedEarlier(resolved.settled, Math.max(0, MAX_LIMIT - results.length)));

  const accountDeltas = [...totals.entries()]
    .map(([accountId, sum]) => {
      const account = chart.get(accountId);
      return {
        accountId,
        code: account?.code ?? accountId,
        name: account?.name ?? accountId,
        debit: formatMoney(sum.debit),
        credit: formatMoney(sum.credit),
        net: formatMoney(sum.debit - sum.credit),
      };
    })
    .sort((left, right) => left.code.localeCompare(right.code, "en", { numeric: true }));

  return {
    ...report(results, resolved.remaining),
    dryRun: true,
    accountDeltas,
  };
}

export async function postItems(
  service: ApplicationService,
  input: InboxPostInput,
  operationId: string,
  principal: string,
): Promise<InboxActionReport> {
  if (input.dryRun === true) return postDryRun(service, input);
  return service.retainAsyncRequest(operationId, "inbox.post", input, async () => {
    const runtime = ingestRuntime(service);
    const store = runtime.store;
    if (input.filter !== undefined) await forgetFailuresThatMayHavePassed(service, store);
    const resolved = resolveSelection(
      store,
      input,
      {
        statuses: ["drafted"],
        sql: "i.draft_id IS NOT NULL",
        // A post by filter works on the lines that have not failed first, then those whose failure
        // may pass, and leaves alone those whose failure will not change (it says so below).
        later: "i.post_error IS NOT NULL",
        settled: "i.post_error IS NOT NULL AND i.post_error_code IS NOT NULL",
      },
      POST_LIMIT,
    );
    const results = [...resolved.results];
    const started = performance.now();
    let reached = 0;
    for (const row of resolved.rows) {
      if (reached > 0 && performance.now() - started > runtime.postBudgetMs) break;
      const result = await postOne(service, store, runtime.now(), row, principal);
      reached += 1;
      const { stop, ...clean } = result;
      results.push(clean);
      if (stop) break;
    }
    const remaining = resolved.remaining + (resolved.rows.length - reached);
    // The lines that were left alone are named once, by the call that has nothing else left to do, so
    // a client that posts until nothing remains hears of them at the end and not at every step.
    if (remaining === 0)
      results.push(...refusedEarlier(resolved.settled, Math.max(0, MAX_LIMIT - results.length)));
    return report(results, remaining);
  });
}

/** Bring items in line with their drafts when a draft was posted from the Journal screen or
 * discarded there. A posted draft makes the line posted; a missing draft is flagged, never guessed. */
export function reconcileDrafts(service: ApplicationService): number {
  const runtime = ingestRuntime(service);
  const store = runtime.store;
  const rows = store
    .query(
      "SELECT DISTINCT draft_id FROM app_ingest_items WHERE status='drafted' AND draft_id IS NOT NULL",
    )
    .all() as { draft_id: string }[];
  let changed = 0;
  for (const { draft_id } of rows) {
    const draft = service.draft(draft_id);
    if (draft?.status === "posted" && draft.journalId) {
      markPosted(
        service,
        store,
        runtime.now(),
        draft.id,
        draft.journalId,
        draft.postingOperationId ?? null,
        "owner",
      );
      changed += 1;
    } else if (!draft) {
      const message = "The draft was discarded. Restore the item and categorize it again.";
      store
        .query(
          "UPDATE app_ingest_items SET post_error=?, post_error_code='draft_missing' WHERE draft_id=? AND status='drafted' AND post_error IS NULL",
        )
        .run(message, draft_id);
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------------------------
// restore

export async function restoreItems(
  service: ApplicationService,
  input: InboxRestoreInput,
  operationId: string,
  principal: string,
): Promise<InboxActionReport> {
  const reason = sanitizeText(input.reason, 500);
  if (reason === "")
    throw new ApplicationError(
      "invalid_input",
      "Say why these lines are being returned to review.",
    );
  return service.retainAsyncRequest(operationId, "inbox.restore", input, async () => {
    const runtime = ingestRuntime(service);
    const store = runtime.store;
    const resolved = resolveSelection(store, input, { statuses: ["excluded", "drafted"] }, 500);
    const results = [...resolved.results];
    for (const stale of resolved.rows) {
      const row = rowById(store, stale.id);
      if (!row || (row.status !== "excluded" && row.status !== "drafted")) {
        results.push(skipped(stale, "wrong_status", "This item changed while the action ran."));
        continue;
      }
      if (row.status === "drafted") {
        const problem = await discardDraft(service, row);
        if (problem) {
          results.push(problem);
          continue;
        }
      }
      const now = runtime.now();
      store.transaction(() => {
        const ids = [row.id, ...(row.pair_item_id ? [row.pair_item_id] : [])];
        for (const id of ids)
          store
            .query(
              `UPDATE app_ingest_items SET status='new', exclusion_code=NULL, exclusion_reason=NULL,
                 exclusion_at=NULL, decision=NULL, draft_id=NULL, draft_version=NULL, pair_item_id=NULL,
                 post_error=NULL, post_error_code=NULL, proposed_rev=NULL
               WHERE id=? AND status IN ('excluded', 'drafted')`,
            )
            .run(id);
        for (const id of ids) recordEvent(store, id, now, "restore", principal, { reason });
        // A payout back in review takes the lines it books with it.
        const back = rowById(store, row.id);
        if (back?.kind === "event") syncCovered(store, now, back);
        invalidateNeighbours(store, [row]);
      });
      results.push({ itemId: row.id, outcome: "applied", status: "new" });
    }
    return report(results, resolved.remaining);
  });
}

/** Remove the draft behind a drafted line so the line can be decided again. A draft whose posting
 * was rejected is reopened first (the ledger keeps the rejected attempt); a posting whose outcome
 * is uncertain, or one that went through, is never touched. */
async function discardDraft(
  service: ApplicationService,
  row: ItemRow,
): Promise<InboxActionResult | null> {
  if (row.draft_id === null) return null;
  const draft = service.draft(row.draft_id);
  if (!draft) return null;
  if (draft.status === "posted")
    return failed(
      row,
      "already_posted",
      "This line's entry is already posted. If it was wrong, correct it with a reversal.",
    );
  if (draft.status === "posting")
    return failed(
      row,
      "posting_uncertain",
      "The result of posting this line is uncertain. Run post again to resume it before changing anything.",
    );
  let current = draft;
  if (draft.status === "rejected" && draft.postingOperationId)
    current = await service.recoverDraft(
      draft.id,
      draft.version,
      draft.postingOperationId,
      deriveUuid(["ingest.restore", draft.id, String(draft.version)]),
    );
  try {
    service.discardDraft(current.id, current.version);
  } catch (error) {
    if (error instanceof Error && /^Draft changed/.test(error.message))
      return failed(row, "draft_version_conflict", error.message);
    throw error;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// refresh

export async function refreshInbox(
  service: ApplicationService,
  operationId: string,
): Promise<InboxRefreshReport> {
  return service.retainAsyncRequest(operationId, "inbox.refresh", {}, async () => {
    reconcileDrafts(service);
    invalidateProposals(service);
    return ensureProposals(service);
  });
}
