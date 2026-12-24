/** How a pod calls its two stores over HTTP (the tail and the bucket's gateway), so that a connection that has gone
 * dead while nothing was asked of it does not cost a person their page.
 *
 * What happened (2026-11-22, the founder's first visit of the day): the pods had asked their stores for nothing in
 * eight hours. The first call of the open that the visit began did not answer and was given up on after the three
 * seconds a call to the tail is allowed, and so was the first call of the check made behind the book's first answer:
 * each of the two took almost exactly 3,000 ms longer than it does (3.4 s for an open of 22 entries, 3,583 ms for a
 * check that took 603 ms on the other pod ten minutes later), the page took about ten seconds, and one of its reads
 * failed. The log of the pods said nothing of it, because nothing was written down about a call that was slow, so
 * which call it was is an inference from those two figures and not a record.
 *
 * So, here:
 *
 * - A call that can be made twice without harm (a read, a lease asked for or renewed: the tail gives the same holder
 *   the same lease) is hedged: if its answer has not begun after a short delay (default 500 ms), another try is sent
 *   in parallel on a connection of its own while the earlier try stays open, and whichever answers first wins (the
 *   other is cancelled). A dead connection costs that short delay instead of a full timeout, and a legitimately slow
 *   call is never killed prematurely.
 * - A call made after the stores were asked for nothing for a while goes on a connection of its own from the start:
 *   whatever is kept from before is not trusted with it.
 * - The stores are asked a question that costs nothing (`warm`) a few times a minute, so that the name, the route
 *   and a connection are in use when a person comes, and a connection that has died is found by a question nobody
 *   waits for. Store calls use their own isolated `Bun.FetchSession` pool (never shared with third-party `fetch()`
 *   calls); every ten minutes `keepWarm` flushes idle sockets in that pool before warming a fresh connection so a
 *   pod shed to a distant Anycast edge POP does not stay pinned there for hours.
 * - A call that was slow, was sent again or failed is written down in one line: what it was, and how long it took.
 *
 * A write to the log is never sent twice from here: what became of one that did not answer is found by the
 * protocol that owns it (runtime.ts). */

export interface SteadyCall {
  /** What is asked, for the log: "tail acquire", "bucket get". Never a key, a token or a book's content. */
  readonly what: string;
  /** Whether sending it a second time is the same as sending it once. */
  readonly repeatable: boolean;
  /** The whole time the call may take, its answer's body included, in milliseconds. */
  readonly timeoutMs: number;
}

export interface SteadyFetchOptions {
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** How long a repeatable call waits for its first try's answer to begin before hedging with a second try on a
   * fresh connection (default 500 ms; a call to either store answers in 30 to 120 ms). */
  readonly firstTryMs?: number;
  /** How long after the second try launches before hedging with a third try on another fresh connection
   * (default 2× `firstTryMs`, 1,000 ms). */
  readonly retryTryMs?: number;
  /** How many tries a repeatable call may make within `timeoutMs` (default 3: one initial try plus up to two
   * hedged fresh-connection tries). */
  readonly maxAttempts?: number;
  /** After this long with no answer from the stores, a call goes on a connection of its own (default 30,000 ms). */
  readonly quietMs?: number;
  /** A call that took this long is written down (default 750 ms). */
  readonly slowMs?: number;
  /** Keep-alive limits for this client's isolated `Bun.FetchSession` pool (default 120 s idle, 16 idle sockets). */
  readonly keepAlive?: { readonly idleTimeout?: number; readonly maxIdleSockets?: number };
  readonly now?: () => number;
  readonly log?: (line: string) => void;
}

export interface SteadyStats {
  /** Calls made, calls that were sent a second time, and calls that failed altogether. */
  readonly calls: number;
  readonly repeated: number;
  readonly failed: number;
  /** Calls that went on a connection of their own because the stores had been quiet. */
  readonly afterQuiet: number;
  /** The slowest call since the process began, in milliseconds, and what it was. */
  readonly slowestMs: number;
  readonly slowest: string | null;
}

