import { fiscalYearOf } from "../calendar/fiscal-calendar.ts";
import { ensureChartTables, readAccountTags } from "../account-tags.ts";
import { periodViews, fiscalYearViews } from "../calendar/periods.ts";
import { calendarCoverage } from "../calendar/kernel-calendar.ts";
import { ApplicationError } from "../errors.ts";
import type { ApplicationService, SourcedEntry } from "../service.ts";
import type { Committer } from "../slices/changes/store.ts";
import { booksBeganOn } from "../slices/shadow/cutover-date.ts";
import { ingestFor } from "../slices/statements/ports.ts";
import type { DateOrderChoice } from "../statements/dates.ts";
import { type ParsedHistory, parseHistory } from "./parse.ts";
import {
  planHistory,
  type ExistingJournal,
  type HistoryPlan,
  type NewAccount,
  type PlanBook,
  type PlannedEntry,
} from "./plan.ts";
import { NEW_ROLES, type NewRole } from "./roles.ts";
import { historyStore } from "../slices/history/store.ts";
import { applyCutover } from "../slices/ingest/port.ts";
import { xeroStore } from "../slices/shadow/store.ts";
import { addDays } from "../stripe/dates.ts";
import type { BookState } from "@rastrata/kernel";

/** Bringing a business's past books in: preview what a journal file would do, then post it a chunk at a time.
 *
 * The file is uploaded once (`POST /v1/uploads`, addressed by its SHA-256) and every call refers to it, so a
 * history of tens of thousands of entries is never sent twice. The preview changes nothing. The import posts
 * the next chunk of what is not yet in the book and says how much is left; the same call, repeated until
 * nothing is left, is the whole import, and a call that is sent again changes nothing it did the first time,
 * because an entry's identity comes from the file and its number. */

/** How many entries one call posts when it is not told. A call is one request, and a request is one entry of
 * the log, which the tail that hosts books holds to 1 MiB once packed: posting an entry packs to about 22 KB
 * on a book with a calendar from 2000 (the book's first record is written again with every entry; see
 * docs/reference/program/history-import.md), so 20 is well inside it. A caller that is told `entry_too_large`
 * asks for fewer; one that is not may ask for more, up to `MAX_CHUNK`. */
export const DEFAULT_CHUNK = 20;
export const MAX_CHUNK = 500;

export interface HistoryInput {
  readonly file: string;
  readonly dateOrder?: DateOrderChoice;
  /** An account of the file the book names differently: the account as the file writes it, and either the
   * code of the book's account it is posted to or the kind of account to add to the book for it. */
  readonly map?: readonly {
    readonly account: string;
    readonly to?: string | undefined;
    readonly add?: NewRole | undefined;
  }[];
  readonly limit?: number;
}

export interface HistoryPreviewResult {
  readonly file: string;
  readonly entries: number;
  readonly lines: number;
  readonly firstDate: string | null;
  readonly lastDate: string | null;
  readonly dateOrder: "ymd" | "mdy" | "dmy" | null;
  readonly dateOrderAssumed: boolean;
  readonly years: HistoryPlan["years"];
  readonly accounts: HistoryPlan["accounts"];
  readonly unmapped: number;
  /** How many accounts the import adds to the book first. */
  readonly adding: number;
  readonly problems: HistoryPlan["problems"];
  readonly problemCount: number;
  readonly conflicts: readonly string[];
  readonly alreadyImported: number;
  readonly remaining: number;
  readonly ready: boolean;
  /** The day the books begin from, if the file starts before the day they begin now. */
  readonly startsBefore: string | null;
}

export interface HistoryProgress {
  /** Entries posted by this call. */
  readonly imported: number;
  /** Entries of this file now in the book. */
  readonly importedTotal: number;
  readonly remaining: number;
  readonly total: number;
  readonly done: boolean;
  /** The entry the book refused, which stops the call; everything before it is posted. */
  readonly failed: {
    readonly key: string;
    readonly date: string;
    readonly code: string;
    readonly message: string;
  } | null;
  /** The day the books begin from now, when this call moved it back. */
  readonly booksBegan: string | null;
  /** Waiting transactions set aside because this history already holds them; left out when there are none. */
  readonly setAside?: number;
}

