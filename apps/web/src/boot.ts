/** Starting the page on a service with accounts. The service says it has them in `GET /health`; if it does, the page makes the account layer (account.ts),
 * checks that a workspace is open, and installs it so that every request of the application carries that workspace's token (ambient.ts). If it does not
 * (the installed application, the development server, a service that takes only the owner's key), nothing happens and the page is what it always was.
 *
 * A page that is started without a workspace open, or that finds its session or its place in the workspace gone, does not draw the application: it goes to
 * `/start`, the page that signs people in and lets them choose or make a workspace (the sign-in page, see signin-main.tsx), and is read again from there. */
import { Account, FORGET_WAIT_MS } from "./account.ts";
import { installAuthorizer } from "./ambient.ts";
import { learnCapabilities } from "./capabilities.ts";
import { clear as forgetHeld, expectCopy, forgetCopy, giveUpCopy, unlockCopy } from "./held.ts";
import { beginOpening } from "./opening.ts";
import type { ObservabilityConfig } from "./observability-hook.ts";
import { readService } from "./service-state.ts";

/** The address of the page that signs people in and lets them choose a workspace: always the sign-in page, whoever asks. */
export const START_PATH = "/start";

/** The account's own page (its passkeys, signing out of every browser, deleting it): the sign-in page, opened on it. The
 * account menu's Account goes there (gate-controller.ts, `askedFor`). */
export const ACCOUNT_PATH = `${START_PATH}?account=1`;

let account: Account | null = null;
let observability: ObservabilityConfig | null = null;

/** The account layer of this page, or null on a service without accounts. */
export const currentAccount = (): Account | null => account;

/** Public hosted observability config returned by `GET /auth/config`, or null on local/self-hosted builds. */
export const hostedObservability = (): ObservabilityConfig | null => observability;

export interface Boot {
  /** The page is on its way to `/start` and must not draw the application. */
  readonly redirecting: boolean;
  readonly account: Account | null;
}

export interface BootOptions {
  readonly ask?: typeof fetch;
  /** Where the page goes; the browser's `location.replace`. */
  readonly go?: (path: string) => void;
  readonly storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  readonly tabStorage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  /** Query string (for `?workspace=<slug|id>` deep links); defaults to `window.location.search`. */
  readonly search?: string;
  /** Begin the reads the first screen is drawn from (opening.ts), with this read of the book. The page passes it; a caller that draws nothing leaves it out. */
  readonly readBook?: () => Promise<unknown>;
}