export interface SteadyFetch {
  (url: string, init: RequestInit, call: SteadyCall): Promise<Response>;
  stats(): SteadyStats;
  /** Close idle connections in this client's isolated pool (in-flight calls finish; the pool stays usable). */
  close(): void;
}

/** The most lines a minute this writes: a store that is down is said, and not said three hundred times. */
const LINES_A_MINUTE = 20;

const hedgedLost = (): DOMException =>
  new DOMException("Another try answered first.", "AbortError");

interface DnsCounters {
  readonly misses: number;
  readonly inflight: number;
  readonly hits: number;
  readonly errors: number;
}

/** Bun's DNS cache counters, when running on Bun: lets a failed-call log tell an in-flight DNS stall from a TCP/TLS
 * timeout without ever naming a host or an address. */
function readDnsCounters(): DnsCounters | null {
  const stats = (
    globalThis as {
      Bun?: {
        dns?: {
          getCacheStats?: () => {
            cacheMisses: number;
            cacheHitsInflight: number;
            cacheHitsCompleted: number;
            errors: number;
          };
        };
      };
    }
  ).Bun?.dns?.getCacheStats?.();
  if (!stats) return null;
  return {
    misses: stats.cacheMisses,
    inflight: stats.cacheHitsInflight,
    hits: stats.cacheHitsCompleted,
    errors: stats.errors,
  };
}

function dnsDelta(before: DnsCounters | null, after: DnsCounters | null): string | null {
  if (!before || !after) return null;
  const misses = Math.max(0, after.misses - before.misses);
  const inflight = Math.max(0, after.inflight - before.inflight);
  const hits = Math.max(0, after.hits - before.hits);
  const errors = Math.max(0, after.errors - before.errors);
  return errors > 0
    ? `dns +${misses}m/+${inflight}i/+${hits}h/+${errors}e`
    : `dns +${misses}m/+${inflight}i/+${hits}h`;
}