const SOURCE_SYSTEM = "rastrata-source-v1";

/** What the book holds that a history must not meet, one small row for each journal. */
export function existingJournals(state: BookState): ExistingJournal[] {
  return state.journals.map((booked) => {
    let sourceId: string | null = null;
    for (const derivation of booked.derivations)
      for (const evidence of derivation.evidence)
        if (sourceId === null && evidence.sourceSystem === SOURCE_SYSTEM)
          sourceId = evidence.sourceRecordId;
    return { date: booked.journal.accountingDate as string, sourceId };
  });
}

/** What the move from Xero kept, for a file that writes Xero's codes: the mapping the owner saved (a Xero code left
 * out maps to nothing), the kind of each Xero account by its type, and which accounts are bank/card accounts. Empty when no chart was imported. */
function xeroFacts(service: ApplicationService): NonNullable<PlanBook["xero"]> {
  const store = xeroStore(service);
  const mapping = new Map<string, string | null>();
  for (const [code, choice] of store.mapping())
    mapping.set(code.toLowerCase(), choice.skip ? null : choice.accountId);
  const roles = new Map<string, NewRole | null>();
  const banks = new Set<string>();
  for (const account of store.accounts()) {
    const role = NEW_ROLES.includes(account.role as NewRole) ? (account.role as NewRole) : null;
    const codeKey = account.code.toLowerCase();
    const nameKey = account.name.toLowerCase();
    roles.set(codeKey, role);
    if (nameKey !== "" && !roles.has(nameKey)) roles.set(nameKey, role);
    if (account.bank) {
      if (codeKey !== "") banks.add(codeKey);
      if (nameKey !== "") banks.add(nameKey);
    }
    if (mapping.has(codeKey) && nameKey !== "" && !mapping.has(nameKey))
      mapping.set(nameKey, mapping.get(codeKey) ?? null);
  }
  return { mapping, roles, banks };
}

/** Ledger account IDs currently linked to a live bank feed or connected source, so historical
 * imports never fuzzy-suggest replacing an unrecognized account from old books with an active
 * bank-connected account from another institution. */
function connectedBankAccountIds(service: ApplicationService): ReadonlySet<string> {
  const ids = new Set<string>();
  const tables = service.store
    .query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('banks_accounts', 'bankfeed_links', 'app_ingest_sources')",
    )
    .all() as { name: string }[];
  const present = new Set(tables.map((row) => row.name));
  if (present.has("banks_accounts")) {
    const rows = service.store
      .query(
        "SELECT ledger_account_id FROM banks_accounts WHERE ledger_account_id IS NOT NULL AND state != 'disconnected'",
      )
      .all() as { ledger_account_id: string }[];
    for (const row of rows) ids.add(row.ledger_account_id);
  }
  if (present.has("bankfeed_links")) {
    const rows = service.store
      .query("SELECT ledger_account_id FROM bankfeed_links WHERE ledger_account_id IS NOT NULL")
      .all() as { ledger_account_id: string }[];
    for (const row of rows) ids.add(row.ledger_account_id);
  }
  if (present.has("app_ingest_sources")) {
    const rows = service.store
      .query(
        "SELECT ledger_account_id FROM app_ingest_sources WHERE ledger_account_id IS NOT NULL AND provider IN ('stripe_fc', 'banks', 'simplefin', 'stripe')",
      )
      .all() as { ledger_account_id: string }[];
    for (const row of rows) ids.add(row.ledger_account_id);
  }
  return ids;
}

/** The book as a plan reads it. */
export function planBook(service: ApplicationService, state: BookState): PlanBook {
  const views = periodViews(state, service.today(), null);
  return {
    xero: xeroFacts(service),
    connectedAccountIds: connectedBankAccountIds(service),
    accounts: state.admissionSnapshot.accounts
      .filter((account) => !account.closedOn)
      .map((account) => ({
        id: account.id as string,
        code: account.code,
        name: account.name,
        role: account.role,
      })),
    fiscalYears: fiscalYearViews(views).map((year) => ({
      fiscalYear: year.fiscalYear,
      startsOn: year.startsOn,
      endsOn: year.endsOn,
    })),
    existing: existingJournals(state),
    closed: views
      .filter((period) => period.status === "closed")
      .map((period) => ({ startsOn: period.startsOn, endsOn: period.endsOn })),
  };
}

