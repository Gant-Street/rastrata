import type { Database } from "bun:sqlite";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { gunzip, gunzipSync, gzip } from "node:zlib";
import { assert, listAll } from "./assert.ts";
import { systemClock, type Clock } from "./clock.ts";
import { sha256 } from "./entry.ts";
import type { BookKeys, ObjectStore } from "./objectstore.ts";
import { ObjectStoreUncertain } from "./objectstore.ts";

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);
/** Hard upper bound on decompressed SQLite snapshot size (512 MiB) to stop decompression bombs. */
export const MAX_SNAPSHOT_RAW_BYTES = 512 * 2 ** 20;
const SQLITE_HEADER = "SQLite format 3\0";

/** A snapshot is the book's SQLite file, compressed, as it stood after entry `seq`: a pod that
 * starts cold downloads the newest one and applies only the entries after it. It is announced by an
 * entry of kind `snapshot-published` whose payload is this manifest, so the hash chain covers its
 * digest: an object in the bucket that no entry names is not a snapshot anyone should trust. */
export interface SnapshotManifest {
  readonly v: 1;
  readonly bookId: string;
  /** The state is the book as of this entry. */
  readonly seq: number;
  /** Hash of entry `seq`. */
  readonly entryHash: string;
  /** SHA-256 of the compressed object. */
  readonly sha256: string;
  readonly bytes: number;
  readonly rawBytes: number;
  readonly schema: number;
  /** A hash of the replicated content, for an independent check; null when it was not computed. */
  readonly stateHash: string | null;
  /** The number of journals in the book, a size hint for metrics and for the memory limiter. */
  readonly journals: number | null;
  readonly writer: string;
  readonly at: string;
}

export class SnapshotRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotRejected";
  }
}

export function parseManifest(bytes: Uint8Array | string): SnapshotManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes));
  } catch {
    throw new SnapshotRejected("The snapshot manifest is not JSON");
  }
  const m = raw as Partial<SnapshotManifest> | null;
  if (
    m?.v !== 1 ||
    typeof m.bookId !== "string" ||
    !Number.isSafeInteger(m.seq) ||
    (m.seq as number) < 1 ||
    typeof m.entryHash !== "string" ||
    !/^[0-9a-f]{64}$/.test(m.entryHash) ||
    typeof m.sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(m.sha256) ||
    !Number.isSafeInteger(m.bytes) ||
    (m.bytes as number) < 1 ||
    !Number.isSafeInteger(m.rawBytes) ||
    (m.rawBytes as number) < 1 ||
    (m.rawBytes as number) > MAX_SNAPSHOT_RAW_BYTES ||
    !Number.isSafeInteger(m.schema) ||
    (m.schema as number) < 1
  )
    throw new SnapshotRejected("The snapshot manifest is malformed");
  return m as SnapshotManifest;
}

/** Databases up to this compressed size are decompressed synchronously with an explicit output cap
 * so tiny simulations remain deterministic; larger payloads run off the event loop. */
const INLINE_UNPACK_LIMIT = 64 * 1024;
/** Databases up to this raw size are compressed synchronously; larger ones run off the event loop. */
const INLINE_LIMIT = 2 * 2 ** 20;

/** Compress a serialized database; a large one off the event loop. */
export async function compressSnapshot(raw: Uint8Array): Promise<Uint8Array> {
  if (raw.byteLength <= INLINE_LIMIT)
    return Bun.gzipSync(raw as Uint8Array<ArrayBuffer>, { level: 6 });
  const gz = await gzipAsync(raw, { level: 6 });
  return new Uint8Array(gz.buffer, gz.byteOffset, gz.byteLength);
}

/** The database as compressed bytes. `serialize` is a consistent copy of the committed state; call
 * it with no transaction open. */
export async function packSnapshot(db: Database): Promise<{ gz: Uint8Array; rawBytes: number }> {
  const raw = db.serialize();
  return { gz: await compressSnapshot(raw), rawBytes: raw.byteLength };
}

