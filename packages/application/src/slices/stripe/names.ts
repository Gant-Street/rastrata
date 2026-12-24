import type { InboxLine } from "../../client-contracts.gen.ts";
import { bookView } from "../../reports/ledger.ts";
import type { ApplicationService } from "../../service.ts";
import { payoutDepositName, payoutName, storedPayout } from "../../stripe/payout-name.ts";
import type { BookState } from "../ingest/ledger-view.ts";
import { ingestRuntime } from "../ingest/store.ts";

/** The names the books give Stripe payouts that were written down by Stripe's id, before payouts were named in
 * words: "Stripe payout, 4 sales" for a payout's own entry, "Stripe payout to Business checking" for its bank
 * deposit. Worked out when a reply is made, from what the books already hold (the transactions the payout
 * carried, and the account its deposit went to); nothing stored is rewritten, and the stored text, with its id,
 * is in the reply beside the name for agents and the CLI. Text that is anything else gets no name. */

/** Something a reply shows: its stored text and, for an entry, which entry it is. */
export interface Nameable {
  readonly text: string;
  readonly journalId?: string | undefined;
}

/** How many payouts are looked up in one query. */
const CHUNK = 400;

/** The Stripe reporting category of each transaction each payout carried, read from the lines it covers. */
function categoriesOf(
  service: ApplicationService,
  payouts: readonly string[],
): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const store = ingestRuntime(service).store;
  for (let at = 0; at < payouts.length; at += CHUNK) {
    const chunk = payouts.slice(at, at + CHUNK);
    const rows = store
      .query(
        `SELECT covered_by, excerpt FROM app_ingest_items
          WHERE provider = 'stripe' AND covered_by IN (${chunk.map(() => "?").join(", ")})`,
      )
      .all(...chunk) as { covered_by: string; excerpt: string | null }[];
    for (const row of rows) {
      const category = categoryOf(row.excerpt);
      const list = found.get(row.covered_by) ?? [];
      list.push(category);
      found.set(row.covered_by, list);
    }
  }
  return found;
}

/** A covered line's Stripe reporting category: the app's own sync keeps it as `reporting_category`, the Stripe
 * plugin as `category`. */
function categoryOf(excerpt: string | null): string {
  if (!excerpt) return "";
  try {
    const parsed = JSON.parse(excerpt) as { reporting_category?: unknown; category?: unknown };
    const category = parsed.reporting_category ?? parsed.category;
    return typeof category === "string" ? category : "";
  } catch {
    return "";
  }
}

/** The account an entry's money went into: the one account it debits, by its name in the chart. */
function depositAccount(state: BookState, journalId: string): string | undefined {
  const booked = bookView(state).find(journalId);
  if (!booked) return undefined;
  const debits = booked.journal.postings.filter(
    (posting) => posting.bookValue.amount.coefficient > 0n,
  );
  if (debits.length !== 1) return undefined;
  const accountId = debits[0]?.accountId as string;
  return state.activeConfigurationSnapshot.admissionSnapshot.accounts.find(
    (account) => (account.id as string) === accountId,
  )?.name;
}

/** The name of each thing, in order, or undefined when it has none (its stored text is what it reads as). */
export function payoutNames(
  service: ApplicationService,
  state: BookState | null,
  things: readonly Nameable[],
): (string | undefined)[] {
  const stored = things.map((thing) => storedPayout(thing.text));
  if (stored.every((found) => found === null)) return things.map(() => undefined);
  const payouts = [
    ...new Set(stored.flatMap((found) => (found?.kind === "payout" ? [found.payout] : []))),
  ];
  const categories = payouts.length > 0 ? categoriesOf(service, payouts) : new Map();
  return things.map((thing, index) => {
    const found = stored[index];
    if (!found) return undefined;
    if (found.kind === "payout") {
      const carried = categories.get(found.payout);
      return carried && carried.length > 0 ? payoutName(carried) : undefined;
    }
    if (!state || !thing.journalId) return undefined;
    const account = depositAccount(state, thing.journalId);
    return account ? payoutDepositName(account) : undefined;
  });
}

/** Rows with the name the books give them added as `name`, when they have one. */
export function withPayoutNames<T>(
  service: ApplicationService,
  state: BookState | null,
  rows: readonly T[],
  nameable: (row: T) => Nameable,
): T[] {
  const names = payoutNames(service, state, rows.map(nameable));
  return rows.map((row, index) => {
    const name = names[index];
    return name ? { ...row, name } : row;
  });
}

/** `withPayoutNames` for a caller that has not read the book: it is read only when a row needs it. */
export async function withPayoutNamesRead<T>(
  service: ApplicationService,
  readState: () => Promise<BookState>,
  rows: readonly T[],
  nameable: (row: T) => Nameable,
): Promise<T[]> {
  if (!rows.some((row) => storedPayout(nameable(row).text) !== null)) return [...rows];
  return withPayoutNames(service, await readState(), rows, nameable);
}

/** Inbox items whose line is a payout written down by Stripe's id, with the line's name added. */
export function withLineNames<T extends { readonly line: InboxLine }>(
  service: ApplicationService,
  items: readonly T[],
): T[] {
  const names = payoutNames(
    service,
    null,
    items.map((item) => ({ text: item.line.kind === "event" ? item.line.description : "" })),
  );
  return items.map((item, index) => {
    const name = names[index];
    return name ? { ...item, line: { ...item.line, name } } : item;
  });
}