const mapOf = (input: HistoryInput): Record<string, string> =>
  Object.fromEntries(
    (input.map ?? []).flatMap((pair) => (pair.to === undefined ? [] : [[pair.account, pair.to]])),
  );

const addsOf = (input: HistoryInput): Record<string, NewRole> =>
  Object.fromEntries(
    (input.map ?? []).flatMap((pair) => (pair.add === undefined ? [] : [[pair.account, pair.add]])),
  );

/** What reading a file gave, for the last few files of a book. An import is a call for every few entries of one
 * file, and the file is the same bytes every time (it is named by its SHA-256), so it is read once and not once a
 * call: for a file of thirty thousand entries that is the larger part of a call. What the file says is a function
 * of its bytes and of how its dates are read. It is kept for the service of one book and never shared: a process
 * can serve several books, and a file is a book's own (a hash is not a key to it). */
const READ_FILES = 2;
const reads = new WeakMap<ApplicationService, Map<string, ParsedHistory>>();

interface CachedImportPlan {
  readonly key: string;
  readonly configRevision: bigint;
  readonly calendarStart: string;
  readonly plan: HistoryPlan;
  bookRevision: bigint;
  readonly have: Set<string>;
}
const importPlans = new WeakMap<ApplicationService, CachedImportPlan>();

function importPlanKey(input: HistoryInput): string {
  return JSON.stringify({
    file: input.file,
    dateOrder: input.dateOrder ?? "auto",
    map: input.map ?? [],
  });
}

function parsedFile(service: ApplicationService, input: HistoryInput): ParsedHistory {
  let own = reads.get(service);
  if (!own) {
    own = new Map();
    reads.set(service, own);
  }
  const key = `${input.file}:${input.dateOrder ?? "auto"}`;
  const kept = own.get(key);
  if (kept) {
    own.delete(key);
    own.set(key, kept);
    return kept;
  }
  const archived = ingestFor(service).readArchive(input.file);
  if (!archived)
    throw new ApplicationError(
      "file_not_found",
      "That file has not been uploaded to this book yet. Upload it first, then try again.",
      404,
    );
  const parsed = parseHistory(archived.bytes, input.dateOrder ?? "auto");
  own.set(key, parsed);
  for (const old of own.keys()) {
    if (own.size <= READ_FILES) break;
    own.delete(old);
  }
  return parsed;
}

/** Read the uploaded file and plan it against the book as it stands. */
async function plan(service: ApplicationService, input: HistoryInput) {
  const parsed = parsedFile(service, input);
  const { aggregate } = await service.readAggregate();
  const state = aggregate.state;
  const coverage = calendarCoverage(state.periods);
  const book = planBook(service, state);
  const openCodes = new Set(book.accounts.map((account) => account.code.toLowerCase()));
  const adds = addsOf(input);
  const explicitAdds = new Set(Object.keys(adds).map((label) => label.toLowerCase()));
  const remembered: Record<string, string> = {};
  for (const [source, target] of Object.entries(historyStore(service).savedMappings())) {
    if (openCodes.has(target.toLowerCase()) && !explicitAdds.has(source.toLowerCase()))
      remembered[source] = target;
  }
  const result = planHistory({
    parsed,
    book,
    sha256: input.file,
    mapping: { ...remembered, ...mapOf(input) },
    adds,
    calendar: { firstDate: coverage.startsOn, lastDate: coverage.endsOn },
  });
  return { parsed, plan: result, calendarStart: coverage.startsOn };
}

