import { MAX_LIST, type ListedObject, type ObjectStore } from "./objectstore.ts";

/** Hard ceiling on pages consumed by any prefix listing so a buggy or adversarial store
 * returning `truncated: true` forever cannot spin a pod into an unbounded loop. */
export const MAX_LIST_PAGES = 10_000;

export class InvariantError extends Error {
  constructor(message: string) {
    super(`Booklog invariant violated: ${message}`);
    this.name = "InvariantError";
  }
}

/** TigerBeetle-style runtime invariant check. Always active — never stripped. */
export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new InvariantError(message);
}

/** Bounded prefix listing with strict cursor-progress assertions. Replaces unbounded `for (;;)`
 * pagination loops across the log reader, snapshot lister, compactor, adopter, and review gate. */
export async function listAll(
  store: ObjectStore,
  prefix: string,
  options: {
    readonly after?: string | undefined;
    readonly limit?: number | undefined;
    readonly maxPages?: number | undefined;
  } = {},
): Promise<{ readonly objects: ListedObject[]; readonly lists: number }> {
  const limit = Math.min(Math.max(1, options.limit ?? MAX_LIST), MAX_LIST);
  const maxPages = options.maxPages ?? MAX_LIST_PAGES;
  assert(
    Number.isSafeInteger(maxPages) && maxPages >= 1,
    `maxPages must be a positive safe integer, got ${maxPages}`,
  );
  const objects: ListedObject[] = [];
  let lists = 0;
  let cursor = options.after;
  for (;;) {
    assert(lists < maxPages, `Prefix listing for ${prefix} exceeded ${maxPages} pages`);
    const page = await store.list(prefix, cursor, limit);
    lists += 1;
    for (const item of page.objects) objects.push(item);
    if (!page.truncated) break;
    assert(
      page.objects.length > 0,
      `ObjectStore.list(${prefix}) returned truncated=true with 0 objects`,
    );
    const nextCursor = page.objects[page.objects.length - 1]?.key;
    assert(
      typeof nextCursor === "string" && (cursor === undefined || nextCursor > cursor),
      `ObjectStore.list(${prefix}) did not advance cursor past ${cursor ?? "<start>"}`,
    );
    cursor = nextCursor;
  }
  return { objects, lists };
}