export function steadyFetch(options: SteadyFetchOptions = {}): SteadyFetch {
  const session =
    !options.fetch && typeof globalThis.Bun?.FetchSession === "function"
      ? new Bun.FetchSession({
          keepAlive: {
            idleTimeout: options.keepAlive?.idleTimeout ?? 120,
            maxIdleSockets: options.keepAlive?.maxIdleSockets ?? 16,
          },
        })
      : null;
  let closeNext = false;
  const baseSend =
    options.fetch ??
    (session
      ? (url: string, init: RequestInit) => session.fetch(url, init)
      : (url: string, init: RequestInit) => fetch(url, init));
  const send = (url: string, init: RequestInit): Promise<Response> => {
    if (!closeNext) return baseSend(url, init);
    closeNext = false;
    const headers = new Headers(init.headers);
    if (!headers.has("connection")) headers.set("connection", "close");
    return baseSend(url, { ...init, headers });
  };
  const close = (): void => {
    if (session) session.close();
    else closeNext = true;
  };
  const firstTryMs = options.firstTryMs ?? 500;
  const retryTryMs = options.retryTryMs ?? Math.round(firstTryMs * 2);
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const quietMs = options.quietMs ?? 30_000;
  const slowMs = options.slowMs ?? 750;
  const now = options.now ?? (() => performance.now());
  const log = options.log ?? (() => {});
  const stats = {
    calls: 0,
    repeated: 0,
    failed: 0,
    afterQuiet: 0,
    slowestMs: 0,
    slowest: null as string | null,
  };
  let lastAnswer: number | null = null;
  let minute = 0;
  let lines = 0;
  let unsaid = 0;
  const say = (line: string): void => {
    const at = Math.floor(now() / 60_000);
    if (at !== minute) {
      if (unsaid > 0) log(`store: ${unsaid} more slow or failed calls in that minute`);
      minute = at;
      lines = 0;
      unsaid = 0;
    }
    if (lines >= LINES_A_MINUTE) {
      unsaid += 1;
      return;
    }
    lines += 1;
    log(line);
  };

  const call = async (url: string, init: RequestInit, asked: SteadyCall): Promise<Response> => {
    stats.calls += 1;
    const began = now();
    const dnsBefore = options.fetch ? null : readDnsCounters();
    const quiet = lastAnswer === null ? false : began - lastAnswer > quietMs;
    if (quiet) stats.afterQuiet += 1;
    const wholeSignal = AbortSignal.timeout(asked.timeoutMs);
    const done = (response: Response, winnerIndex: number, timing: readonly number[]): Response => {
      const took = now() - began;
      lastAnswer = now();
      if (took > stats.slowestMs) {
        stats.slowestMs = Math.round(took);
        stats.slowest = asked.what;
      }
      if (winnerIndex === 1) {
        // A fresh connection beat the stalled pooled try: flush any remaining stale idle sockets in the pool.
        session?.close();
        say(
          `store: ${asked.what} did not answer in ${Math.round(Math.min(firstTryMs, asked.timeoutMs))} ms and was sent again on a new connection, answered in ${Math.round(took)} ms in all`,
        );
      } else if (winnerIndex > 1) {
        session?.close();
        say(
          `store: ${asked.what} did not answer on ${winnerIndex} tries and was sent again on a new connection, answered in ${Math.round(took)} ms in all (${timing.join("+")} ms)`,
        );
      } else if (took >= slowMs) say(`store: ${asked.what} answered in ${Math.round(took)} ms`);
      return response;
    };

    const canHedge = asked.repeatable && !(init.body instanceof ReadableStream);
    const limit = canHedge ? maxAttempts : 1;
    if (limit === 1) {
      const signals = init.signal ? [init.signal, wholeSignal] : [wholeSignal];
      try {
        const response = await send(url, {
          ...init,
          signal: AbortSignal.any(signals),
          ...(quiet ? { keepalive: false } : {}),
        });
        return done(response, 0, [Math.round(now() - began)]);
      } catch (error) {
        stats.failed += 1;
        say(`store: ${asked.what} failed after ${Math.round(now() - began)} ms (${kindOf(error)})`);
        throw error;
      }
    }

    return new Promise<Response>((resolve, reject) => {
      let settled = false;
      let launched = 0;
      let inFlight = 0;
      let hedgeTimer: ReturnType<typeof setTimeout> | null = null;
      let lastError: unknown;
      const controllers: AbortController[] = [];
      const startedAt: number[] = [];
      const endedMs: (number | undefined)[] = [];

      const clearHedge = (): void => {
        if (hedgeTimer !== null) {
          clearTimeout(hedgeTimer);
          hedgeTimer = null;
        }
      };

      const snapshotTimings = (): number[] =>
        startedAt.map((start, idx) => endedMs[idx] ?? Math.max(0, Math.round(now() - start)));

      const scheduleNext = (): void => {
        clearHedge();
        if (settled || launched >= limit) return;
        const delay = launched === 1 ? firstTryMs : retryTryMs;
        const remaining = asked.timeoutMs - (now() - began);
        if (delay >= remaining) return;
        hedgeTimer = setTimeout(() => {
          hedgeTimer = null;
          if (settled || launched >= limit) return;
          if (wholeSignal.aborted || init.signal?.aborted || now() - began >= asked.timeoutMs)
            return;
          launch();
        }, delay);
      };

      const launch = (): void => {
        const index = launched;
        launched += 1;
        inFlight += 1;
        if (launched === 2) stats.repeated += 1;
        const tryStarted = now();
        startedAt.push(tryStarted);
        endedMs.push(undefined);
        const own = index > 0 || quiet;
        const ctrl = new AbortController();
        controllers.push(ctrl);
        const signals = init.signal
          ? [init.signal, ctrl.signal, wholeSignal]
          : [ctrl.signal, wholeSignal];
        scheduleNext();
        Promise.resolve()
          .then(() =>
            send(url, {
              ...init,
              signal: AbortSignal.any(signals),
              // A connection of its own: not one that was kept from an earlier call, and not kept for a later one.
              ...(own ? { keepalive: false } : {}),
            }),
          )
          .then(
            (response) => {
              inFlight -= 1;
              if (settled) {
                void response.body?.cancel().catch(() => {});
                return;
              }
              settled = true;
              clearHedge();
              endedMs[index] = Math.max(0, Math.round(now() - tryStarted));
              for (let j = 0; j < controllers.length; j += 1) {
                if (j !== index) controllers[j]?.abort(hedgedLost());
              }
              resolve(done(response, index, snapshotTimings()));
            },
            (error) => {
              inFlight -= 1;
              if (settled) return;
              endedMs[index] = Math.max(0, Math.round(now() - tryStarted));
              lastError = error;
              if (inFlight > 0) return;
              if (
                launched < limit &&
                !wholeSignal.aborted &&
                !init.signal?.aborted &&
                now() - began < asked.timeoutMs
              ) {
                launch();
                return;
              }
              settled = true;
              clearHedge();
              stats.failed += 1;
              const took = Math.round(now() - began);
              const tries = launched;
              if (tries === 1) {
                say(`store: ${asked.what} failed after ${took} ms (${kindOf(lastError)})`);
              } else {
                const dns = options.fetch ? null : dnsDelta(dnsBefore, readDnsCounters());
                const parts = [`${snapshotTimings().join("+")} ms`, ...(dns ? [dns] : [])];
                const count = tries === 2 ? "twice" : `${tries} times`;
                say(
                  `store: ${asked.what} failed ${count}, after ${took} ms (${kindOf(lastError)}; ${parts.join(", ")})`,
                );
              }
              reject(lastError);
            },
          );
      };

      launch();
    });
  };
  return Object.assign(call, { stats: (): SteadyStats => ({ ...stats }), close });
}

