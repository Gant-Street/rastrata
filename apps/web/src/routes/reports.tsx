import type { ApplicationInputs, ApplicationOutputs } from "@rastrata/application/client-contracts";
import {
  BalanceSheetMonthlyView,
  BalanceSheetView,
  browserKeeps,
  Button,
  canBeByMonth,
  canBeCompared,
  canShare,
  canShowEmpty,
  CashFlowView,
  defaultState,
  describeRange,
  ExportMenu,
  formatDate,
  GeneralLedgerView,
  isUsableRange,
  isZeroMoney,
  localToday,
  MAX_MONTH_COLUMNS,
  MAX_QUARTER_COLUMNS,
  monthlyCsv,
  Notice,
  PageHeader,
  ProfitLossMonthlyView,
  ProfitLossView,
  parseState,
  quarterWindows,
  ReportBusy,
  ReportControls,
  Loading,
  ReportState,
  IndexList,
  SectionTabs,
  serializeState,
  taxWords,
  TrialBalanceView,
  monthWindows,
  useToast,
  useUi,
  yearContaining,
  type CompareChoice,
  comparisonStart,
  type DateRangeValue,
  type GeneralLedgerData,
  type NavTab,
  type ReportCalendar,
  type ReportColumns,
  type ReportHrefs,
  type ReportScreenState,
  type ReportTab,
  type TransactionDrawerPreview,
} from "@rastrata/ui";
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  onMount,
  Show,
  Switch,
  type JSX,
} from "solid-js";
import { AppLink } from "../app-link";
import { BrowserApplicationClient } from "../application-client";
import { saveCsvFile } from "../download";
import { createKeyedLoader, createLoader, type Loader } from "../loader";
import { availableBusinessCount, listAvailableBusinesses } from "../local-businesses";
import { AppTransactionDrawer } from "./accounting/transaction-drawer";
import { Failure } from "./reports/failure";
import { keepChoices, lastChoices, STATEMENT_CHOICES, TAX_CHOICES } from "./reports/last-choices";
import { type MonthlyInput, peekMonthly, readMonthly } from "./reports/monthly";

type Core = ApplicationOutputs["reports.get"];
type CashFlow = ApplicationOutputs["reports.cashFlow"];
type Ledger = ApplicationOutputs["reports.generalLedger"];

/** The Reports screen: it reads through the versioned `/v1` operations, keeps its whole state (the
 * statement, the period, the comparison, the page) in the address, and hands everything it shows to
 * the report components. It reads the current book with an as-of date and never pins an older
 * revision unless a link asked for one: pinning replays history, which is slow in a large book, and
 * a figure that has gone stale is better named than silently kept. */

const CORE_TABS: readonly ReportTab[] = ["profit-loss", "balance-sheet", "trial-balance"];
const STATEMENT_TABS: readonly ReportTab[] = [
  "profit-loss",
  "balance-sheet",
  "cash-flow",
  "trial-balance",
  "general-ledger",
];

const sameContent = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A value that follows `value()` while `active()`, and holds its last value otherwise. Feeding a
 * loader from it means a statement that is not on screen is neither read nor thrown away, and a
 * request made twice reads nothing again: a tab left and returned to, or the three statements of one
 * population, share one read, because a new object with the same content is not a change. */
function whileActive<T>(active: () => boolean, value: () => T | undefined) {
  return createMemo<T | undefined>((previous) => (active() ? value() : previous), undefined, {
    equals: sameContent,
  });
}

/** One statement's honest states: its outline while it is read for the first time, failed, or the figures. Figures that
 * are being read again stay where they are, marked busy, so the controls around them and the focus a
 * person has keep their place (a read that suspended the page would drop both); a failed read shows
 * the failure, never the old figures. */
function Loaded<T>(props: {
  loader: Loader<T>;
  what: string;
  children: (data: Accessor<T>) => JSX.Element;
}) {
  const ui = useUi();
  return (
    <Show
      when={props.loader.error() === undefined}
      fallback={<Failure error={props.loader.error()} retry={() => void props.loader.reload()} />}
    >
      <Loading
        ready={props.loader.value() !== undefined}
        shape="statement"
        label={ui.messages.reports.states.loading(props.what)}
      >
        <Show when={props.loader.value()}>
          {(data) => <ReportBusy busy={props.loader.loading()}>{props.children(data)}</ReportBusy>}
        </Show>
      </Loading>
    </Show>
  );
}