export async function bootAccounts(options: BootOptions = {}): Promise<Boot> {
  const go = options.go ?? ((path: string) => window.location.replace(path));
  const service = await readService(options.ask);
  const learned = {
    accounts: service.accounts,
    connections: service.connections,
    // Whether banks can be connected, and whether workspaces are charged for, are the control plane's to say (it holds Stripe's keys); asked below, once the account layer exists.
    banks: false,
    billing: false,
    stripeApp: false,
    rampApp: false,
    agents: service.agents,
    backups: service.backups,
  };
  learnCapabilities(learned);
  // What the first screen is drawn from is asked for now, beside whatever else the start needs, and the page waits for it before it draws (opening.ts).
  const begin: typeof beginOpening = (name, fetcher) => {
    if (options.readBook) beginOpening(name, fetcher);
  };
  begin("service", async () => service);
  const readBook = () => begin("book", () => options.readBook?.() ?? Promise.resolve(undefined));
  if (!service.accounts) {
    account = null;
    observability = null;
    readBook();
    return { redirecting: false, account: null };
  }
  let leaving = false;
  const made = new Account({
    // What the page keeps on the device of the book is locked with the key that comes with the token (held.ts).
    copy: {
      unlock: (key, workspace) => void unlockCopy(key, workspace),
      giveUp: giveUpCopy,
      forget: forgetCopy,
    },
    // A bank or Stripe read or stopped by the control plane changed the book behind the page's own requests: what the page holds of it is let go.
    bookChanged: forgetHeld,
    ...(options.ask ? { ask: options.ask } : {}),
    ...(options.storage !== undefined ? { storage: options.storage } : {}),
    ...(options.tabStorage !== undefined ? { tabStorage: options.tabStorage } : {}),
    onEnded: (why) => {
      if (leaving) return;
      leaving = true;
      // The session is over: end it properly (which clears the hint a service reads) and go to the page that signs in. The person is no longer in the
      // workspace: forget it and go to the page that lets them choose another.
      if (why === "session_ended") void made.signOut().finally(() => go(START_PATH));
      else {
        made.select(null);
        // The person is no longer in the workspace: wait briefly for the local copy wipe before leaving so IndexedDB clear completes cleanly.
        void Promise.race([
          forgetCopy().catch(() => {}),
          new Promise<void>((done) => setTimeout(done, FORGET_WAIT_MS)),
        ]).finally(() => go(START_PATH));
      }
    },
  });
  account = made;
  // Deep link to a specific LLC (`?workspace=<slug|id>`): pin this tab to it without disturbing other open tabs.
  const search = options.search ?? (typeof window !== "undefined" ? window.location.search : "");
  const query = new URLSearchParams(search);
  const requested = query.get("workspace")?.trim() ?? "";
  if (requested !== "") {
    if (/^wsp_[A-Za-z0-9_-]+$/.test(requested)) {
      made.select(requested);
    } else {
      const listed = await made.workspaces();
      if (listed.ok) {
        const lower = requested.toLowerCase();
        const match = listed.value.find(
          (item) =>
            item.state === "ready" && (item.id === requested || item.slug?.toLowerCase() === lower),
        );
        if (match) made.select(match.id);
      }
    }
    if (options.search === undefined && typeof window !== "undefined") {
      const clean = new URL(window.location.href);
      clean.searchParams.delete("workspace");
      window.history.replaceState(
        window.history.state,
        "",
        `${clean.pathname}${clean.search}${clean.hash}`,
      );
    }
  }
  if (made.scope() === null) {
    leaving = true;
    go(START_PATH);
    return { redirecting: true, account: made };
  }
  installAuthorizer(made);
  // What the page kept on the device of this workspace is read back when the token comes with its key, which is asked for now so that the first reads find it (held.ts).
  expectCopy();
  void made.authorization();
  readBook();
  // `POST /auth/workspace-token` (already fired at T=0 in index.html) bundles `{ person, config, workspace }` from the same D1 read so boot skips 3 control-plane round trips.
  const bundled = await made.firstTokenBundle();
  if (leaving) return { redirecting: true, account: made };
  const id = made.scope();
  if (bundled?.person) {
    const person = bundled.person;
    begin("person", async () => person);
  } else {
    begin("person", async () => {
      const session = await made.session();
      return session.ok ? session.value : null;
    });
  }
  const asked = bundled?.config
    ? Promise.resolve({ ok: true as const, value: bundled.config })
    : made.config();
  // Where the workspace stands with its subscription, for the banner under the header: only on a service that charges for workspaces, which the config says.
  // When bundled on `/auth/workspace-token`, no extra request is needed; otherwise ask beside `/auth/config` so the two never serialize.
  const needsWorkspaceDetail =
    bundled?.workspace === undefined &&
    id !== null &&
    (bundled?.config === undefined || bundled.config.billing === true);
  const detail = needsWorkspaceDetail ? made.workspace(id) : null;
  begin("standing", async () => {
    const config = await asked;
    if (!config.ok || config.value.billing !== true) return null;
    if (bundled?.workspace !== undefined) return bundled.workspace;
    if (detail === null) return null;
    const answer = await detail;
    return answer.ok ? answer.value.workspace : null;
  });
  const config = await asked;
  if (config.ok) {
    observability = config.value.observability ?? null;
    learnCapabilities({
      ...learned,
      banks: config.value.banks === true,
      billing: config.value.billing === true,
      stripeApp: config.value.stripeApp === true,
      rampApp: config.value.rampApp === true,
    });
  } else {
    observability = null;
  }
  return { redirecting: false, account: made };
}
