import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { type JSX, Show } from "solid-js";
import {
  BankfeedAccounts,
  type BankfeedAccountView,
  BankfeedActions,
  BankfeedAttentionList,
  type BankfeedAttentionView,
  BankfeedConnection,
  BankfeedDaily,
  BankfeedReview,
  BankfeedSyncPanel,
  type BankfeedSyncState,
  bankfeedWords as words,
  PageHeader,
} from "../../src";
import {
  attention,
  chart,
  dailyOff,
  dailyOn,
  failedRun,
  offers,
  run,
  savedChecking,
  savedEuro,
  savedSavings,
  scheduledRun,
  unlinkedEuro,
  unlinkedSavings,
  waitingCard,
  waitingChecking,
  workingCard,
  workingChecking,
  workingSavings,
} from "./fixtures";
import { Frame } from "./frame";

/** The whole Banks and cards page of a Rastrata a person runs themselves, in the order the owner meets it: connect
 * with a setup token, one review of every account the bank brought (each with its place in the books chosen from the
 * evidence, and the day it starts), then the banks as Banks and cards draws them. The page is composed here as the
 * application composes it; a story sends nothing. The people, banks and accounts are made up. */
const meta = {
  title: "Lanes/Bankfeed/Page",
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => {};

function Page(props: {
  connected: boolean;
  accounts?: readonly BankfeedAccountView[];
  review?: boolean;
  attention?: readonly BankfeedAttentionView[];
  sync?: BankfeedSyncState;
  failure?: string;
  pausedUntil?: string;
  daily?: boolean;
  children?: JSX.Element;
}) {
  const accounts = () => props.accounts ?? [];
  const nothingRead = () => !accounts().some((account) => account.state === "linked");
  return (
    <Frame>
      <section class="rt-bankfeed-page" aria-labelledby="story-bankfeed-page">
        <PageHeader
          titleId="story-bankfeed-page"
          title={words.title}
          description={
            props.connected
              ? props.daily === false
                ? words.pageLineManual
                : words.pageLine
              : undefined
          }
          actions={
            props.connected ? (
              <BankfeedActions
                blocked={
                  nothingRead() ? words.syncBlocked : props.pausedUntil ? words.paused : null
                }
                syncing={props.sync === "running"}
                onSync={noop}
                onRefresh={noop}
                history={[run, scheduledRun]}
                onDisconnect={noop}
              />
            ) : undefined
          }
        />
        <BankfeedConnection connected={props.connected} onConnect={noop} />
        <Show when={props.connected}>
          <BankfeedAttentionList items={props.attention ?? []} />
          <BankfeedSyncPanel
            state={props.sync ?? "idle"}
            progress={props.sync === "running" ? { calls: 2, lines: 37 } : null}
            pause={props.pausedUntil ? { message: "", until: props.pausedUntil } : null}
            lastRun={props.sync === "failed" ? failedRun : run}
            failure={props.failure ?? null}
            onSync={noop}
            onResume={noop}
          />
          <BankfeedAccounts
            state="ready"
            accounts={accounts()}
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
          <Show when={!nothingRead()}>
            <BankfeedDaily
              settings={props.daily === false ? dailyOff : dailyOn}
              scheduler
              onSave={noop}
            />
          </Show>
          <Show when={props.review}>
            <BankfeedReview
              accounts={accounts()}
              chart={chart}
              offers={offers}
              onSave={noop}
              onLater={noop}
            />
          </Show>
        </Show>
      </section>
    </Frame>
  );
}

const justConnected = [waitingChecking, unlinkedSavings, waitingCard, unlinkedEuro];

/** 1. Before anything: one sentence, the setup token, one button. */
export const NotConnected: Story = {
  name: "1. Not connected",
  render: () => <Page connected={false} />,
};
/** 2. Back from connecting: one review of every account, each with its place chosen and the day it starts. The card
 * the evidence says nothing about waits for the owner. */
export const ReviewAfterConnecting: Story = {
  name: "2. The review after connecting",
  render: () => <Page connected accounts={justConnected} review />,
};
/** 3. After Save: three accounts are read from their first day, and the card waits on its row with its question. */
export const OneLeftForLater: Story = {
  name: "3. Saved, with one account left for later",
  render: () => <Page connected accounts={[savedChecking, savedSavings, waitingCard, savedEuro]} />,
};
/** 3b. Later, for every account: nothing is read yet, so there is nothing to sync, and each row asks. */
export const AllLeftForLater: Story = {
  name: "3b. Later, for every account",
  render: () => <Page connected accounts={justConnected} />,
};
/** 4. A week later: what each account holds and what waits for review, and the daily sync. */
export const Working: Story = {
  name: "4. Working",
  render: () => (
    <Page connected accounts={[workingChecking, workingSavings, workingCard, savedEuro]} />
  ),
};
/** 4b. The daily sync is off: new transactions come in when the owner syncs. */
export const WorkingByHand: Story = {
  name: "4b. Working, daily sync off",
  render: () => (
    <Page
      connected
      daily={false}
      accounts={[workingChecking, workingSavings, workingCard, savedEuro]}
    />
  ),
};
export const Syncing: Story = {
  name: "5. Syncing",
  render: () => (
    <Page connected sync="running" accounts={[workingChecking, workingSavings, workingCard]} />
  ),
};
/** A bank wants the owner to sign in again, and a transaction could not be read exactly. */
export const NeedsYou: Story = {
  name: "6. Needs you",
  render: () => (
    <Page
      connected
      attention={attention}
      accounts={[workingChecking, workingSavings, workingCard]}
    />
  ),
};
export const SyncFailed: Story = {
  name: "7. The last sync did not finish",
  render: () => (
    <Page
      connected
      sync="failed"
      failure={failedRun.errorMessage ?? ""}
      accounts={[workingChecking, workingSavings, workingCard]}
    />
  ),
};
export const Paused: Story = {
  name: "8. Paused for the day",
  render: () => (
    <Page
      connected
      pausedUntil="2026-10-12T07:00:00.000Z"
      accounts={[workingChecking, workingSavings, workingCard]}
    />
  ),
};