/** The figures a loader is showing now: nothing while a read is under way or after one failed, so a
 * decision about "what is on screen" never rests on the figures a newer read is replacing. */
function onScreen<T>(loader: Loader<T>): T | undefined {
  return loader.loading() || loader.error() !== undefined ? undefined : loader.value();
}

/** Reports: the list of every report, in three groups, when the address names none; the report itself
 * when it does (`?tab=balance-sheet`, or any address a figure or a link wrote, which is the profit and
 * loss unless it says otherwise). */
export function ReportsPage() {
  // Which the address asks for, read when the page opens: the list when it names nothing, a report when it
  // names anything (an address a figure or a link wrote may not name the statement, and is the profit and
  // loss). Every visit opens the page again, from the list to a report and back (the shell, router.tsx), so
  // the page reads its address once; a report then writes the rest of it as its dates change, which keeps
  // the page and the focus.
  return window.location.search.replace(/^\?/, "") === "" ? <ReportsIndex /> : <StatementPage />;
}

/** The list: Statements, Detail and Tax time. One link a row; nothing else is on the page. */
function ReportsIndex() {
  const ui = useUi();
  const t = () => ui.messages.reports;
  const carried = lastChoices(STATEMENT_CHOICES);
  const statement = (tab: ReportTab) => `/reports?tab=${tab}${carried ? `&${carried}` : ""}`;
  const carriedTax = lastChoices(TAX_CHOICES);
  const tax = (tab: string) => `/tax?tab=${tab}${carriedTax ? `&${carriedTax}` : ""}`;
  onMount(() => {
    if (availableBusinessCount() === 0) void listAvailableBusinesses();
  });
  const groups = () => [
    {
      id: "statements",
      label: t().index.statements,
      entries: [
        { href: statement("profit-loss"), label: t().statements.profitLoss },
        { href: statement("balance-sheet"), label: t().statements.balanceSheet },
        { href: statement("cash-flow"), label: t().statements.cashFlow },
        ...(availableBusinessCount() > 1
          ? [{ href: "/reports/consolidated", label: "Consolidated statements" }]
          : []),
      ],
    },
    {
      id: "detail",
      label: t().index.detail,
      entries: [
        { href: statement("trial-balance"), label: t().statements.trialBalance },
        { href: statement("general-ledger"), label: t().statements.generalLedger },
        { href: "/schedules", label: t().index.schedules, note: t().index.schedulesNote },
        { href: "/reports/payees", label: t().index.byPayee, note: t().index.byPayeeNote },
        { href: "/changes", label: t().index.activity },
      ],
    },
    {
      id: "tax",
      label: t().index.taxTime,
      entries: [
        { href: tax("worksheet"), label: t().index.taxWorksheet },
        { href: tax("vendors"), label: t().index.vendors },
        { href: tax("sales"), label: t().index.salesTax },
        { href: tax("export"), label: taxWords.pageExport },
      ],
    },
  ];
  return (
    <section class="app-reports" aria-labelledby="reports-title">
      <PageHeader titleId="reports-title" title={t().page.title} />
      <div class="rt-report-index">
        <For each={groups()}>
          {(group) => (
            <section class="rt-sheet" aria-labelledby={`reports-${group.id}`}>
              <h2 id={`reports-${group.id}`} class="rt-report-index-title">
                {group.label}
              </h2>
              <IndexList
                label={group.label}
                entries={group.entries}
                link={(props) => (
                  <AppLink class={props.class} href={props.href}>
                    {props.children}
                  </AppLink>
                )}
              />
            </section>
          )}
        </For>
      </div>
    </section>
  );
}

