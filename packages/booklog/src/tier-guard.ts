import { counter } from "@rastrata/telemetry";
import { assert } from "./assert.ts";
import { systemClock, type Clock } from "./clock.ts";
import { ObjectStoreError, ObjectStoreUncertain } from "./objectstore.ts";
import type {
  AcquireResult,
  AdoptResult,
  AdoptState,
  AppendInput,
  AppendResult,
  LogTier,
  RenewResult,
  SealManifest,
  SealResult,
  TierCapabilities,
  TierHead,
  TierPage,
} from "./tier.ts";

/** The tail is not being called: it failed again and again (a limit of the service reached, an outage), so
 * the caller is told at once, without a request, and the tail is given time before it is tried again.
 * Nothing was sent, so nothing can have been applied. It is an {@link ObjectStoreUncertain} so that every
 * caller that already copes with a tail that cannot be reached copes with this; the host shows a person
 * 'service limit reached, try again later'. */
export class TailUnavailableError extends ObjectStoreUncertain {
  /** How long until the tail is tried again, at the soonest. */
  readonly retryAfterMs: number;
  constructor(retryAfterMs: number, options: { readonly cause?: unknown } = {}) {
    super("The tail is not being called: it has been failing, and is being given time to recover");
    this.name = "TailUnavailableError";
    this.retryAfterMs = retryAfterMs;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

export type BreakerState = "closed" | "open" | "half-open";

export interface GuardOptions {
  /** Failures in a row that open the breaker (default 3). */
  readonly failureThreshold?: number;
  /** The wait after the breaker first opens (default 1 s); it doubles each time a probe fails. */
  readonly baseMs?: number;
  /** The longest wait (default 60 s). Each wait is drawn between half of its length and all of it, so
   * that pods which began failing together do not come back together. */
  readonly maxMs?: number;
  readonly clock?: Clock;
  /** A number in [0, 1) for the jitter (default `Math.random`). */
  readonly random?: () => number;
}

export interface GuardStatus {
  readonly state: BreakerState;
  /** Failures in a row, while the breaker is closed. */
  readonly failures: number;
  /** Milliseconds until the next call is let through, while it is open. */
  readonly retryInMs: number;
  /** Calls made to the tail, calls that failed, calls refused without being made, and the times the
   * breaker opened and closed, since the process began. */
  readonly calls: number;
  readonly failed: number;
  readonly rejected: number;
  readonly opened: number;
  readonly closed: number;
}

/** A call that left the tail unreached or unanswered: a failure of the service, not an answer. A
 * refusal of our credentials counts too, since a pod that is refused every time must not ask every time. */
const isFailure = (error: unknown): boolean =>
  error instanceof ObjectStoreUncertain ||
  (error instanceof ObjectStoreError && (error.status === 401 || error.status === 403));

/** A failure that applies to the whole tail service (bad credentials or account-wide quota 429)
 * rather than a single book's Durable Object timing out or erroring. */
const isGlobalFailure = (error: unknown): boolean =>
  (error instanceof ObjectStoreError && (error.status === 401 || error.status === 403)) ||
  (error instanceof ObjectStoreUncertain && error.status === 429);

interface Breaker {
  state: BreakerState;
  failures: number;
  opens: number;
  reopenAt: number;
}

const newBreaker = (): Breaker => ({ state: "closed", failures: 0, opens: 0, reopenAt: 0 });
const MAX_BOOK_BREAKERS = 512;

/** A circuit breaker in front of a remote tail.
 *
 * The tail is a service with limits (the daily requests of a plan, the rows a Durable Object may write)
 * and outages, and a pod that is refused must not ask again at the pace of its renewals and its
 * requests: that is a retry storm, and it spends the little of the allowance that is left.
 *
 * Per-book isolation: a single book's Durable Object stalling or returning 5xx trips only that
 * book's breaker so co-hosted tenants stay healthy. Account-wide refusals (401/403/429) or
 * simultaneous failures across multiple distinct books trip the pod-wide breaker to protect the
 * tail during real outages.
 *
 * After `failureThreshold` failures in a row the breaker opens, and every call (an append, a renewal,
 * a read, a seal) is refused at once with {@link TailUnavailableError} and without a request. After
 * a wait that doubles each time up to `maxMs`, with jitter, one call is let through as a probe; if
 * it is answered the breaker closes and everything goes on, and if it fails the breaker opens again
 * for twice as long. A call that was refused reached no one, and the guard never repeats a call
 * itself, so an append is never sent twice by it.
 *
 * What a caller is told. Whenever the breaker is open, a call that can simply be made again whatever
 * became of it (everything but an append) fails with {@link TailUnavailableError}, including the failure
 * that opened the breaker and a probe that failed, so that one thing is said however the call came to
 * fail. An append that was sent and failed keeps the error it failed with: it may have landed, and the
 * runtime must treat it as uncertain, not as refused. */
export class GuardedLogTier implements LogTier {
  readonly capabilities: TierCapabilities;
  readonly adopt?: (book: string, state: AdoptState) => Promise<AdoptResult>;
  readonly #inner: LogTier;
  readonly #threshold: number;
  readonly #baseMs: number;
  readonly #maxMs: number;
  readonly #clock: Clock;
  readonly #random: () => number;
  readonly #global: Breaker = newBreaker();
  readonly #books = new Map<string, Breaker>();
  readonly #failingBooks = new Set<string>();
  readonly #counts = { calls: 0, failed: 0, rejected: 0, opened: 0, closed: 0 };

  constructor(inner: LogTier, options: GuardOptions = {}) {
    this.#inner = inner;
    this.capabilities = inner.capabilities;
    if (inner.adopt) {
      const adopt = inner.adopt.bind(inner);
      this.adopt = (book, state) => this.#run(book, () => adopt(book, state), false);
    }
    const threshold = options.failureThreshold ?? 3;
    const baseMs = options.baseMs ?? 1000;
    const maxMs = options.maxMs ?? 60_000;
    assert(
      Number.isFinite(threshold) && threshold >= 1,
      "GuardedLogTier failureThreshold must be finite and >= 1",
    );
    assert(Number.isFinite(baseMs) && baseMs >= 1, "GuardedLogTier baseMs must be finite and >= 1");
    assert(Number.isFinite(maxMs) && maxMs >= 1, "GuardedLogTier maxMs must be finite and >= 1");
    this.#threshold = Math.max(1, threshold);
    this.#baseMs = Math.max(1, baseMs);
    this.#maxMs = Math.max(this.#baseMs, maxMs);
    this.#clock = options.clock ?? systemClock;
    this.#random = options.random ?? Math.random;
  }

  #statusOf(breaker: Breaker): GuardStatus {
    return {
      state: breaker.state,
      failures: breaker.failures,
      retryInMs: breaker.state === "open" ? Math.max(0, breaker.reopenAt - this.#clock.now()) : 0,
      ...this.#counts,
    };
  }

  /** Effective status for one book (global breaker if open/half-open, otherwise that book's breaker). */
  statusFor(book: string): GuardStatus {
    if (this.#global.state !== "closed") return this.#statusOf(this.#global);
    const entry = this.#books.get(book);
    return this.#statusOf(entry ?? this.#global);
  }

  status(): GuardStatus {
    if (this.#global.state !== "closed") return this.#statusOf(this.#global);
    let worst: Breaker | null = null;
    for (const entry of this.#books.values()) {
      if (entry.state === "open") {
        if (worst?.state !== "open" || entry.reopenAt < worst.reopenAt) worst = entry;
      } else if (entry.state === "half-open" && (!worst || worst.state === "closed")) {
        worst = entry;
      } else if (entry.failures > 0 && worst === null && this.#books.size === 1) {
        worst = entry;
      }
    }
    return this.#statusOf(worst ?? this.#global);
  }

  #bookBreaker(book: string, create: boolean): Breaker | null {
    const existing = this.#books.get(book);
    if (existing) {
      // Refresh LRU order.
      this.#books.delete(book);
      this.#books.set(book, existing);
      return existing;
    }
    if (!create) return null;
    if (this.#books.size >= MAX_BOOK_BREAKERS) {
      const oldest = this.#books.keys().next().value;
      if (oldest !== undefined) {
        this.#books.delete(oldest);
        this.#failingBooks.delete(oldest);
      }
    }
    const created = newBreaker();
    this.#books.set(book, created);
    return created;
  }

  /** The wait before the next probe: doubling, capped, drawn between half and all of it. */
  #wait(breaker: Breaker): number {
    const full = Math.min(this.#maxMs, this.#baseMs * 2 ** Math.min(breaker.opens - 1, 30));
    return Math.round(full * (0.5 + 0.5 * this.#random()));
  }

  /** Open for the next wait. Only a breaker that was closed counts as opening (a probe that fails
   * puts it back to waiting, longer). */
  #open(breaker: Breaker, wasClosed: boolean): void {
    breaker.opens += 1;
    breaker.state = "open";
    breaker.reopenAt = this.#clock.now() + this.#wait(breaker);
    if (!wasClosed) return;
    this.#counts.opened += 1;
    counter("tail.breaker").add(1, { breaker_event: "opened" });
  }

  #close(breaker: Breaker): void {
    breaker.state = "closed";
    breaker.failures = 0;
    breaker.opens = 0;
    this.#counts.closed += 1;
    counter("tail.breaker").add(1, { breaker_event: "closed" });
  }

  #gate(breaker: Breaker): "pass" | "probe" {
    if (breaker.state === "closed") return "pass";
    const now = this.#clock.now();
    if (breaker.state === "open" && now >= breaker.reopenAt) {
      breaker.state = "half-open";
      return "probe";
    }
    this.#counts.rejected += 1;
    counter("tail.breaker").add(1, { breaker_event: "rejected" });
    throw new TailUnavailableError(
      breaker.state === "open" ? Math.max(0, breaker.reopenAt - now) : this.#baseMs,
    );
  }

  async #run<T>(book: string, call: () => Promise<T>, repeatable = true): Promise<T> {
    const globalProbe = this.#gate(this.#global) === "probe";
    let bookProbe = false;
    let bookBreaker: Breaker | null = null;
    if (!globalProbe) {
      bookBreaker = this.#bookBreaker(book, false);
      if (bookBreaker) bookProbe = this.#gate(bookBreaker) === "probe";
    }
    this.#counts.calls += 1;
    try {
      const value = await call();
      this.#answered(book, globalProbe, bookProbe, bookBreaker);
      return value;
    } catch (error) {
      // Local JS programming errors (TypeError, RangeError, etc.) did not reach the tail: never
      // let them close a half-open breaker as if the remote service answered.
      if (error instanceof TypeError || error instanceof RangeError) {
        if (globalProbe) this.#open(this.#global, false);
        if (bookProbe && bookBreaker) this.#open(bookBreaker, false);
        throw error;
      }
      // Any error but a failure is an answer (the tail refused the request, which means it was reached).
      if (!isFailure(error)) {
        this.#answered(book, globalProbe, bookProbe, bookBreaker);
        throw error;
      }
      const opened = this.#failed(book, error, globalProbe, bookProbe, bookBreaker);
      if (repeatable && opened !== null)
        throw new TailUnavailableError(Math.max(0, opened.reopenAt - this.#clock.now()), {
          cause: error,
        });
      throw error;
    }
  }

  #answered(
    book: string,
    globalProbe: boolean,
    bookProbe: boolean,
    bookBreaker: Breaker | null,
  ): void {
    this.#failingBooks.delete(book);
    if (globalProbe) {
      this.#close(this.#global);
      this.#books.clear();
      this.#failingBooks.clear();
      return;
    }
    if (this.#global.state === "closed") this.#global.failures = 0;
    const entry = bookBreaker ?? this.#books.get(book) ?? null;
    if (bookProbe && entry) {
      this.#close(entry);
      this.#books.delete(book);
    } else if (entry && entry.state === "closed") {
      this.#books.delete(book);
    }
  }

  #failed(
    book: string,
    error: unknown,
    globalProbe: boolean,
    bookProbe: boolean,
    existingBook: Breaker | null,
  ): Breaker | null {
    this.#counts.failed += 1;
    if (globalProbe) {
      this.#open(this.#global, false);
      return this.#global;
    }
    if (bookProbe && existingBook) {
      this.#open(existingBook, false);
      return existingBook;
    }
    if (isGlobalFailure(error)) {
      if (this.#global.state === "closed") {
        this.#global.failures += 1;
        if (this.#global.failures >= this.#threshold) this.#open(this.#global, true);
      }
      return this.#global.state === "open" ? this.#global : null;
    }
    // Single-book uncertain failure (timeout / 5xx): isolate to that book's breaker, and only
    // escalate to the global breaker once multiple distinct books fail concurrently.
    const entry = existingBook ?? (this.#bookBreaker(book, true) as Breaker);
    this.#failingBooks.add(book);
    if (entry.state === "closed") {
      entry.failures += 1;
      if (entry.failures >= this.#threshold) this.#open(entry, true);
    }
    if (this.#failingBooks.size >= 2 && this.#global.state === "closed") {
      this.#global.failures += 1;
      if (this.#global.failures >= this.#threshold) this.#open(this.#global, true);
    }
    if (this.#global.state === "open") return this.#global;
    return entry.state === "open" ? entry : null;
  }

  head(book: string): Promise<TierHead> {
    return this.#run(book, () => this.#inner.head(book));
  }
  readFrom(book: string, seq: number, limit?: number): Promise<TierPage> {
    return this.#run(book, () => this.#inner.readFrom(book, seq, limit));
  }
  append(book: string, input: AppendInput): Promise<AppendResult> {
    return this.#run(book, () => this.#inner.append(book, input), false);
  }
  acquire(book: string, holder: string, ttlMs: number): Promise<AcquireResult> {
    return this.#run(book, () => this.#inner.acquire(book, holder, ttlMs));
  }
  renew(
    book: string,
    lease: { readonly holder: string; readonly fence: number },
    ttlMs: number,
  ): Promise<RenewResult> {
    return this.#run(book, () => this.#inner.renew(book, lease, ttlMs));
  }
  release(book: string, lease: { readonly holder: string; readonly fence: number }): Promise<void> {
    return this.#run(book, () => this.#inner.release(book, lease));
  }
  seal(
    book: string,
    input: { readonly upTo: number; readonly manifest: SealManifest },
  ): Promise<SealResult> {
    return this.#run(book, () => this.#inner.seal(book, input));
  }
}
