import { expect, test } from "bun:test";
import type { OAuthAuthorizeParams, OAuthInspectView, Person, Result } from "../../src/account";
import { GateController } from "../../src/gate-controller";

const QUERY =
  "?response_type=code&client_id=https%3A%2F%2Fclaude.example%2Fclient.json&redirect_uri=https%3A%2F%2Fclaude.example%2Fcb&code_challenge=abc1234567890123456789012345678901234567890123&code_challenge_method=S256&state=s1";

const INSPECT_VIEW: OAuthInspectView = {
  client: {
    clientId: "https://claude.example/client.json",
    clientName: "Claude",
    host: "claude.example",
  },
  redirectUri: "https://claude.example/cb",
  resource: "https://app.rastrata.com/mcp",
  state: "s1",
  denyUrl:
    "https://claude.example/cb?error=access_denied&state=s1&iss=https%3A%2F%2Fapp.rastrata.com",
  userEmail: "ann@example.com",
  workspaces: [
    {
      id: "wsp_acme",
      name: "Acme Books",
      role: "owner",
      grantable: ["read", "draft", "post", "configure", "correct", "close"],
      choices: [
        { id: "auto", permissions: ["read", "draft", "post", "configure", "correct", "close"] },
        { id: "draft", permissions: ["read", "draft"] },
        { id: "read-only", permissions: ["read"] },
      ],
    },
    {
      id: "wsp_member",
      name: "Client Co",
      role: "member",
      grantable: ["read", "draft"],
      choices: [
        { id: "draft", permissions: ["read", "draft"] },
        { id: "read-only", permissions: ["read"] },
      ],
    },
  ],
};

function makeHarness(options: { signedIn: boolean; remembered?: string | null }) {
  let person: Person | null = options.signedIn ? { id: "u1", email: "ann@example.com" } : null;
  const navigated: string[] = [];
  const approved: (OAuthAuthorizeParams & { workspace: string; scopes: readonly string[] })[] = [];

  const account = {
    config: async (): Promise<Result<{ captcha: null }>> => ({
      ok: true,
      value: { captcha: null },
    }),
    session: async (): Promise<Result<Person | null>> => ({ ok: true, value: person }),
    askForCode: async (): Promise<Result<unknown>> => ({ ok: true, value: {} }),
    signInWithCode: async (): Promise<Result<unknown>> => {
      person = { id: "u1", email: "ann@example.com" };
      return { ok: true, value: {} };
    },
    workspaces: async () => ({ ok: true as const, value: [] }),
    createWorkspace: async () => ({
      ok: false as const,
      status: 500,
      code: "unused",
      message: "",
      retryAfter: null,
    }),
    restoreWorkspace: async () => ({
      ok: false as const,
      status: 500,
      code: "unused",
      message: "",
      retryAfter: null,
    }),
    deleteAccount: async () => ({
      ok: false as const,
      status: 500,
      code: "unused",
      message: "",
      retryAfter: null,
    }),
    restoreHint: async (): Promise<Result<unknown>> => ({ ok: true, value: {} }),
    peekInvitation: async () => ({
      ok: false as const,
      status: 404,
      code: "not_found",
      message: "",
      retryAfter: null,
    }),
    acceptInvitation: async () => ({
      ok: false as const,
      status: 404,
      code: "not_found",
      message: "",
      retryAfter: null,
    }),
    signOut: async () => true,
    signOutEverywhere: async () => true,
    passkeyOptions: async () => ({
      ok: false as const,
      status: 404,
      code: "unused",
      message: "",
      retryAfter: null,
    }),
    signInWithPasskey: async () => ({
      ok: false as const,
      status: 404,
      code: "unused",
      message: "",
      retryAfter: null,
    }),
    passkeys: async () => ({ ok: true as const, value: [] }),
    passkeyRegisterOptions: async () => ({
      ok: false as const,
      status: 404,
      code: "unused",
      message: "",
      retryAfter: null,
    }),
    addPasskey: async () => ({
      ok: false as const,
      status: 404,
      code: "unused",
      message: "",
      retryAfter: null,
    }),
    removePasskey: async () => ({
      ok: false as const,
      status: 404,
      code: "unused",
      message: "",
      retryAfter: null,
    }),
    select: () => {},
    scope: () => options.remembered ?? null,
    inspectOAuth: async (): Promise<Result<OAuthInspectView>> => ({
      ok: true,
      value: INSPECT_VIEW,
    }),
    approveOAuth: async (
      params: OAuthAuthorizeParams & {
        readonly workspace: string;
        readonly scopes: readonly string[];
      },
    ): Promise<Result<{ readonly redirectTo: string }>> => {
      approved.push(params);
      return {
        ok: true,
        value: {
          redirectTo:
            "https://claude.example/cb?code=issued-code&state=s1&iss=https%3A%2F%2Fapp.rastrata.com",
        },
      };
    },
  };

  const webauthn = {
    available: () => true,
    onThisDevice: async () => true,
    inSuggestions: async () => false,
    get: async () => ({}),
    create: async () => ({}),
  };

  return { account, webauthn, navigated, approved };
}

test("signed-in user on /oauth/authorize lands on consent, switches workspace cleanly, and approves", async () => {
  const { account, webauthn, navigated, approved } = makeHarness({
    signedIn: true,
    remembered: "wsp_acme",
  });
  const controller = new GateController({
    account,
    webauthn,
    path: "/oauth/authorize",
    search: QUERY,
    go: (url) => navigated.push(url),
  });
  await controller.start();
  expect(controller.state.step).toBe("oauth");
  if (controller.state.step !== "oauth") return;
  expect(controller.state.workspaceId).toBe("wsp_acme");
  expect(controller.state.choice).toBe("auto");

  // Switching to a member-only workspace automatically narrows choice from Auto to Prepare.
  controller.chooseOAuthWorkspace("wsp_member");
  expect(controller.state.workspaceId).toBe("wsp_member");
  expect(controller.state.choice).toBe("draft");

  await controller.approveOAuth();
  expect(approved).toHaveLength(1);
  expect(approved[0]?.workspace).toBe("wsp_member");
  expect(approved[0]?.scopes).toEqual(["read", "draft"]);
  expect(navigated).toEqual([
    "https://claude.example/cb?code=issued-code&state=s1&iss=https%3A%2F%2Fapp.rastrata.com",
  ]);
});

test("signed-out user on /oauth/authorize signs in, skips passkey detour, and can deny cleanly", async () => {
  const { account, webauthn, navigated } = makeHarness({ signedIn: false });
  const controller = new GateController({
    account,
    webauthn,
    path: "/oauth/authorize",
    search: QUERY,
    go: (url) => navigated.push(url),
  });
  await controller.start();
  expect(controller.state.step).toBe("email");
  await controller.submitEmail("ann@example.com", null);
  expect(controller.state.step).toBe("code");
  await controller.submitCode("123456");
  // Goes straight to oauth consent without passkey prompt.
  expect(controller.state.step).toBe("oauth");
  controller.denyOAuth();
  expect(navigated).toEqual([INSPECT_VIEW.denyUrl]);
});

test("incomplete /oauth/authorize query shows a clear problem", async () => {
  const { account, webauthn } = makeHarness({ signedIn: true });
  const controller = new GateController({
    account,
    webauthn,
    path: "/oauth/authorize",
    search: "?client_id=only-one-param",
    go: () => {},
  });
  await controller.start();
  expect(controller.state.step).toBe("problem");
});
