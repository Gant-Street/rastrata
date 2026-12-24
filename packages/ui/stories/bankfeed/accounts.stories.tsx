import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { BANKFEED_NEW_ACCOUNT, BankfeedAccounts, BankfeedReview } from "../../src";
import {
  chart,
  goneAccount,
  linkedChecking,
  linkedTied,
  offers,
  skippedPersonal,
  unlinkedEuro,
  unlinkedSavings,
  unsupportedCustom,
  waitingCard,
  waitingChecking,
} from "./fixtures";
import { Frame } from "./frame";

/** The accounts SimpleFIN Bridge lists, drawn as Banks and cards draws a bank. A story sends nothing. */
const meta = {
  title: "Lanes/Bankfeed/Accounts",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => {};
const base = {
  state: "ready",
  chart,
  bookCurrency: "USD",
  busy: null,
  refreshing: false,
  errors: {},
  notes: {},
  connected: true,
  onRefresh: noop,
  onLink: noop,
  onUnlink: noop,
  offers,
} as const;

/** One account is read, and the bank holds more than Rastrata has read; the other waits with its account chosen. */
export const OneLinkedOneNot: Story = {
  name: "One linked, with its feed balance, and one not linked",
  render: () => (
    <Frame>
      <BankfeedAccounts {...base} accounts={[linkedChecking, unlinkedSavings]} />
    </Frame>
  ),
};
/** The books explain the bank's balance: nothing is said. */
export const BalanceExplained: Story = {
  name: "The books explain the feed balance",
  render: () => (
    <Frame>
      <BankfeedAccounts {...base} accounts={[linkedTied]} />
    </Frame>
  ),
};
/** Two banks, each account waiting with its place chosen already and the day it starts. */
export const NothingLinkedYet: Story = {
  render: () => (
    <Frame>
      <BankfeedAccounts {...base} accounts={[unlinkedSavings, unlinkedEuro]} />
    </Frame>
  ),
};
export const EverythingAtOnce: Story = {
  name: "Linked, not linked, in euros, cannot be linked, gone",
  render: () => (
    <Frame>
      <BankfeedAccounts
        {...base}
        accounts={[
          linkedChecking,
          unlinkedSavings,
          skippedPersonal,
          unlinkedEuro,
          unsupportedCustom,
          goneAccount,
        ]}
      />
    </Frame>
  ),
};
/** The answer was refused: the service's reason sits under the choice. */
export const LinkRefused: Story = {
  render: () => (
    <Frame>
      <BankfeedAccounts
        {...base}
        accounts={[unlinkedSavings]}
        errors={{
          "ACT-savings-0002": "1100 Business Savings is already read from another account.",
        }}
      />
    </Frame>
  ),
};
/** Statement files already cover the first days: one button starts the day after them. */
export const LinkedWithNotes: Story = {
  render: () => (
    <Frame>
      <BankfeedAccounts
        {...base}
        accounts={[linkedTied]}
        overlaps={{ "ACT-checking-0001": { through: "2026-09-15", startOn: "2026-09-16" } }}
      />
    </Frame>
  ),
};
export const Linking: Story = {
  render: () => (
    <Frame>
      <BankfeedAccounts {...base} accounts={[unlinkedSavings]} busy="ACT-savings-0002" />
    </Frame>
  ),
};
export const NoAccounts: Story = {
  render: () => (
    <Frame>
      <BankfeedAccounts {...base} accounts={[]} />
    </Frame>
  ),
};
/** A book with no bank account yet: a new account, named as the bank names it, is chosen. */
export const NoChartAccounts: Story = {
  render: () => (
    <Frame>
      <BankfeedAccounts
        {...base}
        chart={[]}
        accounts={[{ ...unlinkedSavings, suggested: BANKFEED_NEW_ACCOUNT }]}
      />
    </Frame>
  ),
};
/** The evidence says nothing and the books hold two cards it could be: the owner chooses. */
export const OwnerChooses: Story = {
  name: "Nothing tells which card it is",
  render: () => (
    <Frame>
      <BankfeedAccounts {...base} accounts={[waitingCard]} />
    </Frame>
  ),
};
export const Loading: Story = {
  render: () => (
    <Frame>
      <BankfeedAccounts {...base} state="loading" accounts={[]} />
    </Frame>
  ),
};
export const Failed: Story = {
  render: () => (
    <Frame>
      <BankfeedAccounts {...base} state="error" accounts={[]} />
    </Frame>
  ),
};
/** Back from connecting: one review of every account, its place chosen from the evidence and the day it starts. */
export const Review: Story = {
  name: "The review after connecting",
  render: () => (
    <Frame>
      <BankfeedReview
        accounts={[waitingChecking, unlinkedSavings, waitingCard, unlinkedEuro]}
        chart={chart}
        offers={offers}
        onSave={noop}
        onLater={noop}
      />
    </Frame>
  ),
};
