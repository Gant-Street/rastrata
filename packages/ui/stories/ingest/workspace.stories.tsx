import { createMemo, createSignal, onMount } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { userEvent, within } from "storybook/test";
import {
  type AcceptMode,
  type AccountChoiceItem,
  emptyInboxFilters,
  failureSummary,
  fromRuleOrMatch,
  type InboxActionNote,
  type InboxActions,
  type InboxCountsView,
  type InboxDetailView,
  type InboxFailure,
  type InboxFilterState,
  type InboxItemView,
  type InboxPendingView,
  type InboxProgress,
  type InboxTab,
  InboxWorkspace,
  UiProvider,
} from "../../src";
import {
  accountChoices,
  accounts,
  counts,
  detailOf,
  emptyCounts,
  findEntries,
  item,
  lines,
  manyLines,
  matchLines,
  payeeChart,
  lookAlikeLines,
  payeeLines,
  payoutRows,
  postedLines,
  sources,
  stripeAccountChoices,
  stripeChart,
  stripeReviewLines,
} from "./fixtures";
import { createNewAccountDemo } from "./new-account-demo";

/** A calendar-year book, today in late November, for the periods of the date filter. */
const CALENDAR = {
  years: [
    { startsOn: "2025-01-01", endsOn: "2025-12-31" },
    { startsOn: "2026-01-01", endsOn: "2026-12-31" },
  ],
  today: "2026-11-20",
};

type Scenario = {
  items?: InboxItemView[];
  pending?: InboxPendingView[];
  counts?: InboxCountsView;
  matching?: number;
  /** The view of the page: what waits for review, what is ready to post, what was set aside. */
  tab?: InboxTab;
  /** What the list holds when it is not one of those: the posted transactions, or everything (the
   * transactions a payout books are listed with the payout, as the page does when it is asked for them). */
  listing?: "posted" | "everything";
  state?: "loading" | "ready" | "error";
  refreshing?: boolean;
  busy?: boolean;
  uncertain?: boolean;
  progress?: InboxProgress;
  note?: InboxActionNote;
  selected?: number[];
  allMatching?: boolean;
  active?: number;
  detail?: "none" | "loading" | "error" | "ready";
  filters?: Partial<InboxFilterState>;
  withSources?: boolean;
  locale?: string;
  pageSize?: number;
  /** Suggestions ready to accept in the list (the number on "Accept N suggested"). */
  suggestions?: number;
  mode?: AcceptMode;
  /** The accounts the select offers. */
  accountChoices?: AccountChoiceItem[];
  /** Open the pane at once, as an address that names a transaction does. A story that chooses a
   * transaction (`active`) opens it. */
  pinned?: boolean;
  /** Whether Undo is offered on posted transactions (the page always does; false shows the list without it). */
  undo?: boolean;
  /** The list shows just the transactions the action in the note could not do, as "Show these" does. */
  showingFailed?: boolean;
  /** Open the New account form at once, as "Add" on a category field does with what was typed. */
  asking?: { name: string; kind: "expense" | "income" };
  /** Open the search for a match in the pane at once, as "Find a match" does. */
  finding?: boolean;
  /** How the search for a match answers: with the entries (the default), never, or with a failure. */
  findState?: "ready" | "loading" | "error";
  /** The chart, when a story numbers its accounts otherwise. */
  chart?: typeof accounts;
  /** The book says Stripe payouts come in and Stripe is not connected: a Stripe deposit offers to connect it, and
   * Not now takes the offer away. */
  stripeNudge?: boolean;
};

/** The real workspace over fictional lines. Ticking, filtering by tab, choosing a line and the
 * dialogs all work; the actions say what they would do and send nothing. */
