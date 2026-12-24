import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { StripeAppConnect, stripeWords as words } from "../../src";
import { rolesMade, rolesRemoved } from "./fixtures";
import { Block, changeOne, StripePage } from "./page";

/** Stripe connected, drawn as a bank is on Banks and cards: one row, Stripe balance, and folded under it where each
 * kind of Stripe money goes in the books. Shown, never asked. The business and accounts are made up. */
const meta = {
  title: "Lanes/Stripe/Connected",
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => undefined;

/** The hosted service before Stripe is connected: one sentence and the button, which goes to Stripe and back. */
export const HostedNotConnected: Story = {
  name: "Hosted, not connected",
  render: () => (
    <StripePage>
      <StripeAppConnect canConnect onConnect={noop} />
    </StripePage>
  ),
};
export const HostedConnecting: Story = {
  name: "Hosted, taking the person to Stripe",
  render: () => (
    <StripePage>
      <StripeAppConnect canConnect connecting onConnect={noop} />
    </StripePage>
  ),
};
/** Just connected: the first reading runs. The accounts are made already; nothing is asked. */
export const Reading: Story = {
  name: "Connected, the first reading",
  render: () => (
    <StripePage connected syncing>
      <Block
        dateline="Syncing now"
        progress={words.importingFrom("Jan 1, 2026")}
        balance={null}
        review={null}
        roles={rolesMade}
      />
    </StripePage>
  ),
};
/** Working: the balance, what waits for review, and the fold closed. */
export const Working: Story = {
  name: "Connected and reading",
  render: () => (
    <StripePage connected>
      <Block />
    </StripePage>
  ),
};
/** Working where the service holds the key: the block says how the key ends, and never shows it. */
export const WorkingWithKey: Story = {
  name: "Connected by key",
  render: () => (
    <StripePage connected keyHeld>
      <Block keyEnding="4f2a" roles={rolesMade} />
    </StripePage>
  ),
};
/** The fold open: each kind of Stripe money and its account; those not needed yet say they are made when needed. */
export const FoldOpen: Story = {
  name: "Connected, where Stripe goes in your books",
  render: () => (
    <StripePage connected keyHeld>
      <Block keyEnding="4f2a" roles={rolesMade} open />
    </StripePage>
  ),
};
/** Changing one account in place: the menu of Stripe fees, then Change account in books. */
export const ChangingOne: Story = {
  name: "Changing one account in place",
  render: () => (
    <StripePage connected>
      <Block open />
    </StripePage>
  ),
  play: async ({ canvasElement }) => changeOne(canvasElement, "Stripe fees"),
};
/** Changing where the Stripe balance itself is, from its row. */
export const ChangingBalance: Story = {
  name: "Changing the Stripe balance account",
  render: () => (
    <StripePage connected>
      <Block />
    </StripePage>
  ),
  play: async ({ canvasElement }) => changeOne(canvasElement, words.balanceRow),
};
/** The account Stripe fees went into was deleted: the one case that asks, with a new account chosen already. */
export const AccountRemoved: Story = {
  name: "An account that no longer exists",
  render: () => (
    <StripePage connected>
      <Block roles={rolesRemoved} />
    </StripePage>
  ),
};
export const TestMode: Story = {
  name: "Connected in test mode",
  render: () => (
    <StripePage connected>
      <Block note={words.practice} />
    </StripePage>
  ),
};
