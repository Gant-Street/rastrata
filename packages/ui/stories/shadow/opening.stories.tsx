import { createSignal, type JSX } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  CutoverStep,
  OpeningBalanceTable,
  OpeningEntryReview,
  OpeningIssueList,
  OpeningScreen,
  type OpeningScreenProps,
  UiProvider,
} from "../../src";
import {
  accounts,
  entry,
  issues,
  postedEntry,
  prepared,
  reviewed,
  screen,
  sections,
  sources,
} from "./fixtures";

const Frame = (props: { children: JSX.Element }) => (
  <UiProvider>
    <div class="rt-theme">{props.children}</div>
  </UiProvider>
);

const meta = {
  title: "Lanes/Shadow/Opening balances",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const show = (props: OpeningScreenProps): Story => ({
  render: () => (
    <Frame>
      <OpeningScreen {...props} />
    </Frame>
  ),
});

/** A fresh book: the start date is filled in, no balance is typed, and the review says what it waits for. */
export const Empty: Story = show(screen.empty);

/** Balances typed. The offset is calculated and shown as its own row. The accounts whose statements start on the
 * date are ticked, each with what the date does to it; the one main button is Review the entry. */
export const Typing: Story = show(screen.typing);

/** An amount that cannot be read says why beside its field. The review stays closed until each is
 * fixed, and says how many there are. */
export const AmountProblems: Story = show({
  ...screen.typing,
  balances: {
    ...screen.typing.balances,
    sections: sections({ "1000": "12,000.00", "1010": "25oo.25", "2000": "523.105" }).map(
      (section) => ({
        ...section,
        rows: section.rows.map((row) =>
          row.id === "1010"
            ? { ...row, debit: "", credit: "", error: "Enter a number, like 1,234.56." }
            : row.id === "2000"
              ? { ...row, debit: "", credit: "", error: "Use two decimal places at most." }
              : row,
        ),
      }),
    ),
    // Only the amount that reads counts: the totals are of it and the offset that balances it.
    entered: { debit: "12000.00", credit: "0.00" },
    totals: { debit: "12000.00", credit: "12000.00" },
    offset: { code: "3900", name: "Opening balance equity", side: "credit", amount: "12000.00" },
    problems: 2,
  },
});

/** The start date is typed and not saved yet: the review saves it, so nothing waits for a separate press. */
/** The books already hold past years and no start date is saved: the page opens on that, with the start date the
 * day after the last entry, before any balance is typed. */
export const HistoryAlreadyIn: Story = show({
  ...screen.empty,
  history: {
    entries: 39,
    through: "2026-10-12",
    startOn: "2026-10-13",
    pending: false,
    onStart: () => {},
    onAnyway: () => {},
  },
});

/** The start date was saved from that sheet: the page says so once, over the steps. */
export const HistoryStarted: Story = show({
  ...screen.empty,
  historyStarted: "2026-10-13",
  cutover: {
    ...screen.empty.cutover,
    date: "2026-10-13",
    recorded: { date: "2026-10-13", recordedAt: "2026-12-11T09:15:00.000Z", by: "owner" },
  },
});

export const CutoverNotRecorded: Story = show({
  ...screen.typing,
  cutover: { ...screen.typing.cutover, recorded: null },
});

/** No account is named for opening balances: the person chooses which equity account takes the difference, from
 * the real ones, with none chosen for them. The review waits for the choice. */
export const OffsetToChoose: Story = show({
  ...screen.typing,
  balances: {
    ...screen.typing.balances,
    offset: null,
    offsetRequired: true,
    offsetChoices: [
      { value: "3000", label: "3000 Owner's investment" },
      { value: "3100", label: "3100 Owner's draw" },
    ],
    totals: { debit: "15800.75", credit: "598.10" },
  },
});

/** The one review: the balances are one line that opens again to change them, and the review shows the exact entry
 * once, a warning with a button to look at what it is about, and the one button that posts it. */
export const Reviewed: Story = show(reviewed);

/** Errors name their row or account; an error that names an account links to its field. The balances stay open and
 * the errors are by the button, since that is where they are fixed. */
export const ReviewedWithErrors: Story = show({
  ...screen.typing,
  review: {
    stage: "reviewed",
    stale: false,
    entry: null,
    issues,
    valid: false,
    onReview: () => {},
  },
});

/** The balances changed after the review: the review is gone, the balances are open, and the main button is Review
 * the entry again. */
export const ReviewStale: Story = show({
  ...reviewed,
  review: { ...reviewed.review, stale: true },
});

/** The review saves the start date and prepares the entry, in one press. */
export const Reviewing: Story = show({
  ...screen.typing,
  review: { ...screen.typing.review, stage: "reviewing" },
});

/** The review with nothing to look at: the exact entry the ledger will post, and Post. */
export const Prepared: Story = show(prepared);

/** A warning the person acts on comes with the way to act: a button to the entries it is about. A warning about the
 * entry's own month (it has ended and is still open, as every new book's is) is not shown. */
export const PreparedWithWarnings: Story = show(reviewed);

/** The ledger would refuse the entry: Post is disabled and the reasons are listed. */
export const PreparedButRefused: Story = show({
  ...prepared,
  review: {
    ...prepared.review,
    valid: false,
    problems: ["Period November is closed. Reopen it before posting into it."],
  },
});

export const Posting: Story = show({
  ...prepared,
  post: { pending: true, done: false, onPost: () => {} },
});

export const PostRefused: Story = show({
  ...prepared,
  post: {
    pending: false,
    done: false,
    error: "The ledger refused the entry: the plan no longer matches the book.",
    onPost: () => {},
  },
});

/** The sources once the date is fixed: each starts on it, with how many earlier transactions it set aside. */
const postedSources = sources
  .filter((source) => source.action !== "unmapped")
  .map((source) =>
    source.provider === "stripe"
      ? source
      : {
          ...source,
          startOn: "2026-11-01",
          after: null,
          action: "unchanged" as const,
          excluded: source.excluded + source.wouldExclude - source.wouldRestore,
          wouldExclude: 0,
          wouldRestore: 0,
        },
  );

const postedOpening = {
  status: "posted" as const,
  date: "2026-10-31",
  entryHref: "/journal/source-8f2c",
  entry: postedEntry,
  onReverse: () => {},
};

/** Posted: the balances the entry holds, the next thing to do as the one main button, and the day the books start
 * with what each statement set aside. Opening and reversing the entry are in the page's menu. */
export const Posted: Story = show({
  ...screen.empty,
  opening: postedOpening,
  cutover: { ...screen.empty.cutover, locked: true, sources: postedSources },
});

/** Entered by hand, as one journal against Opening balance equity before the start date: it counts as the opening
 * entry, a second one is not offered, and there is no date to fill in. */
export const PostedByHand: Story = show({
  ...screen.empty,
  opening: { ...postedOpening, byHand: true, entryHref: "/journal/j-4417" },
});

/** Posted from this screen just now: the confirmation takes the focus and says what was done. */
export const PostedJustNow: Story = show({
  ...screen.empty,
  opening: postedOpening,
  cutover: { ...screen.empty.cutover, locked: true, sources: postedSources },
  post: { pending: false, done: true, onPost: () => {} },
});

export const Reversed: Story = show({ ...screen.typing, opening: { status: "reversed" } });

/** An entry was reviewed and not posted, earlier: reviewing again picks it up. */
export const PlannedNotPosted: Story = show({ ...screen.typing, opening: { status: "planned" } });

/** The reply to a write was lost. Resuming the original request is the only thing offered. */
export const Uncertain: Story = show({ ...screen.typing, uncertain: { resuming: false } });

export const Resuming: Story = show({ ...screen.typing, uncertain: { resuming: true } });

export const Loading: Story = show({ ...screen.empty, state: "loading" });

/** Opened before the books are set up: not an error, and the way forward. */
export const NoBook: Story = show({ ...screen.empty, state: "error", noBook: true });

export const LoadFailed: Story = show({ ...screen.empty, state: "error", onRetry: () => {} });

/** A file was read: it says how many balances it filled. */
export const FileRead: Story = show({
  ...screen.typing,
  balances: {
    ...screen.typing.balances,
    file: { reading: false, message: "Read 5 balances from opening-balances.csv." },
  },
});

export const FileFailed: Story = show({
  ...screen.typing,
  balances: {
    ...screen.typing.balances,
    file: {
      reading: false,
      error: 'Row 8: No account has the code "9999". Add the account, or fix the code.',
    },
  },
});

/** A hundred and fifty accounts: the table scrolls inside its own box and stays usable. */
export const ManyAccounts: Story = show({
  ...screen.empty,
  balances: {
    ...screen.empty.balances,
    sections: [
      {
        id: "assets",
        title: "Assets",
        rows: Array.from({ length: 150 }, (_, index) => ({
          id: `a${index}`,
          code: String(1000 + index),
          name: `Account number ${index + 1}`,
          role: "asset" as const,
          value: "",
          debit: "",
          credit: "",
        })),
      },
    ],
  },
});

/** New: the equity account is chosen, so the offset row names it and the review can go ahead. */
export const OffsetChosen: Story = show({
  ...screen.typing,
  balances: {
    ...screen.typing.balances,
    offset: { code: "3000", name: "Owner's investment", side: "credit", amount: "15202.65" },
    offsetRequired: true,
    offsetValue: "3000",
    offsetChoices: [
      { value: "3000", label: "3000 Owner's investment" },
      { value: "3100", label: "3100 Owner's draw" },
    ],
  },
});

/** New: the start date is before the books' first day. The field says so, once, and the calendar offers no earlier
 * day; the review waits. */
export const DateBeforeTheBooks: Story = show({
  ...screen.typing,
  cutover: {
    ...screen.typing.cutover,
    date: "2025-12-31",
    dateError: "Pick a date on or after Jan 1, 2026.",
    recorded: null,
  },
});

/** Hostile and very long text is data: shown as text, wrapped, never as markup. */
export const LongAndHostileNames: Story = show({
  ...screen.typing,
  balances: {
    ...screen.typing.balances,
    sections: [
      {
        id: "assets",
        title: "Assets",
        rows: [
          {
            id: "1000",
            code: "1000",
            name: "<img src=x onerror=alert(1)> Operating account at a bank with a very long name that keeps going and going and going",
            role: "asset",
            value: "100.00",
            debit: "100.00",
            credit: "",
          },
          {
            id: "1010",
            code: "1010",
            name: '=HYPERLINK("http://example.invalid", "click")',
            role: "asset",
            value: "",
            debit: "",
            credit: "",
          },
        ],
      },
    ],
  },
});

// ---- Parts -----------------------------------------------------------------------------------

export const BalanceTableAlone: Story = {
  render: () => (
    <Frame>
      <OpeningBalanceTable
        currency="USD"
        sections={sections({ "1000": "12,000.00", "2000": "523.10" })}
        offset={{
          code: "3900",
          name: "Opening balance equity",
          side: "credit",
          amount: "11476.90",
        }}
        entered={{ debit: "12000.00", credit: "523.10" }}
        totals={{ debit: "12000.00", credit: "12000.00" }}
        onInput={() => {}}
        onBlur={() => {}}
        onToggle={() => {}}
      />
    </Frame>
  ),
};

/** An overdrawn bank account: its balance is a credit, the side a bank account does not usually have, so on a phone
 * (where Debit and Credit have no columns) it says so under its field. The others say nothing. */
export const OverdrawnAccount: Story = {
  render: () => (
    <Frame>
      <OpeningBalanceTable
        currency="USD"
        sections={sections({ "1000": "-350.00", "1010": "2,500.25", "2000": "523.10" }).map(
          (section) => ({
            ...section,
            rows: section.rows.map((row) =>
              row.id === "1000" ? { ...row, debit: "0.00", credit: "350.00" } : row,
            ),
          }),
        )}
        offset={{
          code: "3900",
          name: "Opening balance equity",
          side: "credit",
          amount: "1627.15",
        }}
        entered={{ debit: "2500.25", credit: "873.10" }}
        totals={{ debit: "2500.25", credit: "2500.25" }}
        onInput={() => {}}
        onBlur={() => {}}
        onToggle={() => {}}
      />
    </Frame>
  ),
};

/** Interactive: Down and Enter move to the next amount, Up to the previous one. */
export const BalanceTableKeyboard: Story = {
  render: () => {
    const [open, setOpen] = createSignal(false);
    const [values, setValues] = createSignal<Record<string, string>>({});
    return (
      <Frame>
        <OpeningBalanceTable
          currency="USD"
          sections={sections(values()).map((section) => ({
            ...section,
            collapsed: section.collapsible ? !open() : false,
          }))}
          offset={null}
          entered={{ debit: "0.00", credit: "0.00" }}
          totals={{ debit: "0.00", credit: "0.00" }}
          onInput={(id, value) => setValues({ ...values(), [id]: value })}
          onBlur={() => {}}
          onToggle={() => setOpen(!open())}
        />
      </Frame>
    );
  },
};

export const EntryAlone: Story = {
  render: () => (
    <Frame>
      <OpeningEntryReview entry={entry} />
    </Frame>
  ),
};

export const EntryThatDoesNotBalance: Story = {
  render: () => (
    <Frame>
      <OpeningEntryReview entry={{ ...entry, credit: "15800.74", balanced: false }} />
    </Frame>
  ),
};

export const IssuesAlone: Story = {
  render: () => (
    <Frame>
      <OpeningIssueList issues={issues} />
    </Frame>
  ),
};

export const CutoverStepDefault: Story = {
  render: () => (
    <Frame>
      <CutoverStep
        date="2026-11-01"
        accounts={accounts}
        sources={[]}
        recorded={null}
        locked={false}
        onDate={() => {}}
        onToggle={() => {}}
      />
    </Frame>
  ),
};

/** What the date would do to each kind of source, before it is recorded. */
export const CutoverStepWithEffects: Story = {
  render: () => (
    <Frame>
      <CutoverStep
        date="2026-11-01"
        accounts={accounts}
        sources={sources}
        recorded={{ date: "2026-10-15", recordedAt: "2026-10-16T08:00:00.000Z", by: "owner" }}
        locked={false}
        stripeNote="Stripe's first day is Jun 1, 2026. Recording the start date moves it to Nov 1, 2026, because nothing has been imported from Stripe yet."
        notes={[
          "No account is marked as having statements, so no import source starts on the date.",
        ]}
        onDate={() => {}}
        onToggle={() => {}}
      />
    </Frame>
  ),
};

export const CutoverStepRecorded: Story = {
  render: () => (
    <Frame>
      <CutoverStep
        date="2026-11-01"
        accounts={accounts}
        sources={sources
          .slice(0, 2)
          .map((source) => ({ ...source, action: "unchanged", after: null }))}
        recorded={{ date: "2026-11-01", recordedAt: "2026-11-02T09:15:00.000Z", by: "owner" }}
        locked={false}
        onDate={() => {}}
        onToggle={() => {}}
      />
    </Frame>
  ),
};

export const CutoverStepLocked: Story = {
  render: () => (
    <Frame>
      <CutoverStep
        date="2026-11-01"
        accounts={accounts}
        sources={sources
          .slice(0, 2)
          .map((source) => ({ ...source, action: "unchanged", after: null }))}
        recorded={{ date: "2026-11-01", recordedAt: "2026-11-02T09:15:00.000Z", by: "owner" }}
        locked
        onDate={() => {}}
        onToggle={() => {}}
      />
    </Frame>
  ),
};

export const CutoverStepError: Story = {
  render: () => (
    <Frame>
      <CutoverStep
        date="2025-12-31"
        firstDay="2026-01-01"
        dateError="Pick a date on or after Jan 1, 2026."
        accounts={accounts}
        sources={[]}
        recorded={null}
        locked={false}
        error="The start date could not be recorded: the book's calendar runs from Jan 1, 2026 to Dec 31, 2026."
        onDate={() => {}}
        onToggle={() => {}}
      />
    </Frame>
  ),
};

export const CutoverStepPending: Story = {
  render: () => (
    <Frame>
      <CutoverStep
        date="2026-11-01"
        accounts={accounts}
        sources={sources}
        previewing
        recorded={null}
        locked={false}
        onDate={() => {}}
        onToggle={() => {}}
      />
    </Frame>
  ),
};

export const CutoverStepNoAccounts: Story = {
  render: () => (
    <Frame>
      <CutoverStep
        date=""
        accounts={[]}
        sources={[]}
        recorded={null}
        locked={false}
        onDate={() => {}}
        onToggle={() => {}}
      />
    </Frame>
  ),
};

/** Right to left: the layout mirrors and amounts stay left to right. */
export const RightToLeft: Story = {
  render: () => (
    <UiProvider>
      <div class="rt-theme" dir="rtl" lang="ar">
        <OpeningScreen {...reviewed} />
      </div>
    </UiProvider>
  ),
};
