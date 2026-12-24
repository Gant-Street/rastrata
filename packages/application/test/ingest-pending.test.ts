import { afterEach, expect, test } from "bun:test";
import { pullRamp, RAMP_HOSTED_MANIFEST, rampAccountKey } from "../src/agent/index.ts";
import { at, checkingOffer, closeWorlds, tx, world } from "./banks/support.ts";

afterEach(closeWorlds);

test("bank pending transactions appear read-only in For review, vanish when posted or voided, and never inflate toReview", async () => {
  const w = await world();
  const offer = checkingOffer();
  await w.ok("banks.offer", { accounts: [offer] }, w.control);
  await w.book(offer.id, "1000", "2026-10-01");

  // 1. Two pending holds arrive from the bank feed.
  await w.receive(
    offer,
    [
      tx({
        id: "fctxn_p1",
        amount: -1850,
        description: "Whole Foods Market",
        status: "pending",
        transactedAt: at(17),
        postedAt: null,
        updated: at(17),
      }),
      tx({
        id: "fctxn_p2",
        amount: -4820,
        description: "Amazon Web Services",
        status: "pending",
        transactedAt: at(18),
        postedAt: null,
        updated: at(18),
      }),
    ],
    "fctxnref_1",
  );

  const page = (await w.ok("inbox.list", {
    filter: { status: ["new", "proposed"], covered: false },
  })) as {
    items: unknown[];
    pending?: {
      providerId: string;
      amount: string;
      description: string;
      ledgerAccountId: string | null;
    }[];
    counts: { toReview: number; pending?: number };
  };
  expect(page.items).toHaveLength(0);
  expect(page.counts.toReview).toBe(0);
  expect(page.counts.pending).toBe(2);
  expect(page.pending?.map((p) => [p.providerId, p.amount, p.description])).toEqual([
    ["fctxn_p2", "-48.20", "Amazon Web Services"],
    ["fctxn_p1", "-18.50", "Whole Foods Market"],
  ]);
  expect(page.pending?.[0]?.ledgerAccountId).toBe((await w.ids())["1000"]);

  // Never appears on Excluded, Ready to post, or Posted views, or suggestion-only count queries.
  const excluded = (await w.ok("inbox.list", { filter: { status: ["excluded"] } })) as {
    pending?: unknown[];
  };
  const posted = (await w.ok("inbox.list", { filter: { status: ["posted"] } })) as {
    pending?: unknown[];
  };
  const suggestions = (await w.ok("inbox.list", {
    filter: { status: ["new", "proposed"], hasProposal: true },
    pageSize: 1,
  })) as { pending?: unknown[] };
  expect(excluded.pending).toBeUndefined();
  expect(posted.pending).toBeUndefined();
  expect(suggestions.pending).toBeUndefined();

  // Search filter narrows pending rows too.
  const searched = (await w.ok("inbox.list", {
    filter: { status: ["new", "proposed"], text: "Whole Foods" },
  })) as { pending?: { providerId: string }[] };
  expect(searched.pending?.map((p) => p.providerId)).toEqual(["fctxn_p1"]);

  // 2. First hold posts; second hold voids -> both vanish from pending, only the posted one enters For review.
  await w.receive(
    offer,
    [
      tx({
        id: "fctxn_p1",
        amount: -1850,
        description: "Whole Foods Market",
        status: "posted",
        transactedAt: at(17),
        postedAt: at(18),
        updated: at(18, 10),
      }),
      tx({
        id: "fctxn_p2",
        amount: -4820,
        description: "Amazon Web Services",
        status: "void",
        transactedAt: at(18),
        postedAt: null,
        updated: at(18, 10),
      }),
    ],
    "fctxnref_2",
  );

  const after = (await w.ok("inbox.list", {
    filter: { status: ["new", "proposed"], covered: false },
  })) as {
    items: { line: { providerId?: string } }[];
    pending?: unknown[];
    counts: { toReview: number; pending?: number };
  };
  expect(after.items.map((i) => i.line.providerId)).toEqual(["fctxn_p1"]);
  expect(after.counts.toReview).toBe(1);
  expect(after.counts.pending).toBeUndefined();
  expect(after.pending).toBeUndefined();
});