/** What kind of failure it was, in a word: never the message, which can name an address. */
function kindOf(error: unknown): string {
  const named = error as { name?: unknown; code?: unknown } | null;
  if (named?.name === "TimeoutError" || named?.name === "AbortError") return "no answer in time";
  return String(named?.code ?? named?.name ?? "error").slice(0, 40);
}

export interface WarmerOptions {
  readonly steady: SteadyFetch;
  /** The addresses to ask: the `/health` of each store's service, which costs it nothing and is answered to anyone. */
  readonly urls: readonly string[];
  /** How often, in milliseconds (default 20,000). */
  readonly everyMs?: number;
  /** How often one warm ping asks the server to close the pooled connection after answering so a pod shed to a
   * distant Anycast edge POP does not stay pinned there for hours (default 600,000 ms, ten minutes; 0 disables). */
  readonly rotateEveryMs?: number;
}

/** Ask the stores a question that costs nothing, now and every few seconds until stopped. Never throws, and does
 * not keep the process alive. Returns the way to stop it. */
export function keepWarm(options: WarmerOptions): () => void {
  const urls = [...new Set(options.urls)];
  if (urls.length === 0) return () => {};
  const everyMs = Math.max(1000, options.everyMs ?? 20_000);
  const rotateEveryMs = options.rotateEveryMs ?? 600_000;
  const rotateEveryTicks = rotateEveryMs > 0 ? Math.max(1, Math.round(rotateEveryMs / everyMs)) : 0;
  let ticks = 0;
  const ask = (): void => {
    ticks += 1;
    const rotate = rotateEveryTicks > 0 && ticks % rotateEveryTicks === 0;
    if (rotate) options.steady.close();
    const init: RequestInit = { method: "GET", redirect: "error" };
    for (const url of urls)
      void options
        .steady(url, init, { what: "warm", repeatable: true, timeoutMs: 5000 })
        .then((response) => response.body?.cancel())
        .catch(() => {});
  };
  const timer = setInterval(ask, everyMs);
  (timer as { unref?: () => void }).unref?.();
  return () => clearInterval(timer);
}
