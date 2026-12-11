/** Read-only pending bank and card authorizations (`app_ingest_pending`). Kept strictly apart from
 * `app_ingest_items`, proposals, reconciliations, and the general ledger: pending holds can change
 * amount or disappear before settlement, so they are displayed quietly inline in For review and
 * removed automatically as soon as they post, void, or leave the provider's pending snapshot. */
import type { InboxFilter, InboxPendingItem } from "../../client-contracts.gen.ts";
import { addDays, isCalendarDate, sanitizeText } from "../../ingest/text.ts";
import { formatMoney, isMoney, parseMoney } from "../../money.ts";
import type { ApplicationStore } from "../../storage.ts";

export interface PendingLineInput {
  readonly providerId: string;
  readonly transactedOn: string;
  readonly amount: string;
  readonly currency: string;
  readonly description: string;
  readonly counterparty?: string | null;
}

interface PendingRow {
  readonly provider: string;
  readonly account_key: string;
  readonly provider_id: string;
  readonly ledger_account_id: string | null;
  readonly transacted_on: string;
  readonly amount: string;
  readonly currency: string;
  readonly description: string;
  readonly counterparty: string | null;
  readonly seen_at: string;
}

/** Pending holds older than 30 days are pruned on write so silent drops never linger forever. */
const STALE_PENDING_DAYS = 30;
const MAX_PENDING_RETURNED = 200;

function normalizePendingLine(line: PendingLineInput): {
  readonly providerId: string;
  readonly transactedOn: string;
  readonly cents: number;
  readonly amount: string;
  readonly currency: string;
  readonly description: string;
  readonly counterparty: string | null;
} | null {
  const providerId = sanitizeText(line.providerId, 256);
  if (!providerId || !isCalendarDate(line.transactedOn)) return null;
  if (!isMoney(line.amount)) return null;
  const parsedCents = parseMoney(line.amount);
  const cents = Number(parsedCents);
  if (!Number.isSafeInteger(cents)) return null;
  const currency = line.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  const description = sanitizeText(line.description, 4000) || providerId;
  const counterparty = line.counterparty ? sanitizeText(line.counterparty, 1000) || null : null;
  return {
    providerId,
    transactedOn: line.transactedOn,
    cents,
    amount: formatMoney(parsedCents),
    currency,
    description,
    counterparty,
  };
}

/** Upsert incremental pending items for one provider account (used by bank feeds that deliver deltas). */
export function upsertPending(
  store: ApplicationStore,
  provider: string,
  accountKey: string,
  lines: readonly PendingLineInput[],
  seenAt: string,
  startOn: string | null = null,
): void {
  const cutoff = addDays(seenAt.slice(0, 10), -STALE_PENDING_DAYS);
  store
    .query(
      "DELETE FROM app_ingest_pending WHERE provider = ? AND account_key = ? AND transacted_on < ?",
    )
    .run(provider, accountKey, cutoff);
  if (lines.length === 0) return;
  const upsert = store.query(
    `INSERT INTO app_ingest_pending (
       provider, account_key, provider_id, transacted_on, cents, amount, currency, description, counterparty, seen_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (provider, account_key, provider_id) DO UPDATE SET
       transacted_on = excluded.transacted_on,
       cents = excluded.cents,
       amount = excluded.amount,
       currency = excluded.currency,
       description = excluded.description,
       counterparty = excluded.counterparty,
       seen_at = excluded.seen_at`,
  );
  for (const raw of lines) {
    const clean = normalizePendingLine(raw);
    if (!clean) continue;
    if (startOn !== null && clean.transactedOn < startOn) continue;
    if (clean.transactedOn < cutoff) continue;
    upsert.run(
      provider,
      accountKey,
      clean.providerId,
      clean.transactedOn,
      clean.cents,
      clean.amount,
      clean.currency,
      clean.description,
      clean.counterparty,
      seenAt,
    );
  }
}

/** Replace the full pending snapshot for one provider account (used by providers like Ramp whose API lists all currently pending authorizations). */
export function replacePending(
  store: ApplicationStore,
  provider: string,
  accountKey: string,
  lines: readonly PendingLineInput[],
  seenAt: string,
  startOn: string | null = null,
): void {
  store
    .query("DELETE FROM app_ingest_pending WHERE provider = ? AND account_key = ?")
    .run(provider, accountKey);
  upsertPending(store, provider, accountKey, lines, seenAt, startOn);
}

/** Remove provider IDs from pending once they have settled or been voided. */
export function removePending(
  store: ApplicationStore,
  provider: string,
  accountKey: string,
  providerIds: readonly string[],
): void {
  if (providerIds.length === 0) return;
  const del = store.query(
    "DELETE FROM app_ingest_pending WHERE provider = ? AND account_key = ? AND provider_id = ?",
  );
  for (const providerId of providerIds) {
    if (providerId) del.run(provider, accountKey, providerId);
  }
}

