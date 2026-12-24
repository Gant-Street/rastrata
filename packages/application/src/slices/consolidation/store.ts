import { ApplicationError } from "../../errors.ts";
import type { ApplicationService } from "../../service.ts";
import { migrate, sliceState } from "../state.ts";

export interface StoredConsolidationGroup {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly members: readonly {
    readonly workspaceId: string;
    readonly name: string;
    readonly ownershipPercent?: string;
    readonly control?: "controlled" | "jointlyControlled" | "significantInfluence";
  }[];
  readonly eliminations: readonly {
    readonly id: string;
    readonly description: string;
    readonly debitWorkspaceId: string;
    readonly debitAccountCode: string;
    readonly creditWorkspaceId: string;
    readonly creditAccountCode: string;
    readonly amount?: string | null;
  }[];
  readonly accountOverrides: readonly {
    readonly sourceWorkspaceId: string;
    readonly sourceAccountCode: string;
    readonly targetCode: string;
    readonly targetName: string;
  }[];
  readonly updatedAt: string;
}

const MIGRATIONS: readonly string[] = [
  `CREATE TABLE app_consolidation_groups (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     body TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
];

export interface ConsolidationStore {
  list(): StoredConsolidationGroup[];
  get(id: string): StoredConsolidationGroup | null;
  save(group: StoredConsolidationGroup): StoredConsolidationGroup;
  remove(id: string): boolean;
}

export function consolidationStore(service: ApplicationService): ConsolidationStore {
  return sliceState(service, "consolidation", (store) => {
    // Check sqlite_master before reading so read-only calls (`consolidation.groups`) never
    // execute DDL or bump untouched books' schema version during rolling deploys.
    const tableExists = (): boolean =>
      Boolean(
        store
          .query(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'app_consolidation_groups'",
          )
          .get(),
      );
    const ensureMigrated = (): void => {
      if (!tableExists()) migrate(store, "consolidation", MIGRATIONS);
    };
    const parse = (raw: string): StoredConsolidationGroup => {
      try {
        return JSON.parse(raw) as StoredConsolidationGroup;
      } catch {
        throw new ApplicationError(
          "consolidation_state_corrupt",
          "Saved consolidation group could not be read.",
          503,
        );
      }
    };
    return {
      list(): StoredConsolidationGroup[] {
        if (!tableExists()) return [];
        const rows = store
          .query("SELECT body FROM app_consolidation_groups ORDER BY updated_at DESC, name ASC")
          .all() as { body: string }[];
        return rows.map((row) => parse(row.body));
      },
      get(id: string): StoredConsolidationGroup | null {
        if (!tableExists()) return null;
        const row = store
          .query("SELECT body FROM app_consolidation_groups WHERE id = ?")
          .get(id) as { body: string } | null;
        return row ? parse(row.body) : null;
      },
      save(group: StoredConsolidationGroup): StoredConsolidationGroup {
        ensureMigrated();
        store
          .query(
            `INSERT INTO app_consolidation_groups (id, name, body, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             body = excluded.body,
             updated_at = excluded.updated_at`,
          )
          .run(group.id, group.name, JSON.stringify(group), group.updatedAt);
        return group;
      },
      remove(id: string): boolean {
        if (!tableExists()) return false;
        const res = store.query("DELETE FROM app_consolidation_groups WHERE id = ?").run(id);
        return res.changes > 0;
      },
    };
  });
}
