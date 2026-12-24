import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { RampAccount } from "../../src/ramp/ramp-account";

/** The connected Ramp block. A story sends nothing. The business and accounts are made up. */
const CARDS = [
  { id: "2010", label: "2010 Ramp Corporate Card" },
  { id: "2020", label: "2020 Business Credit Card" },
];

const meta: Meta<typeof RampAccount> = {
  title: "Connections/RampAccount",
  component: RampAccount,
  parameters: { layout: "padded" },
};

export default meta;
type Story = StoryObj<typeof RampAccount>;

/** Working: where Ramp's cards go in the books is a fact, a link to the account; its change is in the page's menu. */
export const Connected: Story = {
  args: {
    businessName: "Willow Lane Goods LLC",
    startOn: "2026-01-01",
    dateline: "Updated today at 2:15 PM",
    ledgerAccountId: "2010",
    ledgerHref: "#account",
    review: { count: 12, href: "#review" },
    accountOptions: CARDS,
    canConfigure: true,
  },
};

/** Just connected: the card account named for Ramp is chosen already, a new account is offered, and one Save. */
export const NeedsCardAccount: Story = {
  args: {
    businessName: "Willow Lane Goods LLC",
    dateline: "Connected just now",
    ledgerAccountId: null,
    accountOptions: CARDS,
    newAccountName: "Ramp card",
    canConfigure: true,
  },
};

/** The books hold one card account: it is chosen already. */
export const OnlyCardAccount: Story = {
  name: "Needs card account, the books hold one card",
  args: {
    businessName: "Willow Lane Goods LLC",
    dateline: "Connected just now",
    ledgerAccountId: null,
    accountOptions: [{ id: "2020", label: "2020 Business Credit Card" }],
    newAccountName: "Ramp card",
    canConfigure: true,
  },
};

/** Two cards and nothing to tell them apart: the owner chooses one, or a new account. */
export const SeveralCards: Story = {
  name: "Needs card account, nothing tells which card",
  args: {
    businessName: "Willow Lane Goods LLC",
    dateline: "Connected just now",
    ledgerAccountId: null,
    accountOptions: [
      { id: "2020", label: "2020 Business Credit Card" },
      { id: "2030", label: "2030 Travel Card" },
    ],
    newAccountName: "Ramp card",
    canConfigure: true,
  },
};

/** The books hold no card account: nothing is asked, "Ramp card" is made and Ramp goes into it. */
export const MadeRampCard: Story = {
  name: "No card account in the books, so Ramp card is made",
  args: {
    businessName: "Willow Lane Goods LLC",
    startOn: "2026-01-01",
    dateline: "Updated today at 2:15 PM",
    ledgerAccountId: "2040",
    ledgerHref: "#account",
    review: { count: 31, href: "#review" },
    accountOptions: [{ id: "2040", label: "2040 Ramp card" }],
    canConfigure: true,
  },
};

export const SandboxMode: Story = {
  args: {
    businessName: "Willow Lane Demo",
    note: "Test mode",
    startOn: "2026-01-01",
    dateline: "Updated today at 1:40 PM",
    ledgerAccountId: "2010",
    ledgerHref: "#account",
    review: { count: 0, href: "#review" },
    accountOptions: CARDS,
    canConfigure: true,
  },
};

/** A member sees the same fact, in the same words, and cannot change it. */
export const Disconnected: Story = {
  args: {
    businessName: "Willow Lane Goods LLC",
    note: "Disconnected",
    dateline: "Last updated Oct 14, 2026",
    ledgerAccountId: "2010",
    ledgerHref: "#account",
    accountOptions: CARDS,
    canConfigure: false,
  },
};

/** A member, before an owner has chosen. */
export const WaitingForOwner: Story = {
  name: "Needs card account, seen by a member",
  args: {
    businessName: "Willow Lane Goods LLC",
    dateline: "Connected just now",
    ledgerAccountId: null,
    accountOptions: CARDS,
    canConfigure: false,
  },
};
