import { createSignal } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import {
  type InvitationResent,
  type PendingInvitationRow,
  PendingInvitations,
  UiProvider,
} from "../../src";

/** Made-up invitations, as an owner of Harbor Supply Co. sees them. */
const SMITH: PendingInvitationRow = {
  id: "inv_smith",
  email: "j.smith@example.com",
  role: "Accountant",
  expiresAt: "2026-12-16T17:00:00.000Z",
  expired: false,
  canManage: true,
};
const LEE: PendingInvitationRow = {
  id: "inv_lee",
  email: "r.lee@example.com",
  role: "Member",
  expiresAt: "2026-12-17T15:30:00.000Z",
  expired: false,
  canManage: true,
};
const BOOKS: PendingInvitationRow = {
  id: "inv_books",
  email: "books@harbor-accounting.example",
  role: "Accountant",
  expiresAt: "2026-12-04T16:00:00.000Z",
  expired: true,
  canManage: true,
};
const PARK: PendingInvitationRow = {
  id: "inv_park",
  email: "m.park@example.com",
  role: "Administrator",
  expiresAt: "2026-12-17T10:00:00.000Z",
  expired: false,
  canManage: false,
};
/** A link sent again today works for seven more days. */
const SENT_AGAIN_UNTIL = "2026-12-18T17:00:00.000Z";

function Frame(props: {
  readonly invitations: readonly PendingInvitationRow[];
  readonly resent?: Readonly<Record<string, InvitationResent>>;
  readonly resending?: string;
}) {
  return (
    <UiProvider>
      <div class="rt-theme" style={{ "max-width": "56rem" }}>
        <PendingInvitations
          invitations={props.invitations}
          resent={props.resent}
          resending={props.resending}
          busy={props.resending !== undefined}
          onResend={() => undefined}
          onRevoke={() => undefined}
        />
      </div>
    </UiProvider>
  );
}

/** The list as it works: Resend waits as over the network, then says on the row what happened, with the new date.
 * The service refuses anything sent to r.lee@example.com, as it does past the hour's limit. Revoke takes the row away. */
function Working(props: { readonly invitations: readonly PendingInvitationRow[] }) {
  const [rows, setRows] = createSignal(props.invitations);
  const [resent, setResent] = createSignal<Record<string, InvitationResent>>({});
  const [resending, setResending] = createSignal<string | null>(null);
  const resend = (id: string) =>
    new Promise<void>((done) => {
      setResending(id);
      setResent({});
      setTimeout(() => {
        const row = rows().find((one) => one.id === id);
        if (row?.email === "r.lee@example.com") {
          setResent({
            [id]: { sent: false, reason: "You have sent a lot of invitations. Try again later." },
          });
        } else {
          setRows((all) =>
            all.map((one) =>
              one.id === id ? { ...one, expiresAt: SENT_AGAIN_UNTIL, expired: false } : one,
            ),
          );
          setResent({ [id]: { sent: true } });
        }
        setResending(null);
        done();
      }, 400);
    });
  return (
    <UiProvider>
      <div class="rt-theme" style={{ "max-width": "56rem" }}>
        <PendingInvitations
          invitations={rows()}
          resent={resent()}
          resending={resending()}
          busy={resending() !== null}
          onResend={resend}
          onRevoke={(id) => setRows((all) => all.filter((one) => one.id !== id))}
        />
      </div>
    </UiProvider>
  );
}

const meta = {
  title: "Lanes/Settings/Pending invitations",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** Two invitations waiting. Each can be sent again or taken back. */
export const Waiting: Story = { render: () => <Frame invitations={[SMITH, LEE]} /> };

/** Resend is on its way: its button says so and the others wait. */
export const SendingAgain: Story = {
  render: () => <Frame invitations={[SMITH, LEE]} resending="inv_smith" />,
};

/** Sent again: the row says so (a screen reader hears "Sent the invitation to j.smith@example.com again."), and the
 * new link works for seven days from today. */
export const SentAgain: Story = {
  render: () => (
    <Frame
      invitations={[{ ...SMITH, expiresAt: SENT_AGAIN_UNTIL }, LEE]}
      resent={{ inv_smith: { sent: true } }}
    />
  ),
};

/** Not sent: the row says why, in the service's words (here, the hour's limit on invitations). Nothing else changed. */
export const CouldNotSend: Story = {
  render: () => (
    <Frame
      invitations={[SMITH, LEE]}
      resent={{
        inv_smith: {
          sent: false,
          reason: "You have sent a lot of invitations. Try again later.",
        },
      }}
    />
  ),
};

/** A link that ran out stays listed as Expired for a month, and can be sent again. */
export const Expired: Story = { render: () => <Frame invitations={[SMITH, BOOKS]} /> };

/** An expired invitation sent again: it is waiting once more, with the new date. */
export const ExpiredSentAgain: Story = {
  render: () => (
    <Frame
      invitations={[SMITH, { ...BOOKS, expiresAt: SENT_AGAIN_UNTIL, expired: false }]}
      resent={{ inv_books: { sent: true } }}
    />
  ),
};

/** An administrator sees every invitation, but only an owner can send again or take back an administrator's. */
export const AnAdministratorLooks: Story = {
  render: () => <Frame invitations={[PARK, LEE]} />,
};

/** Resend an expired invitation: the button waits, then the row says it was sent again and shows the new date. */
export const ResendSaysWhatHappened: Story = {
  render: () => <Working invitations={[SMITH, BOOKS]} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const table = canvas.getByRole("table", {
      name: "People who were invited and have not joined",
    });
    const row = within(
      within(table)
        .getAllByRole("row")
        .find((one) => one.textContent?.includes("books@harbor-accounting.example")) as HTMLElement,
    );
    await expect(row.getByText("Expired")).toBeVisible();
    await userEvent.click(
      row.getByRole("button", { name: "Resend the invitation to books@harbor-accounting.example" }),
    );
    await waitFor(() =>
      expect(row.getByRole("status")).toHaveTextContent(
        "Sent the invitation to books@harbor-accounting.example again.",
      ),
    );
    await expect(row.queryByText("Expired")).toBeNull();
  },
};

/** A refusal is said on the row it is about, and the invitation stays as it was. */
export const ResendRefused: Story = {
  render: () => <Working invitations={[SMITH, LEE]} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", { name: "Resend the invitation to r.lee@example.com" }),
    );
    await waitFor(() =>
      expect(
        canvas
          .getAllByRole("status")
          .some((line) =>
            line.textContent?.includes("You have sent a lot of invitations. Try again later."),
          ),
      ).toBe(true),
    );
  },
};
