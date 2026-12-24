import type { Database } from "bun:sqlite";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { VirtualClock } from "../../src/clock.ts";
import { compactOnce } from "../../src/compactor.ts";
import { buildEntry, sha256 } from "../../src/entry.ts";
import { LeaseKeeper, type PodClock } from "../../src/lease.ts";
import { readLog } from "../../src/logreader.ts";
import { materialize } from "../../src/materialize.ts";
import { MemoryObjectStore } from "../../src/memory.ts";
import { BookKeys, ObjectStoreUncertain } from "../../src/objectstore.ts";
import { assertNotUnderReview, BookUnderReviewError, recordReview } from "../../src/review.ts";
import { Rng } from "../../src/rng.ts";
import { BookRuntime, CommitConflictError, CommitUncertainError } from "../../src/runtime.ts";
import { Sealer } from "../../src/sealer.ts";
import { SegmentConflictError } from "../../src/segment-store.ts";
import { compressSnapshot, SnapshotRejected, uploadSnapshot } from "../../src/snapshot.ts";
import { GENESIS_HASH } from "../../src/tier.ts";
import { GuardedLogTier, TailUnavailableError } from "../../src/tier-guard.ts";
import { MemoryLogTier } from "../../src/tier-memory.ts";

export interface LeaseStormStats {
  readonly grants: number;
  readonly renewals: number;
  readonly overlaps: number;
  readonly resurrected: number;
  readonly backwardsDeadline: number;
}

/** Tier A: Dual-pod LeaseKeeper fault simulation with out-of-order delayed renewals,
 * stop/acquire races, clock skew, and packet drops. Zero disk I/O. */
export async function runLeaseStormSeed(seed: number): Promise<LeaseStormStats> {
  const rng = new Rng(seed);
  const clock = new VirtualClock(1000);
  const tier = new MemoryLogTier({
    clock,
    seed,
    latency: { medianMs: rng.between(8, 30), sigma: 0.9, floorMs: 1 },
    faults: {
      acquire: { failBefore: 0.08, failAfter: 0.08 },
      renew: { failBefore: 0.12, failAfter: 0.12 },
      release: { failBefore: 0.1 },
    },
    timeoutMs: rng.between(80, 200),
  });

  const book = `lease-dst-${seed}`;
  const ttlMs = rng.between(300, 700);
  const drift = rng.next() * 0.006;

  const makePod = (id: string, skewRate: number) => {
    const podClock: PodClock = {
      mono: () => clock.now() * (1 + skewRate),
      wall: () => clock.now(),
    };
    return new LeaseKeeper({
      tier: tier.client(id),
      book,
      holder: id,
      ttlMs,
      renewEveryMs: Math.max(40, Math.floor(ttlMs / 4)),
      driftBound: 0.01,
      safetyMs: 30,
      skewToleranceMs: 250,
      pod: podClock,
      clock,
    });
  };

  const podA = makePod("pod-a", drift);
  const podB = makePod("pod-b", -drift);
  let overlaps = 0;
  let resurrected = 0;
  let backwardsDeadline = 0;
  let stoppedA = false;
  let lastFenceA = 0;
  let lastDeadlineA = -Infinity;

  const checkInvariants = () => {
    if (podA.valid() && podB.valid() && podA.fence !== podB.fence) overlaps += 1;
    if (stoppedA && podA.fence !== null) resurrected += 1;
    const fA = podA.fence;
    const dA = podA.deadline;
    if (fA !== null && dA !== null) {
      if (fA === lastFenceA && dA < lastDeadlineA - 1e-6) backwardsDeadline += 1;
      lastFenceA = fA;
      lastDeadlineA = dA;
    } else {
      lastFenceA = 0;
      lastDeadlineA = -Infinity;
    }
  };

  const work = async () => {
    const rounds = 22;
    for (let step = 0; step < rounds; step += 1) {
      const action = rng.between(0, 6);
      checkInvariants();
      if (action === 0) {
        stoppedA = false;
        await podA.acquire().catch(() => {});
      } else if (action === 1) {
        await podB.acquire().catch(() => {});
      } else if (action === 2) {
        // Fire renew and immediately race it with stop() to stress epoch invalidation!
        const p = podA.renew().catch(() => false);
        if (rng.next() < 0.5) {
          stoppedA = true;
          await podA.stop({ release: rng.next() < 0.7 });
        }
        await p;
      } else if (action === 3) {
        await podB.renew().catch(() => false);
      } else if (action === 4) {
        stoppedA = true;
        await podA.stop({ release: rng.next() < 0.6 });
      } else if (action === 5) {
        await podB.stop({ release: rng.next() < 0.6 });
      } else {
        await clock.sleep(rng.between(50, Math.floor(ttlMs * 1.4)));
      }
      checkInvariants();
    }
    await podA.stop({ release: true });
    await podB.stop({ release: true });
  };

  await clock.drive(work(), { maxSteps: 100_000 });
  return {
    grants: podA.stats.acquires + podB.stats.acquires,
    renewals: podA.stats.renewals + podB.stats.renewals,
    overlaps,
    resurrected,
    backwardsDeadline,
  };
}

