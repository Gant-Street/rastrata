import { createSignal } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { AccountMenu, type AccountTheme } from "../../src";

/** The person's own menu at the header's right edge. The theme here changes only the story's own choice (the
 * application applies it to the page); Storybook's own theme switch shows the menu in light and dark. */
function Demo(props: {
  email?: string;
  role?: string;
  note?: string;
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
  args: { email: "eric.lawson@example.com", role: "Owner", signOut: true },
};
/** Open on a service with accounts: who and as what, the theme, Sign out. */
export const OpenOwner: Story = {
  args: { email: "eric.lawson@example.com", role: "Owner", signOut: true, defaultOpen: true },
};
/** One name before the address: one letter. */
export const OneInitial: Story = {
  args: { email: "fay@example.com", role: "Accountant", signOut: true, defaultOpen: true },
};
/** The installed service on this computer: no address, so a person icon and what the service is; nothing to sign
 * out of. */
export const OpenLocal: Story = {
  args: { note: "Runs on this computer only. The owner lock is on", defaultOpen: true },
};
/** Signed in to a hosted service as its owner, with no address known. */
export const OpenOwnerNoAddress: Story = {
  args: { note: "Signed in as the owner", signOut: true, defaultOpen: true },
};