function StatementPage() {
  // What the address asked for is what the next statement opens with, from the moment the page opens:
  // going back to the list before the figures arrive must not lose the dates.
  keepChoices(STATEMENT_CHOICES, window.location.search.replace(/^\?/, ""), [
    "tab",
    "page",
    "revision",
    "zero",
  ]);
  const ui = useUi();
  const t = () => ui.messages.reports;
  const client = new BrowserApplicationClient(window.localStorage);
  const today = localToday();

  // Every read here is a loader, not a resource: see loader.ts for why a read may never suspend.
  // Seed synchronously from `held` when in memory so returning to a statement paints on Frame 0.
  const calendar = createLoader(() => client.read("reports.calendar", {}), {
    peek: () => client.peek("reports.calendar", {}),
  });
  const book = createLoader(
    () => client.read("book.get", {}).then((context) => context.setup?.name ?? null),
    {
      peek: () => {
        const context = client.peek("book.get", {});
        return context ? (context.setup?.name ?? null) : undefined;
      },
    },
  );
  const years = () => calendar.value()?.fiscalYears ?? [];
  /** The book's fiscal years and today: every period the date range offers is worked out from them. */
  const fiscal = createMemo((): ReportCalendar => ({ years: years(), today }));

  const initialCalendar = calendar.value();
  const initialParsed = initialCalendar
    ? parseState(window.location.search, { years: initialCalendar.fiscalYears, today })
    : undefined;
  const [ready, setReady] = createSignal(initialParsed !== undefined);
  const [state, setState] = createSignal<ReportScreenState>(initialParsed?.state ?? defaultState());
  const [notice, setNotice] = createSignal<string | undefined>(initialParsed?.notice);
  const [stale, setStale] = createSignal(false);
  createEffect(() => {
    const loaded = calendar.value();
    if (!loaded || ready()) return;
    const parsed = parseState(window.location.search, { years: loaded.fiscalYears, today });
    setState(parsed.state);
    setNotice(parsed.notice);
    setReady(true);
  });
  // The address follows the screen, so a reload, a link and the back button agree with it.
  createEffect(() => {
    if (!ready()) return;
    const query = serializeState(state());
    // What the next statement opens with: the dates, the comparison, months in columns and the share of
    // income, written as the profit and loss writes them (it can show every one of them), whichever
    // statement is on screen.
    keepChoices(
      STATEMENT_CHOICES,
      serializeState({
        ...state(),
        tab: "profit-loss",
        page: 1,
        showZero: false,
        revision: undefined,
      }),
      ["tab"],
    );
    // Only while the address is still this page's: a read that lands as a link is followed must not write over the next page's.
    if (window.location.pathname !== "/reports") return;
    const next = `${window.location.pathname}${query ? `?${query}` : ""}`;
    if (next !== `${window.location.pathname}${window.location.search}`)
      window.history.replaceState(window.history.state, "", next);
  });
  const update = (patch: Partial<ReportScreenState>) => {
    setStale(false);
    setState((current) => ({ ...current, ...patch }));
  };
  /** Period columns (by month or by quarter) turn the comparison off: the columns already set the
   * periods side by side. They turn the share of income off too: a share for each column would double
   * the table width. */
  const onBy = (by: ReportColumns) =>
    update({
      by,
      page: 1,
      ...(by !== "total" ? { compare: "none" as CompareChoice, share: "none" as const } : {}),
    });

  /** The share of income returns to a single total column, for the same reason. */
  const onShare = (on: boolean) =>
    update(on ? { share: "income", by: "total", page: 1 } : { share: "none" });

  /** The inputs every statement shares, or nothing while the dates are not usable: a half-typed date, a
   * range the wrong way round or one outside the book's calendar is named by the date range itself and
   * nothing is requested for it. */
  const base = createMemo(() => {
    if (!ready()) return undefined;
    const current = state();
    if (!isUsableRange(current.range, fiscal())) return undefined;
    return {
      asOf: current.range.to,
      from: current.range.from,
      ...(current.revision !== undefined ? { revision: current.revision } : {}),
    };
  });
  /** The books' first day: before it there is nothing to compare with. */
  const firstDay = () =>
    years().reduce<string | undefined>(
      (first, year) => (first === undefined || year.startsOn < first ? year.startsOn : first),
      undefined,
    );
  /** The comparisons these dates have earlier dates for. In the books' first year there are none, so Compare
   * is not offered at all (ruling of 2026-12-01: hidden rather than a stub that adds no column). */
  const compareChoices = createMemo((): CompareChoice[] => {
    const first = firstDay();
    const shared = base();
    if (first === undefined || shared === undefined) return ["previousPeriod", "previousYear"];
    return (["previousPeriod", "previousYear"] as const).filter((kind) => {
      const start = comparisonStart(kind, { from: shared.from, to: shared.asOf });
      return start !== undefined && start >= first;
    });
  });
  const hasEarlier = () => compareChoices().length > 0;
  const withComparison = () =>
    state().compare === "none" || !compareChoices().includes(state().compare)
      ? {}
      : { compare: state().compare };
  /** The profit and loss with each amount's share of total income. The three statements of one population
   * share one read, so every statement of the page asks for it while it is chosen; only the profit and loss
   * has shares, and the others carry none. */
  const withShare = () => (state().share === "income" ? { share: "income" as const } : {});

  // A memo: the statement is drawn again only when it is another statement, never when its dates change.
  const tab = createMemo(() => state().tab);
  /** Period columns (by month or by quarter): only the statements that support them, never with a comparison. */
  const byPeriod = () => canBeByMonth(tab()) && state().by !== "total";
  const byQuarter = () => byPeriod() && state().by === "quarter";
  const periodCount = createMemo(() => {
    const shared = base();
    if (!shared) return 0;
    return state().by === "quarter"
      ? quarterWindows({ from: shared.from, to: shared.asOf }, years()).length
      : monthWindows({ from: shared.from, to: shared.asOf }).length;
  });
  const periodLimit = () => (state().by === "quarter" ? MAX_QUARTER_COLUMNS : MAX_MONTH_COLUMNS);
  const tooManyPeriods = () => periodCount() > periodLimit();
  const coreInput = whileActive(
    () => CORE_TABS.includes(tab()) && !byPeriod(),
    (): ApplicationInputs["reports.get"] | undefined => {
      const shared = base();
      return shared && { ...shared, ...withComparison(), ...withShare() };
    },
  );
  // By month or quarter: the whole range once and then each period, all at one book revision (see monthly.ts).
  const monthlyInput = whileActive(
    () => byPeriod(),
    (): MonthlyInput | undefined => {
      const shared = base();
      if (!shared || periodCount() === 0 || tooManyPeriods()) return undefined;
      return state().by === "quarter"
        ? { ...shared, granularity: "quarter", years: years() }
        : { ...shared, granularity: "month" };
    },
  );
  const monthly = createKeyedLoader(
    monthlyInput,
    (input) => readMonthly((request) => client.read("reports.get", request), input),
    { peek: (input) => peekMonthly((request) => client.peek("reports.get", request), input) },
  );
  const flowInput = whileActive(
    () => tab() === "cash-flow",
    (): ApplicationInputs["reports.cashFlow"] | undefined => {
      const shared = base();
      return shared && { ...shared, ...withComparison() };
    },
  );
  const ledgerInput = whileActive(
    () => tab() === "general-ledger",
    (): ApplicationInputs["reports.generalLedger"] | undefined => {
      const shared = base();
      return shared && { ...shared, page: state().page };
    },
  );
  const core = createKeyedLoader(coreInput, (input) => client.read("reports.get", input), {
    peek: (input) => client.peek("reports.get", input),
  });
  const flow = createKeyedLoader(flowInput, (input) => client.read("reports.cashFlow", input), {
    peek: (input) => client.peek("reports.cashFlow", input),
  });
  const ledger = createKeyedLoader(
    ledgerInput,
    (input) => client.read("reports.generalLedger", input),
    { peek: (input) => client.peek("reports.generalLedger", input) },
  );
  const reloadAll = () => {
    setStale(false);
    // A person asked to read the report again: from the service, not from what the page holds.
    void calendar.refresh();
    void core.refresh();
    void monthly.refresh();
    void flow.refresh();
    void ledger.refresh();
  };
  /** The button that offers this is gone once it is pressed, and a person at the keyboard must not be
   * left with no focus: it goes to the page's title, under which the statement is read again in place. */
  let heading: HTMLHeadingElement | undefined;
  // Back from an account opened from one of this report's figures (`focus=` names the account): the figure
  // that was pressed takes the focus again once the statement is drawn, so a keyboard or a screen reader
  // carries on from the row it opened, or from the title when that figure is not on screen any more.
  const returning = new URLSearchParams(window.location.search).get("focus");
  let refocused = returning === null;
  createEffect(() => {
    if (refocused) return;
    const drawn = onScreen(core) ?? onScreen(flow) ?? onScreen(ledger) ?? onScreen(monthly);
    if (drawn === undefined) return;
    refocused = true;
    requestAnimationFrame(() => {
      const figure = document.querySelector<HTMLElement>(
        `a.rt-amount-link[href^="/ledger?accountId=${CSS.escape(encodeURIComponent(returning ?? ""))}&"]`,
      );
      (figure ?? heading)?.focus();
    });
  });
  const readAgain = () => {
    reloadAll();
    queueMicrotask(() => heading?.focus());
  };

  // A posting on the General Ledger opens in the side sheet in place: dates, page and scroll stay put.
  const [opened, setOpened] = createSignal<{
    id: string;
    preview: TransactionDrawerPreview;
  } | null>(null);
  let entryTrigger: HTMLElement | null = null;
  const openEntry = (
    journalId: string,
    line: GeneralLedgerData["lines"][number],
    element: HTMLElement | null,
  ) => {
    entryTrigger = element;
    const amount = isZeroMoney(line.debit) ? line.credit : line.debit;
    setOpened({
      id: journalId,
      preview: {
        id: journalId,
        entryNumber: line.postingSequence,
        date: line.date,
        description: line.narration.replace(/^Reversal of ([^\s:]+):/, "Reversal:"),
        ...(line.name ? { name: line.name } : {}),
        amount,
        currency: ledger.value()?.currency,
      },
    });
  };
  const sheetFocus = (): HTMLElement | null => {
    if (entryTrigger?.isConnected) return entryTrigger;
    const id = opened()?.id;
    const again = [...document.querySelectorAll<HTMLElement>("[data-entry-id]")].find(
      (element) => element.dataset.entryId === id,
    );
    return again ?? heading ?? null;
  };

  /** Where an amount leads: the activity behind it, in the population its own column was read from.
   * No revision is added; if the book moves before the click, the page says so and offers the report
   * again. `back` returns to this exact screen: it is worked out from the screen's state, so a choice
   * made after the figures arrived (accounts with no activity shown) is in it. */
  const back = () => {
    const query = serializeState(state());
    return `${window.location.pathname}${query ? `?${query}` : ""}`;
  };
  const hrefsFor = (scope: {
    asOf: string;
    periodStart: string;
    yearStart: string;
    populationHash: string;
    comparison: { asOf: string; periodStart: string; populationHash: string } | null;
  }): ReportHrefs => {
    const column = (which: "current" | "comparison") =>
      which === "comparison" && scope.comparison
        ? {
            asOf: scope.comparison.asOf,
            start: scope.comparison.periodStart,
            hash: scope.comparison.populationHash,
            yearStart:
              yearContaining(years(), scope.comparison.asOf)?.startsOn ??
              scope.comparison.periodStart,
          }
        : {
            asOf: scope.asOf,
            start: scope.periodStart,
            hash: scope.populationHash,
            yearStart: scope.yearStart,
          };
    const pin = state().revision;
    return {
      account: (accountId, span, which) => {
        const c = column(which);
        const query = new URLSearchParams({
          accountId,
          asOf: c.asOf,
          population: c.hash,
          reportFrom: c.start,
          from: span === "range" ? c.start : c.yearStart,
          to: c.asOf,
          back: back(),
        });
        // The way back names the account, so the figure that was pressed has the focus on return.
        const returnTo = new URLSearchParams(query.get("back")?.split("?")[1] ?? "");
        returnTo.set("focus", accountId);
        query.set("back", `${window.location.pathname}?${returnTo.toString()}`);
        if (pin !== undefined) query.set("revision", pin);
        return `/ledger?${query.toString()}`;
      },
      entry: (journalId) => {
        const c = column("current");
        const query = new URLSearchParams({
          asOf: c.asOf,
          population: c.hash,
          reportFrom: c.start,
        });
        if (pin !== undefined) query.set("revision", pin);
        return `/journal/${encodeURIComponent(journalId)}?${query.toString()}`;
      },
      tagAccounts: "/accounts",
    };
  };
  // What a link needs of a report is what every column of a by-month report has too.
  const coreHrefs = (
    data: Pick<Core, "asOf" | "periodStart" | "fiscalYear" | "populationHash" | "comparison">,
  ) =>
    hrefsFor({
      asOf: data.asOf,
      periodStart: data.periodStart,
      yearStart: data.fiscalYear.startsOn,
      populationHash: data.populationHash,
      comparison: data.comparison,
    });
  const flowHrefs = (data: CashFlow) =>
    hrefsFor({
      asOf: data.asOf,
      periodStart: data.periodStart,
      yearStart: data.fiscalYear.startsOn,
      populationHash: data.ledgerPopulationHash,
      comparison: data.comparison,
    });
  const ledgerHrefs = (data: Ledger) =>
    hrefsFor({
      asOf: data.asOf,
      periodStart: data.periodStart,
      yearStart: data.fiscalYear.startsOn,
      populationHash: data.populationHash,
      comparison: null,
    });

  const toast = useToast();
  const [exporting, setExporting] = createSignal(false);
  /** Said to a screen reader while a file is prepared; a finished download is confirmed by a toast, as on an
   * account's page, and nothing is added to the row of choices. */
  const [message, setMessage] = createSignal("");
  /** The population on screen for the statement being shown: what a downloaded file must match. */
  const shownPopulation = (): string | undefined =>
    tab() === "cash-flow"
      ? onScreen(flow)?.populationHash
      : tab() === "general-ledger"
        ? onScreen(ledger)?.populationHash
        : onScreen(core)?.populationHash;
  const pinTags = (tagsRevision: string | undefined) =>
    tagsRevision === undefined ? {} : { tagsRevision };
  const downloadCsv = async () => {
    const shared = base();
    if (!shared || exporting()) return;
    if (byPeriod()) {
      // The periods are several reads laid side by side and no single service file says so: the file is
      // made from exactly the figures on screen, which are the service's own.
      const reports = onScreen(monthly);
      if (!reports) return;
      const file = monthlyCsv({
        statement: tab() === "balance-sheet" ? "balance-sheet" : "profit-loss",
        bookName: book.value() ?? "",
        reports,
      });
      saveCsvFile(file.filename, file.mediaType, file.content);
      toast.show({ message: t().actions.exported(file.filename) });
      return;
    }
    setExporting(true);
    setMessage(t().actions.exporting);
    try {
      const compared =
        tab() === "trial-balance" || tab() === "general-ledger" ? {} : withComparison();
      const input: ApplicationInputs["reports.export"] = {
        statement: tab(),
        ...shared,
        ...compared,
        // Only the profit and loss has a share of income, and the service refuses it for any other file.
        ...(tab() === "profit-loss" ? withShare() : {}),
        // The cash flow reads account tags, and the profit and loss reads tax lines for its cost of goods
        // sold; naming the revision shown reproduces what is on screen.
        ...(tab() === "cash-flow" && onScreen(flow)
          ? { tagsRevision: (onScreen(flow) as CashFlow).tagsRevision }
          : {}),
        ...(tab() === "profit-loss" ? pinTags(onScreen(core)?.tagsRevision) : {}),
      };
      const file = await client.read("reports.export", input);
      saveCsvFile(file.filename, file.mediaType, file.content);
      const shown = shownPopulation();
      // A file that is the books as they are now, newer than the screen, is said by the report itself, which
      // offers it again; the download is confirmed the same way either way.
      if (shown !== undefined && file.populationHash !== shown) setStale(true);
      setMessage("");
      toast.show({ message: t().actions.exported(file.filename) });
    } catch {
      // The app's own words: the service's sentence is never shown (ruling of 2026-11-28).
      setMessage("");
      toast.show({ message: t().actions.exportFailed, tone: "problem" });
    } finally {
      setExporting(false);
    }
  };

  /** Export, at the end of the statement's title line: a CSV of what is on screen, or the page printed. */
  const exportMenu = (): JSX.Element => (
    <ExportMenu
      label={t().toolbar.export}
      disabled={!base()}
      actions={[
        {
          id: "csv",
          label: t().actions.exportCsv,
          disabled: exporting() || (byPeriod() && !monthly.value()),
          onSelect: () => void downloadCsv(),
        },
        {
          id: "print",
          label: t().actions.print,
          onSelect: () => window.print(),
        },
      ]}
    />
  );

  // Each view is given the figures as a getter, so a new read updates it in place; the pager, the
  // tabs and whatever has focus are never rebuilt.
  const statement = (value: ReportTab): JSX.Element => (
    <Switch>
      <Match when={value === "cash-flow"}>
        <Loaded loader={flow} what={t().statements.cashFlow}>
          {(data) => (
            <CashFlowView
              onReload={readAgain}
              data={data()}
              hrefs={flowHrefs(data())}
              bookName={book.value() ?? undefined}
              hideTitle
              actions={exportMenu()}
            />
          )}
        </Loaded>
      </Match>
      <Match when={value === "general-ledger"}>
        <Loaded loader={ledger} what={t().statements.generalLedger}>
          {(data) => (
            <GeneralLedgerView
              data={data()}
              hrefs={ledgerHrefs(data())}
              bookName={book.value() ?? undefined}
              hideTitle
              actions={exportMenu()}
              onPage={(page) => update({ page })}
              onOpenEntry={openEntry}
            />
          )}
        </Loaded>
      </Match>
      <Match when={value === "profit-loss" && byPeriod()}>
        <MonthlyStatement>
          <Loaded loader={monthly} what={byQuarter() ? t().quarterly.loading : t().monthly.loading}>
            {(data) => (
              <ProfitLossMonthlyView
                onReload={readAgain}
                reports={data()}
                hrefsFor={coreHrefs}
                bookName={book.value() ?? undefined}
                showZero={state().showZero}
                hideTitle
                actions={exportMenu()}
              />
            )}
          </Loaded>
        </MonthlyStatement>
      </Match>
      <Match when={value === "balance-sheet" && byPeriod()}>
        <MonthlyStatement>
          <Loaded loader={monthly} what={byQuarter() ? t().quarterly.loading : t().monthly.loading}>
            {(data) => (
              <BalanceSheetMonthlyView
                onReload={readAgain}
                reports={data()}
                hrefsFor={coreHrefs}
                bookName={book.value() ?? undefined}
                showZero={state().showZero}
                hideTitle
                actions={exportMenu()}
              />
            )}
          </Loaded>
        </MonthlyStatement>
      </Match>
      <Match when={value === "profit-loss"}>
        <Loaded loader={core} what={t().statements.profitLoss}>
          {(data) => (
            <ProfitLossView
              onReload={readAgain}
              data={data()}
              hrefs={coreHrefs(data())}
              bookName={book.value() ?? undefined}
              showZero={state().showZero}
              hideTitle
              actions={exportMenu()}
            />
          )}
        </Loaded>
      </Match>
      <Match when={value === "balance-sheet"}>
        <Loaded loader={core} what={t().statements.balanceSheet}>
          {(data) => (
            <BalanceSheetView
              onReload={readAgain}
              data={data()}
              hrefs={coreHrefs(data())}
              bookName={book.value() ?? undefined}
              showZero={state().showZero}
              hideTitle
              actions={exportMenu()}
            />
          )}
        </Loaded>
      </Match>
      <Match when={value === "trial-balance"}>
        <Loaded loader={core} what={t().statements.trialBalance}>
          {(data) => (
            <TrialBalanceView
              onReload={readAgain}
              data={data()}
              hrefs={coreHrefs(data())}
              bookName={book.value() ?? undefined}
              showZero={state().showZero}
              hideTitle
              actions={exportMenu()}
            />
          )}
        </Loaded>
      </Match>
    </Switch>
  );

  /** A report by month or quarter: said plainly when the range has more periods than a page can hold,
   * and otherwise the periods, read at one book revision. */
  const MonthlyStatement = (props: { children: JSX.Element }) => (
    <Show
      when={!tooManyPeriods()}
      fallback={
        <Notice
          title={byQuarter() ? t().quarterly.tooManyTitle : t().monthly.tooManyTitle}
          tone="info"
          role="status"
        >
          <p>
            {byQuarter()
              ? t().quarterly.tooMany(MAX_QUARTER_COLUMNS)
              : t().monthly.tooMany(MAX_MONTH_COLUMNS)}
          </p>
        </Notice>
      }
    >
      {props.children}
    </Show>
  );

  const tabLabel = (value: ReportTab): string =>
    t().statements[
      {
        "profit-loss": "profitLoss",
        "balance-sheet": "balanceSheet",
        "cash-flow": "cashFlow",
        "trial-balance": "trialBalance",
        "general-ledger": "generalLedger",
      }[value] as keyof ReturnType<typeof t>["statements"]
    ];
  const compareNote = () => {
    const shared = base();
    if (state().compare === "none" || !shared) return undefined;
    // The last figures read, not `shown`: the note sits in the picker, and a line that vanished for
    // every read would move the controls under a person's hand.
    const data = tab() === "cash-flow" ? flow.value() : core.value();
    const first = firstDay();
    return data?.comparison === null &&
      data?.warnings.some((warning) => warning.code === "comparison_unavailable") &&
      first !== undefined
      ? t().compare.unavailable(formatDate(first))
      : undefined;
  };
  /** Said politely when a statement arrives, for people who cannot see it appear. */
  const announcement = () => {
    const shared = base();
    if (!shared || shownPopulation() === undefined) return "";
    // A person who cannot see a column appear is told that the statement now has it.
    const shares =
      tab() === "profit-loss" && state().share === "income" ? `, ${t().share.announce}` : "";
    return `${tabLabel(tab())}, ${describeRange({ from: shared.from, to: shared.asOf })}${shares}.`;
  };

  const statementTabs = createMemo<readonly NavTab[]>(() =>
    STATEMENT_TABS.map((key) => ({
      path: `/reports?${serializeState({ ...state(), tab: key, page: 1 })}`,
      label: tabLabel(key),
      current: tab() === key ? "page" : undefined,
    })),
  );

  return (
    <section class="app-reports">
      <PageHeader
        titleId="reports-title"
        titleRef={(element) => {
          heading = element;
        }}
        title={tabLabel(tab())}
      />
      <Loading
        ready={calendar.value() !== undefined || calendar.error() !== undefined}
        shape="report"
        label={t().views.loadingBook}
      >
        <Show
          when={calendar.error() === undefined}
          fallback={<Failure error={calendar.error()} retry={reloadAll} />}
        >
          <Show when={ready()}>
            <Show when={notice()}>
              <p class="rt-hint" role="status">
                {notice()}
              </p>
            </Show>
            <Show when={state().revision}>
              <Notice title={t().pinnedTitle} tone="info" role="status">
                <p>{t().pinned}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  label={t().pinnedAction}
                  onClick={() => update({ revision: undefined })}
                />
              </Notice>
            </Show>
            <div class="rt-report-page rt-sheet">
              <SectionTabs
                label={t().index.statements}
                tabs={statementTabs()}
                renderLink={(entry, extras) => (
                  <AppLink
                    href={entry.path}
                    class={extras.class}
                    current={entry.current}
                    onClick={(event) => {
                      if (browserKeeps(event)) return;
                      const url = new URL(entry.path, window.location.origin);
                      const next = url.searchParams.get("tab") as ReportTab | null;
                      if (!next || !STATEMENT_TABS.includes(next)) return;
                      event.preventDefault();
                      update({ tab: next, page: 1 });
                    }}
                  >
                    {extras.children}
                  </AppLink>
                )}
              />
              <ReportControls
                calendar={fiscal()}
                range={state().range}
                onRange={(range: DateRangeValue) => update({ range, page: 1 })}
                compare={state().compare}
                onCompare={(compare: CompareChoice) => update({ compare })}
                canCompare={canBeCompared(tab()) && hasEarlier()}
                compareChoices={compareChoices()}
                compareNote={compareNote()}
                by={state().by}
                onBy={onBy}
                canBeByMonth={canBeByMonth(tab())}
                share={state().share === "income"}
                onShare={onShare}
                canShare={canShare(tab())}
                canShowEmpty={canShowEmpty(tab())}
                showEmpty={state().showZero}
                onShowEmpty={(showZero: boolean) => update({ showZero })}
              />
              <Show when={stale()}>
                <ReportState state="stale" onRetry={readAgain} />
              </Show>
              <Show when={base()} fallback={<p class="rt-hint">{t().period.chooseDates}</p>}>
                {statement(tab())}
              </Show>
            </div>
            <p class="rt-sr-only" role="status" aria-live="polite">
              {announcement()}
            </p>
            <p class="rt-sr-only" role="status" aria-live="polite">
              {message()}
            </p>
          </Show>
        </Show>
      </Loading>
      <AppTransactionDrawer
        client={client}
        journalId={opened()?.id ?? null}
        preview={opened()?.preview}
        revision={state().revision}
        returnFocus={sheetFocus}
        onClose={() => setOpened(null)}
        onChanged={reloadAll}
      />
    </section>
  );
}
