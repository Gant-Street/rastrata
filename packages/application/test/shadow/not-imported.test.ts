import { afterEach, expect, test } from "bun:test";
import {
  BOOK,
  closeShadowFixtures,
  type Json,
  shadowFixture,
  type ShadowFixture,
} from "./support.ts";

afterEach(closeShadowFixtures);

/** An account nothing brings in by itself: the books see only the transfers that reach it from another account, so what
 * the bank paid or charged there is missing until somebody imports it. The close says so, and `review.get` with it. */

async function savings(imported: string): Promise<ShadowFixture> {
  const f = await shadowFixture({ today: imported, setup: false });
  await f.ok("book.setup", BOOK);
  const ids = f
    .importLines("1010", [{ date: "2026-01-02", amount: "18.60", description: "DIVIDEND" }])
    .dispositions.flatMap((item) => (item.itemId ? [item.itemId] : []));
  await f.ok("inbox.categorize", { itemIds: ids, accountId: "4000" });
  await f.ok("inbox.post", { itemIds: ids });
  await f.reconcile("1010", "2026-01-10", "18.60");
  f.today("2026-02-05");
  await f.post("2026-01-30", "Transfer to savings", [
    ["1010", "100.00", ""],
    ["3000", "", "100.00"],
  ]);
  return f;
}
const left = async (f: ShadowFixture): Promise<Json[]> =>
  (await f.ok("cutover.checklist", { periodId: "period-01" })).verdict.blocking.filter(
    (reason: Json) => reason.accountId === "1010",
  );

test("a file imported before the month ended leaves the rest of the month to import", async () => {
  const f = await savings("2026-01-12");
  const [reason] = await left(f);
  expect(reason.code).toBe("not_imported");
  expect(reason.message).toBe(
    "1010 Business savings is not connected, and its last imported transaction is dated Jan 2, 2026. Import what came after, then reconcile a statement dated on or after Jan 31, 2026.",
  );
  expect((await f.ok("review.get")).close.left).toContain(reason.message);
});

test("a file imported after the month ended is taken to hold all of it", async () => {
  const f = await savings("2026-02-01");
  expect((await left(f)).map((reason) => reason.code)).toEqual(["not_through_period"]);
});
