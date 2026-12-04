/**
 * TigerBeetle-style Deterministic Fault Simulation (DST) & P0 invariant regression suite
 * for `@rastrata/booklog`.
 *
 * Runs 400 deterministic seeds across two tiers (< 5s total):
 *   - Tier A (250 zero-disk seeds): LeaseKeeper reorder storms, Sealer/Compactor/Snapshot/Review
 *     corruption & fault storms, GuardedLogTier circuit breaker recovery.
 *   - Tier B (150 full BookRuntime + SQLite seeds): single-pod crash/restart + uncertain appends
 *     and dual-pod standby/failover linearizability & state-hash convergence.
 * Plus explicit regression tests for all 7 P0 bugs fixed in the TIGER_STYLE audit.
 */
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { VirtualClock } from "../src/clock.ts";
import { buildEntry, EntryError, sha256 } from "../src/entry.ts";
import { LeaseKeeper, type PodClock } from "../src/lease.ts";
import { readLog } from "../src/logreader.ts";
import { BookKeys, ObjectStoreUncertain } from "../src/objectstore.ts";
import { assertNotUnderReview, BookUnderReviewError, recordReview } from "../src/review.ts";
import { BookRuntime, CommitUncertainError } from "../src/runtime.ts";
import { encodeSegment } from "../src/segment.ts";
import { sameEntries, SegmentConflictError, writeSegmentVerified } from "../src/segment-store.ts";
import { compressSnapshot, SnapshotRejected, uploadSnapshot } from "../src/snapshot.ts";
import { MemoryObjectStore } from "../src/memory.ts";
import { GENESIS_HASH } from "../src/tier.ts";
import { GuardedLogTier } from "../src/tier-guard.ts";
import { MemoryLogTier } from "../src/tier-memory.ts";
import {
  runGuardDstSeed,
  runLeaseStormSeed,
  runRuntimeDstSeed,
  runStorageDstSeed,
} from "./support/fault-sim.ts";

