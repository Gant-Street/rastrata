import { afterEach, beforeEach, expect, test } from "bun:test";
import { API_VERSION } from "@rastrata/application/client-contracts";
import { createRoot, createSignal } from "solid-js";
import { installAuthorizer } from "../../src/ambient";
import {
  BrowserApplicationClient,
  READ_AGAIN_MS,
  readAgain,
  type ApplicationFetch,
} from "../../src/application-client";
import { FRESH_MS, forgetCopy, holds, reset, settled } from "../../src/held";
import { createKeyedLoader, createLoader } from "../../src/loader";
import { MembersController, type MembersView } from "../../src/members-controller";
import { peekHomeFacts } from "../../src/routes/home-facts";
import { peekMoney } from "../../src/routes/home-money";
import { peekMonthly } from "../../src/routes/reports/monthly";
import { reviewCount } from "../../src/search/sources";
import { peekView, putView } from "../../src/view-cache";

const answer = (data: unknown, bookId = "local-book") =>
  Response.json({ version: API_VERSION, bookId, ok: true, data });

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

let clock = 2_000_000;
beforeEach(() => {
  clock = 2_000_000;
  reset(() => clock);
  installAuthorizer(null);
  readAgain.waits = [];
});
afterEach(() => {
  readAgain.waits = READ_AGAIN_MS;
  reset();
  installAuthorizer(null);
});

test("inbox.list and secondary screen reads are held, while text searches are never held", () => {
  for (const op of [
    "inbox.list",
    "inbox.sources",
    "activity.get",
    "reconcile.list",
    "taxSummary.get",
    "taxVendors.list",
    "taxSales.get",
    "taxWorksheet.get",
    "payees.list",
    "plugins.list",
    "plugins.status",
    "import.presets",
    "classifier.status",
  ]) {
    expect(holds(op, {}), op).toBe(true);
  }
  expect(holds("inbox.list", { filter: { status: ["new", "proposed"], covered: false } })).toBe(
    true,
  );
  expect(holds("inbox.list", { filter: { status: ["new", "proposed"], text: "coffee" } })).toBe(
    false,
  );
  expect(holds("journal.list", { page: 1, text: "rent" })).toBe(false);
});

test("createLoader with peek paints synchronously on Frame 0 and confirms quietly when stale", async () => {
  let calls = 0;
  const fetcher = (async () => {
    calls += 1;
    return answer({ accounts: [{ id: `a${calls}` }] });
  }) as ApplicationFetch;
  const client = new BrowserApplicationClient(storage(), fetcher);

  // Warm held memory.
  await client.read("accounts.list", {});
  expect(calls).toBe(1);

  // Within freshness window: Frame 0 is synchronous and fires ZERO network requests.
  createRoot((dispose) => {
    const loader = createLoader(() => client.read("accounts.list", {}), {
      peek: () => client.peek("accounts.list", {}),
    });
    expect(loader.value()).toEqual({ accounts: [{ id: "a1" }] } as never);
    expect(loader.loading()).toBe(false);
    dispose();
  });
  await Promise.resolve();
  expect(calls).toBe(1);

  // Past freshness window: Frame 0 is still synchronous (loading=false) and updates quietly once confirmed.
  clock += FRESH_MS + 1;
  let captured!: ReturnType<typeof createLoader<{ readonly accounts: readonly { id: string }[] }>>;
  let stop!: () => void;
  createRoot((dispose) => {
    stop = dispose;
    captured = createLoader(
      () =>
        client.read("accounts.list", {}) as unknown as Promise<{
          readonly accounts: readonly { id: string }[];
        }>,
      {
        peek: () =>
          client.peek("accounts.list", {}) as unknown as
            | { readonly accounts: readonly { id: string }[] }
            | undefined,
      },
    );
    expect(captured.value()).toEqual({ accounts: [{ id: "a1" }] });
    expect(captured.loading()).toBe(false);
  });
  await settled();
  await new Promise((done) => setTimeout(done, 15));
  expect(calls).toBe(2);
  expect(captured.value()).toEqual({ accounts: [{ id: "a2" }] });
  expect(captured.loading()).toBe(false);
  stop();
});

