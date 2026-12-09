import type { ApplicationService } from "../../service.ts";
import { migrate, sliceState } from "../state.ts";

export type ScheduleKind = "prepaid" | "depreciation" | "deferredRevenue";

export interface ScheduleMeta {
  readonly scheduleId: string;
  readonly name: string;
  readonly kind: ScheduleKind;
  readonly notes: string | null;
  readonly createdAt: string;
}

const MIGRATIONS: readonly string[] = [
  `CREATE TABLE app_schedule_meta (
     schedule_id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('prepaid', 'depreciation', 'deferredRevenue')),
     notes TEXT,
     created_at TEXT NOT NULL
   )`,
];

export interface ScheduleStore {
  get(scheduleId: string): ScheduleMeta | null;
  list(): Map<string, ScheduleMeta>;
  upsert(meta: ScheduleMeta): void;
}

export function schedulesStore(service: ApplicationService): ScheduleStore {
  return sliceState(service, "schedules", (store) => {
    // Check sqlite_master before reading so read-only calls (`schedules.list`, `schedules.get`)
    // never execute DDL or bump untouched books' schema version during rolling deploys.
    const tableExists = (): boolean =>
      Boolean(
        store
          .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'app_schedule_meta'")
          .get(),
      );
    const ensureMigrated = (): void => {
      if (!tableExists()) migrate(store, "schedules", MIGRATIONS);
    };
    return {
      get(scheduleId: string): ScheduleMeta | null {
        if (!tableExists()) return null;
        const row = store
          .query(
            "SELECT schedule_id, name, kind, notes, created_at FROM app_schedule_meta WHERE schedule_id = ?",
          )
          .get(scheduleId) as {
          schedule_id: string;
          name: string;
          kind: ScheduleKind;
          notes: string | null;
          created_at: string;
        } | null;
        if (!row) return null;
        return {
          scheduleId: row.schedule_id,
          name: row.name,
          kind: row.kind,
          notes: row.notes,
          createdAt: row.created_at,
        };
      },
      list(): Map<string, ScheduleMeta> {
        if (!tableExists()) return new Map();
        const rows = store
          .query("SELECT schedule_id, name, kind, notes, created_at FROM app_schedule_meta")
          .all() as {
          schedule_id: string;
          name: string;
          kind: ScheduleKind;
          notes: string | null;
          created_at: string;
        }[];
        const map = new Map<string, ScheduleMeta>();
        for (const row of rows) {
          map.set(row.schedule_id, {
            scheduleId: row.schedule_id,
            name: row.name,
            kind: row.kind,
            notes: row.notes,
            createdAt: row.created_at,
          });
        }
        return map;
      },
      upsert(meta: ScheduleMeta): void {
        ensureMigrated();
        store
          .query(
            `INSERT INTO app_schedule_meta (schedule_id, name, kind, notes, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(schedule_id) DO UPDATE SET
             name = excluded.name,
             kind = excluded.kind,
             notes = excluded.notes`,
          )
          .run(meta.scheduleId, meta.name, meta.kind, meta.notes, meta.createdAt);
      },
    };
  });
}