/** Count active pending rows (excluding any that have already settled or predate a source cutover). */
export function pendingCount(
  store: ApplicationStore,
  scope: { readonly provider?: string; readonly accountKey?: string } = {},
): number {
  const row = store
    .query(
      `SELECT COUNT(*) AS n
       FROM app_ingest_pending p
       LEFT JOIN app_ingest_sources s ON s.provider = p.provider AND s.account_key = p.account_key
       WHERE (? IS NULL OR p.provider = ?)
         AND (? IS NULL OR p.account_key = ?)
         AND (s.start_on IS NULL OR p.transacted_on >= s.start_on)
         AND NOT EXISTS (
           SELECT 1 FROM app_ingest_items i
           WHERE i.provider = p.provider AND i.account_key = p.account_key AND i.provider_id = p.provider_id
         )`,
    )
    .get(
      scope.provider ?? null,
      scope.provider ?? null,
      scope.accountKey ?? null,
      scope.accountKey ?? null,
    ) as { n: number } | null;
  return row?.n ?? 0;
}

/** Pending rows belong only on page 1 of the For review feed — never on Ready to post, Excluded, All posted, covered-by-payout, or suggestion-only queries. */
export function shouldIncludePending(filter: InboxFilter, page: number): boolean {
  if (page !== 1) return false;
  if (filter.covered === true || filter.coveredBy) return false;
  if (filter.exclusion !== undefined) return false;
  if (filter.hasProposal === true) return false;
  if (filter.proposer !== undefined || filter.suggestedBy !== undefined) return false;
  if (filter.flag !== undefined) return false;
  if (filter.kind === "event") return false;
  if (filter.status && filter.status.length > 0) {
    return filter.status.includes("new") || filter.status.includes("proposed");
  }
  return true;
}

/** List pending rows matching the active Inbox filter, newest first. */
export function listPending(store: ApplicationStore, filter: InboxFilter): InboxPendingItem[] {
  const clauses: string[] = [
    "(s.start_on IS NULL OR p.transacted_on >= s.start_on)",
    `NOT EXISTS (
       SELECT 1 FROM app_ingest_items i
       WHERE i.provider = p.provider AND i.account_key = p.account_key AND i.provider_id = p.provider_id
     )`,
  ];
  const params: (string | number)[] = [];
  if (filter.provider !== undefined) {
    clauses.push("p.provider = ?");
    params.push(filter.provider);
  }
  if (filter.accountKey !== undefined) {
    clauses.push("p.account_key = ?");
    params.push(filter.accountKey);
  }
  if (filter.ledgerAccountId !== undefined) {
    clauses.push("s.ledger_account_id = ?");
    params.push(filter.ledgerAccountId);
  }
  if (filter.from !== undefined) {
    clauses.push("p.transacted_on >= ?");
    params.push(filter.from);
  }
  if (filter.to !== undefined) {
    clauses.push("p.transacted_on <= ?");
    params.push(filter.to);
  }
  if (filter.direction === "in") {
    clauses.push("p.cents > 0");
  } else if (filter.direction === "out") {
    clauses.push("p.cents < 0");
  }
  if (filter.minAmount !== undefined && isMoney(filter.minAmount)) {
    clauses.push("ABS(p.cents) >= ?");
    params.push(Number(parseMoney(filter.minAmount)));
  }
  if (filter.maxAmount !== undefined && isMoney(filter.maxAmount)) {
    clauses.push("ABS(p.cents) <= ?");
    params.push(Number(parseMoney(filter.maxAmount)));
  }
  if (filter.text !== undefined && filter.text.trim() !== "") {
    const needle = `%${filter.text.trim().toLowerCase()}%`;
    clauses.push("(LOWER(p.description) LIKE ? OR LOWER(COALESCE(p.counterparty, '')) LIKE ?)");
    params.push(needle, needle);
  }
  params.push(MAX_PENDING_RETURNED);
  const rows = store
    .query(
      `SELECT p.provider, p.account_key, p.provider_id, s.ledger_account_id,
              p.transacted_on, p.amount, p.currency, p.description, p.counterparty, p.seen_at
       FROM app_ingest_pending p
       LEFT JOIN app_ingest_sources s ON s.provider = p.provider AND s.account_key = p.account_key
       WHERE ${clauses.join(" AND ")}
       ORDER BY p.transacted_on DESC, p.seen_at DESC, p.provider_id DESC
       LIMIT ?`,
    )
    .all(...params) as PendingRow[];
  return rows.map((row) => ({
    id: `pending:${row.provider}:${row.account_key}:${row.provider_id}`,
    provider: row.provider,
    accountKey: row.account_key,
    providerId: row.provider_id,
    ledgerAccountId: row.ledger_account_id,
    date: row.transacted_on,
    amount: row.amount,
    currency: row.currency,
    description: row.description,
    ...(row.counterparty ? { counterparty: row.counterparty } : {}),
    seenAt: row.seen_at,
  }));
}