function Harness(props: Scenario) {
  const all = () => props.items ?? lines;
  const [tab, setTab] = createSignal<InboxTab>(props.tab ?? "review");
  const [filters, setFilters] = createSignal<InboxFilterState>({
    ...emptyInboxFilters,
    ...props.filters,
  });
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(
    new Set((props.selected ?? []).map((index) => all()[index]?.id ?? "")),
  );
  const [allMatching, setAllMatching] = createSignal(props.allMatching ?? false);
  const [active, setActive] = createSignal<string | null>(all()[props.active ?? 0]?.id ?? null);
  const [message, setMessage] = createSignal<InboxActionNote | null>(props.note ?? null);
  const [page, setPage] = createSignal(1);
  const [showingFailed, setShowingFailed] = createSignal(props.showingFailed ?? false);
  const [stripeOffered, setStripeOffered] = createSignal(props.stripeNudge ?? false);
  // "New category…" opens the New account form; the account it adds joins the list and is chosen.
  const demo = createNewAccountDemo(props.chart ?? accounts);
  onMount(() => {
    if (props.asking) demo.request({ ...props.asking, chosen: () => undefined });
  });
  const view = createMemo(() => {
    // "Show these": just the transactions the action could not do, whatever their view.
    if (showingFailed()) {
      const failed = new Set(message()?.failed ?? []);
      return all().filter((row) => failed.has(row.id));
    }
    const status =
      props.listing === "everything"
        ? null
        : props.listing === "posted"
          ? ["posted"]
          : tab() === "review"
            ? ["new", "proposed"]
            : tab() === "ready"
              ? ["drafted"]
              : ["excluded"];
    const text = filters().text.trim().toLowerCase();
    const cover = filters().coveredBy;
    const { direction, minAmount, maxAmount, suggestion, from, to } = filters();
    const size = (amount: string) => Number(amount.replace("-", ""));
    return all().filter(
      (row) =>
        (!status || status.includes(row.status)) &&
        // Showing a payout's lines is a filter of its own; otherwise covered lines sit on All.
        (cover
          ? row.coveredBy?.providerId === cover
          : props.listing !== undefined || !row.coveredBy) &&
        (!filters().account ||
          row.ledgerAccountId === filters().account ||
          (filters().account === "provider:stripe" && row.line.provider === "stripe")) &&
        (!text || `${row.line.description} ${row.line.amount}`.toLowerCase().includes(text)) &&
        (!direction || row.line.amount.startsWith("-") === (direction === "out")) &&
        (!minAmount || size(row.line.amount) >= Number(minAmount)) &&
        (!maxAmount || size(row.line.amount) <= Number(maxAmount)) &&
        (!suggestion || Boolean(row.suggestion) === (suggestion === "suggested")) &&
        (!from || row.line.date >= from) &&
        (!to || row.line.date <= to),
    );
  });
  const size = props.pageSize ?? 50;
  const pageItems = createMemo(() => view().slice((page() - 1) * size, page() * size));
  const matching = () => props.matching ?? view().length;
  const detail = createMemo(
    (): { state: "none" | "loading" | "error" | "ready"; value?: InboxDetailView } => {
      if (props.detail && props.detail !== "ready") return { state: props.detail };
      const row = all().find((entry) => entry.id === active());
      return row
        ? {
            state: "ready",
            value: detailOf(row, {
              coveredCount: row.line.kind === "event" && !row.coveredBy ? 4 : 0,
            }),
          }
        : { state: "none" };
    },
  );
  const say = (title: string) => () =>
    setMessage({ tone: "info", title: `${title} (preview: nothing was stored).`, lines: [] });
  const actions: InboxActions = {
    accept: say("Posted the transactions"),
    categorize: say("Recorded the transactions"),
    exclude: say("Excluded the transactions"),
    restore: say("Returned the transactions to review"),
    match: say("Matched the transaction to the entry"),
    post: say("Posted the transactions"),
    stop: () => setMessage({ tone: "info", title: "Stopped.", lines: [] }),
  };
  const undo = (ids: readonly string[]) =>
    setMessage({
      tone: "info",
      title: `Undone: ${ids.length} waiting for review again (preview: nothing was stored).`,
      lines: [],
    });
  const demoEvidence = async () => ({
    blob: new Blob(
      [
        JSON.stringify(
          {
            merchant: "Oakline Office",
            date: "2026-11-18",
            items: [{ description: "Standing Desk", quantity: 1, total: "1849.37" }],
            subtotal: "2010.98",
            tax: "170.93",
            total: "1849.37",
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
    mediaType: "application/json",
    filename: "2026-11-18-apple-services-receipt.json",
  });

  return (
    <UiProvider locale={props.locale ?? "en-US"}>
      <div class="rt-theme rt-inbox-story">
        <InboxWorkspace
          state={props.state ?? "ready"}
          refreshing={props.refreshing ?? false}
          counts={props.counts ?? counts()}
          tab={tab()}
          onTab={(next) => {
            if (next !== "review") setFilters({ ...filters(), suggestion: "" });
            setTab(next);
            setPage(1);
          }}
          filters={filters()}
          onFilters={(patch) => setFilters({ ...filters(), ...patch })}
          calendar={CALENDAR}
          accountChoices={props.accountChoices ?? accountChoices}
          sources={props.withSources === false ? [] : sources}
          accounts={demo.accounts()}
          onNewAccount={demo.request}
          newAccountForm={<demo.Drawer />}
          firstDay="2026-01-01"
          items={pageItems()}
          pending={props.pending}
          matching={matching()}
          suggestions={
            props.suggestions ??
            view().filter((row) => row.suggestion && fromRuleOrMatch(row.suggestion)).length
          }
          mode={props.mode ?? "post"}
          page={page()}
          pageSize={size}
          onPage={setPage}
          activeId={active()}
          onActive={setActive}
          pinned={props.pinned ?? props.active !== undefined}
          selected={selected()}
          allMatching={allMatching()}
          onToggle={(ids, on) => {
            setAllMatching(false);
            setSelected((current) => {
              const next = new Set(current);
              for (const id of ids) on ? next.add(id) : next.delete(id);
              return next;
            });
          }}
          onSelectMatching={() => setAllMatching(true)}
          onClearSelection={() => {
            setSelected(new Set<string>());
            setAllMatching(false);
          }}
          detail={detail()}
          onRetryDetail={() => undefined}
          actions={actions}
          onLoadEvidence={demoEvidence}
          onFindMatches={(itemId, query) =>
            props.findState === "loading"
              ? new Promise(() => undefined)
              : props.findState === "error"
                ? Promise.reject(new Error("unavailable"))
                : Promise.resolve(
                    findEntries(
                      all().find((row) => row.id === itemId),
                      query,
                    ),
                  )
          }
          findingMatch={props.finding ?? false}
          {...(props.undo === false ? {} : { onUndo: undo })}
          busy={props.busy ?? false}
          progress={props.progress ?? null}
          note={message()}
          onDismissNote={() => {
            setMessage(null);
            setShowingFailed(false);
          }}
          onShowFailed={(show) => {
            setShowingFailed(show);
            setPage(1);
          }}
          showingFailed={showingFailed()}
          uncertain={props.uncertain ?? false}
          onResume={say("Resumed the original request")}
          onSaveSource={async () => null}
          onRetry={() => undefined}
          stripeNudge={
            stripeOffered()
              ? { href: "#connect-stripe", onNotNow: () => setStripeOffered(false) }
              : undefined
          }
          links={{
            entry: (id) => `#entry-${id}`,
            item: (id) => `#item-${id}`,
            rule: (id) => `#rule-${id}`,
            newRule: (id) => `#new-rule-${id}`,
            payee: (id) => `#payee-${id}`,
            reconciliation: (id) => `#reconciliation-${id}`,
            importHref: "#import",
            rulesHref: "#rules",
            connectHref: "#connect",
            views: { review: "#review", ready: "#ready", excluded: "#excluded", all: "#all" },
          }}
        />
      </div>
    </UiProvider>
  );
}

const meta = {
  title: "Lanes/Ingest/Inbox",
  component: Harness,
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Transactions waiting for a person, with the one thing to do on each row: the category is on the row (filled in
 * where one is suggested, a field that asks where none is) and so is Accept. The whole reason is in the pane.
 * Try it with the keyboard: Tab to the list, j and k to move, x to tick, a to accept, c to choose a category,
 * e to exclude, Enter to open the transaction beside the list, ? for the shortcuts. */
export const Default: Story = {};

/** Ticked transactions: the bar says exactly how many, and offers only what can apply to them. */
export const SelectedOnThePage: Story = { args: { selected: [0, 1, 3] } };

/** A thousand transactions at once, the way a first import goes: select everything that matches the filter. */
export const AllMatchingSelected: Story = {
  args: {
    items: manyLines(1800),
    counts: counts({ toReview: 1800, total: 1800 }),
    allMatching: true,
    selected: [0],
  },
};

/** The first import: thousands of transactions, fifty to a page, the counts and the pager doing the work. */
export const FirstImportBacklog: Story = {
  args: {
    items: manyLines(2000),
    counts: counts({
      toReview: 2000,
      total: 2000,
      drafted: 0,
      postable: 0,
      posted: 0,
      excluded: 0,
      covered: 0,
    }),
  },
};

export const ReadyToPost: Story = { args: { tab: "ready" } };
/** Posted transactions are listed with the payout that books them (and in All, the other view of the page).
 * Each says it is posted, and has Undo. */
export const Posted: Story = { args: { listing: "posted" } };

/** A posted transaction that is on a completed reconciliation says so with a check mark and the word,
 * in the list and in its detail, with a way to the reconciliation. The one dated after the statement
 * says nothing: it is on no statement yet. */
export const PostedAndReconciled: Story = {
  args: { items: postedLines, listing: "posted", counts: counts({ posted: 2 }), active: 0 },
};
export const PostedNotYetReconciled: Story = {
  args: { items: postedLines, listing: "posted", counts: counts({ posted: 2 }), active: 1 },
};
export const Excluded: Story = { args: { tab: "excluded", active: 0 } };
/** A transaction set aside as it came in, because it is from before the day the books start. Its row and
 * its pane say so in the app's words, with the date written out, and offer to return it. */
export const ExcludedBeforeStart: Story = { args: { tab: "excluded", active: 16 } };

/** Every transaction is decided: a calm state, with what is left offered once. */
export const CaughtUp: Story = {
  args: {
    items: lines.filter((row) => row.status !== "new" && row.status !== "proposed"),
    counts: counts({ toReview: 0, new: 0, proposed: 0 }),
    detail: "none",
  },
};

/** Nothing imported yet: it says so, and offers the two ways in. No account has brought anything, so there is none
 * to choose between, as in the application (which offers the accounts something came in for). */
export const EmptyInbox: Story = {
  args: { items: [], counts: emptyCounts, withSources: false, detail: "none", accountChoices: [] },
};

export const Searching: Story = { args: { filters: { text: "github" } } };

/** A business that takes cards through Stripe and has not connected it: its deposit from Stripe offers to connect
 * Stripe, above the category. Money out, and a line that only mentions Stripe, offer nothing. */
export const StripePayoutNotConnected: Story = {
  args: {
    items: [
      item({ date: "2026-10-17", amount: "1517.03", description: "STRIPE TRANSFER ST-T1U3V5W7" }),
      item({ date: "2026-10-12", amount: "-59.99", description: "ADOBE CREATIVE CLOUD" }),
      item({ date: "2026-10-10", amount: "962.18", description: "STRIPE TRANSFER ST-P3Q5R7S9" }),
    ],
    counts: counts({ toReview: 3, new: 3, proposed: 0 }),
    active: 0,
    stripeNudge: true,
  },
};

/** Filter open with money out from 50.00 and what needs a category: the dates are one field with ready-made
 * periods, as on All transactions. */
export const NarrowedByAmountAndCategory: Story = {
  args: { filters: { direction: "out", minAmount: "50.00", suggestion: "needs" } },
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector<HTMLButtonElement>(".rt-filter-button");
    button?.click();
  },
};
export const NoMatches: Story = {
  args: { filters: { text: "nothing like this" }, detail: "none" },
};

export const Loading: Story = { args: { state: "loading", detail: "loading" } };
export const LoadFailed: Story = { args: { state: "error", detail: "error" } };
export const Refreshing: Story = { args: { refreshing: true } };

/** A long action in steps, with a plain count and a way to stop between steps. */
export const WorkingThroughABacklog: Story = {
  args: {
    busy: true,
    progress: { label: "Accepting", done: 800, total: 1621 },
    selected: [0, 1],
  },
};

/** Transactions an action could not do, for the stories about what it did. Every name is invented. */
const MERCHANTS = ["HOTEL LISBOA CENTRO", "CAFE MARGOT PARIS", "BAHNHOF KIOSK", "MUSEO DEL MAR"];
const euroLines = Array.from({ length: 14 }, (_, index) =>
  item({
    date: `2026-09-${String(10 + index).padStart(2, "0")}`,
    amount: `-${40 + index * 7}.00`,
    description: `${MERCHANTS[index % MERCHANTS.length]} ${index + 1}`,
    currency: "EUR",
    flags: ["foreign_currency"],
  }),
);
const unmappedLines = Array.from({ length: 9 }, (_, index) => {
  const row = item({
    date: `2026-09-${String(1 + index).padStart(2, "0")}`,
    amount: `-${12 + index * 3}.50`,
    description: `CORNER HARDWARE ${index + 1}`,
  });
  return {
    ...row,
    ledgerAccountId: null,
    line: { ...row.line, provider: "ofx", accountKey: "ofx:011000138:4417-1c9a2b7e" },
  };
});
const drafted = (date: string, description: string, amount: string, postError: string) =>
  item({
    date,
    amount,
    description,
    status: "drafted",
    extra: { draftId: `d_${description}`, postError },
  });
const CLOSED = "The ledger refused this entry: Fiscal period period-2026-03 is closed";
const closedLines = [
  drafted("2026-03-03", "NORTHWIND COFFEE ROASTERS", "-64.00", CLOSED),
  drafted("2026-03-17", "BLUE HERON PRINTING", "-212.40", CLOSED),
];
const FAR =
  "2101-02-03 is past the last fiscal year Rastrata supports. The book's fiscal calendar covers 2026-01-01 to 2100-12-31.";
const farLines = [
  drafted("2101-02-03", "PINE STREET STORAGE", "-95.00", FAR),
  drafted("2101-02-03", "PINE STREET STORAGE", "-95.00", FAR),
];
const mixedLines = Array.from({ length: 16 }, (_, index) =>
  item({
    date: `2026-08-${String(1 + index).padStart(2, "0")}`,
    amount: `-${10 + index}.00`,
    description: `OAKWOOD SUPPLY ${index + 1}`,
  }),
);
const STRANGE = "Journal line 2 has no amount.";
const strangeLines = [
  drafted("2026-09-08", "MAPLE LANE CATERING", "-140.00", STRANGE),
  drafted("2026-09-09", "MAPLE LANE CATERING", "-60.00", STRANGE),
];

const failing = (
  rows: readonly InboxItemView[],
  failure: Omit<InboxFailure, "itemId">,
): InboxFailure[] => rows.map((row) => ({ itemId: row.id, ...failure }));

/** The note an action leaves, worded as the page words it: the reasons from what the service said. */
function resultNote(
  tone: InboxActionNote["tone"],
  title: string,
  failures: readonly InboxFailure[],
  rows: readonly InboxItemView[],
): InboxActionNote {
  const facts = new Map(
    rows.map((row) => [row.id, { date: row.line.date, currency: row.line.currency }]),
  );
  const summary = failureSummary(failures, (id) => facts.get(id));
  return {
    tone,
    title,
    lines: summary.lines,
    failed: summary.ids,
    ...(summary.raw.length > 0 ? { raw: summary.raw } : {}),
  };
}

const skippedNote = resultNote(
  "attention",
  "Posted 1,598 transactions. 23 could not be done.",
  [
    ...failing(euroLines, {
      code: "foreign_currency",
      message:
        "This line is in EUR and the book is in USD. Rastrata does not convert currencies. Exclude it, or book it by hand.",
    }),
    ...failing(unmappedLines, {
      code: "source_unmapped",
      message: "Choose which chart account this source belongs to first.",
    }),
  ],
  [...euroLines, ...unmappedLines],
);

/** What an action did, with the reasons for the transactions it could not do, grouped and counted, and
 * a way to show just those. Click "Show these 23" to see the list narrowed to them. */
export const ResultWithSkippedLines: Story = {
  args: { items: [...lines, ...euroLines, ...unmappedLines], note: skippedNote },
};

/** After "Show these 23": the list holds just the transactions that could not be done. "Show all" puts
 * the list back. */
export const ResultShowingTheOnesThatFailed: Story = {
  args: {
    items: [...lines, ...euroLines, ...unmappedLines],
    note: skippedNote,
    showingFailed: true,
  },
};

/** The books refused two postings because their month is closed. The month is named from the
 * transactions' dates; the period's id the service names never shows. */
export const ResultFailed: Story = {
  args: {
    items: [...lines, ...closedLines],
    note: resultNote(
      "problem",
      "Posted 12 transactions. 2 could not be posted and are still drafts.",
      failing(closedLines, { code: "posting_rejected", message: CLOSED }),
      closedLines,
    ),
  },
};

/** A transaction dated past the last fiscal year the book can keep cannot post (the calendar grows by itself
 * up to then). The refusal says why; the transactions that did post stay posted. */
export const PostingRefusedForItsDate: Story = {
  args: {
    tab: "ready",
    items: [...lines, ...farLines],
    note: resultNote(
      "problem",
      "Posted 11 transactions. 2 could not be posted and are still drafts.",
      failing(farLines, { code: "calendar_not_configured", message: FAR }),
      farLines,
    ),
  },
};

/** More reasons than a note lists: the largest four, and how many more there are. */
export const ResultWithManyReasons: Story = {
  args: {
    items: [...lines, ...mixedLines],
    note: resultNote(
      "attention",
      "Saved 40 transactions as drafts. 16 could not be done.",
      [
        ...failing(mixedLines.slice(0, 5), { code: "zero_amount", message: "" }),
        ...failing(mixedLines.slice(5, 9), { code: "match_exists", message: "" }),
        ...failing(mixedLines.slice(9, 12), { code: "proposal_stale", message: "" }),
        ...failing(mixedLines.slice(12, 14), { code: "same_account", message: "" }),
        ...failing(mixedLines.slice(14, 15), { code: "split_mismatch", message: "" }),
        ...failing(mixedLines.slice(15), { code: "draft_missing", message: "" }),
      ],
      mixedLines,
    ),
  },
};

/** A reason the app has no words for: one plain sentence, and the service's text in a quiet Details
 * fold for support. Open Details to read it. */
export const ResultWithAnUnknownReason: Story = {
  args: {
    tab: "ready",
    items: [...lines, ...strangeLines],
    note: resultNote(
      "problem",
      "Posted 6 transactions. 2 could not be posted and are still drafts.",
      failing(strangeLines, { code: "posting_invalid", message: STRANGE }),
      strangeLines,
    ),
  },
};

/** The reply was lost: resume the original request, never replace it. */
export const UncertainWrite: Story = { args: { uncertain: true } };

/** A Stripe payout is one summary entry; the transactions it books are evidence and follow it. */
export const PayoutAndItsLines: Story = {
  args: {
    items: [...payoutRows, ...lines.slice(0, 3)],
    listing: "everything",
    counts: counts({ total: 9, covered: 4, toReview: 4 }),
    active: 0,
    withSources: false,
  },
};

/** Stripe's payouts in words, in For review: the payout is named by what it carried ("Stripe payout, 4 sales"),
 * whether it came in before payouts were named in words (stored by Stripe's id, named when shown) or after, and its
 * pane says what the one entry is. */
export const StripePayoutsInWords: Story = {
  args: {
    items: [...stripeReviewLines, ...lines.slice(0, 2)],
    counts: counts({ toReview: 5 }),
    active: 0,
    withSources: false,
    chart: stripeChart,
  },
};

/** The bank deposit of a Stripe payout: it is suggested to clear Stripe payouts on the way, and says which payout it
 * is by the payout's date, not by Stripe's id. */
export const StripeDepositSuggested: Story = {
  args: {
    items: [...stripeReviewLines, ...lines.slice(0, 2)],
    counts: counts({ toReview: 5 }),
    active: 1,
    withSources: false,
    chart: stripeChart,
  },
};

/** A transaction that is booked together with its payout shows why it cannot be decided on its own. */
export const CoveredLine: Story = {
  args: {
    items: [...payoutRows, ...lines.slice(0, 3)],
    listing: "everything",
    active: 1,
    counts: counts({ total: 9, covered: 4, toReview: 4 }),
  },
};

/** Text from a bank is shown exactly as received: an instruction, hidden characters, a very long
 * memo, another currency, right-to-left text. None of it is ever acted on. */
export const HostileAndAwkwardText: Story = { args: { active: 8 } };
export const HiddenCharacters: Story = { args: { active: 9 } };
export const AnotherCurrency: Story = { args: { active: 10 } };
export const LongMemo: Story = { args: { active: 7 } };
export const RightToLeft: Story = { args: { active: 12 } };
export const TransferSuggestion: Story = { args: { active: 2 } };
export const MatchSuggestion: Story = { args: { active: 3 } };
/** A transaction whose payee has a category: it is suggested that category, says where it came from, and
 * is counted in Accept above the list with the rules' suggestions. A rule's line and a guess are beside it. */
export const PayeeCategorySuggestion: Story = {
  args: {
    items: payeeLines,
    counts: counts({ toReview: 3 }),
    active: 0,
    withSources: false,
    chart: payeeChart,
  },
};

/** It may be a transaction another source already brought in: the row says so, and its button says what it does. */
export const PossibleDuplicate: Story = {
  args: { items: lookAlikeLines, counts: counts({ toReview: 3 }), active: 0, withSources: false },
};

/** It was a second payment: a category is chosen for it instead. */
export const PossibleDuplicateIsASecondPayment: Story = {
  args: { items: lookAlikeLines, counts: counts({ toReview: 3 }), active: 0, withSources: false },
  async play() {
    const choose = await within(document.body).findByRole("button", { name: "Categorize" });
    await userEvent.click(choose);
  },
};

/** The way from a payee's suggestion to the payee, where its category is changed or cleared. */
export const PayeeCategoryOpenPayee: Story = {
  args: {
    items: payeeLines,
    counts: counts({ toReview: 3 }),
    active: 0,
    withSources: false,
    chart: payeeChart,
  },
  async play() {
    const more = await within(document.body).findByRole("button", { name: "More actions" });
    await userEvent.click(more);
  },
};

/** Entered by hand before the bank's transaction arrived: the entry comes first, and recording another
 * has to be chosen as a second payment. */
export const AlreadyInTheBooks: Story = { args: { active: 17 } };

/** The transactions of the stories about finding a match by hand, after a few of the usual ones. */
const withMatchLines = [...lines.slice(0, 5), ...matchLines];

/** Nothing was suggested: the category is asked for, and Find a match is beside it, for a payment that was
 * typed in by hand before the bank's transaction arrived. */
export const NothingSuggested: Story = {
  args: { items: withMatchLines, counts: counts({ toReview: 7 }), active: 5 },
};

/** Find a match, by hand: the entries on this account for exactly this amount that no other transaction is
 * linked to, the closest first and chosen. Match links the transaction to the one chosen and books nothing.
 * Type in the search, or widen the dates. */
export const FindAMatch: Story = {
  args: { items: withMatchLines, counts: counts({ toReview: 7 }), active: 5, finding: true },
};

/** Nothing for this amount within two weeks: one button looks at every date. Press Search all dates to see
 * the check written six weeks before it cleared. */
export const FindAMatchNothingNear: Story = {
  args: { items: withMatchLines, counts: counts({ toReview: 7 }), active: 6, finding: true },
};

/** While the entries are being looked for. */
export const FindAMatchLoading: Story = {
  args: {
    items: withMatchLines,
    counts: counts({ toReview: 7 }),
    active: 5,
    finding: true,
    findState: "loading",
  },
};

/** The entries could not be read: say so, and try again. */
export const FindAMatchFailed: Story = {
  args: {
    items: withMatchLines,
    counts: counts({ toReview: 7 }),
    active: 5,
    finding: true,
    findState: "error",
  },
};

/** Match was pressed and the link is being made. */
export const FindAMatchMatching: Story = {
  args: {
    items: withMatchLines,
    counts: counts({ toReview: 7 }),
    active: 5,
    finding: true,
    busy: true,
  },
};

/** A transaction matched to an entry already in the books shows that entry, and the row is the way to it. */
export const MatchAccepted: Story = {
  args: {
    items: [...postedLines, ...matchLines],
    listing: "posted",
    counts: counts({ posted: 3 }),
    active: 4,
  },
};
export const SuggestionWithProblems: Story = { args: { active: 1 } };

/** The detail of a transaction that has a draft, and of one that was posted. */
export const DraftedLine: Story = { args: { tab: "ready", active: 0 } };

/** A provider account with no chart account: its transactions wait until one is chosen. It is named as its file
 * names it ("Bank account 4417"), and Choose account asks where it goes. */
export const AccountsNeedChoosing: Story = { args: {} };

/** A category that is not in the books yet: a row's category field lists expenses first for money out, and
 * typing a name that matches nothing offers to add it. This is the New account form that opens, with the name
 * that was typed and the type the money suggests. */
export const NewCategoryForm: Story = {
  args: { asking: { name: "Coffee beans", kind: "expense" } },
};

/** A right-to-left locale mirrors the layout; the figures stay left to right. */
export const RightToLeftLayout: Story = { args: { locale: "ar" } };

/** The book is set to keep drafts: Accept saves a draft in Ready to post, and the bar above the list says so
 * before anything is done. */
export const SavesDrafts: Story = { args: { mode: "draft" } };

/** One account chosen: the tabs, the counts and the list are that account's, and its name is not repeated on
 * every row. */
export const OneAccountChosen: Story = {
  args: { filters: { account: "1000" }, counts: counts({ toReview: 980 }) },
};

/** Stripe connected: it sits with the bank accounts, and choosing it lists what Stripe reported. */
export const StripeConnected: Story = {
  args: {
    accountChoices: stripeAccountChoices,
    filters: { account: "provider:stripe" },
    withSources: false,
  },
};

/** Posted transactions each have Undo, which reverses the entry and returns the transaction to For review. */
export const PostedWithUndo: Story = { args: { listing: "posted", active: 0 } };

/** Without Undo (a place that cannot take things back) the list shows no button for it. */
export const PostedWithoutUndo: Story = { args: { listing: "posted", undo: false } };

/** Ramp corporate card transaction carrying a cardholder memo, merchant category, opaque provider UUID,
 * and an attached receipt with inline View and Download actions. */
export const RampWithReceipt: Story = {
  args: {
    items: [
      {
        id: "ramp-item-1",
        status: "new",
        ledgerAccountId: "2010",
        batchId: "batch-ramp-1",
        flags: [],
        proposalCount: 0,
        ingestedAt: "2026-11-18T18:00:00Z",
        line: {
          kind: "bankLine",
          provider: "ramp",
          accountKey: "ramp:willow:card:usd",
          providerId: "5b1c2d3e-4f50-4a61-8b72-9c83ad94be05",
          rawIndex: 0,
          date: "2026-11-18",
          amount: "-1849.37",
          currency: "USD",
          description: "OAKLINE OFFICE",
          counterparty: "Oakline Office",
          reference: "5b1c2d3e-4f50-4a61-8b72-9c83ad94be05",
          memo: "Standing Desk\nCardholder: Maya Chen | Ramp category: Electronics",
          attachments: [
            {
              sha256: "a".repeat(64),
              kind: "receipt",
              filename: "ramp-receipt-0f1e2d3c-4b5a-4697-8877-665544332211.pdf",
              summary: "Oakline Office — Standing Desk, Total $1,849.37",
            },
          ],
        },
      },
      ...lines.slice(0, 4),
    ],
    counts: counts({ toReview: 5, total: 5 }),
    active: 0,
    pinned: true,
    withSources: false,
  },
};

/** Unsettled bank and card authorizations sit read-only above settled review rows with a square Pending cell. */
export const PendingAuthorizations: Story = {
  args: {
    pending: [
      {
        id: "ramp\u0000ramp:card:usd\u0000auth-1",
        provider: "ramp",
        accountKey: "ramp:card:usd",
        providerId: "auth-1",
        ledgerAccountId: "2000",
        date: "2026-03-21",
        amount: "-48.20",
        currency: "USD",
        description: "LINEAR.APP",
        counterparty: "Linear",
        seenAt: "2026-03-21T16:10:00Z",
      },
      {
        id: "bank\u0000bank:1000\u0000auth-2",
        provider: "bank",
        accountKey: "bank:1000",
        providerId: "auth-2",
        ledgerAccountId: "1000",
        date: "2026-03-21",
        amount: "-124.50",
        currency: "USD",
        description: "DELTA AIR LINES ATLANTA GA",
        seenAt: "2026-03-21T15:02:00Z",
      },
    ],
  },
};

/** When all settled transactions have been reviewed, "All caught up" still says so, and says the pending hold under
 * it will come here once the bank settles it. The hold stays visible, read-only, without a checkbox. */
export const PendingOnly: Story = {
  args: {
    items: lines.filter((row) => row.status !== "new" && row.status !== "proposed"),
    counts: counts({ toReview: 0, new: 0, proposed: 0, pending: 1 }),
    detail: "none",
    pending: [
      {
        id: "ramp\u0000ramp:card:usd\u0000auth-3",
        provider: "ramp",
        accountKey: "ramp:card:usd",
        providerId: "auth-3",
        ledgerAccountId: "2000",
        date: "2026-03-21",
        amount: "-48.20",
        currency: "USD",
        description: "LINEAR.APP",
        counterparty: "Linear",
        seenAt: "2026-03-21T16:10:00Z",
      },
    ],
  },
};