describe("TIGER_STYLE P0 bug regressions", () => {
  test("P0 #1: delayed LeaseKeeper.renew() reply after stop() never resurrects tenure or moves deadline backwards", async () => {
    const clock = new VirtualClock(1000);
    const tier = new MemoryLogTier({
      clock,
      latency: { renew: { medianMs: 200, sigma: 0, floorMs: 200 } },
    });
    const pod: PodClock = { mono: () => clock.now(), wall: () => clock.now() };
    const keeper = new LeaseKeeper({
      tier,
      book: "p0-lease",
      holder: "pod-1",
      ttlMs: 1000,
      safetyMs: 50,
      driftBound: 0,
      pod,
      clock,
    });

    await clock.drive(
      (async () => {
        const acq = await keeper.acquire();
        expect(acq.ok).toBe(true);
        // Start a slow renew, then stop() before the renew reply comes back.
        const slowRenew = keeper.renew();
        await clock.sleep(50);
        await keeper.stop({ release: true });
        expect(keeper.fence).toBeNull();
        const renewed = await slowRenew;
        expect(renewed).toBe(false);
        expect(keeper.fence).toBeNull();
        expect(keeper.valid()).toBe(false);
      })(),
    );
  });

  test("P0 #2: sameEntries and writeSegmentVerified reject bit-rotted segment payload before tail trim", async () => {
    const payload = new TextEncoder().encode(JSON.stringify({ rows: [1, 2, 3] }));
    const entry = buildEntry({
      bookId: "p0-seg",
      seq: 1,
      prev: GENESIS_HASH,
      writer: "w1",
      fence: 1,
      schema: 1,
      kind: "genesis",
      at: "2026-11-30T00:00:00.000Z",
      payload,
      changes: 1,
    });
    const goodSeg = encodeSegment([entry.bytes]);
    // Corrupt the LAST byte of the compressed entry payload (header hash remains untouched!).
    const rotted = goodSeg.slice();
    rotted[rotted.length - 1] = (rotted[rotted.length - 1] ?? 0) ^ 0xff;

    expect(sameEntries(goodSeg, goodSeg)).toBe(true);
    expect(sameEntries(rotted, goodSeg)).toBe(false);

    const bulk = new MemoryObjectStore();
    const keys = new BookKeys("p0/", "p0-seg");
    const segKey = keys.sealed(1, 1);
    await bulk.putIfAbsent(segKey, rotted);
    await expect(
      writeSegmentVerified({ bulk, attempts: 1, backoffMs: 0 }, segKey, goodSeg),
    ).rejects.toThrow(SegmentConflictError);
  });

  test("P0 #3: ObjectStoreUncertain during #landed after uncertain append returns CommitUncertainError, never double-applies", async () => {
    const dir = mkdtempSync(join(tmpdir(), "booklog-p0-landed-"));
    try {
      const clock = new VirtualClock(10_000);
      const bulk = new MemoryObjectStore({ clock });
      const tier = new MemoryLogTier({ clock });
      const rt = await BookRuntime.open({
        bookId: "p0-uncertain",
        prefix: "p0/",
        holder: "p1",
        path: join(dir, "book.sqlite"),
        tier,
        bulk,
        schema: 1,
        clock,
        pod: { mono: () => clock.now(), wall: () => clock.now() },
        synchronous: "OFF",
        commit: { uncertainAttempts: 1, conflictAttempts: 2, backoffMs: 1 },
      });

      // Script: append lands on the tail but response is lost (failAfter), AND subsequent head() fails uncertainly.
      tier.wire.script([
        { op: "append", nth: 1, fault: "failAfter" },
        { op: "head", nth: 1, fault: "failBefore" },
      ]);

      let caught: unknown;
      await clock.drive(
        (async () => {
          try {
            await rt.write((db) => {
              db.exec("CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, n INTEGER)");
              db.exec("INSERT INTO items (id, n) VALUES (1, 42)");
            });
          } catch (error) {
            caught = error;
          }
        })(),
        { maxSteps: 1000 },
      );
      expect(caught).toBeInstanceOf(CommitUncertainError);

      // The entry actually landed once on the tail (seq 1), and was NEVER double-applied as seq 2!
      expect(tier.peek("p0-uncertain").head.seq).toBe(1);
      await rt.close({ release: true, seal: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("P0 #4: local SQLite COMMIT failure after durable append rolls back and rebuilds cleanly on next call", async () => {
    const dir = mkdtempSync(join(tmpdir(), "booklog-p0-commit-"));
    try {
      const clock = new VirtualClock(10_000);
      const bulk = new MemoryObjectStore({ clock });
      const tier = new MemoryLogTier({ clock });
      const rt = await BookRuntime.open({
        bookId: "p0-sqlite-fail",
        prefix: "p0/",
        holder: "p1",
        path: join(dir, "book.sqlite"),
        tier,
        bulk,
        schema: 1,
        clock,
        pod: { mono: () => clock.now(), wall: () => clock.now() },
        synchronous: "OFF",
      });
      await rt.write((db) => {
        db.exec("CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, n INTEGER)");
      });

      // Intercept the next SQLite COMMIT inside rt.db to simulate disk-full / I/O error AFTER tail append!
      const origExec = rt.db.exec.bind(rt.db);
      let failOnce = true;
      rt.db.exec = ((sql: string) => {
        if (failOnce && sql.trim().toUpperCase() === "COMMIT") {
          failOnce = false;
          throw new Error("SQLITE_FULL: simulated commit failure");
        }
        return origExec(sql);
      }) as typeof rt.db.exec;

      // The commit succeeded durably on the tail (seq 2) even though local SQLite COMMIT failed.
      await rt.write((db) => {
        db.exec("INSERT INTO items (id, n) VALUES (1, 99)");
      });
      expect(tier.peek("p0-sqlite-fail").head.seq).toBe(2);

      // Very next read MUST NOT wedge with "cannot start a transaction within a transaction" — it rebuilds cleanly!
      const found = await rt.read((db) => {
        return db.query("SELECT n FROM items WHERE id = 1").get() as { n: number } | null;
      });
      expect(found?.n).toBe(99);
      await rt.close({ release: true, seal: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("P0 #5: promote() stops and releases LeaseKeeper when catchUp fails", async () => {
    const dir = mkdtempSync(join(tmpdir(), "booklog-p0-promote-"));
    try {
      const clock = new VirtualClock(10_000);
      const bulk = new MemoryObjectStore({ clock });
      const tier = new MemoryLogTier({ clock });

      // Write 1 entry via primary then close it.
      const p1 = await BookRuntime.open({
        bookId: "p0-promote",
        prefix: "p0/",
        holder: "p1",
        path: join(dir, "p1.sqlite"),
        tier: tier.client("p1"),
        bulk,
        schema: 1,
        clock,
        pod: { mono: () => clock.now(), wall: () => clock.now() },
        synchronous: "OFF",
      });
      await p1.write((db) => {
        db.exec("CREATE TABLE IF NOT EXISTS t (x INTEGER PRIMARY KEY)");
        db.exec("INSERT INTO t (x) VALUES (1)");
      });
      await p1.close({ release: true, seal: false });

      // Open standby on empty local cache, then write 2nd entry so promote must catch up — and fail read!
      const standby = await BookRuntime.openStandby({
        bookId: "p0-promote",
        prefix: "p0/",
        holder: "p2",
        path: join(dir, "p2.sqlite"),
        tier: tier.client("p2"),
        bulk,
        schema: 1,
        clock,
        pod: { mono: () => clock.now(), wall: () => clock.now() },
        synchronous: "OFF",
      });
      const p3 = await BookRuntime.open({
        bookId: "p0-promote",
        prefix: "p0/",
        holder: "p3",
        path: join(dir, "p3.sqlite"),
        tier: tier.client("p3"),
        bulk,
        schema: 1,
        clock,
        pod: { mono: () => clock.now(), wall: () => clock.now() },
        synchronous: "OFF",
      });
      await p3.write((db) => db.exec("INSERT INTO t (x) VALUES (2)"));
      await p3.close({ release: true, seal: false });

      tier.wire.script([{ op: "read", client: "p2", nth: 1, fault: "failBefore" }]);
      await expect(standby.promote()).rejects.toThrow(ObjectStoreUncertain);
      expect(standby.standby).toBe(true);
      // Lease MUST have been released cleanly — not leaked!
      expect(tier.peek("p0-promote").head.leaseHolder).toBeNull();
      await standby.close({ release: true, seal: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("P0 #6: equal-seq hash fork is detected by readLog and triggers rebuild instead of silent no-op", async () => {
    const bulk = new MemoryObjectStore();
    const tier = new MemoryLogTier();
    const keys = new BookKeys("p0/", "p0-fork");
    const grant = await tier.acquire("p0-fork", "w1", 60_000);
    expect(grant.ok).toBe(true);
    if (!grant.ok) return;
    const entry = buildEntry({
      bookId: "p0-fork",
      seq: 1,
      prev: GENESIS_HASH,
      writer: "w1",
      fence: grant.lease.fence,
      schema: 1,
      kind: "genesis",
      at: "2026-11-30T00:00:00.000Z",
      payload: new TextEncoder().encode("{}"),
      changes: 1,
    });
    await tier.append("p0-fork", {
      seq: 1,
      prevHash: GENESIS_HASH,
      hash: entry.header.hash,
      fence: grant.lease.fence,
      body: entry.bytes,
    });

    const reader = readLog({
      tier,
      bulk,
      keys,
      schema: 1,
      after: { seq: 1, hash: "f".repeat(64) }, // Same seq (1), DIFFERENT hash!
    });
    await expect(reader.next()).rejects.toThrow(EntryError);
  });

  test("P0 #7 & Review fail-open: uploadSnapshot rejects corrupt 412 bytes and assertNotUnderReview ignores stray prefixes", async () => {
    const bulk = new MemoryObjectStore();
    const keys = new BookKeys("p0/", "p0-snap-review");
    const db = new Database(":memory:");
    db.exec("CREATE TABLE x (id INTEGER PRIMARY KEY); INSERT INTO x VALUES (1);");
    const raw = db.serialize();
    db.close();
    const gz = await compressSnapshot(raw);
    await bulk.putIfAbsent(keys.snapshot(1), new Uint8Array([1, 2, 3, 4]));
    await expect(
      uploadSnapshot(
        bulk,
        keys,
        {
          v: 1,
          bookId: "p0-snap-review",
          seq: 1,
          entryHash: "a".repeat(64),
          sha256: sha256(gz),
          bytes: gz.byteLength,
          rawBytes: raw.byteLength,
          schema: 1,
          stateHash: null,
          journals: null,
          writer: "w1",
          at: "2026-11-30T00:00:00.000Z",
        },
        gz,
        { attempts: 1, backoffMs: 0 },
      ),
    ).rejects.toThrow(SnapshotRejected);

    // Stray file sorting BEFORE 000000000001.json must NOT fool assertNotUnderReview!
    await bulk.putIfAbsent(`${keys.reviewPrefix}!aaa-stray`, new Uint8Array([0]));
    await recordReview(bulk, keys, {
      kind: "chain_break",
      seq: 1,
      expected: null,
      found: null,
      check: "test",
      verifier: "v1",
      at: "2026-11-30T00:00:00.000Z",
    });
    await expect(assertNotUnderReview(bulk, keys)).rejects.toThrow(BookUnderReviewError);

    // GuardedLogTier must reject NaN options via TIGER_STYLE assert.
    expect(
      () => new GuardedLogTier(new MemoryLogTier(), { failureThreshold: Number.NaN }),
    ).toThrow();
  });
});

describe("Tier A — Protocol Deterministic Fault Simulation (250 seeds, zero disk)", () => {
  test("100 seeds: LeaseKeeper reorder, stop/acquire race, and skew storm", async () => {
    let totalGrants = 0;
    for (let seed = 1; seed <= 100; seed += 1) {
      const stats = await runLeaseStormSeed(seed);
      expect(stats.overlaps, `seed ${seed} overlap`).toBe(0);
      expect(stats.resurrected, `seed ${seed} resurrected`).toBe(0);
      expect(stats.backwardsDeadline, `seed ${seed} backwards deadline`).toBe(0);
      totalGrants += stats.grants;
    }
    expect(totalGrants).toBeGreaterThan(200);
  });

  test("100 seeds: Sealer + Compactor + LogReader + Snapshot + Review DST", async () => {
    let totalEntries = 0;
    for (let seed = 101; seed <= 200; seed += 1) {
      const stats = await runStorageDstSeed(seed);
      expect(stats.corruptRejected, `seed ${seed} corrupt snapshot`).toBe(true);
      expect(stats.reviewBlocked, `seed ${seed} review blocked`).toBe(true);
      totalEntries += stats.entriesWritten;
    }
    expect(totalEntries).toBeGreaterThan(600);
  });

  test("50 seeds: GuardedLogTier outage, half-open probe failure, and recovery DST", async () => {
    let totalOpened = 0;
    for (let seed = 201; seed <= 250; seed += 1) {
      const stats = await runGuardDstSeed(seed);
      expect(stats.recovered, `seed ${seed} recovered`).toBe(true);
      expect(stats.opened, `seed ${seed} opened`).toBeGreaterThanOrEqual(1);
      expect(stats.closed, `seed ${seed} closed`).toBeGreaterThanOrEqual(1);
      totalOpened += stats.opened;
    }
    expect(totalOpened).toBeGreaterThanOrEqual(50);
  });
});

describe("Tier B — Full BookRuntime + SQLite DST (150 seeds + determinism self-check)", () => {
  test("75 seeds: single-pod crash, uncertain append, and cold rebuild convergence", async () => {
    let acked = 0;
    for (let seed = 301; seed <= 375; seed += 1) {
      const dir = mkdtempSync(join(tmpdir(), `booklog-dst-s-${seed}-`));
      const report = await runRuntimeDstSeed(seed, dir, "single");
      expect(report.violations, `seed ${seed}`).toEqual([]);
      acked += report.acknowledged;
    }
    expect(acked).toBeGreaterThan(200);
  });

  test("75 seeds: dual-pod standby follow, failover promote, and linearizability", async () => {
    let acked = 0;
    for (let seed = 376; seed <= 450; seed += 1) {
      const dir = mkdtempSync(join(tmpdir(), `booklog-dst-d-${seed}-`));
      const report = await runRuntimeDstSeed(seed, dir, "dual");
      expect(report.violations, `seed ${seed}`).toEqual([]);
      acked += report.acknowledged;
    }
    expect(acked).toBeGreaterThan(200);
  });

  test("determinism self-check: replaying identical seed reproduces identical finalSeq and stateHash", async () => {
    const dirA = mkdtempSync(join(tmpdir(), "booklog-dst-det-a-"));
    const dirB = mkdtempSync(join(tmpdir(), "booklog-dst-det-b-"));
    const runA = await runRuntimeDstSeed(4242, dirA, "dual");
    const runB = await runRuntimeDstSeed(4242, dirB, "dual");
    expect(runA.violations).toEqual([]);
    expect(runB.violations).toEqual([]);
    expect(runA.finalSeq).toBe(runB.finalSeq);
    expect(runA.acknowledged).toBe(runB.acknowledged);
    expect(runA.uncertain).toBe(runB.uncertain);
    expect(runA.stateHash).toBe(runB.stateHash);
  });
});
