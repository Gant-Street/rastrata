/** The entries already in the books that a bank line could be, as a person checks them: for a suggested
 * match, for a line matched already, and for finding one by hand (`inbox.findMatches`).
 *
 * An entry is said by its number, date, payee (when one was attributed), description, the reference that was
 * typed for it, what it moves the line's account by and the other accounts it books. That is what a person
 * compares with the bank line before they say the two are one payment. */
import type { BookedJournal, BookState } from "@rastrata/kernel";
import { lockedPeriodForDate } from "../../calendar/periods.ts";
import type {
  InboxEntry,
  InboxFindMatchesInput,
  InboxMatchList,
} from "../../client-contracts.gen.ts";
import { ApplicationError } from "../../errors.ts";
import { sanitizeText } from "../../ingest/text.ts";
import { formatMoney } from "../../money.ts";
import type { ApplicationService } from "../../service.ts";
import type { ApplicationStore } from "../../storage.ts";
import { entriesStore, readEntryAnnotation } from "../entries/store.ts";
import { payeesRuntime, readPayeeState } from "../payees/store.ts";
import { matchIndexFor } from "./match-index.ts";
import { ITEM_COLUMNS, ITEM_FROM, type ItemRow, ingestRuntime, parseFlags } from "./store.ts";

/** Every date the books can hold, for a search that names none. */
const FIRST_DAY = "0001-01-01";
const LAST_DAY = "9999-12-31";
const DEFAULT_LIMIT = 20;
/** How many entries of the amount are looked at before words narrow them: far more than any book holds for
 * one account and one amount to the cent. */
const LOOKED_AT = 1000;

/** One entry as a person checks it against a bank line on `accountId`. */
export function entrySummary(
  service: ApplicationService,
  booked: BookedJournal,
  accountId: string,
  payeeName: (payeeId: string) => string | undefined,
): InboxEntry {
  const journal = booked.journal;
  let net = 0n;
  const others: string[] = [];
  for (const posting of journal.postings) {
    if (posting.accountId === accountId) net += posting.bookValue.amount.coefficient;
    else if (!others.includes(posting.accountId)) others.push(posting.accountId);
  }
  const annotation = readEntryAnnotation(entriesStore(service), journal.id as string);
  const payee = annotation?.payeeId ? payeeName(annotation.payeeId)?.trim() : undefined;
  const reference = service.postedReference(booked)?.trim();
  return {
    journalId: journal.id as string,
    number: booked.postingSequence.toString(),
    date: journal.accountingDate as string,
    description: sanitizeText(journal.narration, 1000),
    amount: formatMoney(net),
    accountIds: others.slice(0, 100),
    ...(payee ? { payee: sanitizeText(payee, 200) } : {}),
    ...(reference ? { reference: sanitizeText(reference, 500) } : {}),
  };
}

/** Says entries for one state of the book, reading each once however often it is asked for. The payees are
 * read only when an entry names one. Undefined for an entry the book does not hold. */
export function entryLookup(
  service: ApplicationService,
  state: BookState,
): (journalId: string, accountId: string | null) => InboxEntry | undefined {
  const index = matchIndexFor(state);
  let names: ReadonlyMap<string, string> | undefined;
  const payeeName = (payeeId: string): string | undefined => {
    names ??= new Map(
      readPayeeState(payeesRuntime(service).store).payees.map((payee) => [payee.id, payee.name]),
    );
    return names.get(payeeId);
  };
  const said = new Map<string, InboxEntry | undefined>();
  return (journalId, accountId) => {
    if (accountId === null) return undefined;
    const key = `${journalId}\u0000${accountId}`;
    if (said.has(key)) return said.get(key);
    const booked = index.journal(journalId);
    const entry = booked ? entrySummary(service, booked, accountId, payeeName) : undefined;
    said.set(key, entry);
    return entry;
  };
}

/** Whether an entry is linked to a line already: the entry a line became, or the one a line was matched to. */
export function linkedTo(store: ApplicationStore): (journalId: string) => boolean {
  const query = store.query(
    "SELECT 1 AS yes FROM app_ingest_items WHERE journal_id = ? OR matched_journal_id = ? LIMIT 1",
  );
  return (journalId) => query.get(journalId, journalId) !== null;
}

/** The entries one waiting bank line could be: on its account, for exactly its amount, in effect, linked
 * to no line and outside a closed month, nearest the line's date first. Words narrow them by payee,
 * description, reference and number, every word somewhere; dates narrow them to a window. */
export async function findMatches(
  service: ApplicationService,
  input: InboxFindMatchesInput,
): Promise<InboxMatchList> {
  const store = ingestRuntime(service).store;
  const row = store
    .query(`SELECT ${ITEM_COLUMNS} FROM ${ITEM_FROM} WHERE i.id = ?`)
    .get(input.itemId) as ItemRow | null;
  if (!row) throw new ApplicationError("item_not_found", "That Inbox item does not exist.", 404);
  if (row.status !== "new" && row.status !== "proposed")
    throw new ApplicationError(
      "wrong_status",
      "Only a line waiting for review can be matched. Return it to review first.",
      409,
    );
  if (row.kind !== "bankLine" || row.ledger_account_id === null)
    throw new ApplicationError(
      "not_matchable",
      "Only a bank or card line on an account in your books can be matched to an entry.",
      409,
    );
  if (parseFlags(row.flags).includes("foreign_currency"))
    throw new ApplicationError(
      "foreign_currency",
      `This line is in ${row.currency}. Rastrata does not convert currencies, so it cannot be matched.`,
      409,
    );
  const from = input.from ?? FIRST_DAY;
  const to = input.to ?? LAST_DAY;
  if (from > to)
    throw new ApplicationError("invalid_input", "The first date must not be after the last.");
  const { aggregate } = await service.readAggregate();
  const state = aggregate.state;
  const locked = lockedPeriodForDate(state, row.posted_on);
  if (locked)
    throw new ApplicationError(
      "fiscal_period_admission",
      `Period ${locked.label} is closed. Reopen it before matching a transaction dated ${row.posted_on}.`,
      409,
    );
  const accountId = row.ledger_account_id;
  const candidates = matchIndexFor(state).near(
    { accountId, amount: row.amount, from, to, around: row.posted_on, limit: LOOKED_AT },
    linkedTo(store),
  );
  const lookup = entryLookup(service, state);
  const words = (input.text ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== "");
  const limit = input.limit ?? DEFAULT_LIMIT;
  const entries: InboxEntry[] = [];
  for (const candidate of candidates) {
    if (lockedPeriodForDate(state, candidate.date)) continue;
    const entry = lookup(candidate.id, accountId);
    if (!entry) continue;
    if (words.length > 0) {
      const said = [entry.payee, entry.description, entry.reference, `no. ${entry.number}`]
        .filter((part) => part !== undefined)
        .join(" ")
        .toLowerCase();
      if (!words.every((word) => said.includes(word))) continue;
    }
    entries.push(entry);
    if (entries.length >= limit) break;
  }
  return { entries };
}
