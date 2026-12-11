import type { Meta, StoryObj } from "storybook-solidjs-vite";
import type { ComponentProps } from "solid-js";
import {
  BankfeedAccounts,
  type BankfeedAccountView,
  BankfeedActions,
  type BankfeedRunView,
  BankfeedSyncPanel,
  bankfeedWords as words,
  PageHeader,
  problemWords,
} from "../../src";
import {
  chart,
  failedRun,
  offers,
  run,
  scheduledRun,
  unlinkedSavings,
  workingChecking,
} from "./fixtures";
import { Frame } from "./frame";

/** The latest sync, where the page says it: the page's Sync now, what needs the person above the banks, and each
 * bank's dateline for when it was last read. A story sends nothing. */
const meta = {
  title: "Lanes/Bankfeed/Sync",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => {};
const base = {
  state: "idle",
  lastRun: null,
  onSync: noop,
  onResume: noop,
} as const;

function Page(props: {
  panel: ComponentProps<typeof BankfeedSyncPanel>;
  /** Why Sync now is not offered. */
  blocked?: string;
  /** The earlier syncs, in the page's menu. */
  history?: readonly BankfeedRunView[];
  account?: BankfeedAccountView;
}) {
  return (
    <Frame>
      <section class="rt-bankfeed-page" aria-labelledby="story-bankfeed-title">
        <PageHeader
          titleId="story-bankfeed-title"
          title={words.title}
          description={words.pageLine}
          actions={
            <BankfeedActions
              blocked={props.panel.state === "uncertain" ? words.syncUncertain : props.blocked}
              syncing={props.panel.state === "running"}
              onSync={noop}
              onRefresh={noop}
              history={props.history ?? []}
              onDisconnect={noop}
            />
          }
        />
        <BankfeedSyncPanel {...props.panel} />
        <BankfeedAccounts
          state="ready"
          accounts={[props.account ?? workingChecking]}
          chart={chart}
          bookCurrency="USD"
          busy={null}
          refreshing={false}
          errors={{}}
          notes={{}}
          connected
          onRefresh={noop}
          onLink={noop}
          onUnlink={noop}
          offers={offers}
        />
      </section>
    </Frame>
  );
}

const neverRead: BankfeedAccountView = {
  ...workingChecking,
  bookBalance: null,
  review: null,
  link: {
    ...(workingChecking.link as NonNullable<BankfeedAccountView["link"]>),
    through: null,
    lastSyncAt: null,
  },
};

/** Linked and not read yet: the bank's dateline says it waits for transactions. */
export const NeverSynced: Story = {
  render: () => <Page panel={base} account={neverRead} />,
};
/** A sync that worked says nothing: the dateline and the counts to review are the result. */
export const Done: Story = {
  render: () => <Page panel={{ ...base, lastRun: run }} history={[run, failedRun, scheduledRun]} />,
};
export const Running: Story = {
  render: () => (
    <Page panel={{ ...base, state: "running", progress: { calls: 2, lines: 140 }, lastRun: run }} />
  ),
};
/** Only the newest attempt is spoken of; the dateline keeps the time of the last read that worked. */
export const Failed: Story = {
  name: "The last sync failed",
  render: () => <Page panel={{ ...base, lastRun: failedRun }} history={[failedRun, run]} />,
};
export const CallFailed: Story = {
  name: "The service could not be reached",
  render: () => (
    <Page panel={{ ...base, state: "failed", failure: problemWords.unreachable, lastRun: run }} />
  ),
};
export const ReplyLost: Story = {
  render: () => <Page panel={{ ...base, state: "uncertain", lastRun: run }} />,
};
export const PausedForTheDay: Story = {
  name: "Paused: the day's budget is spent",
  render: () => (
    <Page
      panel={{
        ...base,
        lastRun: { ...run, disposition: "paused", newLines: 4 },
        pause: {
          message: "SimpleFIN Bridge limits how often Rastrata can ask.",
          until: "2026-10-05T07:00:00.000Z",
        },
      }}
    />
  ),
};
/** Nothing is read until an account has its place: Sync now is not offered, and the row asks. */
export const NotPossibleYet: Story = {
  render: () => <Page panel={base} blocked={words.syncBlocked} account={unlinkedSavings} />,
};
