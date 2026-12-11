import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { UiProvider } from "@rastrata/ui";
import { afterEach, expect, test } from "bun:test";
import type { Person, Result, WorkspaceSummary } from "../../src/account";
import { ACCOUNT_PATH } from "../../src/boot";
import { GateScreen } from "../../src/gate";
import { askedFor, GateController } from "../../src/gate-controller";

// The account's own page (passkeys, signing out of every browser, deleting the account) is the sign-in page's, and the
// application's account menu opens it (`ACCOUNT_PATH`). Sign-in runs only on the hosted service, so this is checked
// here, on the gate drawn against a stand-in for the account layer, and not on a running service.
const ok = <T,>(value: T): Result<T> => ({ ok: true, value });
const ANN: Person = { id: "user_1", email: "ann@example.com" };
const workspace = (id: string, name: string): WorkspaceSummary => ({
  id,
  name,
  role: "owner",
  state: "ready",
});

/** A signed-in person with two businesses, the one open remembered, in a browser that cannot do passkeys. */
function signedIn(): GateController {
  const account = {
    config: async () => ok({ captcha: null }),
    session: async () => ok(ANN),
    workspaces: async () =>
      ok([workspace("wsp_a", "Cedar Row Studio"), workspace("wsp_b", "J. Smith LLC")]),
    passkeys: async () => ok([]),
    restoreHint: async () => ok({}),
    select: () => undefined,
    scope: () => "wsp_a",
  };
  const asked = askedFor(new URL(ACCOUNT_PATH, "https://app.example").search);
  return new GateController({
    account: account as never,
    go: () => undefined,
    path: "/start",
    choose: asked.choose,
    webauthn: {
      available: () => false,
      onThisDevice: async () => false,
      inSuggestions: async () => false,
      get: async () => null,
      create: async () => null,
    },
  });
}

afterEach(() => {
  document.body.innerHTML = "";
});

test("the account menu's Account opens the sign-in page on the account's own page, and Back goes to the list of businesses", async () => {
  const asked = askedFor(new URL(ACCOUNT_PATH, "https://app.example").search);
  expect(asked).toEqual({ choose: true, account: true });
  const controller = signedIn();
  render(() => (
    <UiProvider locale="en-US">
      <GateScreen controller={controller} account={asked.account} />
    </UiProvider>
  ));
  // No business is opened for a person who came for their account, however it was remembered.
  expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeTruthy();
  expect(screen.getByText("ann@example.com")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Sign out of every browser" })).toBeTruthy();
  expect(screen.getByRole("heading", { level: 2, name: "Delete account" })).toBeTruthy();
  await waitFor(() => expect(document.title).toBe("Account — Rastrata"));
  fireEvent.click(screen.getByRole("button", { name: "Back to businesses" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Choose a business" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open Cedar Row Studio" })).toBeTruthy();
  expect(document.title).toBe("Businesses — Rastrata");
  // The list's own Account, at its foot, opens the same page.
  fireEvent.click(screen.getByRole("button", { name: "Account" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeTruthy();
});

test("without it, the list of businesses comes first, as before", async () => {
  const controller = signedIn();
  render(() => (
    <UiProvider locale="en-US">
      <GateScreen controller={controller} />
    </UiProvider>
  ));
  expect(await screen.findByRole("heading", { level: 1, name: "Choose a business" })).toBeTruthy();
});
