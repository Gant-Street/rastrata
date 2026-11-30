import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { RampAccount } from "../../src/ramp/ramp-account";

const ACCOUNTS = [
  { id: "2010", label: "Ramp Corporate Card" },
  { id: "2020", label: "Business Credit Card" },
];

const meta: Meta<typeof RampAccount> = {
  title: "Connections/RampAccount",
  component: RampAccount,
  parameters: { layout: "padded" },
};

export default meta;
type Story = StoryObj<typeof RampAccount>;

export const Connected: Story = {
  args: {
    businessName: "Willow Lane Goods LLC",
    startOn: "2026-01-01",
    dateline: "Updated today at 2:15 PM",
    ledgerAccountId: "2010",
    accountOptions: ACCOUNTS,
    canConfigure: true,
    inboxHref: "/inbox",
  },
};

export const NeedsCardAccount: Story = {
  args: {
    businessName: "Willow Lane Goods LLC",
    dateline: "Connected just now",
    attention: "Choose a credit card account below so Ramp transactions know where to book.",
    ledgerAccountId: null,
    accountOptions: ACCOUNTS,
    canConfigure: true,
  },
};

export const SandboxMode: Story = {
  args: {
    businessName: "Willow Lane Demo",
    note: "Sandbox",
    startOn: "2026-01-01",
    dateline: "Updated today at 1:40 PM",
    ledgerAccountId: "2010",
    accountOptions: ACCOUNTS,
    canConfigure: true,
    inboxHref: "/inbox",
  },
};

export const Disconnected: Story = {
  args: {
    businessName: "Willow Lane Goods LLC",
    note: "Disconnected",
    dateline: "Last updated Oct 14, 2026",
    ledgerAccountId: "2010",
    accountOptions: ACCOUNTS,
    canConfigure: false,
  },
};
