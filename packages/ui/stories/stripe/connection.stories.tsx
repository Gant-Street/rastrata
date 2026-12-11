import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { Dialog, StripeConnection, StripeKeyForm, stripeWords as words } from "../../src";
import { keyBroken, keyMissing, rolesMade } from "./fixtures";
import { Block, StripePage } from "./page";

/** Connecting Stripe on a Rastrata a person runs themselves: one field, one button and the one link to where Stripe
 * makes keys. Nothing about accounts is asked, before or after. A story sends nothing and no key is anywhere. */
const meta = {
  title: "Lanes/Stripe/Key",
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => undefined;

/** Not connected: one sentence, the key, Connect, and the way to Stripe's keys. */
export const KeyMissing: Story = {
  render: () => (
    <StripePage>
      <StripeConnection keyInfo={keyMissing} onConnect={noop} />
    </StripePage>
  ),
};
/** Stripe refused the key: said under the field, in a sentence a person can act on. */
export const KeyUnusable: Story = {
  name: "Key refused",
  render: () => (
    <StripePage>
      <StripeConnection
        keyInfo={keyMissing}
        refused={words.keyRefusal("stripe_key_rejected")}
        onConnect={noop}
      />
    </StripePage>
  ),
};
/** The key saved earlier no longer works. */
export const KeySavedUnusable: Story = {
  name: "The saved key no longer works",
  render: () => (
    <StripePage>
      <StripeConnection keyInfo={keyBroken} onConnect={noop} />
    </StripePage>
  ),
};
export const Connecting: Story = {
  render: () => (
    <StripePage>
      <StripeConnection keyInfo={keyMissing} connecting onConnect={noop} />
    </StripePage>
  ),
};
/** Connected with a key that could also change things in Stripe: one quiet line, once. */
export const KeyUnrestrictedWarning: Story = {
  name: "Connected with a key that can also write",
  render: () => (
    <StripePage connected keyHeld>
      <Block keyEnding="4f2a" keyCanWrite roles={rolesMade} />
    </StripePage>
  ),
};
/** Changing the key, from the page's menu: the field again, checked with Stripe before it replaces the one kept. */
export const ChangeKey: Story = {
  name: "Changing the key",
  render: () => (
    <StripePage connected keyHeld>
      <Block keyEnding="4f2a" roles={rolesMade} />
      <Dialog open title={words.changeKey} description={words.changeKeyLead}>
        <StripeKeyForm onConnect={noop} submitLabel={words.save} pendingLabel={words.saving} />
      </Dialog>
    </StripePage>
  ),
};
/** The new key is for a different Stripe account: said under the field, and the old key keeps reading. */
export const ChangeKeyRefused: Story = {
  name: "Changing the key, refused",
  render: () => (
    <StripePage connected keyHeld>
      <Block keyEnding="4f2a" roles={rolesMade} />
      <Dialog open title={words.changeKey} description={words.changeKeyLead}>
        <StripeKeyForm
          onConnect={noop}
          error={words.keyRefusal("stripe_account_changed")}
          submitLabel={words.save}
          pendingLabel={words.saving}
        />
      </Dialog>
    </StripePage>
  ),
};