test("createKeyedLoader with peek resolves chained SPA reads synchronously on Frame 0", async () => {
  let reads = 0;
  const fetcher = (async (url: string) => {
    reads += 1;
    if (String(url).endsWith("book.get"))
      return answer({ enabled: true, setup: { name: "Acme" }, permissions: [] });
    return answer({ entries: [{ id: `e${reads}` }], count: 1 });
  }) as ApplicationFetch;
  const client = new BrowserApplicationClient(storage(), fetcher);

  // Prime both chained reads.
  await client.read("book.get", {});
  await client.read("journal.list", { page: 1 });
  expect(reads).toBe(2);

  // On return navigation, both book.get and journal.list settle synchronously on Frame 0.
  createRoot((dispose) => {
    const status = createLoader(() => client.read("book.get", {}), {
      peek: () => client.peek("book.get", {}),
    });
    const [page] = createSignal(1);
    const list = createKeyedLoader(
      () => (status.value()?.enabled ? page() : undefined),
      (p) => client.read("journal.list", { page: p }),
      { peek: (p) => client.peek("journal.list", { page: p }) },
    );
    expect(status.value()?.enabled).toBe(true);
    expect(list.value()).toEqual({ entries: [{ id: "e2" }], count: 1 } as never);
    expect(list.loading()).toBe(false);
    dispose();
  });

  // Uncached key starts in loading state normally.
  createRoot((dispose) => {
    const list = createKeyedLoader(
      () => 2,
      (p) => client.read("journal.list", { page: p }),
      { peek: (p) => client.peek("journal.list", { page: p }) },
    );
    expect(list.value()).toBeUndefined();
    expect(list.loading()).toBe(true);
    dispose();
  });
});

test("reviewCount uses held inbox.summary instead of forcing a duplicate POST on every navigation", async () => {
  let hits = 0;
  const fetcher = (async () => {
    hits += 1;
    return answer({ counts: { toReview: 3 } });
  }) as ApplicationFetch;
  const client = new BrowserApplicationClient(storage(), fetcher);

  await client.read("inbox.summary", {});
  expect(hits).toBe(1);
  const count = await reviewCount(client, new AbortController().signal);
  expect(count).toBe(3);
  expect(hits).toBe(1);
});

test("view-cache isolates Settings views by workspace scope and wipes on sign-out", async () => {
  installAuthorizer({
    authorization: async () => null,
    scope: () => "wsp_a",
    ended: () => {},
  });
  putView("settings:billing", { plan: "month" });
  expect(peekView<{ plan: string }>("settings:billing")).toEqual({ plan: "month" });

  installAuthorizer({
    authorization: async () => null,
    scope: () => "wsp_b",
    ended: () => {},
  });
  expect(peekView("settings:billing")).toBeUndefined();

  installAuthorizer({
    authorization: async () => null,
    scope: () => "wsp_a",
    ended: () => {},
  });
  await forgetCopy();
  expect(peekView("settings:billing")).toBeUndefined();
});

test("peekMoney and peekMonthly reconstruct reports synchronously on Frame 0 only when complete", async () => {
  const calendar = {
    firstDate: "2026-01-01",
    lastDate: "2026-12-31",
    fiscalYears: [{ fiscalYear: 2026, startsOn: "2026-01-01", endsOn: "2026-12-31" }],
  };
  const fetcher = (async (url: string, init?: RequestInit) => {
    const op = String(url).replace("/v1/", "");
    if (op === "reports.calendar") return answer(calendar);
    const body = JSON.parse(String(init?.body ?? "{}")) as { from?: string; asOf?: string };
    return answer({
      bookRevision: "rev_9",
      profitAndLoss: { revenue: "100.00", expenses: "40.00", netIncome: "60.00" },
      range: body,
    });
  }) as ApplicationFetch;
  const client = new BrowserApplicationClient(storage(), fetcher);
  const setup = { fiscalYear: 2026, fiscalYearStartMonth: 1 } as never;

  // Before calendar is held: returns undefined cleanly.
  expect(peekMoney(client, setup, "2026-03-15")).toBeUndefined();

  // Warm calendar and only part of the windows: still returns undefined (never partial figures).
  await client.read("reports.calendar", {});
  await client.read("reports.get", { from: "2026-01-01", asOf: "2026-01-31" });
  expect(peekMoney(client, setup, "2026-03-15")).toBeUndefined();

  // Warm remaining non-before months + YTD: peekMoney succeeds synchronously.
  await client.read("reports.get", { from: "2026-02-01", asOf: "2026-02-28" });
  await client.read("reports.get", { from: "2026-03-01", asOf: "2026-03-15" });
  await client.read("reports.get", { from: "2026-01-01", asOf: "2026-03-15" });
  const money = peekMoney(client, setup, "2026-03-15");
  expect(money).toBeDefined();
  expect(money?.any).toBe(true);
  expect(money?.profit).toBe("60.00");

  // peekMonthly requires total + every pinned revision month.
  expect(
    peekMonthly((input) => client.peek("reports.get", input), {
      from: "2026-01-01",
      asOf: "2026-02-28",
    }),
  ).toBeUndefined();
  await client.read("reports.get", { from: "2026-01-01", asOf: "2026-02-28" });
  await client.read("reports.get", { from: "2026-01-01", asOf: "2026-01-31", revision: "rev_9" });
  await client.read("reports.get", { from: "2026-02-01", asOf: "2026-02-28", revision: "rev_9" });
  const monthly = peekMonthly((input) => client.peek("reports.get", input), {
    from: "2026-01-01",
    asOf: "2026-02-28",
  });
  expect(monthly?.months).toHaveLength(2);
  expect(monthly?.total.bookRevision).toBe("rev_9");
});

