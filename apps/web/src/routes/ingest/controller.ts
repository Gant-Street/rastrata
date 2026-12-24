import type {
  AccountList,
  InboxActionReport,
  InboxListInput,
} from "@rastrata/application/client-contracts";
import type {
  AcceptMode,
  AccountOption as InboxAccountOption,
  InboxActionNote,
  InboxActions,
  InboxCountsView,
  InboxDetailView,
  InboxEntryView,
  InboxFilterState,
  InboxItemView,
  InboxMatchQuery,
  InboxPendingView,
  InboxProgress,
  InboxSourceView,
  InboxTab,
  InboxTarget,
} from "@rastrata/ui/ingest/types";
import { accountOptions } from "@rastrata/ui";
import {
  type FailedRowFacts,
  failureSummary,
  type InboxFailure,
} from "@rastrata/ui/ingest/failures";
import { words } from "@rastrata/ui/ingest/words";
import { plainCause } from "@rastrata/ui/problem-words";
import { batch, createEffect, createSignal, on, onCleanup, onMount } from "solid-js";
import { ApplicationRequestError, BrowserApplicationClient } from "../../application-client";
import { onChanged, same, settled } from "../../held";
import { restoreDrafts, undoLines, type UndoSummary } from "../entries/undo";
import { addressFor, addressForTab, scopedCounts, serverFilter, viewFromAddress } from "./view";

/** The workflow key every For review write is retained under. One write is pending at a time: a lost
 * reply is resumed under its original identity, never replaced. */
const WORKFLOW = "inbox:action";
const PAGE_SIZE = 50;
/** The transactions "Accept N" counts and accepts: those whose suggestion a rule, a payee's category or a
 * match made (an entry already in the books, a transfer between your own accounts, a payout).
 * A guess learned from history waits on its own row. */
export const SUGGESTED = { hasProposal: true, suggestedBy: "rule_or_match" } as const;
/** Quietly check for newly synced pending or settled transactions while Transactions stays open. */
const LIVE_REFRESH_MS = 60_000;
/** Transactions per call: drafting is quick, posting goes through the ledger and is not. A call is one entry of the log, which the hosted tail holds to a megabyte as stored: accepting a payout
 * of Stripe's comes to about three kilobytes of it, so a hundred leave room to spare. */
const STEP = {
  accept: 100,
  categorize: 100,
  exclude: 500,
  restore: 200,
  post: 25,
  match: 1,
} as const;
const zero: InboxCountsView = {
  total: 0,
  new: 0,
  proposed: 0,
  drafted: 0,
  posted: 0,
  excluded: 0,
  toReview: 0,
  covered: 0,
  postable: 0,
  beforeCutover: 0,
};

type Verb = "accept" | "categorize" | "exclude" | "restore" | "post" | "match";
type Choice = {
  accountId?: string;
  splits?: readonly { accountId: string; amount: string }[];
  narration?: string;
  workpaper?: string;
  externalRef?: string;
  taxTag?:
    | "de_minimis_safe_harbor"
    | "mixed_use"
    | "owner_draw"
    | "owner_contribution"
    | "reportable_1099"
    | "non_deductible";
  businessPct?: number;
  attachments?: readonly {
    sha256: string;
    kind: "receipt" | "invoice" | "check_image" | "contract" | "other";
    filename?: string;
    summary?: string;
  }[];
  allowDuplicate?: boolean;
};

const chunks = <T>(items: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let at = 0; at < items.length; at += size) out.push(items.slice(at, at + size));
  return out;
};

/** What an action that recorded transactions needs to be told: whether they were posted to the books or only
 * saved as drafts, which ones, and how many. Both can be taken back (a draft returns to For review; a posted
 * entry is reversed, with a linked entry). */
export interface RecordedResult {
  /** Posted to the books, saved as drafts, or linked to entries already in the books (a match books
   * nothing new). */
  readonly kind: "posted" | "saved" | "matched" | "excluded";
  readonly ids: readonly string[];
  readonly count: number;
}

export interface InboxOptions {
  /** What accepting does. Read before every action: the setting is the book's. */
  acceptMode?: () => AcceptMode;
  /** Resolves once the book's settings have been read, so a click before the first read is not decided
   * by the default. */
  settingsReady?: () => Promise<void>;
  /** What the owner chose, as the service says it now: asked of it beside the first call of an Accept, so that the choice that decides what is done with what is accepted is not one the
   * page held. Used in place of `settingsReady` where it is given. */
  settingsNow?: () => Promise<void>;
  /** Told when an action recorded transactions cleanly, so the page can say so (with Undo). Without it
   * the controller says it itself, as a note. */
  onDone?: (result: RecordedResult) => void;
}

/** Everything the For review view of Transactions needs, kept apart from how it looks. It loads a page at a time (the
 * service filters, sorts and counts, so 2,000 transactions cost the same as 50), keeps what is ticked,
 * and does every piece of work through retained writes: a bulk action is a series of bounded calls with
 * visible progress that can be stopped between steps, and a reply that is lost is resumed, never
 * repeated under a new identity. Accepting records the transaction (the same accept and post the
 * terminal has, one after the other, for exactly the same ids) unless the book is set to keep drafts.
 * Nothing it shows is a guess: while a change is being confirmed the figures say so. */
