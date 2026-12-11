import { registerFonts } from "@rastrata/ui/fonts";
import { UiProvider } from "@rastrata/ui/locale";
import { render } from "solid-js/web";
import { Account } from "./account";
import { wipeDevice } from "./copy";
import { fetchConsentScreen, GateScreen } from "./gate";
import { askedFor, GateController } from "./gate-controller";
import { identifyHostedUser, scheduleHostedObservability } from "./observability-hook";
import { takeReturnPath } from "./return-after-sign-in";
import { readService } from "./service-state";
import { rememberSignIn, SESSION_NOT_KEPT_MESSAGE, signInJustTaken } from "./session";

/** The page a hosted service sends to a browser that has no session (the service decides: see `WebApp.serve`
 * in apps/api/src/web.ts). It is the sign-in and nothing else: the application's code is not sent to someone
 * who is not in, and none of its screens is drawn for them before the first refusal arrives.
 *
 * On a service with accounts it is the whole of getting in: an address, a code, a workspace (or an invitation to
 * accept), and then the application (gate.tsx). The same page answers `/start`, where the application sends
 * someone who has to choose a workspace, and `/invite/<token>`, the link in an invitation. On a service that
 * takes only the owner's key it is the key dialog, as it always was: when the key is accepted the page is read
 * again from the same address, and the service, which now sees the session, answers with the application. If the
 * page that comes back is this one again, the service took the key and the browser did not keep the session
 * (a cookie that must be secure on a page that is not on https), and the screen says so, as the application's own
 * does. */
const root = document.getElementById("root");
if (!root) throw new Error("Sign-in root is missing");
registerFonts();
// Someone approving a connector gets its screen's code while the page finds out who they are (gate.tsx).
if (window.location.pathname === "/oauth/authorize") fetchConsentScreen();
try {
  const service = await readService();
  if (service.accounts) {
    const asked = askedFor(window.location.search);
    const account = new Account({
      copy: { unlock: () => {}, giveUp: () => {}, forget: wipeDevice },
    });
    const controller = new GateController({
      // This page keeps nothing of a book, and signing out or deleting the account from it deletes what the application kept on the device.
      account,
      // A page that sent the person here to sign in again (Settings, Agents) is where they go back to; anyone else goes where the gate says.
      go: (path) => window.location.assign(path === "/" ? (takeReturnPath() ?? path) : path),
      path: window.location.pathname,
      search: window.location.search,
      choose: asked.choose,
    });
    controller.subscribe((state) => {
      if (state.step === "workspaces" || state.step === "oauth") {
        const personId = state.step === "workspaces" ? state.person.id : undefined;
        if (personId) identifyHostedUser(personId);
      }
    });
    render(
      () => (
        <UiProvider locale="en-US">
          <GateScreen controller={controller} account={asked.account} />
        </UiProvider>
      ),
      root,
    );
    // Idle-loaded hosted observability (never runs on local/self-hosted installs and never delays initial paint).
    scheduleHostedObservability({
      getConfig: async () => {
        const known = account.knownConfig();
        if (known !== undefined) return known.observability ?? null;
        const cfg = await account.config();
        return cfg.ok ? (cfg.value.observability ?? null) : null;
      },
      getUserId: async () => {
        const known = account.knownPerson();
        if (known !== undefined) return known?.id ?? null;
        const s = await account.session();
        return s.ok ? (s.value?.id ?? null) : null;
      },
    });
  } else {
    const [{ SignInScreen }, notKept] = await Promise.all([
      import("./signin"),
      Promise.resolve(signInJustTaken()),
    ]);
    render(
      () => (
        <UiProvider locale="en-US">
          <SignInScreen
            mode={service.password ? "password" : "owner-key"}
            notice={notKept ? SESSION_NOT_KEPT_MESSAGE : undefined}
            onSignedIn={() => {
              rememberSignIn();
              window.location.reload();
            }}
          />
        </UiProvider>
      ),
      root,
    );
  }
} catch {
  render(
    () => (
      <main class="gate rt-theme">
        <div class="gate-card" role="alert">
          <h1>Unable to open sign in</h1>
          <p>Reload the page to try again.</p>
        </div>
      </main>
    ),
    root,
  );
}