test("Ramp pullRamp syncs live PENDING card authorizations without empty batches and clears them once settled or dropped", async () => {
  const w = await world();
  const ids = await w.ids();
  const bizId = "biz_ramp_live";
  const accountKey = rampAccountKey(bizId, "USD");
  await w.ok("plugins.install", { manifest: RAMP_HOSTED_MANIFEST });
  await w.ok("plugins.configure", {
    pluginId: "ramp",
    accountMap: [{ accountKey, ledgerAccountId: ids["2000"], startOn: "2026-10-01" }],
  });

  let cleared: Record<string, unknown>[] = [];
  let pending: Record<string, unknown>[] = [
    {
      id: "tx_ramp_pending_1",
      amount: 48.2,
      currency_code: "USD",
      merchant_name: "Amazon Web Services",
      merchant_descriptor: "AWS CLOUD",
      state: "PENDING",
      user_transaction_time: "2026-10-18T11:30:00Z",
    },
  ];
  const fakeFetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("state=PENDING")) {
      return Response.json({ page: { next: null }, data: pending });
    }
    if (url.includes("state=CLEARED")) {
      return Response.json({ page: { next: null }, data: cleared });
    }
    if (url.includes("/receipts")) {
      return Response.json({ page: { next: null }, data: [] });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;

  const upload = async (file: {
    bytes: Uint8Array;
    mediaType: string;
    name: string;
    purpose: "plugin" | "evidence";
  }) => {
    const res = await w.http.fetch(
      new Request("http://127.0.0.1/v1/uploads", {
        method: "POST",
        headers: {
          "content-type": file.mediaType,
          "x-upload-name": file.name,
          "x-upload-for": file.purpose,
        },
        body: file.bytes as BodyInit,
      }),
    );
    const body = (await res.json()) as { data: { sha256: string } };
    return body.data.sha256;
  };
  const push = async (input: unknown) =>
    (await w.ok("plugins.push", input)) as {
      pluginId: string;
      sourceKey: string;
      batchId: string;
      newCount: number;
      duplicateCount: number;
      overlapCount: number;
      excludedCount: number;
      cursor: string | null;
    };

  // 1. Sunday card swipe: 0 cleared, 1 pending -> shows inline in For review, creates 0 ingest batches.
  const first = await pullRamp(
    { fetch: fakeFetch, now: () => w.clock.ms, upload, push },
    {
      accessToken: "tok",
      env: "production",
      businessId: bizId,
      cursor: null,
      startDate: "2026-10-01",
    },
  );
  expect(first.finished).toBe(true);
  expect(first.windowDigest).toMatch(/^[0-9a-f]{64}$/);
  const batchCount = w.service.store
    .query("SELECT COUNT(*) AS n FROM app_ingest_batches")
    .get() as { n: number };
  expect(batchCount.n).toBe(0);

  const page1 = (await w.ok("inbox.list", {
    filter: { status: ["new", "proposed"], covered: false },
  })) as {
    items: unknown[];
    pending?: {
      providerId: string;
      amount: string;
      counterparty?: string;
      ledgerAccountId: string | null;
    }[];
    counts: { toReview: number; pending?: number };
  };
  expect(page1.items).toHaveLength(0);
  expect(page1.counts.toReview).toBe(0);
  expect(page1.counts.pending).toBe(1);
  expect(page1.pending?.[0]).toMatchObject({
    providerId: "tx_ramp_pending_1",
    amount: "-48.20",
    counterparty: "Amazon Web Services",
    ledgerAccountId: ids["2000"],
  });

  // 2. Unchanged poll skips push completely.
  let pushCalls = 0;
  const second = await pullRamp(
    {
      fetch: fakeFetch,
      now: () => w.clock.ms,
      upload,
      push: async (input) => {
        pushCalls += 1;
        return push(input);
      },
    },
    {
      accessToken: "tok",
      env: "production",
      businessId: bizId,
      cursor: first.cursor,
      lastWindowDigest: first.windowDigest ?? null,
    },
  );
  expect(second.unchanged).toBe(true);
  expect(pushCalls).toBe(0);

  // 3. Authorization settles to CLEARED -> vanishes from pending and arrives in For review.
  pending = [];
  cleared = [
    {
      id: "tx_ramp_pending_1",
      amount: 48.2,
      currency_code: "USD",
      merchant_name: "Amazon Web Services",
      merchant_descriptor: "AWS CLOUD",
      state: "CLEARED",
      user_transaction_time: "2026-10-18T11:30:00Z",
      settlement_date: "2026-10-19T00:00:00Z",
    },
  ];
  const third = await pullRamp(
    { fetch: fakeFetch, now: () => w.clock.ms, upload, push },
    {
      accessToken: "tok",
      env: "production",
      businessId: bizId,
      cursor: first.cursor,
      lastWindowDigest: first.windowDigest ?? null,
    },
  );
  expect(third.newCount).toBe(1);
  const page2 = (await w.ok("inbox.list", {
    filter: { status: ["new", "proposed"], covered: false },
  })) as {
    items: { line: { providerId?: string } }[];
    pending?: unknown[];
    counts: { toReview: number; pending?: number };
  };
  expect(page2.items.map((i) => i.line.providerId)).toEqual(["tx_ramp_pending_1"]);
  expect(page2.pending).toBeUndefined();
  expect(page2.counts.pending).toBeUndefined();
  expect(page2.counts.toReview).toBe(1);
});