/** Decompress and verify a snapshot payload (bounded against gzip bombs and checked for SQLite magic). */
async function decompressSnapshotVerified(gz: Uint8Array): Promise<Uint8Array> {
  let raw: Uint8Array;
  try {
    if (gz.byteLength <= INLINE_UNPACK_LIMIT) {
      const out = gunzipSync(gz, { maxOutputLength: MAX_SNAPSHOT_RAW_BYTES });
      raw = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
    } else {
      const out = await gunzipAsync(gz, { maxOutputLength: MAX_SNAPSHOT_RAW_BYTES });
      raw = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
    }
  } catch (error) {
    throw new SnapshotRejected(
      `The snapshot cannot be decompressed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (raw.byteLength === 0 || raw.byteLength > MAX_SNAPSHOT_RAW_BYTES)
    throw new SnapshotRejected(`The snapshot raw size (${raw.byteLength}) is out of bounds`);
  if (raw.byteLength >= 16 && new TextDecoder().decode(raw.subarray(0, 16)) !== SQLITE_HEADER)
    throw new SnapshotRejected("The decompressed snapshot is not a SQLite database");
  return raw;
}

/** Decompress a snapshot into a file, atomically (written beside it, then renamed). */
export async function unpackSnapshot(gz: Uint8Array, path: string): Promise<number> {
  const raw = await decompressSnapshotVerified(gz);
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.partial`;
  await writeFile(temporary, raw);
  for (const suffix of ["-wal", "-shm"]) rmSync(`${path}${suffix}`, { force: true });
  renameSync(temporary, path);
  return raw.byteLength;
}

/** The snapshots in the bucket, newest first. */
export async function listSnapshotSeqs(bulk: ObjectStore, keys: BookKeys): Promise<number[]> {
  const { objects } = await listAll(bulk, keys.snapPrefix);
  const found = new Set<number>();
  for (const item of objects) {
    const seq = keys.seqOfManifest(item.key);
    if (seq !== null) found.add(seq);
  }
  return [...found].sort((a, b) => b - a);
}

/** Put the snapshot and its manifest in the bucket, create-only. If the compressed object is
 * already there (an earlier attempt, or another process that took the same snapshot), the one there
 * is verified to decompress cleanly as a valid SQLite file before its digest is adopted. Read-back
 * verification ensures the bytes in the store match the returned manifest before announcing it. */
export async function uploadSnapshot(
  bulk: ObjectStore,
  keys: BookKeys,
  manifest: SnapshotManifest,
  gz: Uint8Array,
  options: { readonly attempts?: number; readonly backoffMs?: number; readonly clock?: Clock } = {},
): Promise<SnapshotManifest> {
  const attempts = options.attempts ?? 4;
  const backoff = options.backoffMs ?? 50;
  const clock = options.clock ?? systemClock;
  assert(Number.isSafeInteger(attempts) && attempts >= 1, "snapshot attempts must be >= 1");
  assert(Number.isFinite(backoff) && backoff >= 0, "snapshot backoffMs must be >= 0");
  let current = manifest;
  const key = keys.snapshot(manifest.seq);
  let stored = false;

  const adoptExisting = async (body: Uint8Array): Promise<void> => {
    const digest = sha256(body);
    if (digest === manifest.sha256) return;
    // Pre-existing object has different bytes: verify it is a valid compressed SQLite snapshot before adopting!
    const raw = await decompressSnapshotVerified(body);
    current = {
      ...manifest,
      sha256: digest,
      bytes: body.byteLength,
      rawBytes: raw.byteLength,
    };
  };

  for (let attempt = 1; attempt <= attempts && !stored; attempt += 1) {
    try {
      const result = await bulk.putIfAbsent(key, gz, {
        metadata: { sha256: manifest.sha256, seq: String(manifest.seq) },
      });
      if (result.created) stored = true;
      else {
        const existing = await bulk.get(key);
        if (existing) {
          await adoptExisting(existing.body);
          stored = true;
        }
      }
    } catch (error) {
      if (error instanceof SnapshotRejected) throw error;
      if (!(error instanceof ObjectStoreUncertain)) throw error;
      try {
        const existing = await bulk.get(key);
        if (existing) {
          await adoptExisting(existing.body);
          stored = true;
        }
      } catch (inner) {
        if (inner instanceof SnapshotRejected) throw inner;
      }
    }
    if (!stored && attempt < attempts) await clock.sleep(backoff * 2 ** Math.min(attempt - 1, 5));
  }
  if (!stored) throw new ObjectStoreUncertain(`The snapshot ${key} could not be stored`);

  // Paired read-back check: verify the bytes in the store match the manifest we are about to announce.
  let verified = false;
  for (let attempt = 1; attempt <= attempts && !verified; attempt += 1) {
    try {
      const back = await bulk.get(key);
      if (back) {
        if (sha256(back.body) !== current.sha256)
          throw new SnapshotRejected(`The snapshot ${key} changed or corrupted on read-back`);
        verified = true;
      }
    } catch (error) {
      if (error instanceof SnapshotRejected) throw error;
      if (!(error instanceof ObjectStoreUncertain)) throw error;
    }
    if (!verified && attempt < attempts) await clock.sleep(backoff * 2 ** Math.min(attempt - 1, 5));
  }
  if (!verified)
    throw new ObjectStoreUncertain(`The snapshot ${key} could not be verified on read-back`);

  // The manifest object is a convenience (a listing shows what exists); the entry is the authority.
  const manifestBytes = new TextEncoder().encode(JSON.stringify(current));
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await bulk.putIfAbsent(keys.manifest(manifest.seq), manifestBytes);
      break;
    } catch (error) {
      if (!(error instanceof ObjectStoreUncertain)) throw error;
      if (attempt < 2) await clock.sleep(backoff);
    }
  }
  return current;
}
