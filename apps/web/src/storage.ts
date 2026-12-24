/** Safe browser storage helper: falls back to an in-memory Map when `window.localStorage` or
 * `window.sessionStorage` throws `SecurityError` (strict privacy profiles, sandboxed iframes,
 * disabled cookies/storage) so module initialization and boot never white-screen. */

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

let fallbackLocal: StorageLike | null = null;

export function safeLocalStorage(): StorageLike {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  } catch {
    // Blocked storage falls back to in-memory storage for the lifetime of the page.
  }
  fallbackLocal ??= memoryStorage();
  return fallbackLocal;
}