test("a Ramp charge that takes a week to clear is brought in, though later ones cleared before it", async () => {
  type Charge = { id: string; bought: string; cleared: string | null };
  const charges: Charge[] = [
    { id: "tx_hotel", bought: "2026-10-01T18:00:00Z", cleared: null },
    { id: "tx_lunch", bought: "2026-10-04T12:00:00Z", cleared: "2026-10-05" },
  ];
  const wire = (charge: Charge) => ({
    id: charge.id,
    amount: 48.2,
    currency_code: "USD",
    merchant_name: charge.id,
    state: charge.cleared ? "CLEARED" : "PENDING",
    user_transaction_time: charge.bought,
    settlement_date: charge.cleared ? `${charge.cleared}T00:00:00Z` : null,
  });
  // Ramp's own filter: a charge is found by when it was bought, and never by when it cleared.
  const ramp = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!url.pathname.endsWith("/transactions"))
      return Response.json({ page: { next: null }, data: [] });
    const from = Date.parse(url.searchParams.get("from_date") ?? "1970-01-01");
    const wanted = charges
      .map(wire)
      .filter(
        (charge) =>
          charge.state === url.searchParams.get("state") &&
          Date.parse(charge.user_transaction_time) >= from,
      );
    return Response.json({ page: { next: null }, data: wanted });
  }) as typeof fetch;
  const brought: string[] = [];
  const place: { cursor: string | null; digest: string | null } = { cursor: null, digest: null };
  const read = async () => {
    const summary = await pullRamp(
      {
        fetch: ramp,
        now: () => Date.parse("2026-10-20T00:00:00Z"),
        upload: async () => "0".repeat(64),
        push: async (input) => {
          const fresh = input.bankLines.filter((line) => !brought.includes(line.providerId));
          brought.push(...fresh.map((line) => line.providerId));
          return {
            pluginId: "ramp",
            sourceKey: input.sourceKey,
            batchId: "b",
            newCount: fresh.length,
            duplicateCount: input.bankLines.length - fresh.length,
            overlapCount: 0,
            excludedCount: 0,
            cursor: input.cursor ?? null,
          };
        },
      },
      {
        accessToken: "tok",
        env: "production",
        businessId: "biz_slow",
        cursor: place.cursor,
        startDate: "2026-09-01",
        lastWindowDigest: place.digest,
      },
    );
    place.cursor = summary.cursor;
    place.digest = summary.windowDigest ?? null;
    return summary;
  };
  await read();
  expect(brought).toEqual(["tx_lunch"]);
  // The place waits at the hotel, and reading again with nothing new sends nothing.
  expect(place.cursor).toBe("2026-10-01T18:00:00.000Z");
  await read();
  expect((await read()).unchanged).toBe(true);
  charges.push({ id: "tx_taxi", bought: "2026-10-09T09:00:00Z", cleared: "2026-10-10" });
  await read();
  (charges[0] as Charge).cleared = "2026-10-12";
  await read();
  expect(brought).toEqual(["tx_lunch", "tx_taxi", "tx_hotel"]);
  // Nothing is pending: the place moves on to the newest charge.
  expect(place.cursor).toBe("2026-10-09T09:00:00Z");
});
