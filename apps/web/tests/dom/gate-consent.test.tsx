import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { UiProvider } from "@rastrata/ui";
import { afterEach, expect, test } from "bun:test";
import type { OAuthInspectView, QuickBookSetup } from "../../src/account";
import { GateScreen } from "../../src/gate";
import type { GateController, GateState } from "../../src/gate-controller";

afterEach(() => {
  document.body.innerHTML = "";
});

// The screen that asks whether a connector may work in the books is not part of the sign-in page's own script: it is
// fetched when its step comes (gate.tsx; tests/unit/compiler.test.ts holds the size). This test is that the step still
// draws it.
const view: OAuthInspectView = {
  client: { clientId: "https://claude.ai/oauth/client", clientName: "Claude", host: "claude.ai" },
  redirectUri: "https://claude.ai/api/mcp/auth_callback",
  resource: "https://app.rastrata.com/mcp",
  state: null,
  denyUrl: "https://claude.ai/api/mcp/auth_callback?error=access_denied",
  userEmail: "owner@example.com",
  workspaces: [
    {
      id: "w_1",
      name: "Willow Lane Studio",
      role: "owner",
      grantable: ["read", "draft"],
      choices: [
        { id: "draft", permissions: ["read", "draft"] },
        { id: "read-only", permissions: ["read"] },
      ],
    },
  ],
};

/** A controller that stands at the step where a connection is approved, and does nothing else. */
function controllerAtConsent(): GateController {
  const state: GateState = { step: "oauth", view, workspaceIds: ["w_1"], choice: "draft" };
  const still = {
    state,
    subscribe: () => () => {},
    start: async () => {},
  };
  return still as unknown as GateController;
}

test("the step that approves a connector draws its screen, fetched when the step comes", async () => {
  render(() => (
    <UiProvider locale="en-US">
      <GateScreen controller={controllerAtConsent()} />
    </UiProvider>
  ));
  expect(await screen.findByRole("heading", { level: 1, name: "Connect Claude" })).toBeTruthy();
  expect(screen.getByText("Choose what Claude may do in your books.")).toBeTruthy();
  expect(screen.getByText("claude.ai")).toBeTruthy();
});

test("businesses are ticked one after another without the box losing the focus, and an application that may have one gets a list to pick from", async () => {
  const two: OAuthInspectView = {
    ...view,
    several: true,
    workspaces: [
      ...view.workspaces,
      {
        id: "w_2",
        name: "Harbor Street Rentals",
        role: "accountant",
        grantable: ["read"],
        choices: [{ id: "read-only", permissions: ["read"] }],
      },
    ],
  };
  const show = (shown: OAuthInspectView) => {
    let state: GateState = {
      step: "oauth",
      view: shown,
      workspaceIds: ["w_1"],
      choice: "draft",
    };
    let tell: (next: GateState) => void = () => {};
    const controller = {
      get state() {
        return state;
      },
      subscribe: (listener: (next: GateState) => void) => {
        tell = listener;
        return () => {};
      },
      start: async () => {},
      chooseOAuthWorkspaces: (workspaceIds: readonly string[]) => {
        state = { step: "oauth", view: shown, workspaceIds, choice: "read-only" };
        tell(state);
      },
    } as unknown as GateController;
    return render(() => (
      <UiProvider locale="en-US">
        <GateScreen controller={controller} />
      </UiProvider>
    ));
  };

  const drawn = show(two);
  const user = userEvent.setup();
  const group = await screen.findByRole("group", { name: "Businesses" });
  expect(group).toBeTruthy();
  const first = screen.getByRole("checkbox", { name: "Willow Lane Studio" }) as HTMLInputElement;
  const second = screen.getByRole("checkbox", {
    name: "Harbor Street Rentals",
  }) as HTMLInputElement;
  expect([first.checked, second.checked]).toEqual([true, false]);
  expect(screen.getAllByRole("radio")).toHaveLength(2);

  second.focus();
  await user.keyboard(" ");
  await waitFor(() => expect(second.checked).toBe(true));
  expect(first.checked).toBe(true);
  expect(document.activeElement).toBe(second);
  // What is left is what may be given in both.
  expect(screen.getAllByRole("radio")).toHaveLength(1);
  await user.keyboard(" ");
  await waitFor(() => expect(second.checked).toBe(false));
  expect(document.activeElement).toBe(second);
  drawn.unmount();

  show({ ...two, several: false });
  expect(await screen.findByRole("combobox", { name: "Business" })).toBeTruthy();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

test("when a signed-in visitor has no businesses on /oauth/authorize, the consent screen lets them create one inline with editable defaults", async () => {
  const created: Array<{
    name: string;
    referral: string | undefined;
    setup: Omit<QuickBookSetup, "name"> | undefined;
  }> = [];
  const state: GateState = {
    step: "oauth",
    view: { ...view, workspaces: [] },
    workspaceIds: [],
    choice: "auto",
  };
  const controller = {
    state,
    subscribe: () => () => {},
    start: async () => {},
    createOAuthWorkspace: async (
      name: string,
      referral: string | undefined,
      setup: Omit<QuickBookSetup, "name"> | undefined,
    ) => {
      created.push({ name, referral, setup });
    },
  } as unknown as GateController;

  render(() => (
    <UiProvider locale="en-US">
      <GateScreen controller={controller} />
    </UiProvider>
  ));

  const user = userEvent.setup();
  expect(await screen.findByRole("heading", { level: 1, name: "Connect Claude" })).toBeTruthy();
  expect(screen.getByText("Cash basis, US dollars")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Change" }));
  await user.click(screen.getByRole("radio", { name: /^Accrual/ }));
  await user.click(screen.getByRole("radio", { name: "Euros (EUR)" }));
  await waitFor(() => expect(screen.getByText("Accrual basis, Euros")).toBeTruthy());

  const nameInput = screen.getByLabelText("Business name") as HTMLInputElement;
  fireEvent.input(nameInput, { target: { value: "Northwind LLC" } });
  const form = nameInput.closest("form");
  expect(form).toBeTruthy();
  fireEvent.submit(form as HTMLFormElement);

  expect(created).toEqual([
    {
      name: "Northwind LLC",
      referral: undefined,
      setup: { basis: "accrual", currency: "EUR", templateId: "sole-proprietor" },
    },
  ]);
});