test("peekHomeFacts returns undefined when any required held read is absent", () => {
  const fetcher = (async () => answer({})) as ApplicationFetch;
  const client = new BrowserApplicationClient(storage(), fetcher);
  expect(
    peekHomeFacts(client, { fiscalYear: 2026 } as never, "2026-03-15", new Date(), "owner"),
  ).toBeUndefined();
});

test("MembersController with initial starts ready on Frame 0 and refreshes without skeleton", async () => {
  const initialView: MembersView = {
    me: { id: "u1", email: "founder@example.com" },
    role: "owner",
    workspace: { id: "w1", name: "Acme", role: "owner", state: "ready" },
    members: [
      {
        userId: "u1",
        email: "founder@example.com",
        role: "owner",
        ready: true,
        you: true,
        roles: [],
        canRemove: false,
      },
    ],
    invitations: [],
    inviteAs: ["admin", "accountant", "member"],
    soleOwner: true,
    waiting: false,
  };
  let workspaceCalls = 0;
  const controller = new MembersController({
    initial: initialView,
    go: () => {},
    forget: () => {},
    startPath: "/signin",
    account: {
      scope: () => "w1",
      session: async () => ({ ok: true, value: initialView.me }),
      workspace: async () => {
        workspaceCalls += 1;
        return {
          ok: true,
          value: {
            workspace: initialView.workspace,
            members: [{ userId: "u1", email: "founder@example.com", role: "owner", ready: true }],
            invitations: [],
          },
        };
      },
      invite: async () => ({ ok: true, value: {} }) as never,
      revokeInvitation: async () => ({ ok: true, value: undefined }),
      resendInvitation: async () => ({
        ok: false,
        status: 404,
        code: "invitation_not_found",
        message: "There is no such invitation.",
        retryAfter: null,
      }),
      changeRole: async () => ({ ok: true, value: undefined }),
      removeMember: async () => ({ ok: true, value: undefined }),
    },
  });
  expect(controller.state.step).toBe("ready");
  await controller.load();
  expect(workspaceCalls).toBe(1);
  expect(controller.state.step).toBe("ready");
});

test("changes.list wall-clock asOf ticks do not trigger re-fetch cascades, and scoped changes only reconfirm affected loaders", async () => {
  let asOfTick = 0;
  let periodsVersion = 1;
  let accountsFetches = 0;
  const fetcher = (async (url: string) => {
    const op = String(url).replace("/v1/", "");
    if (op === "changes.list") {
      asOfTick += 1;
      return answer({
        revision: "rev_1",
        asOf: `2026-11-29T22:00:0${asOfTick}.000Z`,
        items: [],
        actors: [],
        sources: [],
      });
    }
    if (op === "periods.list") return answer({ version: periodsVersion });
    if (op === "accounts.list") {
      accountsFetches += 1;
      return answer({ accounts: [] });
    }
    return answer({});
  }) as ApplicationFetch;
  const client = new BrowserApplicationClient(storage(), fetcher);

  // Prime changes.list, periods.list, accounts.list.
  await client.read("changes.list", { since: "lastReview", pageSize: 1 });
  await client.read("periods.list", {});
  await client.read("accounts.list", {});
  expect(accountsFetches).toBe(1);

  clock += FRESH_MS + 1;
  let unrelatedRuns = 0;
  let stop!: () => void;
  createRoot((dispose) => {
    stop = dispose;
    createLoader(async () => {
      unrelatedRuns += 1;
      return client.read("accounts.list", {});
    });
  });
  await new Promise((done) => setTimeout(done, 15));
  await settled();
  const baselineUnrelated = unrelatedRuns;

  // Stale changes.list returns a newer asOf timestamp with identical payload -> must NOT trigger unrelated loader.
  await client.read("changes.list", { since: "lastReview", pageSize: 1 });
  await settled();
  await new Promise((done) => setTimeout(done, 15));
  expect(unrelatedRuns).toBe(baselineUnrelated);

  // Genuine periods.list change -> announces periods.list key ONLY, so unrelated accounts loader stays quiet.
  periodsVersion = 2;
  await client.read("periods.list", {});
  await settled();
  await new Promise((done) => setTimeout(done, 15));
  expect(unrelatedRuns).toBe(baselineUnrelated);
  stop();
});
