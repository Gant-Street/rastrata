import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  BankfeedAccounts,
  BankfeedActions,
  BankfeedConnection,
  bankfeedWords as words,
  PageHeader,
} from "../../src";
import { chart, offers, run, workingChecking, workingSavings } from "./fixtures";
import { Frame } from "./frame";

const meta = {
  title: "Lanes/Bankfeed/Connection",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => {};

export const NotConnected: Story = {
  render: () => (
    <Frame>
      <BankfeedConnection connected={false} onConnect={noop} />
    </Frame>
  ),
};
export const Connecting: Story = {
  render: () => (
    <Frame>
      <BankfeedConnection connected={false} connecting onConnect={noop} />
    </Frame>
  ),
};
export const TokenRefused: Story = {
  render: () => (
    <Frame>
      <BankfeedConnection
        connected={false}
        connectFailure="This setup token was already used, or it does not exist. Make a new one at SimpleFIN Bridge and paste it here."
        onConnect={noop}
      />
    </Frame>
  ),
};
export const ReplyLost: Story = {
  render: () => (
    <Frame>
      <BankfeedConnection connected={false} connectUncertain onConnect={noop} />
    </Frame>
  ),
};
/** Connected: the page's buttons are Sync now and a menu (Check for new accounts, Sync history, Disconnect), and the
 * banks are the page. Nothing says "connected": that is the normal state. */
export const Connected: Story = {
  render: () => (
    <Frame>
      <section class="rt-bankfeed-page" aria-labelledby="story-bankfeed-title">
        <PageHeader
          titleId="story-bankfeed-title"
          title={words.title}
          description={words.pageLine}
          actions={
            <BankfeedActions
              syncing={false}
              onSync={noop}
              onRefresh={noop}
              history={[run]}
              onDisconnect={noop}
            />
          }
        />
        <BankfeedConnection connected onConnect={noop} />
        <BankfeedAccounts
          state="ready"
          accounts={[workingChecking, workingSavings]}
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
  ),
};
export const SavedConnectionUnusable: Story = {
  render: () => (
    <Frame>
      <BankfeedConnection
        connected
        problem="Only you may read the saved connection. Run: chmod 600 /Users/example/rastrata/data/simplefin.access"
        onConnect={noop}
      />
    </Frame>
  ),
};
export const Loading: Story = {
  render: () => (
    <Frame>
      <BankfeedConnection state="loading" connected={false} onConnect={noop} />
    </Frame>
  ),
};
export const Failed: Story = {
  render: () => (
    <Frame>
      <BankfeedConnection state="error" connected={false} onConnect={noop} />
    </Frame>
  ),
};
