import type { BookContext, BookSetup } from "@rastrata/application/client-contracts";
import {
  Button,
  formatWeekdayDate,
  HomeKpi,
  type HomeKpiItem,
  HomeStart,
  homeWords,
  localToday,
  MoneyInOut,
  NeedsYou,
  Notice,
  PageHeader,
  PageSkeleton,
} from "@rastrata/ui";
import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  Match,
  onMount,
  Show,
  Switch,
} from "solid-js";
import { Dynamic } from "solid-js/web";
import { authorizationScope } from "../ambient";
import { BrowserApplicationClient } from "../application-client";
import { currentEpoch, keyOf, peekValue } from "../held";
import { createLoader } from "../loader";
import { fromOpening } from "../opening";
import { noteSetupPending, openWorkspace, setupPending } from "../new-book";
import { announceBook, PendingSetup, prefetchSetupChoices } from "./chart/setup-pending";
import { homeCashSummary } from "./home-cash";
import { type HomeFacts, loadHomeFacts, peekHomeFacts } from "./home-facts";
import { loadMoney, type MoneyView, peekMoney } from "./home-money";
import { needsYou } from "./home-needs";
import { homeStart } from "./home-start";
import { currentRole, peekRole } from "../role";
import { workspaceStanding } from "../standing";
import { BankTiles } from "./ingest/bank-tiles";
import { bankingSummary } from "./ingest/summary";

/** SetupWizard is only needed once when configuring a new book, so load it on demand instead of
 * carrying its Select and wizard UI in the critical first-draw script for configured books. */
let setupFlowPromise: Promise<Component<{ onCreated: () => unknown }>> | undefined;
function loadSetupFlow(): Promise<Component<{ onCreated: () => unknown }>> {
  if (!setupFlowPromise) {
    const asked = import("./chart/setup-flow.tsx").then((mod) => mod.SetupFlow);
    setupFlowPromise = asked;
    asked.catch(() => {
      if (setupFlowPromise === asked) setupFlowPromise = undefined;
    });
  }
  return setupFlowPromise;
}

function LazySetupFlow(props: { onCreated: () => unknown }) {
  const loaded = createLoader(loadSetupFlow);
  return (
    <Show when={loaded.value()} fallback={<PageSkeleton label={homeWords.book.opening} />}>
      {(Flow) => <Dynamic component={Flow()} onCreated={props.onCreated} />}
    </Show>
  );
}

const readBook = () => new BrowserApplicationClient(window.localStorage).read("book.get", {});
/** The book as Home takes it: one that is not enabled is a failure of the page. */
function enabledBook(status: Awaited<ReturnType<typeof readBook>>): BookContext {
  if (!status.enabled) throw new Error("Local book mode is not enabled.");
  return status;
}

/** What Home last drew for the open workspace, kept across in-app navigation so returning from
 * Transactions, Accounts, Reports or Settings draws the complete Home layout on the first frame
 * (zero skeleton flash, zero KPI/column jumps) while fresh data confirms quietly behind it.
 * Tracked alongside `held`'s write epoch so any mutation invalidates stale numbers instead of
 * showing old counts when returning from For review. */
interface HomeSnapshot {
  readonly scope: string;
  readonly epoch: number;
  book?: BookContext;
  facts?: HomeFacts;
  money?: MoneyView;
}
let snapshot: HomeSnapshot | undefined;
function homeSnapshot(): HomeSnapshot {
  const scope = authorizationScope();
  const epoch = currentEpoch();
  if (!snapshot || snapshot.scope !== scope || snapshot.epoch !== epoch) {
    snapshot = { scope, epoch };
  }
  return snapshot;
}
function clearHomeSnapshot(): void {
  snapshot = undefined;
}

const MONEY_KEY = "rastrata:home:money";

/** Whether this browser has seen money in and out drawn for the book: its place is then held while it
 * is read again. A per-viewer convenience, so it may be unavailable (a private window, blocked storage):
 * the chart then simply arrives when it is read. What is drawn never depends on it. */
function moneySeen(workspace: string | null): boolean {
  try {
    return window.localStorage.getItem(`${MONEY_KEY}:${workspace ?? "local"}`) === "1";
  } catch {
    return false;
  }
}

function noteMoneySeen(workspace: string | null, seen: boolean): void {
  try {
    const key = `${MONEY_KEY}:${workspace ?? "local"}`;
    if (seen) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
  } catch {
    // The chart arrives when it is read.
  }
}

