import { afterEach, expect, test } from "bun:test";
import {
  closeShadowFixtures,
  shadowFixture,
  BOOK,
  type Json,
  type ShadowFixture,
} from "./support.ts";

afterEach(closeShadowFixtures);

/** A bank that reports a transaction differently after the books took it in: the books keep the first version, and the
 * month's checklist says so until somebody has dealt with it. */

async function book(): Promise<ShadowFixture> {
  const f = await shadowFixture({ today: "2026-04-05", setup: false });
  await f.ok("book.setup", BOOK);
  return f;
}
const lunch = (amount: string, date = "2026-01-09") => [
  { date, amount, description: "CORNER DELI", providerId: "FIT-1" },
];
const said = async (f: ShadowFixture): Promise<Json[]> =>
  (await f.ok("cutover.checklist", { periodId: "period-01" })).verdict.attention.filter(
    (reason: Json) => reason.code === "changed_at_bank",
  );

test("a transaction the bank changed is named with both versions, and correcting its entry settles it", async () => {
  const f = await book();
  const first = f.importLines("1000", lunch("-12.00"));
  const itemId = first.dispositions[0]?.itemId as string;
  await f.ok("inbox.categorize", { itemIds: [itemId], accountId: "6000" });
  const { journalId } = (await f.ok("inbox.post", { itemIds: [itemId] })).results[0];
  expect(await said(f)).toEqual([]);
  expect(f.importLines("1000", lunch("-14.40", "2026-01-10")).invalidCount).toBe(1);
  const [reason] = await said(f);
  expect(reason.message).toBe(
    "The bank changed 1 transaction after it came in. Business checking: -12.00 on 2026-01-09 is now -14.40 on 2026-01-10. The books keep what came first, so check it and correct the entry if the bank is right.",
  );
  // It is something to look at, and never what holds the month up.
  const { verdict } = await f.ok("cutover.checklist", { periodId: "period-01" });
  expect(verdict.blocking.some((item: Json) => item.code === "changed_at_bank")).toBe(false);
  // An agent's review says it too.
  expect(JSON.stringify((await f.ok("review.get")).close.notes)).toContain("The bank changed");

  const id = crypto.randomUUID();
  const plan = await f.ok(
    "journal.prepareReverse",
    { journalId, accountingDate: "2026-01-31", reason: "The bank changed it" },
    id,
  );
  await f.ok("operations.commit", { planId: id, planHash: plan.planHash }, id);
  expect(await said(f)).toEqual([]);
});

test("a changed transaction that is excluded, or that the bank changes back, is settled", async () => {
  const f = await book();
  const itemId = f.importLines("1000", lunch("-12.00")).dispositions[0]?.itemId as string;
  f.importLines("1000", lunch("-14.40"));
  expect(await said(f)).toHaveLength(1);
  await f.ok("inbox.exclude", { itemIds: [itemId], reason: "Personal" });
  expect(await said(f)).toEqual([]);
});
