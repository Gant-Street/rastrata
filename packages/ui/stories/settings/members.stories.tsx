import { createSignal, For, Show } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { type MemberRole, MemberRoleSelect, UiProvider } from "../../src";

const LABEL: Readonly<Record<MemberRole, string>> = {
  owner: "Owner",
  admin: "Administrator",
  accountant: "Accountant",
  member: "Member",
};
const items = (roles: readonly MemberRole[]) =>
  roles.map((role) => ({ value: role, label: LABEL[role] }));
const ALL: readonly MemberRole[] = ["owner", "admin", "accountant", "member"];

interface Person {
  readonly email: string;
  readonly role: MemberRole;
  readonly you: boolean;
}

/** Made-up people: the owner looking at the page, and three others. */
const PEOPLE: readonly Person[] = [
  { email: "a.jones@example.com", role: "owner", you: true },
  { email: "j.smith@example.com", role: "member", you: false },
  { email: "books@harbor-accounting.example", role: "accountant", you: false },
  { email: "r.lee@example.com", role: "admin", you: false },
];

/** The People table of Settings, Members, as the page draws it, with each role a `MemberRoleSelect`. A change is
 * saved after a short wait, as over the network, and the last change is said under the table. */
function Members() {
  const [people, setPeople] = createSignal(PEOPLE);
  const [saving, setSaving] = createSignal(false);
  const [said, setSaid] = createSignal("");
  const change = (email: string, role: MemberRole) =>
    new Promise<void>((done) => {
      setSaving(true);
      setTimeout(() => {
        setPeople((all) => all.map((one) => (one.email === email ? { ...one, role } : one)));
        setSaving(false);
        setSaid(`${email} is now ${LABEL[role].toLowerCase()}.`);
        done();
      }, 400);
    });
  return (
    <UiProvider>
      <div class="rt-theme" style={{ "max-width": "56rem" }}>
        <section class="rt-settings-block" aria-labelledby="members-people">
          <div class="rt-settings-head">
            <h2 id="members-people" class="rt-settings-label">
              People with access
            </h2>
          </div>
          <table class="rt-settings-table" aria-label="People who can open Harbor Supply Co.">
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Role</th>
              </tr>
            </thead>
            <tbody>
              <For each={people()}>
                {(person) => (
                  <tr>
                    <td class="rt-settings-cell-primary">
                      <span class="rt-settings-lead">
                        <span class="rt-settings-mark" aria-hidden="true">
                          {person.email.charAt(0).toUpperCase()}
                        </span>
                        <span class="rt-settings-lead-text">
                          <bdi class="rt-settings-lead-name">{person.email}</bdi>
                          <Show when={person.you}>
                            <span class="rt-settings-lead-meta">You</span>
                          </Show>
                        </span>
                      </span>
                    </td>
                    <td class="rt-settings-cell-secondary">
                      <MemberRoleSelect
                        who={person.email}
                        you={person.you}
                        role={person.role}
                        items={items(ALL)}
                        disabled={saving()}
                        pending={saving()}
                        onChange={(role) => change(person.email, role)}
                      />
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
          <p role="status" class="rt-settings-foot-meta" style={{ "margin-top": "0.75rem" }}>
            {said()}
          </p>
        </section>
      </div>
    </UiProvider>
  );
}

const meta = {
  title: "Lanes/Settings/Members",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** Each role is a select. Making someone an owner and lowering your own role ask first; every other change is
 * made as it is picked. */
export const People: Story = { render: () => <Members /> };

const pickRole = async (canvas: ReturnType<typeof within>, email: string, role: string) => {
  await userEvent.click(canvas.getByRole("combobox", { name: `Role of ${email}` }));
  const body = within(document.body);
  await userEvent.click(await body.findByRole("option", { name: role }));
};

/** Picking Owner for someone else asks first, and says what they will be able to do. */
export const AskBeforeMakingAnOwner: Story = {
  render: () => <Members />,
  play: async ({ canvasElement }) => {
    await pickRole(within(canvasElement), "j.smith@example.com", "Owner");
    const body = within(document.body);
    await expect(
      await body.findByRole("alertdialog", { name: "Make j.smith@example.com an owner?" }),
    ).toBeVisible();
  },
};

/** Picking a lower role for yourself asks first, and says who can undo it. */
export const AskBeforeLoweringYourOwnRole: Story = {
  render: () => <Members />,
  play: async ({ canvasElement }) => {
    await pickRole(within(canvasElement), "a.jones@example.com", "Accountant");
    const body = within(document.body);
    await expect(
      await body.findByRole("alertdialog", { name: "Make yourself an accountant?" }),
    ).toBeVisible();
  },
};

/** Cancel leaves the role as it was and puts focus back on its select. */
export const CancelKeepsTheRole: Story = {
  render: () => <Members />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await pickRole(canvas, "j.smith@example.com", "Owner");
    const body = within(document.body);
    await userEvent.click(await body.findByRole("button", { name: "Cancel" }));
    const select = canvas.getByRole("combobox", { name: "Role of j.smith@example.com" });
    await waitFor(() => expect(select).toHaveFocus());
    await expect(select).toHaveTextContent("Member");
  },
};

/** Any other change is made the moment it is picked: no question. */
export const OtherChangesAreInstant: Story = {
  render: () => <Members />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await pickRole(canvas, "j.smith@example.com", "Accountant");
    await expect(within(document.body).queryByRole("alertdialog")).toBeNull();
    await waitFor(() =>
      expect(canvas.getByRole("status")).toHaveTextContent(
        "j.smith@example.com is now accountant.",
      ),
    );
  },
};
