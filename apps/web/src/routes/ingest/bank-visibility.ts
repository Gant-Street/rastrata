import { createRoot, createSignal } from "solid-js";
import { openWorkspace } from "../../new-book";

const HIDDEN_ACCOUNTS_KEY = "rastrata:home:hiddenAccounts";

function storageKey(workspace: string | null): string {
  return `${HIDDEN_ACCOUNTS_KEY}:${workspace ?? "local"}`;
}

/** Per-account hidden keys for Home's Accounts band. Default is empty (all open accounts shown). */
function readHidden(workspace: string | null): ReadonlySet<string> {
  try {
    const raw = window.localStorage.getItem(storageKey(workspace));
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((entry): entry is string => typeof entry === "string" && entry !== ""),
    );
  } catch {
    return new Set();
  }
}

function writeHidden(workspace: string | null, hidden: ReadonlySet<string>): void {
  try {
    const key = storageKey(workspace);
    if (hidden.size === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify([...hidden]));
  } catch {
    // Preference stays in memory for this visit.
  }
}

export interface HomeAccountVisibilityStore {
  hiddenKeys(): ReadonlySet<string>;
  setAccountVisible(key: string, visible: boolean, allKeys?: readonly string[]): void;
  showAll(): void;
}

let sharedKey: string | undefined;
let sharedStore: HomeAccountVisibilityStore | undefined;

/** Per-workspace store for which accounts are hidden from Home's Accounts band. Updates in under
 * 1 ms and persists per workspace; all open accounts show by default and at least one stays visible. */
export function useHomeAccountVisibility(): HomeAccountVisibilityStore {
  const workspace = openWorkspace();
  const key = storageKey(workspace);
  if (sharedStore && sharedKey === key) return sharedStore;
  const made = createRoot((): HomeAccountVisibilityStore => {
    const [hiddenKeys, setRaw] = createSignal<ReadonlySet<string>>(readHidden(workspace));
    const commit = (next: ReadonlySet<string>) => {
      setRaw(next);
      writeHidden(workspace, next);
    };
    return {
      hiddenKeys,
      setAccountVisible(accountKey: string, visible: boolean, allKeys?: readonly string[]) {
        const current = hiddenKeys();
        // If a stale set happened to cover every current account, start clean from the live set.
        const everyCurrentHidden =
          allKeys !== undefined &&
          allKeys.length > 0 &&
          allKeys.every((entry) => current.has(entry));
        const next = new Set(everyCurrentHidden ? [] : current);
        if (visible) {
          next.delete(accountKey);
        } else {
          if (allKeys && allKeys.length > 0) {
            const remaining = allKeys.filter((entry) => entry !== accountKey && !next.has(entry));
            if (remaining.length === 0) return;
          }
          next.add(accountKey);
        }
        commit(next);
      },
      showAll() {
        commit(new Set());
      },
    };
  });
  sharedKey = key;
  sharedStore = made;
  return made;
}