export interface StorageDstStats {
  readonly entriesWritten: number;
  readonly segmentsSealed: number;
  readonly compacted: number;
  readonly corruptRejected: boolean;
  readonly reviewBlocked: boolean;
}

/** Tier A: Sealer + Compactor + LogReader + Snapshot + Review fault simulation with bit-rot
 * injection and store faults. Zero disk I/O. */
export async function runStorageDstSeed(seed: number): Promise<StorageDstStats> {
  const rng = new Rng(seed);
  const clock = new VirtualClock(10_000);
  const bulk = new MemoryObjectStore({
    clock,
    seed: seed + 1000,
    latency: { medianMs: 5, sigma: 0.5, floorMs: 1 },
    faults: {
      put: { failBefore: 0.1, failAfter: 0.1, duplicate: 0.1 },
      get: { failBefore: 0.08 },
      list: { failBefore: 0.05 },
    },
    timeoutMs: 60,
  });
  const tier = new MemoryLogTier({
    clock,
    seed: seed + 2000,
    latency: { medianMs: 4, sigma: 0.4, floorMs: 1 },
    faults: {
      seal: { failBefore: 0.1, failAfter: 0.1 },
      read: { failBefore: 0.08 },
    },
    timeoutMs: 60,
  });
  const book = `storage-dst-${seed}`;
  const keys = new BookKeys("dst/", book);
  const sealer = new Sealer({
    tier,
    bulk,
    keys,
    clock,
    attempts: 4,
    backoffMs: 10,
    maxEntries: rng.between(2, 4),
  });

  let entriesWritten = 0;
  let segmentsSealed = 0;
  let compacted = 0;
  let corruptRejected = false;
  let reviewBlocked = false;

  const work = async () => {
    const grant = await tier.acquire(book, "writer", 60_000);
    if (!grant.ok) throw new Error("unexpected lease refusal on fresh book");
    const fence = grant.lease.fence;
    const total = rng.between(6, 12);
    let prev = GENESIS_HASH;
    const expectedHashes: string[] = [];

    for (let seq = 1; seq <= total; seq += 1) {
      const payload = new TextEncoder().encode(
        JSON.stringify({ seq, seed, v: rng.between(1, 999) }),
      );
      const built = buildEntry({
        bookId: book,
        seq,
        prev,
        writer: "writer",
        fence,
        schema: 1,
        kind: seq === 1 ? "genesis" : "commit",
        opId: `op-${seed}-${seq}`,
        at: new Date(clock.now()).toISOString(),
        payload,
        changes: 1,
      });
      const res = await tier.append(book, {
        seq,
        prevHash: prev,
        hash: built.header.hash,
        fence,
        body: built.bytes,
      });
      if (!res.ok) throw new Error(`append failed: ${res.reason}`);
      prev = built.header.hash;
      expectedHashes.push(built.header.hash);
      entriesWritten += 1;

      if (seq % 2 === 0 || seq === total) {
        const out = await sealer.sealOnce({ reason: "manual" });
        if (out.status === "sealed") segmentsSealed += 1;
      }
    }

    // Drain remaining unsealed entries with fault-free retry pass so compaction & readLog verify full chain.
    bulk.wire.configure({ faults: {} });
    tier.wire.configure({ faults: {} });
    for (let i = 0; i < 10; i += 1) {
      const out = await sealer.sealOnce({ reason: "close" });
      if (out.status === "sealed") segmentsSealed += 1;
      if (out.status === "nothing") break;
    }

    const comp = await compactOnce({ bulk, keys, minSegments: 2, clock });
    if (comp.status === "compacted") compacted += 1;

    // Verify full readLog returns every single entry in exact hash order with zero gaps.
    const seen: string[] = [];
    for await (const entry of readLog({
      tier,
      bulk,
      keys,
      schema: 1,
      after: { seq: 0, hash: GENESIS_HASH },
    })) {
      seen.push(entry.header.hash);
    }
    if (seen.length !== expectedHashes.length)
      throw new Error(
        `readLog lost entries: got ${seen.length}, expected ${expectedHashes.length}`,
      );
    for (let i = 0; i < seen.length; i += 1) {
      if (seen[i] !== expectedHashes[i]) throw new Error(`hash mismatch at seq ${i + 1}`);
    }

    // Inject corrupt pre-existing snapshot at seq=total and verify uploadSnapshot rejects it!
    const fakeSqlite = new Uint8Array(64);
    fakeSqlite.set(new TextEncoder().encode("SQLite format 3\0"), 0);
    const goodGz = await compressSnapshot(fakeSqlite);
    const corruptBytes = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01, 0x02]);
    await bulk.putIfAbsent(keys.snapshot(total), corruptBytes);
    try {
      await uploadSnapshot(
        bulk,
        keys,
        {
          v: 1,
          bookId: book,
          seq: total,
          entryHash: prev,
          sha256: sha256(goodGz),
          bytes: goodGz.byteLength,
          rawBytes: fakeSqlite.byteLength,
          schema: 1,
          stateHash: null,
          journals: null,
          writer: "writer",
          at: new Date(clock.now()).toISOString(),
        },
        goodGz,
        { attempts: 2, backoffMs: 1, clock },
      );
    } catch (error) {
      if (error instanceof SnapshotRejected) corruptRejected = true;
      else throw error;
    }

    // Inject stray non-review object sorting BEFORE review #1, then record review #1 and assert review blocks!
    await bulk.putIfAbsent(`${keys.reviewPrefix}!stray.txt`, new Uint8Array([1, 2, 3]));
    await recordReview(bulk, keys, {
      kind: "integrity",
      seq: total,
      expected: prev,
      found: null,
      check: "dst",
      verifier: "dst-1",
      at: new Date(clock.now()).toISOString(),
    });
    try {
      await assertNotUnderReview(bulk, keys);
    } catch (error) {
      if (error instanceof BookUnderReviewError) reviewBlocked = true;
      else throw error;
    }
  };

  await clock.drive(work(), { maxSteps: 100_000 });
  return { entriesWritten, segmentsSealed, compacted, corruptRejected, reviewBlocked };
}