/** Today: what needs a person, the money in and out, and the accounts, in that order. A book with nothing
 * in it and no bank connected yet shows one thing instead: the way to add the bank. Nothing is shown that
 * has nothing to say (no empty section), and the page says nothing about the book it is not asked to
 * act on. Every read is held in plain signals (see loader.ts), and each part says when it is still
 * reading or could not read, so a slow one never holds the rest back, suspends the page or drops focus;
 * until it is known whether the book is new, one quiet skeleton stands in, so the wrong page is never
 * shown first. */
function Today(props: { setup: BookSetup; role?: BookContext["member"]; focusTitle: boolean }) {
  const client = new BrowserApplicationClient(window.localStorage);
  const today = localToday();
  const snap = homeSnapshot();
  // Hydrate synchronously on Frame 0 from either the current-epoch in-memory snapshot or held reads
  // (including answers unlocked from the encrypted device copy on hard reload), then silently confirm
  // behind the painted layout with zero skeleton flash or `data-read` flicker.
  const peekFacts = () => {
    const knownRole = peekRole(props.role?.role ?? null);
    const fromSnap = snap.facts && homeStart(snap.facts) === null ? snap.facts : undefined;
    if (fromSnap) return fromSnap;
    const fromHeld = peekHomeFacts(client, props.setup, today, new Date(), knownRole);
    return fromHeld && homeStart(fromHeld) === null ? fromHeld : undefined;
  };
  const peekMoneyView = () => snap.money ?? peekMoney(client, props.setup, today);
  const facts = createLoader(
    async () =>
      loadHomeFacts(
        client,
        props.setup,
        today,
        new Date(),
        props.role?.role ?? (await currentRole()),
      ),
    { peek: peekFacts },
  );
  const money = createLoader(() => loadMoney(client, props.setup, today), {
    peek: peekMoneyView,
  });
  createEffect(() => {
    const read = facts.value();
    if (read) homeSnapshot().facts = read;
  });
  createEffect(() => {
    const read = money.value();
    if (read) homeSnapshot().money = read;
  });
  // The accounts come from the summary the whole application shares; it already reloads on every
  // write and updates on held changes, so mount only checks after 30 s instead of triggering a
  // duplicate burst alongside `loadHomeFacts`.
  const banking = bankingSummary();
  onMount(() => void banking.reload(30_000));
  const schedules = createLoader(() => client.read("schedules.list", {}), {
    peek: () => client.peek("schedules.list", {}),
  });
  const needs = createMemo(() => {
    const read = facts.value();
    if (!read) return undefined;
    return needsYou(read, workspaceStanding(), schedules.value()?.dueCount ?? 0);
  });
  // Money in and out is drawn when something was recorded in its months, and always says a failure. It
  // has no empty state: a book with nothing recorded yet has no such section. While it is read, its place
  // is held only where it was drawn before, so nothing appears that then goes away.
  const workspace = openWorkspace();
  const drawnBefore = moneySeen(workspace);
  const showMoney = () =>
    money.value()?.any === true ||
    money.value()?.failed === true ||
    money.error() !== undefined ||
    (drawnBefore && money.value() === undefined);
  createEffect(() => {
    const read = money.value();
    if (read) noteMoneySeen(workspace, read.any);
  });
  /** The start of a new book, null for a book that is under way, undefined while that is not known. */
  const start = createMemo(() => {
    const read = facts.value();
    return read ? homeStart(read) : undefined;
  });
  const settled = () => facts.value() !== undefined || facts.error() !== undefined;
  /** Nothing says yet which page this is: the facts are not read, and the book is not one whose money
   * was drawn here before (or has just been read). */
  const reading = () => !settled() && !drawnBefore && money.value()?.any !== true;
  // The accounts are shown when there is one to show, and while a book that is under way reads them. At
  // the start of a new book every account holds nothing, so they are shown only once something is
  // connected (Stripe, with its next step or its balance): what is not connected is not a thing to look at.
  const showTiles = () =>
    start()
      ? banking
          .tiles()
          .some(
            (tile) => tile.connection !== undefined && tile.connection.state !== "not_connected",
          )
      : banking.state() !== "ready" || banking.tiles().length > 0;
  // Under the start of a new book, "Needs you" is there only when it has something to say (a connection
  // that failed, a check that could not be read).
  const showNeeds = () => {
    if (!start()) return true;
    const read = needs();
    return read !== undefined && (read.rows.length > 0 || read.unread !== null);
  };
  const kpiItems = createMemo((): readonly HomeKpiItem[] => {
    if (start()) return [];
    const items: HomeKpiItem[] = [];
    const cash = (props.setup.basis ?? "accrual") === "cash";
    const accountRead = facts.value()?.accounts;
    const reconcileRead = facts.value()?.reconcile;
    const stripeRead = facts.value()?.stripe;
    if (accountRead?.ok) {
      const summary = homeCashSummary({
        accounts: accountRead.value.accounts,
        reconcile: reconcileRead?.ok ? reconcileRead.value : null,
        stripe: stripeRead?.ok ? stripeRead.value : null,
        tiles: banking.state() === "ready" ? banking.tiles() : null,
      });
      if (summary) {
        items.push({
          id: "cash",
          label: homeWords.summary.cashOnHand,
          value: summary.value,
          note: summary.note,
          href: "/accounts",
        });
      }
    }
    const readMoney = money.value();
    if (readMoney) {
      if (readMoney.revenue !== null) {
        items.push({
          id: "revenue",
          label: homeWords.summary.in(cash),
          value: readMoney.revenue,
          note: homeWords.summary.yearToDate,
          href: "/reports?tab=profit-loss",
        });
      }
      if (readMoney.expenses !== null) {
        items.push({
          id: "expenses",
          label: homeWords.summary.out(cash),
          value: readMoney.expenses,
          note: homeWords.summary.yearToDate,
          href: "/reports?tab=profit-loss",
        });
      }
      if (readMoney.profit !== null) {
        // A loss is said as a loss, with the figure as an amount: never "Net profit -1,204.55".
        const loss = readMoney.profit.startsWith("-") && !/^-0+(\.0+)?$/.test(readMoney.profit);
        items.push({
          id: "profit",
          label: loss ? homeWords.summary.netLoss : homeWords.summary.netProfit,
          value: loss ? readMoney.profit.slice(1) : readMoney.profit,
          note: homeWords.summary.yearToDate,
          href: "/reports?tab=profit-loss",
        });
      }
    }
    return items;
  });
  // Wait for both facts and money to settle before rendering real KPI items so the strip never
  // snaps from 0 -> 1 -> 4 or 0 -> 3 -> 4 columns on a first visit; while loading an established
  // book, HomeKpi holds its 4-column height in place so nothing below shifts.
  const kpiReady = () =>
    (facts.value() !== undefined || facts.error() !== undefined) &&
    (money.value() !== undefined || money.error() !== undefined);
  const showKpi = () => !start() && (kpiReady() ? kpiItems().length > 0 : drawnBefore);
  // A person who has just made their books lands here, and a screen reader starts at the title.
  let title: HTMLHeadingElement | undefined;
  onMount(() => {
    if (props.focusTitle) title?.focus();
  });
  return (
    <div class="rt-today" data-read={settled() && !facts.loading() ? "" : undefined}>
      <PageHeader
        size="home"
        title={homeWords.title}
        actions={
          <p class="rt-home-date">
            <time datetime={today}>{formatWeekdayDate(today)}</time>
          </p>
        }
        titleRef={(element) => {
          title = element;
        }}
      />

      <Show when={!reading()} fallback={<PageSkeleton label={homeWords.book.opening} />}>
        <Show when={start()}>{(view) => <HomeStart start={view()} />}</Show>

        <Show when={showKpi()}>
          <HomeKpi items={kpiReady() ? kpiItems() : []} loading={!kpiReady()} />
        </Show>

        <Show when={showNeeds() || showMoney()}>
          <div class="rt-home-columns">
            <Show when={showNeeds()}>
              <NeedsYou
                state={needs() || facts.error() !== undefined ? "ready" : "loading"}
                rows={needs()?.rows ?? []}
                total={needs()?.total ?? 0}
                hidden={needs()?.hidden ?? 0}
                more={needs()?.more ?? []}
                unread={
                  needs()?.unread ??
                  (facts.error() !== undefined && !facts.value()
                    ? homeWords.needs.unread([homeWords.needs.sources.all])
                    : null)
                }
                isNew={needs()?.isNew ?? false}
                onRetry={() => void facts.reload()}
              />
            </Show>
            <Show when={showMoney()}>
              <MoneyInOut
                state={
                  money.value()?.failed || money.error() !== undefined
                    ? "error"
                    : money.value()
                      ? "ready"
                      : "loading"
                }
                months={money.value()?.months ?? []}
                any={money.value()?.any ?? false}
                cash={(props.setup.basis ?? "accrual") === "cash"}
                currency={props.setup.currency}
                hideNet={kpiItems().some((item) => item.id === "profit")}
                onRetry={() => void money.reload()}
              />
            </Show>
          </div>
        </Show>

        <Show when={showTiles()}>
          <div class="rt-sheet rt-tiles">
            <BankTiles heading={homeWords.tiles.heading} headingLevel={3} />
          </div>
        </Show>
      </Show>
    </div>
  );
}