const toInboxAccounts = (chart: AccountList): readonly InboxAccountOption[] =>
  accountOptions(chart.accounts).map((option, index) => ({
    ...option,
    role: chart.accounts[index]?.role,
  }));

const isUnfiltered = (filters: InboxFilterState): boolean =>
  filters.text === "" &&
  filters.from === "" &&
  filters.to === "" &&
  filters.source === "" &&
  filters.account === "" &&
  filters.coveredBy === "" &&
  filters.direction === "" &&
  filters.minAmount === "" &&
  filters.maxAmount === "" &&
  filters.suggestion === "";

export function createInbox(options: InboxOptions = {}) {
  const client = new BrowserApplicationClient(window.localStorage);
  const view = viewFromAddress(window.location.search);
  // What "Accept N" counts and takes: suggestions from rules, payees and matches. A guess waits on its row.
  const suggestionsInput = (filterState: InboxFilterState): InboxListInput => ({
    filter: { ...serverFilter("review", filterState), ...SUGGESTED },
    pageSize: 1,
  });

  // Synchronously hydrate Frame 0 from held memory so returning to Transactions (or arriving from
  // Home when caught up or after hover-prefetch) paints whole immediately with zero 0px blank gap
  // and zero delayed skeleton flash, while confirming quietly behind it.
  const initialInput: InboxListInput = {
    filter: serverFilter(view.tab, view.filters),
    sort: view.filters.sort,
    page: 1,
    pageSize: PAGE_SIZE,
  };
  const cachedList = client.peek("inbox.list", initialInput);
  const cachedSummary = client.peek("inbox.summary", {});
  const cachedAccounts = client.peek("accounts.list", {});
  const caughtUpFromSummary =
    cachedList === undefined &&
    view.tab === "review" &&
    isUnfiltered(view.filters) &&
    cachedSummary !== undefined &&
    cachedSummary.counts.toReview === 0 &&
    (cachedSummary.counts.pending ?? 0) === 0;
  const initialReady = cachedList !== undefined || caughtUpFromSummary;
  const initialItems = (cachedList?.items ?? []) as readonly InboxItemView[];
  const initialPending = (cachedList?.pending ?? []) as readonly InboxPendingView[];
  const initialMatching = cachedList?.count ?? 0;
  const initialCounts: InboxCountsView = cachedList
    ? { ...zero, ...cachedList.counts }
    : caughtUpFromSummary
      ? { ...zero, ...cachedSummary.counts }
      : zero;
  const cachedSuggestions =
    view.tab === "review" && view.filters.coveredBy === ""
      ? initialMatching === 0 && initialReady
        ? 0
        : client.peek("inbox.list", suggestionsInput(view.filters))?.count
      : 0;

  const [tab, setTabSignal] = createSignal<InboxTab>(view.tab);
  const [filters, setFiltersSignal] = createSignal<InboxFilterState>(view.filters);
  const [page, setPageSignal] = createSignal(1);
  const [state, setState] = createSignal<"loading" | "ready" | "error">(
    initialReady ? "ready" : "loading",
  );
  const [refreshing, setRefreshing] = createSignal(false);
  const [items, setItems] = createSignal<readonly InboxItemView[]>(initialItems);
  const [pending, setPending] = createSignal<readonly InboxPendingView[]>(initialPending);
  const [matching, setMatching] = createSignal(initialMatching);
  const [suggestions, setSuggestions] = createSignal(cachedSuggestions ?? 0);
  const [counts, setCounts] = createSignal<InboxCountsView>(initialCounts);
  const [sources, setSources] = createSignal<readonly InboxSourceView[]>(
    (cachedSummary?.sources ?? []) as readonly InboxSourceView[],
  );
  const [accounts, setAccounts] = createSignal<readonly InboxAccountOption[]>(
    cachedAccounts ? toInboxAccounts(cachedAccounts) : [],
  );
  // A transaction named in the address is open from the first paint, not after the first read.
  const wanted = new URLSearchParams(window.location.search).get("item");
  const [activeId, setActiveId] = createSignal<string | null>(
    wanted ?? initialItems[0]?.id ?? null,
  );
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set());
  const [allMatching, setAllMatching] = createSignal(false);
  const [detail, setDetail] = createSignal<{
    state: "none" | "loading" | "error" | "ready";
    value?: InboxDetailView;
  }>({ state: "none" });
  const [busy, setBusy] = createSignal(false);
  const [progress, setProgress] = createSignal<InboxProgress | null>(null);
  const [note, setNote] = createSignal<InboxActionNote | null>(null);
  const [uncertain, setUncertain] = createSignal(false);
  /** The transactions the last action could not do, when the person asked to see just them; null shows
   * the list as the tab and the filters say. */
  const [only, setOnly] = createSignal<readonly string[] | null>(null);

  let generation = 0;
  let detailGeneration = 0;
  /** A transaction named in the address stays open until the person chooses another one. */
  let pinned: string | null = wanted;
  let stopped = false;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let detailTimer: ReturnType<typeof setTimeout> | undefined;
  let confirming = false;
  let confirmAgain = false;
  let gone = false;
  onCleanup(() => {
    gone = true;
    clearTimeout(searchTimer);
    clearTimeout(detailTimer);
  });

  const input = (): InboxListInput => ({
    filter: serverFilter(tab(), filters()),
    sort: filters().sort,
    page: page(),
    pageSize: PAGE_SIZE,
  });

  /** How many suggestions are ready in what the list shows: the number on "Accept N suggested". Asked
   * of the service with the same filter, so it is exactly what accepting would act on. */
  async function loadSuggestions(mine: number) {
    // Narrowed to what needs a category, nothing shown has a suggestion to accept.
    if (tab() !== "review" || filters().coveredBy !== "" || filters().suggestion === "needs") {
      setSuggestions(0);
      return;
    }
    try {
      const result = await client.read("inbox.list", suggestionsInput(filters()));
      if (mine === generation) setSuggestions(result.count);
    } catch {
      if (mine === generation) setSuggestions(0);
    }
  }

  /** The transactions the last action could not do, a page at a time, each read as it is now. One that
   * is no longer there is left out. */
  async function loadOnly(ids: readonly string[], silent: boolean) {
    const mine = ++generation;
    if (!silent) setRefreshing(true);
    try {
      const shown = ids.slice((page() - 1) * PAGE_SIZE, page() * PAGE_SIZE);
      const found = await Promise.all(
        shown.map((itemId) =>
          client.read("inbox.get", { itemId }).then(
            (detail) => detail.item as InboxItemView,
            (cause: unknown) => {
              if (cause instanceof ApplicationRequestError && cause.code === "item_not_found")
                return null;
              throw cause;
            },
          ),
        ),
      );
      if (mine !== generation) return;
      const last = Math.max(1, Math.ceil(ids.length / PAGE_SIZE));
      if (page() > last) {
        setPageSignal(last);
        return loadOnly(ids, silent);
      }
      const rows = found.filter((row): row is InboxItemView => row !== null);
      batch(() => {
        if (!same(rows, items())) setItems(rows);
        setPending([]);
        setMatching(ids.length);
        setSuggestions(0);
        setState("ready");
      });
      const current = activeId();
      if (!current || (pinned === null && !rows.some((row) => row.id === current)))
        setActiveId(rows[0]?.id ?? null);
    } catch {
      if (mine !== generation) return;
      setNote({
        tone: "problem",
        title: words.results.refreshFailedTitle,
        lines: [words.results.refreshFailedBody],
      });
    } finally {
      if (mine === generation) setRefreshing(false);
    }
  }

  async function load(silent = false) {
    const failedOnly = only();
    if (failedOnly !== null) return loadOnly(failedOnly, silent);
    const mine = ++generation;
    const req = input();
    const askSuggestions = tab() === "review" && filters().coveredBy === "";
    if (!silent) setRefreshing(true);
    try {
      // Skip the parallel `hasProposal: true` RPC when we already know nothing awaits review,
      // and only ask for it if the returned page turns out to hold items.
      const skipSuggestionsUpfront =
        !askSuggestions || (counts().toReview === 0 && isUnfiltered(filters()));
      const result = skipSuggestionsUpfront
        ? await client.read("inbox.list", req)
        : (await Promise.all([client.read("inbox.list", req), loadSuggestions(mine)]))[0];
      if (mine !== generation) return;
      if (skipSuggestionsUpfront) {
        if (askSuggestions && result.count > 0) void loadSuggestions(mine);
        else setSuggestions(0);
      }
      const last = Math.max(1, Math.ceil(result.count / PAGE_SIZE));
      if (page() > last) {
        setPageSignal(last);
        return load(silent);
      }
      const nextPending = (result.pending ?? []) as readonly InboxPendingView[];
      batch(() => {
        if (!same(result.items, items())) setItems(result.items as readonly InboxItemView[]);
        if (!same(nextPending, pending())) setPending(nextPending);
        setMatching(result.count);
        const nextCounts = { ...zero, ...result.counts };
        if (!same(nextCounts, counts())) setCounts(nextCounts);
        setState("ready");
      });
      const current = activeId();
      if (!current || (pinned === null && !result.items.some((item) => item.id === current)))
        setActiveId(result.items[0]?.id ?? null);
    } catch (cause) {
      if (mine !== generation) return;
      if (cause instanceof ApplicationRequestError && cause.code === "book_not_configured") {
        batch(() => {
          setItems([]);
          setPending([]);
          setMatching(0);
          setCounts(zero);
          setState("ready");
          setNote({
            tone: "attention",
            title: words.results.setupTitle,
            lines: [words.results.setupBody],
          });
        });
        return;
      }
      if (items().length === 0 && pending().length === 0) setState("error");
      else
        setNote({
          tone: "problem",
          title: words.results.refreshFailedTitle,
          lines: [words.results.refreshFailedBody],
        });
    } finally {
      if (mine === generation) setRefreshing(false);
    }
  }

  async function loadSides() {
    try {
      const [summary, chart] = await Promise.all([
        client.read("inbox.summary", {}),
        client.read("accounts.list", {}),
      ]);
      const nextSources = summary.sources as readonly InboxSourceView[];
      const nextAccounts = toInboxAccounts(chart);
      batch(() => {
        if (!same(nextSources, sources())) setSources(nextSources);
        if (!same(nextAccounts, accounts())) setAccounts(nextAccounts);
      });
    } catch {
      // The list itself reports failures; without accounts the pickers are simply empty.
    }
  }

  async function confirmHeld(): Promise<void> {
    if (confirming) {
      confirmAgain = true;
      return;
    }
    confirming = true;
    try {
      do {
        confirmAgain = false;
        await settled();
        if (gone || busy()) return;
        await Promise.all([load(true), loadSides()]);
      } while (confirmAgain && !gone);
    } finally {
      confirming = false;
    }
  }
  onCleanup(
    onChanged(() => {
      if (!gone && !busy()) void confirmHeld();
    }),
  );

  function previewDetailOf(item: InboxItemView): InboxDetailView {
    return {
      item,
      proposals: item.suggestion
        ? [
            {
              id: item.suggestion.proposalId,
              proposer: item.suggestion.proposer,
              kind: item.suggestion.kind,
              confidence: item.suggestion.confidence,
              reasons: [item.suggestion.reason],
              ...(item.suggestion.legs ? { legs: item.suggestion.legs } : {}),
              ...(item.suggestion.entry
                ? { matchJournalId: item.suggestion.entry.journalId, entry: item.suggestion.entry }
                : {}),
            },
          ]
        : [],
      proposalProblems: [],
      provenance: {
        batchId: item.batchId,
        provider: item.line.provider,
        accountKey: item.line.accountKey,
        rawIndex: item.line.rawIndex,
        rawSha256: "",
        rawMediaType: "",
        rawSize: 0,
        fetchedAt: item.ingestedAt,
        submittedAt: item.ingestedAt,
        evidenceReference: "",
        sourceEventId: "",
      },
      history: [],
    };
  }

  async function loadDetail(id: string | null) {
    const mine = ++detailGeneration;
    if (!id) {
      setDetail({ state: "none" });
      return;
    }
    const peeked = client.peek?.("inbox.get", { itemId: id }) as InboxDetailView | undefined;
    if (peeked !== undefined) {
      setDetail({ state: "ready", value: peeked });
    } else {
      const row = items().find((candidate) => candidate.id === id);
      if (row) {
        setDetail((current) =>
          current.value?.item.id === id ? current : { state: "ready", value: previewDetailOf(row) },
        );
      } else {
        setDetail((current) => (current.value?.item.id === id ? current : { state: "loading" }));
      }
    }
    try {
      const value = (await client.read("inbox.get", { itemId: id })) as unknown as InboxDetailView;
      if (mine === detailGeneration) setDetail({ state: "ready", value });
    } catch {
      if (mine === detailGeneration && detail().value?.item.id !== id) {
        setDetail({ state: "error" });
      }
    }
  }

  const reload = async () => {
    await Promise.all([load(), loadSides()]);
    await loadDetail(activeId());
  };

  /** What changes the list on the server. */
  const serverKey = (value: InboxFilterState) =>
    JSON.stringify(serverFilter(tab(), value)) + value.sort;

  const clearSelection = () => {
    setSelected(new Set<string>());
    setAllMatching(false);
  };

  /** Apply a synchronously peeked view from `held` before confirming quietly behind it. */
  const loadFromHeldOrFetch = () => {
    if (only() !== null) {
      void load();
      return;
    }
    const peeked = client.peek("inbox.list", input());
    if (peeked !== undefined) {
      const nextCounts = { ...zero, ...peeked.counts };
      const peekedSuggestions =
        tab() === "review" && filters().coveredBy === ""
          ? peeked.count === 0
            ? 0
            : client.peek("inbox.list", suggestionsInput(filters()))?.count
          : 0;
      const nextPending = (peeked.pending ?? []) as readonly InboxPendingView[];
      batch(() => {
        if (!same(peeked.items, items())) setItems(peeked.items as readonly InboxItemView[]);
        if (!same(nextPending, pending())) setPending(nextPending);
        setMatching(peeked.count);
        if (!same(nextCounts, counts())) setCounts(nextCounts);
        if (peekedSuggestions !== undefined) setSuggestions(peekedSuggestions);
        setState("ready");
      });
      void load(true);
    } else {
      void load();
    }
  };

  // Changing what is listed starts again from the first page with nothing ticked.
  createEffect(
    on(
      [tab, () => serverKey(filters())],
      () => {
        clearSelection();
        setPageSignal(1);
        setOnly(null);
        loadFromHeldOrFetch();
      },
      { defer: true },
    ),
  );
  createEffect(
    on(
      page,
      () => {
        clearSelection();
        loadFromHeldOrFetch();
      },
      { defer: true },
    ),
  );
  createEffect(
    on(
      activeId,
      (id) => {
        clearTimeout(detailTimer);
        if (!id) {
          void loadDetail(null);
          return;
        }
        // Paint immediately on Frame 0 from held detail or the already-loaded row; coalesce rapid
        // j/k key repeat over 25 ms before hitting the server.
        const peeked = client.peek?.("inbox.get", { itemId: id }) as InboxDetailView | undefined;
        if (peeked !== undefined) {
          setDetail({ state: "ready", value: peeked });
        } else {
          const row = items().find((candidate) => candidate.id === id);
          if (row) {
            setDetail((current) =>
              current.value?.item.id === id
                ? current
                : { state: "ready", value: previewDetailOf(row) },
            );
          }
        }
        detailTimer = setTimeout(() => void loadDetail(id), 25);
      },
      { defer: true },
    ),
  );

  onMount(() => {
    try {
      if (client.pending(WORKFLOW)) setUncertain(true);
    } catch {
      setUncertain(true);
    }
    void Promise.all([load(initialReady), loadSides()]).then(() => {
      if (wanted) void loadDetail(wanted);
    });
    const liveTimer = setInterval(() => {
      if (!gone && !busy() && document.visibilityState === "visible") void confirmHeld();
    }, LIVE_REFRESH_MS);
    onCleanup(() => clearInterval(liveTimer));
  });

  const setFilters = (patch: Partial<InboxFilterState>) => {
    const next = { ...filters(), ...patch };
    if ("text" in patch && Object.keys(patch).length === 1) {
      // Typing: show the text at once, ask the service after a pause.
      setTyped(next);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => setFiltersSignal(next), 250);
    } else {
      clearTimeout(searchTimer);
      setTyped(null);
      setFiltersSignal(next);
      if ("account" in patch) rememberAccount(next.account);
    }
  };
  const [typed, setTyped] = createSignal<InboxFilterState | null>(null);
  createEffect(on(filters, () => setTyped(null), { defer: true }));

  /** The chosen account is in the address, so a reload or a link keeps it. */
  function rememberAccount(account: string) {
    const url = new URL(window.location.href);
    // The entry's state is the router's (which entry of the history this is): it is kept.
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${addressFor(url.search, account)}`,
    );
  }

  /** So is the view: what is ready to post and what was set aside each have an address of their own. */
  function rememberTab(value: InboxTab) {
    const url = new URL(window.location.href);
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${addressForTab(url.search, value)}`,
    );
  }

  // ---- Actions ----------------------------------------------------------------------------------

  const selectionOf = (target: InboxTarget, suggestionsOnly: boolean) =>
    target.kind === "items"
      ? { itemIds: [...target.ids] }
      : {
          filter: {
            ...serverFilter(tab(), filters()),
            ...(suggestionsOnly ? SUGGESTED : {}),
          },
          expectedCount: target.count,
        };

  /** A call that failed as a whole, said in the app's words; the service's own text only for a failure
   * the app has no words for, in the note's quiet Details fold. */
  const failedNote = (cause: unknown): InboxActionNote => {
    const plain = plainCause(cause, words.results.failedBody);
    return {
      tone: "problem",
      title: words.results.failedTitle,
      lines: [plain.text],
      ...(plain.raw ? { raw: [plain.raw] } : {}),
    };
  };

  /** Post the transactions an action has just drafted, a step at a time. What it returns is exactly what
   * the service confirmed: the ones posted, and the ones the ledger refused with its reason. */
  async function postDrafted(ids: readonly string[]) {
    const posted: string[] = [];
    const refused: InboxFailure[] = [];
    for (const group of chunks(ids, STEP.post)) {
      const report = (await client.write(
        "inbox.post",
        { itemIds: group },
        WORKFLOW,
      )) as InboxActionReport;
      for (const result of report.results) {
        if (result.outcome === "applied") posted.push(result.itemId);
        else refused.push(result);
      }
    }
    return { posted, refused };
  }

  /** Take these rows out of the list the person is looking at, and out of the number that says how many it holds. What a click shows must not wait for the network (docs/reference/program/
   * performance.md): the rows an action is for leave at once and the service is told behind it. What it does not do comes back, with the reason, when the list is read again at the end. */
  function leave(ids: readonly string[]): void {
    const gone = new Set(ids);
    const here = items().filter((item) => gone.has(item.id)).length;
    if (here === 0) return;
    setItems((previous) => previous.filter((item) => !gone.has(item.id)));
    setMatching((count) => Math.max(0, count - here));
    setSelected((previous) => new Set([...previous].filter((id) => !gone.has(id))));
  }

  /** `chosen` is the category a person chose on a transaction's own row, by the transaction's id (accept
   * only): those are categorized first, a call for each category, and the rest of the target is then
   * accepted, so every row is booked as it reads and the whole is one action with one result. Each of them
   * belongs to the target. */
  async function run(
    verb: Verb,
    target: InboxTarget,
    extra: Record<string, unknown>,
    suggestionsOnly = false,
    chosen: ReadonlyMap<string, string> = new Map(),
  ) {
    if (busy()) return;
    // Every match, while the list shows just the transactions that could not be done, is those.
    const failedOnly = only();
    if (target.kind === "matching" && failedOnly !== null)
      target = { kind: "items", ids: [...failedOnly] };
    setBusy(true);
    setNote(null);
    stopped = false;
    // What the page knows of each row before any leave: the date and currency a reason is said with.
    const known = new Map<string, FailedRowFacts>(
      items().map((item) => [item.id, { date: item.line.date, currency: item.line.currency }]),
    );
    const optimisticSnapshot =
      target.kind === "items"
        ? { items: items(), matching: matching(), selected: selected() }
        : null;
    if (target.kind === "items") leave(target.ids);
    // Accepting and categorizing record the transaction, unless the book is set to keep drafts. The same
    // two calls the terminal has (accept, then post), for exactly the ids the first one drafted. What the owner chose is asked of the service now, beside the first call and not before it (the
    // click already costs that round trip), and is what decides: not what the page held when it opened.
    const choice = Promise.resolve(
      verb === "accept" || verb === "categorize"
        ? (options.settingsNow ?? options.settingsReady)?.()
        : options.settingsReady?.(),
    ).catch(() => undefined);
    const posts = async (): Promise<boolean> => {
      if (verb !== "accept" && verb !== "categorize") return false;
      await choice;
      return (options.acceptMode?.() ?? "post") === "post";
    };
    const name = `inbox.${verb}` as const;
    const total = target.kind === "items" ? target.ids.length : target.count;
    const failures: InboxFailure[] = [];
    let applied = 0;
    let skipped = 0;
    let failed = 0;
    let first = true;
    const postedIds: string[] = [];
    const savedIds: string[] = [];
    /** Linked to an entry already in the books: in the books at once, with nothing to post. */
    const matchedIds: string[] = [];
    const excludedIds: string[] = [];
    let notPosted = 0;
    const verbLabel = words.doing[verb];
    /** Take in what one call did: the counts, the reason for each transaction it could not do, and (for
     * an accept or a categorize) the drafts it made, posted at once unless the book keeps drafts. */
    const absorb = async (report: InboxActionReport) => {
      const thenPost = await posts();
      applied += report.applied;
      skipped += report.skipped;
      failed += report.failed;
      for (const result of report.results)
        if (result.outcome !== "applied") failures.push(result);
        else if (verb === "post") postedIds.push(result.itemId);
        else if (result.status === "posted") matchedIds.push(result.itemId);
        else if (verb === "exclude") excludedIds.push(result.itemId);
      const drafted = report.results
        .filter((result) => result.outcome === "applied" && result.status === "drafted")
        .map((result) => result.itemId);
      if (!thenPost && (verb === "accept" || verb === "categorize")) savedIds.push(...drafted);
      if (thenPost) {
        const done = await postDrafted(drafted);
        postedIds.push(...done.posted);
        notPosted += done.refused.length;
        failures.push(...done.refused);
      }
      setProgress({
        label: verbLabel,
        done: Math.min(total, applied + skipped + failed),
        total,
      });
    };
    try {
      // The categories chosen on the rows first: one call for each category.
      let appliedChosen = 0;
      const byCategory = new Map<string, string[]>();
      for (const [itemId, accountId] of chosen)
        byCategory.set(accountId, [...(byCategory.get(accountId) ?? []), itemId]);
      for (const [accountId, ids] of byCategory)
        for (const group of chunks(ids, STEP.categorize)) {
          if (stopped) break;
          const report = (await client.write(
            "inbox.categorize",
            { itemIds: group, accountId },
            WORKFLOW,
          )) as InboxActionReport;
          appliedChosen += report.applied;
          await absorb(report);
        }
      // Then the rest of the target, as the action names it. The ones just recorded have left it.
      const rest: InboxTarget =
        target.kind === "items"
          ? { kind: "items", ids: target.ids.filter((id) => !chosen.has(id)) }
          : { kind: "matching", count: target.count - appliedChosen };
      if (rest.kind === "items") {
        for (const group of chunks(rest.ids, STEP[verb])) {
          if (stopped) break;
          // A match names one transaction and the entry it is.
          const body =
            verb === "match"
              ? { itemId: group[0], ...extra }
              : { ...selectionOf({ kind: "items", ids: group }, suggestionsOnly), ...extra };
          const report = (await client.write(name, body as never, WORKFLOW)) as InboxActionReport;
          await absorb(report);
        }
      } else {
        const left = rest.count;
        while (left > 0 && !stopped) {
          const body = {
            ...(first
              ? selectionOf(rest, suggestionsOnly)
              : { filter: selectionOf(rest, suggestionsOnly).filter }),
            ...extra,
            limit: STEP[verb],
          };
          first = false;
          const report = (await client.write(name, body as never, WORKFLOW)) as InboxActionReport;
          await absorb(report);
          // A selection by filter works through the list in steps. It stops when asked, when nothing
          // more can be done to what is left (those stay in the list with their reason), and never
          // loops on transactions the service keeps refusing.
          if (report.remaining === 0 || stopped || report.applied === 0) break;
        }
      }
      if (!gone) setUncertain(false);
    } catch (cause) {
      if (gone) return;
      if (cause instanceof ApplicationRequestError && cause.uncertain) setUncertain(true);
      else {
        if (optimisticSnapshot && applied === 0) {
          batch(() => {
            setItems(optimisticSnapshot.items);
            setMatching(optimisticSnapshot.matching);
            setSelected(optimisticSnapshot.selected);
          });
        }
        if (cause instanceof ApplicationRequestError && cause.code === "selection_changed")
          setNote({
            tone: "attention",
            title: words.results.changedTitle,
            lines: [words.results.listChanged],
          });
        else setNote(failedNote(cause));
      }
    } finally {
      if (!gone) {
        setProgress(null);
        clearSelection();
        setBusy(false);
      }
    }
    if (gone) return;
    if (!uncertain() && !note()) {
      const thenPost = await posts();
      const problems = skipped + failed + notPosted;
      const reasons = failureSummary(failures, (id) => known.get(id));
      const lines = [...reasons.lines];
      // A selection by filter only acts on the transactions the action can apply to. The rest are left
      // as they are, and the person should hear that rather than wonder.
      const untouched = target.kind === "matching" ? total - applied - skipped - failed : 0;
      if (untouched > 0 && !stopped)
        lines.push(
          verb === "accept"
            ? words.results.noSuggestion(untouched)
            : words.results.untouched(untouched),
        );
      // Every one done was linked to an entry already in the books: that is what is said, and posting
      // does not come into it.
      const onlyMatched = matchedIds.length > 0 && matchedIds.length === applied;
      const count = onlyMatched
        ? matchedIds.length
        : thenPost || verb === "post"
          ? postedIds.length + matchedIds.length
          : applied;
      const summary = onlyMatched
        ? words.results.matched(count)
        : thenPost || verb === "post"
          ? words.results.posted(count)
          : verb === "accept" || verb === "categorize"
            ? words.results.saved(count)
            : verb === "exclude"
              ? words.results.excluded(count)
              : words.results.returned(count);
      // "Posted 0 transactions." says nothing: when nothing was done, the note starts with what was not.
      const title = (
        (count === 0 && problems > 0 ? "" : summary) +
        (notPosted > 0 ? words.results.notPosted(notPosted) : "") +
        (skipped + failed > 0 ? words.results.couldNot(skipped + failed) : "") +
        (stopped ? words.results.stopped : "")
      ).trim();
      const clean = problems === 0 && lines.length === 0 && !stopped && count > 0;
      if (clean && onlyMatched && options.onDone)
        options.onDone({ kind: "matched", ids: matchedIds, count });
      else if (clean && verb === "exclude" && options.onDone)
        options.onDone({ kind: "excluded", ids: excludedIds, count });
      else if (clean && (thenPost || verb === "post") && options.onDone)
        options.onDone({ kind: "posted", ids: [...postedIds, ...matchedIds], count });
      else if (clean && savedIds.length > 0 && options.onDone)
        options.onDone({ kind: "saved", ids: savedIds, count: savedIds.length });
      else
        setNote({
          tone: failed > 0 || notPosted > 0 ? "problem" : problems > 0 ? "attention" : "info",
          title,
          lines,
          ...(reasons.ids.length > 0 ? { failed: reasons.ids } : {}),
          ...(reasons.raw.length > 0 ? { raw: reasons.raw } : {}),
        });
    }
    // While the list shows just the transactions that could not be done, it follows the latest action:
    // what still could not be done, or every transaction once nothing is left.
    if (only() !== null) {
      const still = note()?.failed ?? [];
      setOnly(still.length > 0 ? still : null);
    }
    await reload();
  }

  const actions: InboxActions = {
    accept: (target, proposalId, accepting) =>
      void run(
        "accept",
        target,
        {
          ...(proposalId ? { proposalId } : {}),
          ...(accepting?.allowDuplicate ? { allowDuplicate: true } : {}),
          // Every transaction that matches, selected on purpose and counted as that: each is accepted as
          // its row reads, a guess included. "Accept N" counts and takes rules, payees and matches only.
          ...(target.kind === "matching" && !accepting?.suggestionsOnly
            ? { includeGuesses: true }
            : {}),
        },
        accepting?.suggestionsOnly ?? false,
        accepting?.chosen,
      ),
    categorize: (target, choice: Choice) =>
      void run("categorize", target, {
        ...(choice.accountId ? { accountId: choice.accountId } : {}),
        ...(choice.splits ? { splits: choice.splits } : {}),
        ...(choice.narration ? { narration: choice.narration } : {}),
        ...(choice.workpaper ? { workpaper: choice.workpaper } : {}),
        ...(choice.externalRef ? { externalRef: choice.externalRef } : {}),
        ...(choice.taxTag ? { taxTag: choice.taxTag } : {}),
        ...(choice.businessPct !== undefined ? { businessPct: choice.businessPct } : {}),
        ...(choice.attachments && choice.attachments.length > 0
          ? { attachments: choice.attachments }
          : {}),
        ...(choice.allowDuplicate ? { allowDuplicate: true } : {}),
      }),
    exclude: (target, reason) => void run("exclude", target, { reason }),
    restore: (target, reason) => void run("restore", target, { reason }),
    post: (target) => void run("post", target, {}),
    match: (itemId, journalId) =>
      void run("match", { kind: "items", ids: [itemId] }, { journalId }),
    stop: () => {
      stopped = true;
    },
  };

  /** Show just the transactions the last action could not do, or every transaction again. */
  function showFailed(show: boolean) {
    const ids = show ? (note()?.failed ?? []) : [];
    const from = page();
    batch(() => {
      clearSelection();
      setOnly(ids.length > 0 ? ids : null);
      setPageSignal(1);
    });
    // A change of page reads the list itself.
    if (from === 1) void load();
  }

  async function resume() {
    if (busy()) return;
    setBusy(true);
    try {
      await client.resume(WORKFLOW);
      setUncertain(false);
      setNote({
        tone: "info",
        title: words.results.finishedTitle,
        lines: [words.results.finishedBody],
      });
    } catch (cause) {
      if (!(cause instanceof ApplicationRequestError && cause.uncertain)) setUncertain(false);
      const plain = plainCause(cause, words.results.tryAgain);
      setNote({
        tone: "problem",
        title: words.results.unconfirmedTitle,
        lines: [plain.text],
        ...(plain.raw ? { raw: [plain.raw] } : {}),
      });
    } finally {
      setBusy(false);
    }
    await reload();
  }

  /** Take transactions back: a posted one has its entry reversed (a linked entry, so the books keep the
   * whole story) and returns to For review; one that was only saved as a draft goes straight back. Every
   * call is a retained write under the same key as the other actions, so two never overlap and a lost reply
   * is resumed, never repeated. Says nothing itself: the caller tells the person what came of it. */
  async function undo(ids: readonly string[], saved = false): Promise<UndoSummary | null> {
    if (busy() || ids.length === 0) return null;
    setBusy(true);
    setNote(null);
    try {
      const summary = await (saved ? restoreDrafts : undoLines)(client, ids, WORKFLOW);
      setUncertain(false);
      return summary;
    } catch (cause) {
      if (cause instanceof ApplicationRequestError && cause.uncertain) setUncertain(true);
      else setNote(failedNote(cause));
      return null;
    } finally {
      setBusy(false);
      await reload();
    }
  }

  async function saveSource(
    source: InboxSourceView,
    change: { ledgerAccountId?: string; startOn?: string },
  ): Promise<string | null> {
    try {
      await client.write(
        "inbox.configureSource",
        { provider: source.provider, accountKey: source.accountKey, ...change },
        "inbox:source",
      );
      await reload();
      return null;
    } catch (cause) {
      return plainCause(cause, words.results.saveFailed).text;
    }
  }

  return {
    state,
    // While the list is being reloaded, or a typed filter is waiting to be applied, what is shown
    // may be about to change, so nothing is offered that would act on it.
    refreshing: () => refreshing() || typed() !== null,
    /** What the tabs count: the whole book's, or the chosen account's. */
    counts: () => scopedCounts(counts(), sources(), filters().account),
    /** The whole book's counts, whichever account is chosen. */
    allCounts: counts,
    tab,
    setTab: (value: InboxTab) => {
      if (value === tab()) return;
      // A view is a list of its own: the transactions one payout books, shown from the view before,
      // are let go with it, and so is "Has a suggestion", which only For review offers.
      batch(() => {
        if (filters().coveredBy !== "") setFilters({ coveredBy: "" });
        if (value !== "review" && filters().suggestion !== "") setFilters({ suggestion: "" });
        setTabSignal(value);
      });
      rememberTab(value);
    },
    filters: () => typed() ?? filters(),
    setFilters,
    sources,
    accounts,
    items,
    pending,
    matching,
    suggestions,
    mode: (): AcceptMode => options.acceptMode?.() ?? "post",
    page,
    pageSize: PAGE_SIZE,
    setPage: (value: number) => setPageSignal(value),
    activeId,
    setActive: (id: string) => {
      pinned = null;
      setActiveId(id);
    },
    /** The address named a transaction, so its pane opens at once. */
    pinned: () => pinned !== null,
    selected,
    allMatching,
    toggle: (ids: readonly string[], on: boolean) => {
      setAllMatching(false);
      setSelected((current) => {
        const next = new Set(current);
        for (const id of ids) on ? next.add(id) : next.delete(id);
        return next;
      });
    },
    /** Every match is selected: the rows on this page are ticked too, so what an action touches shows. */
    selectMatching: () => {
      setSelected(new Set(items().map((item) => item.id)));
      setAllMatching(true);
    },
    clearSelection,
    detail,
    retryDetail: () => void loadDetail(activeId()),
    actions,
    /** The entries already in the books one transaction could be, for "Find a match". */
    findMatches: async (
      itemId: string,
      query: InboxMatchQuery,
    ): Promise<readonly InboxEntryView[]> =>
      (
        await client.read("inbox.findMatches", {
          itemId,
          ...(query.text.trim() !== "" ? { text: query.text.trim() } : {}),
          ...(query.from ? { from: query.from } : {}),
          ...(query.to ? { to: query.to } : {}),
        })
      ).entries,
    busy,
    progress,
    note,
    dismissNote: () => {
      setNote(null);
      if (only() !== null) showFailed(false);
    },
    /** The list shows just the transactions the last action could not do. */
    showingFailed: () => only() !== null,
    showFailed,
    client,
    uncertain,
    resume: () => void resume(),
    saveSource,
    /** Read the accounts and the connected accounts again (an account was just added from a field). */
    reloadAccounts: loadSides,
    undo,
    retry: () => void reload(),
  };
}