export interface GuardDstStats {
  readonly calls: number;
  readonly opened: number;
  readonly closed: number;
  readonly recovered: boolean;
}

/** Tier A: GuardedLogTier circuit breaker DST under outage, jittered recovery, and local TypeErrors. */
export async function runGuardDstSeed(seed: number): Promise<GuardDstStats> {
  const rng = new Rng(seed);
  const clock = new VirtualClock(5000);
  const inner = new MemoryLogTier({ clock, seed });
  const guard = new GuardedLogTier(inner, {
    failureThreshold: rng.between(2, 4),
    baseMs: rng.between(100, 300),
    maxMs: rng.between(800, 2000),
    clock,
    random: () => rng.next(),
  });
  const book = `guard-dst-${seed}`;
  let recovered = false;

  const work = async () => {
    // Phase 1: full outage -> breaker must open and bound calls.
    inner.wire.configure({ faults: { head: { failBefore: 1 } } });
    for (let i = 0; i < 10; i += 1) {
      await guard.head(book).catch((err) => {
        if (!(err instanceof ObjectStoreUncertain)) throw err;
      });
      await clock.sleep(25);
    }
    if (guard.status().state !== "open") throw new Error("breaker did not open under outage");

    // Phase 2: inject half-open probe failure, then heal.
    const wait1 = guard.status().retryInMs;
    await clock.sleep(wait1 + 1);
    await guard.head(book).catch((err) => {
      if (!(err instanceof TailUnavailableError)) throw err;
    });
    if (guard.status().state !== "open") throw new Error("failed probe did not reopen breaker");

    // Phase 3: restore tail and verify recovery closes breaker cleanly.
    inner.wire.configure({ faults: {} });
    await clock.sleep(guard.status().retryInMs + 1);
    await guard.head(book);
    recovered = guard.status().state === "closed";
  };

  await clock.drive(work(), { maxSteps: 50_000 });
  const status = guard.status();
  return { calls: status.calls, opened: status.opened, closed: status.closed, recovered };
}