export async function previewHistory(
  service: ApplicationService,
  input: HistoryInput,
): Promise<HistoryPreviewResult> {
  const { parsed, plan: result } = await plan(service, input);
  const began = booksBeganOn(service);
  return {
    file: input.file,
    entries: result.entryCount,
    lines: result.lines,
    firstDate: result.firstDate,
    lastDate: result.lastDate,
    dateOrder: parsed.dateOrder,
    dateOrderAssumed: parsed.dateOrderAssumed,
    years: result.years.slice(0, 101),
    accounts: result.accounts.slice(0, 1000),
    unmapped: result.unmapped,
    adding: result.newAccounts.length,
    problems: result.problems,
    problemCount: result.problemCount,
    conflicts: result.conflicts.slice(0, 20),
    alreadyImported: result.alreadyImported,
    remaining: Math.max(0, result.entryCount - result.alreadyImported),
    ready: result.ready,
    startsBefore:
      began !== null && result.firstDate !== null && result.firstDate < began
        ? result.firstDate
        : null,
  };
}

/** The reason an import cannot start, in one sentence a person can act on. */
function whyNot(result: HistoryPlan): string {
  const first = result.problems[0];
  if (result.entries.length === 0 && result.problemCount === 0 && result.conflicts.length === 0)
    return "The file holds no entries.";
  if (first)
    return `The file has ${result.problemCount} ${result.problemCount === 1 ? "problem" : "problems"}; the first, at row ${first.row}: ${first.message}`;
  if (result.unmapped > 0)
    return `${result.unmapped} ${result.unmapped === 1 ? "account is" : "accounts are"} not in the book. Say which of the book's accounts each is posted to, or add each as a new account.`;
  return result.conflicts[0] ?? "The file cannot be imported.";
}

