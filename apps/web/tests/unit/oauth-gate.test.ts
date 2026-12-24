import { expect, test } from "bun:test";
import type {
  OAuthAuthorizeParams,
  OAuthInspectView,
  Person,
  Result,
  WorkspaceSummary,
} from "../../src/account";
import { GateController, oauthChoices } from "../../src/gate-controller";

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
  const approved: (OAuthAuthorizeParams & {
    workspaces: readonly string[];
    scopes: readonly string[];
  })[] = [];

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
    workspaces: async (): Promise<Result<WorkspaceSummary[]>> => ({ ok: true, value: [] }),
    createWorkspace: async (): Promise<Result<WorkspaceSummary>> => ({
      ok: false,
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
        readonly workspaces: readonly string[];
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
  expect(controller.state.workspaceIds).toEqual(["wsp_acme"]);
  expect(controller.state.choice).toBe("auto");

  // Switching to a member-only workspace automatically narrows choice from Auto to Prepare.
  controller.chooseOAuthWorkspaces(["wsp_member"]);
  expect(controller.state.workspaceIds).toEqual(["wsp_member"]);
  expect(controller.state.choice).toBe("draft");

  await controller.approveOAuth();
  expect(approved).toHaveLength(1);
  expect(approved[0]?.workspaces).toEqual(["wsp_member"]);
  expect(approved[0]?.scopes).toEqual(["read", "draft"]);
  expect(navigated).toEqual([
    "https://claude.example/cb?code=issued-code&state=s1&iss=https%3A%2F%2Fapp.rastrata.com",
  ]);
});

test("several businesses are approved at once, with an access level every one of them allows, and none is not an approval", async () => {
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
  const now = () => {
    if (controller.state.step !== "oauth") throw new Error(controller.state.step);
    return controller.state;
  };
  // Only the business in use is ticked to begin with: the others are for the person to add.
  expect(now().workspaceIds).toEqual(["wsp_acme"]);

  controller.chooseOAuthWorkspaces([]);
  await controller.approveOAuth();
  expect(now().error).toBe("Choose at least one business.");
  expect(oauthChoices(INSPECT_VIEW, []).map((choice) => choice.id)).toEqual([
    "auto",
    "draft",
    "read-only",
  ]);
  expect([approved.length, navigated.length]).toEqual([0, 0]);

  controller.chooseOAuthWorkspaces(["wsp_acme", "wsp_member"]);
  expect(now().error).toBeUndefined();
  expect(oauthChoices(INSPECT_VIEW, now().workspaceIds).map((choice) => choice.id)).toEqual([
    "draft",
    "read-only",
  ]);
  expect(now().choice).toBe("draft");
  await controller.approveOAuth();
  expect(approved).toHaveLength(1);
  expect(approved[0]).toMatchObject({
    workspaces: ["wsp_acme", "wsp_member"],
    scopes: ["read", "draft"],
  });
});

test("the business ticked for the person stands first in the list, where a long one does not hide it", async () => {
  for (const several of [true, false]) {
    const { account, webauthn } = makeHarness({ signedIn: true, remembered: "wsp_member" });
    const controller = new GateController({
      account: {
        ...account,
        inspectOAuth: async () => ({ ok: true as const, value: { ...INSPECT_VIEW, several } }),
      },
      webauthn,
      path: "/oauth/authorize",
      search: QUERY,
      go: () => {},
    });
    await controller.start();
    if (controller.state.step !== "oauth") throw new Error(controller.state.step);
    expect(controller.state.workspaceIds).toEqual(["wsp_member"]);
    // Where one is picked from a closed list, which shows the choice itself, the order is the alphabet's.
    expect(controller.state.view.workspaces.map((ws) => ws.id)).toEqual(
      several ? ["wsp_member", "wsp_acme"] : ["wsp_acme", "wsp_member"],
    );
  }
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

test("new user on /oauth/authorize with zero businesses creates a business inline, initializes its books, and approves without losing OAuth state", async () => {
  const { account, webauthn, navigated, approved } = makeHarness({ signedIn: true });
  let created = false;
  let workspacePolls = 0;
  const setupCalls: { workspaceId: string; setup: unknown }[] = [];

  account.inspectOAuth = async () => ({
    ok: true,
    value: {
      ...INSPECT_VIEW,
      workspaces: created
        ? [
            {
              id: "wsp_new",
              name: "Willow Studio",
              role: "owner",
              grantable: ["read", "draft", "post", "configure", "correct", "close"],
              choices: [
                {
                  id: "auto",
                  permissions: ["read", "draft", "post", "configure", "correct", "close"],
                },
                { id: "draft", permissions: ["read", "draft"] },
                { id: "read-only", permissions: ["read"] },
              ],
            },
          ]
        : [],
    },
  });
  account.createWorkspace = async () => ({
    ok: true,
    value: { id: "wsp_new", name: "Willow Studio", role: "owner", state: "provisioning" },
  });
  account.workspaces = async () => {
    workspacePolls += 1;
    created = workspacePolls >= 2;
    return {
      ok: true,
      value: [
        {
          id: "wsp_new",
          name: "Willow Studio",
          role: "owner",
          state: created ? "ready" : "provisioning",
        },
      ],
    };
  };

  const controller = new GateController({
    account,
    webauthn,
    path: "/oauth/authorize",
    search: QUERY,
    go: (url) => navigated.push(url),
    sleep: async () => {},
    setupBook: async (workspaceId, setup) => {
      setupCalls.push({ workspaceId, setup });
      return { ok: true, value: undefined };
    },
  });

  await controller.start();
  expect(controller.state.step).toBe("oauth");
  if (controller.state.step !== "oauth") return;
  expect(controller.state.view.workspaces).toHaveLength(0);

  await controller.createOAuthWorkspace("Willow Studio", "Claude Directory", {
    basis: "cash",
    currency: "USD",
    templateId: "sole-proprietor",
  });
  expect(workspacePolls).toBe(2);
  expect(setupCalls).toEqual([
    {
      workspaceId: "wsp_new",
      setup: {
        name: "Willow Studio",
        basis: "cash",
        currency: "USD",
        templateId: "sole-proprietor",
      },
    },
  ]);
  expect(controller.state.step).toBe("oauth");
  if (controller.state.step !== "oauth") return;
  expect(controller.state.workspaceIds).toEqual(["wsp_new"]);
  expect(controller.state.choice).toBe("auto");

  await controller.approveOAuth();
  expect(approved).toHaveLength(1);
  expect(approved[0]?.workspaces).toEqual(["wsp_new"]);
  expect(navigated).toEqual([
    "https://claude.example/cb?code=issued-code&state=s1&iss=https%3A%2F%2Fapp.rastrata.com",
  ]);
});
