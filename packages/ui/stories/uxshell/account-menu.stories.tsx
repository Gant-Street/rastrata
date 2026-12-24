import { createSignal } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { type AccountBilling, AccountMenu, type AccountTheme } from "../../src";

/** The person's own menu at the header's right edge. The theme here changes only the story's own choice (the
 * application applies it to the page); Storybook's own theme switch shows the menu in light and dark. */
function Demo(props: {
  email?: string;
  role?: string;
  note?: string;
  /** Where people sign in with accounts: the account's own page (the sign-in page, opened on it). */
  account?: boolean;
  billing?: AccountBilling;
  signOut?: boolean;
  defaultOpen?: boolean;
}) {
  const [theme, setTheme] = createSignal<AccountTheme>("system");
  return (
    <div
      class="rt-theme"
      style={{
        display: "flex",
        "justify-content": "flex-end",
        padding: "1rem",
        "min-height": "18rem",
      }}
    >
      <AccountMenu
        email={props.email}
        role={props.role}
        note={props.note}
        accountHref={props.account ? "/start?account=1" : undefined}
        billing={props.billing}
        theme={theme()}
        onTheme={setTheme}
        onSignOut={props.signOut ? () => undefined : undefined}
        defaultOpen={props.defaultOpen}
      />
    </div>
  );
}

const meta = {
  title: "Lanes/UXShell/AccountMenu",
  component: Demo,
  parameters: { a11y: { test: "error" } },
} satisfies Meta<typeof Demo>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Closed: the initials on an ink square. */
export const Closed: Story = {
  args: { email: "jane.smith@example.com", role: "Owner", account: true, signOut: true },
};
/** Open on a service with accounts: who and as what, Account (passkeys, signing out of every browser, deleting the
 * account), the theme, Sign out. */
export const OpenOwner: Story = {
  args: {
    email: "jane.smith@example.com",
    role: "Owner",
    account: true,
    signOut: true,
    defaultOpen: true,
  },
};
/** The owner who pays, on a trial: Account and the trial's row together, then the theme. */
export const OpenOwnerOnTrial: Story = {
  args: {
    email: "jane.smith@example.com",
    role: "Owner",
    account: true,
    billing: {
      title: "Free trial",
      meta: "12 days left",
      cta: "Subscribe",
      onOpen: () => undefined,
    },
    signOut: true,
    defaultOpen: true,
  },
};
/** One name before the address: one letter. */
export const OneInitial: Story = {
  args: {
    email: "fay@example.com",
    role: "Accountant",
    account: true,
    signOut: true,
    defaultOpen: true,
  },
};
/** The installed service on this computer: no address, so a person icon and what the service is; nothing to sign
 * out of. */
export const OpenLocal: Story = {
  args: { note: "Runs only on this computer. Only the owner can open it.", defaultOpen: true },
};
/** Signed in to a hosted service as its owner, with no address known. */
export const OpenOwnerNoAddress: Story = {
  args: { note: "Signed in as the owner", signOut: true, defaultOpen: true },
};