export async function importHistory(
  service: ApplicationService,
  input: HistoryInput,
  committer: Committer,
): Promise<HistoryProgress> {
  // Reuse the planned entries & posted-sourceId set across consecutive 20-entry chunks of the same
  // upload so a 5,000-entry history import runs in O(N) instead of O(N^2) re-planning every chunk.
  const planKey = importPlanKey(input);
  const { aggregate: opening } = await service.readAggregate();
  const cached = importPlans.get(service);
  let result: HistoryPlan;
  let calendarStart: string;
  let have: Set<string>;
  if (
    cached &&
    cached.key === planKey &&
    cached.configRevision === opening.state.configurationRevision &&
    cached.bookRevision === opening.state.bookRevision &&
    cached.plan.ready &&
    cached.plan.newAccounts.length === 0
  ) {
    result = cached.plan;
    calendarStart = cached.calendarStart;
    have = cached.have;
  } else {
    ({ plan: result, calendarStart } = await plan(service, input));
    if (!result.ready || result.firstDate === null)
      throw new ApplicationError("history_not_ready", whyNot(result), 409, [
        { path: "file", message: whyNot(result) },
      ]);
    // The accounts the file has and the book lacks are added first, in one change dated when the calendar begins
    // (or, for a later part of a history, on the part's first day), so that every entry of the file can be posted
    // to them. Once they are in the book the file's
    // accounts resolve to them by name or code, so a call that is sent again adds nothing twice.
    if (result.newAccounts.length > 0) {
      const effectiveOn = result.addAccountsOn ?? calendarStart;
      const actionId = accountsActionId(input.file, result.newAccounts, effectiveOn);
      const xeroBanks = xeroFacts(service).banks ?? new Set<string>();
      await service.createAccounts(
        {
          actionId,
          accounts: result.newAccounts.map(({ code, name, role }) => ({ code, name, role })),
          effectiveOn,
        },
        committer,
      );
      tagAddedBankAndCardAccounts(
        service,
        result.newAccounts,
        xeroBanks,
        effectiveOn,
        actionId,
        committer,
      );
      ({ plan: result, calendarStart } = await plan(service, input));
      if (!result.ready || result.firstDate === null || result.newAccounts.length > 0)
        throw new ApplicationError("history_not_ready", whyNot(result), 409, [
          { path: "file", message: whyNot(result) },
        ]);
    }
    const { aggregate: afterAccounts } = await service.readAggregate();
    have = new Set<string>();
    for (const booked of afterAccounts.state.journals)
      for (const derivation of booked.derivations)
        for (const evidence of derivation.evidence) have.add(evidence.sourceRecordId);
    importPlans.set(service, {
      key: planKey,
      configRevision: afterAccounts.state.configurationRevision,
      calendarStart,
      plan: result,
      bookRevision: afterAccounts.state.bookRevision,
      have,
    });
  }
  // The books begin on the first day of the history.
  const before = booksBeganOn(service);
  if (before !== null && result.firstDate !== null && result.firstDate < before)
    service.moveBooksStartBack(result.firstDate);
  const todo = result.entries.filter((entry) => !have.has(entry.sourceId));
  const limit = Math.min(MAX_CHUNK, Math.max(1, input.limit ?? DEFAULT_CHUNK));
  const chunk = todo.slice(0, limit);
  const posted = await service.postSourced(chunk.map(sourced(input.file)), committer);
  if (posted.posted > 0) {
    service.markHistoryImported();
    const active = importPlans.get(service);
    if (active && active.key === planKey) {
      for (const entry of chunk.slice(0, posted.posted + posted.skipped)) have.add(entry.sourceId);
      active.bookRevision += BigInt(posted.posted);
    }
  }
  // Remember explicit source->target account mappings so later years and post-reload trial balance
  // tie-outs resolve them automatically without re-prompting.
  const explicit = (input.map ?? [])
    .filter(
      (pair): pair is { readonly account: string; readonly to: string } => pair.to !== undefined,
    )
    .map((pair) => ({ source: pair.account, target: pair.to }));
  if (explicit.length > 0) historyStore(service).saveMappings(explicit, service.now());
  const total = result.entries.length;
  const importedTotal = total - todo.length + posted.posted;
  const done = posted.failed === null && importedTotal === total;
  let setAside = 0;
  if (done && result.firstDate !== null && result.lastDate !== null) {
    service.markHistoryImported(result.lastDate);
    const income = new Set(
      (await service.accounts()).accounts
        .filter((account) => account.role === "income")
        .map((account) => account.id.toLowerCase()),
    );
    setAside = excludeQueuedThroughHistory(service, result.entries, {
      first: yearStart(result.firstDate, calendarStart),
      last: result.lastDate,
      sales: result.entries.some((entry) =>
        entry.lines.some((line) => income.has(line.accountId.toLowerCase())),
      ),
    });
  }
  const failedEntry = posted.failed ? chunk[posted.failed.index] : undefined;
  return {
    imported: posted.posted,
    importedTotal,
    remaining: total - importedTotal,
    total,
    done,
    failed:
      posted.failed && failedEntry
        ? {
            key: failedEntry.key.slice(0, 60),
            date: failedEntry.date,
            code: posted.failed.code.slice(0, 80),
            message: posted.failed.message.slice(0, 600),
          }
        : null,
    booksBegan: booksBeganOn(service),
    ...(setAside > 0 ? { setAside } : {}),
  };
}

/** The first day of the fiscal year a date is in, from the first day of the book's calendar. */
function yearStart(date: string, calendarStart: string): string {
  const month = calendarStart.slice(5, 7);
  return `${fiscalYearOf(date, Number(month))}-${month}-01`;
}

/** Set aside unposted For review items already covered by imported history:
 * - For bank/card feeds, ONLY for ledger accounts that actually appeared in the imported entries
 *   and ONLY through each account's own last imported date (accounts never in the old books, or
 *   reconciled to an earlier date, are never silently hidden).
 * - For Stripe, through the imported history's last date, when the history has sales in it (since old books
 *   usually record sales and fees across the whole P&L without a Stripe clearing account).
 * Never from before the fiscal year the file starts in: one year's file says nothing about the year before it.
 * Excluded items stay visible and restorable with one click. Returns how many, for the owner to be told. */
