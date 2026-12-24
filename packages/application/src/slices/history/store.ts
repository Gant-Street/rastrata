import type { ApplicationService } from "../../service.ts";
import type { ApplicationStore } from "../../storage.ts";
import { migrate, sliceState } from "../state.ts";

/** Persistent records of history trial-balance tie-outs, so the UI and agents know which years
 * have been proved to $0.00 across reloads without re-uploading files. */
const HISTORY_MIGRATIONS: readonly string[] = [
  `CREATE TABLE history_tieout (
    as_of TEXT NOT NULL PRIMARY KEY,
    fiscal_year INTEGER,
    file TEXT NOT NULL,
    tied INTEGER NOT NULL,
    differing INTEGER NOT NULL,
    unmapped INTEGER NOT NULL,
    checked_at TEXT NOT NULL,
    principal TEXT NOT NULL
  )`,
  `CREATE TABLE history_account_map (
    source_account TEXT NOT NULL PRIMARY KEY,
    target_code TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
];

export interface StoredTieOut {
  readonly asOf: string;
  readonly fiscalYear: number | null;
  readonly file: string;
  readonly tied: boolean;
  readonly differing: number;
  readonly unmapped: number;
  readonly checkedAt: string;
  readonly principal: string;
}

type RawTieOut = {
  as_of: string;
  fiscal_year: number | null;
  file: string;
  tied: number;
  differing: number;
  unmapped: number;
  checked_at: string;
  principal: string;
};

export class HistoryStore {
  constructor(readonly db: ApplicationStore) {}

  recordTieOut(entry: StoredTieOut): void {
    this.db
      .query(
        `INSERT INTO history_tieout (as_of, fiscal_year, file, tied, differing, unmapped, checked_at, principal)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(as_of) DO UPDATE SET
           fiscal_year = excluded.fiscal_year,
           file = excluded.file,
           tied = excluded.tied,
           differing = excluded.differing,
           unmapped = excluded.unmapped,
           checked_at = excluded.checked_at,
           principal = excluded.principal`,
      )
      .run(
        entry.asOf,
        entry.fiscalYear,
        entry.file,
        entry.tied ? 1 : 0,
        entry.differing,
        entry.unmapped,
        entry.checkedAt,
        entry.principal,
      );
  }

  listTieOuts(): StoredTieOut[] {
    return (
      this.db
        .query(
          "SELECT as_of, fiscal_year, file, tied, differing, unmapped, checked_at, principal FROM history_tieout ORDER BY as_of",
        )
        .all() as RawTieOut[]
    ).map((row) => ({
      asOf: row.as_of,
      fiscalYear: row.fiscal_year,
      file: row.file,
      tied: row.tied === 1,
      differing: row.differing,
      unmapped: row.unmapped,
      checkedAt: row.checked_at,
      principal: row.principal,
    }));
  }

  saveMappings(
    entries: readonly { readonly source: string; readonly target: string }[],
    updatedAt: string,
  ): void {
    if (entries.length === 0) return;
    const upsert = this.db.query(
      `INSERT INTO history_account_map (source_account, target_code, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(source_account) DO UPDATE SET
         target_code = excluded.target_code,
         updated_at = excluded.updated_at`,
    );
    for (const entry of entries) {
      const source = entry.source.trim();
      const target = entry.target.trim();
      if (source === "" || target === "") continue;
      upsert.run(source, target, updatedAt);
    }
  }

  savedMappings(): Record<string, string> {
    const rows = this.db
      .query("SELECT source_account, target_code FROM history_account_map")
      .all() as { source_account: string; target_code: string }[];
    const out: Record<string, string> = {};
    for (const row of rows) out[row.source_account] = row.target_code;
    return out;
  }
}

export function historyStore(service: ApplicationService): HistoryStore {
  return sliceState(service, "history.store", (db) => {
    migrate(db, "history", HISTORY_MIGRATIONS);
    return new HistoryStore(db);
  });
}