export function Home() {
  // The book the page read before it drew itself (opening.ts), or already held in memory from
  // another view of the same workspace: Home is then Home from its first draw, with no placeholder
  // standing where its title will be.
  const opening = fromOpening("book", readBook, "home");
  const openingBook = opening.initial?.enabled ? enabledBook(opening.initial) : undefined;
  const book = openingBook
    ? createLoader(() => opening.fetcher().then(enabledBook), openingBook, {
        keys: [keyOf("local-book", "book.get", {})],
      })
    : createLoader(() => opening.fetcher().then(enabledBook), {
        peek: () => {
          const currentSnap = homeSnapshot();
          if (currentSnap.book?.enabled) return currentSnap.book;
          const heldBook = peekValue<BookContext>("local-book", "book.get", {});
          return heldBook?.enabled ? enabledBook(heldBook) : undefined;
        },
      });
  createEffect(() => {
    const read = book.value();
    if (read) homeSnapshot().book = read;
  });
  // A workspace whose books this browser last saw still to be set up (or that the sign-in card has just made) shows
  // the setup at once, and it stays (with whatever was typed) when the book arrives and says the same.
  const workspace = openWorkspace();
  const pending = setupPending(workspace);
  // Its choices are then read beside the book, not after it. A book that is set up never asks for them (the setup
  // reads them itself when it shows).
  if (pending) {
    void prefetchSetupChoices().catch(() => undefined);
    void loadSetupFlow().catch(() => undefined);
  }
  const view = createMemo(() => {
    if (book.error() !== undefined) return "error";
    const context = book.value();
    if (context === undefined) return pending ? "setup" : "opening";
    if (context.setup) return "today";
    return context.permissions.includes("provision") ? "setup" : "notSetUp";
  });
  createEffect(() => {
    const context = book.value();
    if (workspace !== null && context !== undefined && book.error() === undefined)
      noteSetupPending(workspace, view() === "setup");
  });
  // The books were made in this visit (the wizard, or a setup that was resumed): the page they land on
  // takes focus, because the wizard that held it has just gone.
  const [created, setCreated] = createSignal(false);
  const made = () => {
    clearHomeSnapshot();
    setCreated(true);
    return book.reload();
  };
  return (
    <section class="app-home">
      <PendingSetup onResolved={made} />
      <Switch>
        {/* No heading while the book is read: the page is Home, or the setup, and which is not known yet. */}
        <Match when={view() === "opening"}>
          <PageSkeleton label={homeWords.book.opening} />
        </Match>
        <Match when={view() === "error"}>
          <PageHeader size="home" title={homeWords.title} />
          <Notice title={homeWords.book.unavailable} tone="error">
            <p>
              {book.error() instanceof Error
                ? (book.error() as Error).message
                : homeWords.book.unreadable}
            </p>
            {/* A bad moment of the service passes: the page can ask again without being reloaded. The header, which read the book at the same moment and failed with it, is told to read it again too. */}
            <Button
              variant="secondary"
              label={homeWords.book.retry}
              onClick={() => {
                clearHomeSnapshot();
                announceBook();
                void book.reload();
              }}
            />
          </Notice>
        </Match>
        <Match when={view() === "setup"}>
          <LazySetupFlow onCreated={made} />
        </Match>
        {/* Setting the books up needs `provision`, which an owner has and an accountant or a member does not: they are told, and not given a form that would be refused at the end. */}
        <Match when={view() === "notSetUp"}>
          <PageHeader size="home" title={homeWords.title} />
          <Notice title={homeWords.book.notSetUp} tone="info">
            <p>{homeWords.book.notSetUpBody}</p>
          </Notice>
        </Match>
        <Match when={view() === "today" && book.value()?.setup}>
          {(setup) => <Today setup={setup()} role={book.value()?.member} focusTitle={created()} />}
        </Match>
      </Switch>
    </section>
  );
}