function excludeQueuedThroughHistory(
  service: ApplicationService,
  entries: readonly PlannedEntry[],
  history: { readonly first: string; readonly last: string; readonly sales: boolean },
): number {
  const hasTable = service.store
    .query("SELECT name FROM sqlite_master WHERE type='table' AND name='app_ingest_sources'")
    .get();
  if (!hasTable) return 0;
  const lastByAccount = new Map<string, string>();
  for (const entry of entries) {
    for (const line of entry.lines) {
      const id = line.accountId.toLowerCase();
      const prev = lastByAccount.get(id);
      if (prev === undefined || entry.date > prev) lastByAccount.set(id, entry.date);
    }
  }
  const sources = service.store
    .query("SELECT provider, account_key, ledger_account_id FROM app_ingest_sources")
    .all() as { provider: string; account_key: string; ledger_account_id: string | null }[];
  const now = service.now();
  let count = 0;
  for (const source of sources) {
    const coveredThrough =
      source.provider === "stripe"
        ? history.sales
          ? history.last
          : undefined
        : source.ledger_account_id !== null
          ? lastByAccount.get(source.ledger_account_id.toLowerCase())
          : undefined;
    if (!coveredThrough) continue;
    const startOn = addDays(coveredThrough, 1);
    const reason = `Already covered by imported history (through ${coveredThrough}): kept for the record and not queued. Restore it if it was missing from your old books.`;
    count += applyCutover(
      service.store,
      source.provider,
      source.account_key,
      startOn,
      now,
      reason,
      history.first,
    );
  }
  return count;
}

/** Tag bank and credit-card accounts added during history import (from Xero's Bank type or plain
 * account name cues) so Home cash totals, Accounts bank tiles, Reconcile and statement import show them. */
function tagAddedBankAndCardAccounts(
  service: ApplicationService,
  accounts: readonly NewAccount[],
  xeroBanks: ReadonlySet<string>,
  effectiveOn: string,
  operationId: string,
  committer: Committer,
): void {
  const tagsToSet: { accountId: string; tag: "kind" | "cashFlowClass"; value: string }[] = [];
  for (const account of accounts) {
    const isXeroBank =
      xeroBanks.has(account.code.toLowerCase()) ||
      xeroBanks.has(account.name.toLowerCase()) ||
      xeroBanks.has(account.label.toLowerCase());
    const id = account.code.toLowerCase();
    if (
      account.role === "asset" &&
      (isXeroBank ||
        (/\b(checking|savings|chk|bank account|operating cash|petty cash)\b/i.test(account.name) &&
          !/\b(clearing|receivable|inventory|equipment)\b/i.test(account.name)))
    ) {
      tagsToSet.push({ accountId: id, tag: "kind", value: "bank" });
      tagsToSet.push({ accountId: id, tag: "cashFlowClass", value: "cash" });
    } else if (
      account.role === "liability" &&
      (isXeroBank || /\b(credit card|visa|mastercard|amex)\b/i.test(account.name))
    ) {
      tagsToSet.push({ accountId: id, tag: "kind", value: "card" });
    }
  }
  if (tagsToSet.length === 0) return;
  ensureChartTables(service.store);
  const existing = readAccountTags(service.store);
  const recordedAt = service.now();
  const insert = service.store.query(
    "INSERT INTO chart_tag_log (account_id, tag, effective_on, value, recorded_at, operation_id, principal) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  for (const item of tagsToSet) {
    const current = existing.tagsFor(item.accountId, effectiveOn)[item.tag];
    if (current === item.value) continue;
    insert.run(
      item.accountId,
      item.tag,
      effectiveOn,
      item.value,
      recordedAt,
      operationId,
      committer.by,
    );
  }
}

/** The identity of the change that adds a file's accounts: from the file and the accounts, in the form of an
 * action identity, so that the same request is the same change and another request is another. */
function accountsActionId(
  sha256: string,
  accounts: readonly NewAccount[],
  effectiveOn: string,
): string {
  const hex = new Bun.CryptoHasher("sha256")
    .update(
      `${sha256}|${effectiveOn}|${accounts.map((a) => `${a.code}:${a.role}:${a.name}`).join("|")}`,
    )
    .digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

const sourced =
  (sha256: string) =>
  (entry: PlannedEntry): SourcedEntry => ({
    date: entry.date,
    reference: entry.reference,
    narration: entry.narration,
    source: {
      id: entry.sourceId,
      description: `History import, entry ${entry.key}`,
      evidenceReference: `file ${sha256.slice(0, 12)}`,
    },
    lines: entry.lines,
  });