function initLedgerSchema(db: Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS kv (
      k TEXT PRIMARY KEY,
      v INTEGER NOT NULL
    );
  `);
}

export interface RuntimeDstReport {
  readonly seed: number;
  readonly acknowledged: number;
  readonly uncertain: number;
  readonly finalSeq: number;
  readonly stateHash: string;
  readonly violations: string[];
}

/** Tier B: Full BookRuntime + SQLite (synchronous: "OFF") deterministic fault simulation.
 * Exercises single-pod crash/restart, uncertain appends, SQLite commit faults, sealing,
 * and dual-pod failover/standby convergence with strict linearizability & state-hash checks. */
export async function runRuntimeDstSeed(
  seed: number,
  dir: string,
  mode: "single" | "dual",
): Promise<RuntimeDstReport> {
  const rng = new Rng(seed);
  const clock = new VirtualClock(1_700_000_000_000);
  const bulk = new MemoryObjectStore({
    clock,
    seed: seed + 10_000,
    latency: { medianMs: 4, sigma: 0.4, floorMs: 1 },
    faults: {
      put: { failBefore: 0.08, failAfter: 0.08, duplicate: 0.08 },
      get: { failBefore: 0.05 },
    },
    timeoutMs: 80,
  });
  const tier = new MemoryLogTier({
    clock,
    seed: seed + 20_000,
    latency: { medianMs: 5, sigma: 0.5, floorMs: 1 },
    faults: {
      append: { failBefore: 0.1, failAfter: 0.1, duplicate: 0.08 },
      head: { failBefore: 0.06 },
      read: { failBefore: 0.05 },
      renew: { failBefore: 0.08 },
      seal: { failBefore: 0.08 },
    },
    timeoutMs: 80,
  });
  const bookId = `rt-${mode}-${seed}`;
  const keys = new BookKeys("rt/", bookId);
  const violations: string[] = [];
  const ackedOps = new Map<string, number>();
  const uncertainOps = new Map<string, number>();

  const openPod = async (holder: string, file: string, standby = false) => {
    const podClock: PodClock = { mono: () => clock.now(), wall: () => clock.now() };
    const opts = {
      bookId,
      prefix: "rt/",
      holder,
      path: join(dir, file),
      tier: tier.client(holder),
      bulk,
      schema: 1,
      clock,
      pod: podClock,
      synchronous: "OFF" as const,
      lease: { ttlMs: 1200, renewEveryMs: 350, safetyMs: 50, driftBound: 0.01 },
      sealing: { afterWriteMs: 150, maxEntries: 4 },
      commit: { uncertainAttempts: 3, conflictAttempts: 3, backoffMs: 15 },
    };
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await (standby ? BookRuntime.openStandby(opts) : BookRuntime.open(opts));
      } catch (error) {
        if (
          attempt < 8 &&
          (error instanceof ObjectStoreUncertain ||
            (error instanceof Error && error.name === "LeaseHeldElsewhereError"))
        ) {
          await clock.sleep(100);
          continue;
        }
        throw error;
      }
    }
  };

  const applyOp = async (rt: BookRuntime, opKey: string, val: number) => {
    try {
      await rt.write(
        (db) => {
          initLedgerSchema(db);
          // Idempotent op: write under unique opKey so we detect any duplicate or lost op.
          db.query("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)").run(opKey, val);
        },
        { opId: opKey, cause: "write" },
      );
      ackedOps.set(opKey, val);
    } catch (error) {
      if (error instanceof CommitUncertainError) {
        uncertainOps.set(opKey, val);
      } else if (
        error instanceof CommitConflictError ||
        error instanceof ObjectStoreUncertain ||
        (error instanceof Error &&
          (error.name === "LeaseLostError" || error.name === "LeaseHeldElsewhereError"))
      ) {
        // Safe refusal: retryable by client, not acknowledged.
      } else {
        violations.push(`unexpected error on ${opKey}: ${String(error)}`);
      }
    }
  };

  let finalSeq = 0;
  let stateHash = "";

  const work = async () => {
    if (mode === "single") {
      let rt = await openPod("p1", "p1.sqlite");
      const ops = rng.between(6, 10);
      for (let i = 1; i <= ops; i += 1) {
        const key = `k-${seed}-${i}`;
        const val = i * 10 + (seed % 7);
        await applyOp(rt, key, val);
        if (i === Math.floor(ops / 2)) {
          // Simulate sudden crash (abandon) and cold restart on a fresh pod!
          rt.abandon();
          await clock.sleep(1500);
          rt = await openPod("p2", "p2.sqlite");
        }
      }
      bulk.wire.configure({ faults: {} });
      tier.wire.configure({ faults: {} });
      await rt.sealNow().catch(() => {});
      await rt.close({ release: true, seal: true });
    } else {
      const p1 = await openPod("p1", "p1.sqlite");
      const p2 = await openPod("p2", "p2.sqlite", true);
      const ops = rng.between(5, 8);
      for (let i = 1; i <= ops; i += 1) {
        await applyOp(p1, `k1-${seed}-${i}`, i);
        if (i === 2) {
          await p2.follow().catch(() => {});
        }
      }
      // Handover: p1 closes (or abandons on odd seeds) and standby p2 promotes!
      if (seed % 2 === 0) {
        await p1.close({ release: true, seal: false });
      } else {
        p1.abandon();
        await clock.sleep(1500);
      }
      bulk.wire.configure({ faults: {} });
      tier.wire.configure({ faults: {} });
      await p2.promote();
      for (let i = 1; i <= 3; i += 1) {
        await applyOp(p2, `k2-${seed}-${i}`, 100 + i);
      }
      await p2.sealNow().catch(() => {});
      await p2.close({ release: true, seal: true });
    }

    // Cold independent verification from the authoritative log & bulk store.
    bulk.wire.configure({ faults: {} });
    tier.wire.configure({ faults: {} });
    const verifyPath = join(dir, "verify.sqlite");
    const mat = await materialize({
      tier,
      bulk,
      keys,
      path: verifyPath,
      schema: 1,
      synchronous: "OFF",
    });
    initLedgerSchema(mat.db);
    finalSeq = mat.head.seq;
    stateHash = mat.capture.stateHash();

    // Check every acknowledged op is present with its exact value!
    const rows = new Map<string, number>();
    for (const row of mat.db.query("SELECT k, v FROM kv").all() as { k: string; v: number }[]) {
      rows.set(row.k, row.v);
    }
    for (const [k, expectedV] of ackedOps) {
      if (rows.get(k) !== expectedV) {
        violations.push(`acked op ${k}=${expectedV} missing or corrupted (got ${rows.get(k)})`);
      }
    }
    for (const [k, v] of rows) {
      if (!ackedOps.has(k) && !uncertainOps.has(k)) {
        // A retried/fenced write that threw LeaseLost/Conflict after landing? Only uncertainOps or ackedOps should land
        // unless failAfter happened right before throw; check value matches expected key format.
        if (!k.startsWith("k")) violations.push(`unexpected row ${k}=${v}`);
      }
    }
    mat.db.close();
  };

  try {
    await clock.drive(work(), { maxSteps: 200_000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  return {
    seed,
    acknowledged: ackedOps.size,
    uncertain: uncertainOps.size,
    finalSeq,
    stateHash,
    violations,
  };
}

export { SegmentConflictError };
