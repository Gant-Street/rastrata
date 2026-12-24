import { afterEach, expect, test } from "bun:test";
import { baseSetup, fixture } from "./calendar-support.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const work of cleanup.splice(0)) work();
});

test("reopening a closed account restores posting and records an account.reopened change", async () => {
  const f = await fixture({
    cleanup: (work) => cleanup.push(work),
    now: () => new Date(2026, 3, 10, 12, 0, 0),
  });
  await f.setup(baseSetup);

  const listAccounts = async () =>
    (await f.call("accounts.list")).body.data.accounts as Array<{
      id: string;
      code: string;
      name: string;
      closedOn: string | null;
    }>;

  // Create a fresh expense account so it starts at zero balance.
  const createPrep = (
    await f.call(
      "accounts.prepareCreate",
      { code: "6910", name: "Seasonal marketing", role: "expense", effectiveOn: "2026-01-02" },
      crypto.randomUUID(),
    )
  ).body.data;
  expect(createPrep.valid).toBe(true);
  await f.call(
    "operations.commit",
    { planId: createPrep.planId, planHash: createPrep.planHash },
    crypto.randomUUID(),
  );

  const created = (await listAccounts()).find((a) => a.code === "6910");
  expect(created).toBeDefined();
  expect(created?.closedOn).toBeNull();
  const accountId = created?.id ?? "";

  // Reopening an already-open account is refused with 409 account_not_closed.
  const alreadyOpen = await f.call(
    "accounts.prepareReopen",
    { accountId, effectiveOn: "2026-02-01" },
    crypto.randomUUID(),
  );
  expect(alreadyOpen.status).toBe(409);
  expect(alreadyOpen.body.error.code).toBe("account_not_closed");

  // Unknown account returns 404 account_not_found.
  const missing = await f.call(
    "accounts.prepareReopen",
    { accountId: "acct-does-not-exist", effectiveOn: "2026-02-01" },
    crypto.randomUUID(),
  );
  expect(missing.status).toBe(404);
  expect(missing.body.error.code).toBe("account_not_found");

  // Close the account.
  const closePrep = (
    await f.call(
      "accounts.prepareChange",
      {
        accountId,
        name: "Seasonal marketing",
        close: true,
        effectiveOn: "2026-02-01",
      },
      crypto.randomUUID(),
    )
  ).body.data;
  expect(closePrep.valid).toBe(true);
  await f.call(
    "operations.commit",
    { planId: closePrep.planId, planHash: closePrep.planHash },
    crypto.randomUUID(),
  );

  const closed = (await listAccounts()).find((a) => a.id === accountId);
  expect(closed?.closedOn).toBe("2026-02-01");

  // Posting to the closed account is rejected by the ledger.
  const closedDraft = (
    await f.call(
      "drafts.create",
      {
        data: {
          date: "2026-02-15",
          reference: "CLOSE-TEST",
          narration: "Attempt while closed",
          lines: [
            { accountId, debit: "50.00", credit: "" },
            { accountId: "1000", debit: "", credit: "50.00" },
          ],
        },
      },
      crypto.randomUUID(),
    )
  ).body.data;
  const closedPostPrep = (
    await f.call(
      "journal.prepare",
      { draftId: closedDraft.id, expectedVersion: closedDraft.version },
      crypto.randomUUID(),
    )
  ).body.data;
  expect(closedPostPrep.valid).toBe(false);

  // Reopen the account via accounts.prepareReopen + operations.commit.
  const reopenPrep = (
    await f.call(
      "accounts.prepareReopen",
      { accountId, effectiveOn: "2026-03-01" },
      crypto.randomUUID(),
    )
  ).body.data;
  expect(reopenPrep.valid).toBe(true);
  expect(reopenPrep.kind).toBe("reopenAccount");
  expect(reopenPrep.effects.accounts).toEqual([
    { id: accountId, code: "6910", name: "Seasonal marketing", closedOn: null },
  ]);

  const reopenCommit = await f.call(
    "operations.commit",
    { planId: reopenPrep.planId, planHash: reopenPrep.planHash },
    crypto.randomUUID(),
  );
  expect(reopenCommit.status).toBe(200);
  expect(reopenCommit.body.data.disposition).toBe("committed");

  // Account is open again.
  const reopened = (await listAccounts()).find((a) => a.id === accountId);
  expect(reopened?.closedOn).toBeNull();

  // Posting to the reopened account now succeeds.
  await f.postOk("2026-03-10", "50.00", [accountId, "1000"], "REOPEN-POST");

  // Activity log records an account.reopened change.
  const changes = (await f.call("changes.list", {})).body.data.changes as Array<{
    kind: string;
    summary: string;
  }>;
  const reopenedChange = changes.find((c) => c.kind === "account.reopened");
  expect(reopenedChange).toBeDefined();
  expect(reopenedChange?.summary).toContain("Reopened account 6910 Seasonal marketing");
});
