import { render, screen } from "@solidjs/testing-library";
import { UiProvider } from "@rastrata/ui";
import { expect, test } from "bun:test";
import type { OAuthInspectView } from "../../src/account";
import { GateScreen } from "../../src/gate";
import type { GateController, GateState } from "../../src/gate-controller";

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
  const state: GateState = { step: "oauth", view, workspaceId: "w_1", choice: "draft" };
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
