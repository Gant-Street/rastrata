import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  useLocation,
  useRouter,
} from "@tanstack/solid-router";
import {
  AccountMenu,
  AppHeader,
  AppNav,
  Button,
  buttonAttrs,
  LinkProvider,
  Logo,
  Notice,
  PageHeader,
  SectionTabs,
  ShortcutsDialog,
  useToast,
  WorkspaceSwitcher,
  type WorkspaceOption,
} from "@rastrata/ui";
import {
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  onMount,
  Show,
  Suspense,
} from "solid-js";
import { Dynamic } from "solid-js/web";
import { accessNote, readingNote, unreadableNote, type Who } from "./access-note";
import type { WorkspaceSummary } from "./account";
import { openWorkspace, setupPending } from "./new-book";
import { AppLink, goTo, intendTo, onIntent } from "./app-link";
import { BrowserApplicationClient, WRITE_EVENT } from "./application-client";
import { BillingBanner } from "./billing-banner";
import { accountBillingFor, bannerFor, headerTrialFor } from "./billing-controller";
import { ACCOUNT_PATH, currentAccount } from "./boot";
import { capabilities } from "./capabilities";
import { announceChanged, clearMemory, keyOf } from "./held";
import { reportHostedRenderError } from "./observability-hook";
import { safeLocalStorage } from "./storage";
import { createLoader } from "./loader";
import { endOpening, fromOpening } from "./opening";
import { availableRoutes, buildHeader, buildNewActions, pageNameOf, sectionLabel } from "./nav";
import { createNavCounts } from "./nav-counts";
import { preloadAddress } from "./preload";
import { screen } from "./routes/screen";
import { allDialogs, allNewActions, navRoutes, searchSourcesFor } from "./routes/all";
import { Home } from "./routes/home";
import { helpAudience } from "./routes/help/audience";
import { helpHref, helpTopicHref } from "./routes/help/pages";
import { lanes, type SearchSource } from "./routes/registry";
import {
  AccountsPage,
  ConsolidatedPage,
  JournalDetailPage,
  JournalPage,
  LedgerPage,
  NewJournal,
  PeriodsPage,
  ReportsPage,
  SchedulesPage,
} from "./routes/screens";
import {
  listAvailableBusinesses,
  noteAvailableBusinessCount,
  selectLocalBusiness,
  type BusinessChoice,
} from "./local-businesses";
import { matchScore } from "./search/builtin";
import { SearchHost } from "./search/host";
import { readService } from "./service-state";
import {
  SESSION_KEPT_WITHIN_MS,
  SESSION_NOT_KEPT_MESSAGE,
  SIGN_IN_REQUIRED_EVENT,
  signOut,
  wantsSignIn,
} from "./session";
import { SignInScreen } from "./signin";
import {
  BILLING_UPDATED_EVENT,
  setWorkspaceStanding,
  WORKSPACE_RENAMED_EVENT,
  workspaceReadOnly,
} from "./standing";
import { ROLE_LABEL } from "./members-controller";
import { chooseTheme, currentTheme } from "./theme-switch";

/** "⌘K" on a Mac, "Ctrl K" elsewhere: the keys that open Search, as the platform writes them. */
const searchShortcut = (): string =>
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘K" : "Ctrl K";

/** Starting another business is rare, so its dialog is not in the page's first script (docs/reference/program/
 * performance.md, "The critical script"): it is a file of its own, fetched when it is first wanted. */
const CreateWorkspaceDialog = screen(
  () => import("./workspace-create-dialog"),
  "CreateWorkspaceDialog",
);

function Shell() {
  const location = useLocation();
  const router = useRouter();
  const client = new BrowserApplicationClient(safeLocalStorage());
  const toast = useToast();
  // What the page read before it drew itself (opening.ts) is what each of these starts from, so the header is whole in the first draw.
  const bookOpening = fromOpening("book", () => client.read("book.get", {}));
  const book = createLoader(bookOpening.fetcher, bookOpening.initial, {
    keys: [keyOf("local-book", "book.get", {})],
  });
  // A service with accounts has people who sign in with their own addresses: the owner's key is not how anyone gets in, so the dialog that asks for it is never shown,
  // and signing out ends the account's session. What the service can back is also known from the start: the navigation and Search leave out the pages it cannot.
  const account = currentAccount();
  const routes = availableRoutes(navRoutes, capabilities());
  // Where the workspace stands as to its trial and subscription, for the banner under the header: asked once when the page opens, and only on a service that charges for workspaces.
  const standingOpening = fromOpening("standing", async () => {
    if (!account || !capabilities().billing) return null;
    const id = account.scope();
    if (id === null) return null;
    const answer = await account.workspace(id);
    return answer.ok ? answer.value.workspace : null;
  });
  const standing = createLoader(standingOpening.fetcher, standingOpening.initial, { held: false });
  createEffect(() => {
    setWorkspaceStanding(standing.value() ?? null);
  });
  const [workspaces, setWorkspaces] = createSignal<readonly WorkspaceSummary[]>([]);
  const [workspacesLoading, setWorkspacesLoading] = createSignal(false);
  const [creatingWorkspace, setCreatingWorkspace] = createSignal(false);
  const [localBusinesses, setLocalBusinesses] = createSignal<readonly BusinessChoice[]>([]);
  const [localActiveId, setLocalActiveId] = createSignal<string | null>(null);
  // Whether to show the local switcher at all. A memo, so that reloading the list when the switcher
  // opens (a new array of the same businesses) does not make the header build a new, closed switcher.
  const manyLocalBusinesses = createMemo(() => localBusinesses().length > 1);
  const loadLocalBusinesses = async () => {
    if (account) return;
    const dir = await listAvailableBusinesses();
    if (dir.localMulti) {
      setLocalBusinesses(dir.businesses);
      setLocalActiveId(dir.activeId);
    }
  };
  const switchLocalBusiness = async (id: string) => {
    if (id === localActiveId()) return;
    const ok = await selectLocalBusiness(id);
    if (!ok) {
      toast.show({ message: "Could not switch business. Try again.", tone: "problem" });
      return;
    }
    clearMemory();
    window.location.assign("/");
  };
  const loadWorkspaces = async () => {
    if (!account) return;
    setWorkspacesLoading(true);
    try {
      const listed = await account.workspaces();
      if (listed.ok) {
        setWorkspaces(listed.value);
        noteAvailableBusinessCount(listed.value.filter((item) => item.state === "ready").length);
      }
    } finally {
      setWorkspacesLoading(false);
    }
  };
  const switchWorkspace = (workspaceId: string) => {
    if (!account || workspaceId === account.scope()) return;
    account.select(workspaceId);
    // Clear only in-memory caches so the previous business's encrypted device copy stays intact.
    clearMemory();
    window.location.assign("/");
  };
  const workspaceOptions = createMemo<readonly WorkspaceOption[]>(() => {
    const listed = workspaces();
    if (listed.length > 0) {
      return listed.map((item) => ({
        id: item.id,
        name: item.name,
        slug: item.slug,
        role: item.role,
        state: item.state,
        readOnly: item.billing?.readOnly === true,
      }));
    }
    const current = standing.value();
    if (current) {
      return [
        {
          id: current.id,
          name: current.name,
          slug: current.slug,
          role: current.role,
          state: current.state,
          readOnly: current.billing?.readOnly === true,
        },
      ];
    }
    return [];
  });
  const currentWorkspaceName = () => {
    const id = account?.scope();
    if (!id) return undefined;
    return workspaces().find((item) => item.id === id)?.name ?? standing.value()?.name;
  };
  const workspaceSearchSource = (): SearchSource | null => {
    if (!account) return null;
    return {
      id: "workspaces",
      label: "Businesses",
      order: 15,
      instant: true,
      search: async (query) => {
        const activeId = account.scope();
        const items = workspaces().filter((item) => item.state === "ready" && item.id !== activeId);
        const hits = items
          .map((item) => ({
            item,
            score: matchScore(
              query,
              item.name,
              item.slug ? [item.slug, "workspace", "switch"] : ["workspace", "switch"],
            ),
          }))
          .filter((entry) => entry.score > 0)
          .sort(
            (left, right) =>
              right.score - left.score || left.item.name.localeCompare(right.item.name),
          )
          .map(({ item }) => ({
            id: `workspace:${item.id}`,
            label: item.name,
            detail: item.billing?.readOnly ? "Switch business (read-only)" : "Switch business",
            kind: "action" as const,
          }));
        const createScore = matchScore(query, "New business", [
          "create",
          "business",
          "llc",
          "entity",
        ]);
        if (createScore > 0) {
          hits.push({
            id: "workspace:create",
            label: "New business",
            detail: "Create another business",
            kind: "action" as const,
          });
        }
        return hits;
      },
    };
  };
  const sources = (() => {
    const base = searchSourcesFor(routes).map((source) =>
      source.id !== "actions"
        ? source
        : {
            ...source,
            search: async (query: string, c: BrowserApplicationClient, signal: AbortSignal) => {
              const found = await source.search(query, c, signal);
              // A touch screen has no keyboard to take shortcuts from: it is not offered them.
              if (window.matchMedia?.("(pointer: coarse)").matches) return found;
              const score =
                query.trim() === "?"
                  ? 4
                  : matchScore(query, "Keyboard shortcuts", ["keys", "hotkeys", "help"]);
              if (score <= 0) return found;
              return [
                ...found,
                {
                  id: "app:shortcuts",
                  label: "Keyboard shortcuts",
                  detail: "?",
                  kind: "action" as const,
                },
              ];
            },
          },
    );
    const extra = workspaceSearchSource();
    return extra ? [...base, extra] : base;
  })();
  // A hosted service asks the owner to sign in (a 401 from any request, see `announceSignInRequired`): the
  // sign-in screen is shown over whatever the person was doing, and the page reads again once they are in.
  const [signedOut, setSignedOut] = createSignal(false);
  // A sign-in the service accepted and the next request refused again: the browser did not keep the cookie.
  const [notKept, setNotKept] = createSignal(false);
  let signedInAt = 0;
  createEffect(() => {
    if (account || !wantsSignIn(book.error())) return;
    setSignedOut(true);
    if (Date.now() - signedInAt < SESSION_KEPT_WITHIN_MS) setNotKept(true);
  });
  async function leave() {
    // The page is read again from nothing, so that no book stays in a browser the person has left.
    if (account) {
      if (await account.signOut()) {
        // The next person to sign in on this browser chooses their own workspace.
        account.select(null);
        window.location.assign("/");
        return;
      }
    } else if (await signOut()) {
      window.location.assign("/");
      return;
    }
    toast.show({ message: "Could not sign out. Try again in a moment.", tone: "problem" });
  }
  // The installed service reads the book once each time it starts. While it does, a banner at the top says so,
  // and asks again every two seconds so that the time counts down and the banner goes when it is done. The
  // same answer says whether this is a hosted service, which is what lets the owner sign out of it.
  const serviceOpening = fromOpening("service", () => readService());
  const service = createLoader(serviceOpening.fetcher, serviceOpening.initial, { held: false });
  const warmup = () => service.value()?.warmup;
  createEffect(() => {
    if (!warmup()?.reading) return;
    const timer = setTimeout(() => void service.reload(), 2000);
    onCleanup(() => clearTimeout(timer));
  });
  // Signed in to a hosted service: it answered a read of the book, and the session has not ended since.
  const signedIn = () =>
    service.value()?.hosted === true && book.value() !== undefined && !signedOut();
  // On a service with accounts the account menu says who: the address, and the role in the workspace that is open (the book says it, in `member`).
  const personOpening = fromOpening("person", async () => {
    if (!account) return null;
    const session = await account.session();
    return session.ok ? session.value : null;
  });
  const person = createLoader(personOpening.fetcher, personOpening.initial, { held: false });
  const who = (): Who | undefined => {
    const email = person.value()?.email;
    return email ? { email, role: book.value()?.member?.role } : undefined;
  };
  const roleLabel = (): string | undefined => {
    const role = who()?.role;
    return role ? ROLE_LABEL[role] : undefined;
  };

  // A service that has a book mode and no book yet is a first run: the setup is the whole page, so the
  // header is only the wordmark. Until the service has answered the full header shows (most visits are to a
  // book that exists, and a header that comes and goes would jump), unless this browser last saw the
  // workspace's books still to be set up: then Home shows the setup at once, and the header agrees with it.
  const pendingAtOpen = setupPending(openWorkspace());
  const firstRun = () =>
    book.value() === undefined
      ? pendingAtOpen && book.error() === undefined
      : book.value()?.enabled === true && book.value()?.setup === null;
  const hasBook = () => book.value()?.enabled === true && !!book.value()?.setup;
  const bookName = () => book.value()?.setup?.name;

  const counts = createNavCounts({
    client,
    routes,
    ready: hasBook,
    page: () => location().pathname,
  });
  // The whole address: an account opened from a report keeps Reports marked (its `back=`).
  const header = createMemo(() => buildHeader(routes, location().href, counts()));
  const newActions = buildNewActions(allNewActions);

  // Where the person is, in words: the page's name ("For review", "Move from Xero"), or for a page with
  // no name of its own the tab it sits under ("All transactions" on one of its entries). It is the title
  // of the browser tab (so a tab and the history say where each is) and, when the page changes, it is said
  // to a screen reader, which otherwise hears nothing when a link only swaps the page.
  const pageName = () => {
    const here = header().here;
    if (!here.route) return "Page not found";
    return here.route.nav.title?.(location().pathname) ?? pageNameOf(routes, here) ?? "Rastrata";
  };
  createEffect(() => {
    document.title = `${pageName()} — ${bookName() ?? "Rastrata"}`;
  });
  const [announced, setAnnounced] = createSignal("");
  createEffect(
    on(
      () => location().pathname,
      () => {
        // The page has changed: what was read before the first draw is no longer what a page starts from.
        endOpening();
        setAnnounced(pageName());
      },
      { defer: true },
    ),
  );

  // Search opens from the keyboard anywhere (Cmd-K or Ctrl-K) and from the button; `?` opens shortcuts.
  const [searching, setSearching] = createSignal(false);
  const [shortcutsOpen, setShortcutsOpen] = createSignal(false);
  const [dialog, setDialog] = createSignal<string | null>(null);
  // Every page reads what it shows once, when it opens. A dialog that writes (Spend money posts an entry)
  // leaves the page behind it showing what was true before, so when a dialog that wrote closes, the page is
  // opened again and reads what is true now. A dialog that only cancelled changes nothing and does not.
  const [pageVersion, setPageVersion] = createSignal(1);
  let wroteWhileOpen = false;
  onMount(() => {
    const onKey = (event: KeyboardEvent) => {
      // Search does not open over a lane's modal dialog (Spend money...): the dialog has the keyboard. And
      // nothing opens over the sign-in: until the person is back in, it is the only thing to answer.
      if (firstRun() || dialog() !== null || signedOut()) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setShortcutsOpen(false);
        setSearching(true);
        return;
      }
      if (event.key === "?" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const element = event.target as HTMLElement | null;
        const takesText =
          element instanceof HTMLInputElement
            ? ![
                "checkbox",
                "radio",
                "button",
                "submit",
                "reset",
                "range",
                "color",
                "file",
              ].includes(element.type)
            : element instanceof HTMLTextAreaElement;
        const typing =
          takesText || element instanceof HTMLSelectElement || element?.isContentEditable === true;
        if (typing || searching() || shortcutsOpen()) return;
        if (document.querySelector('[role="dialog"], [role="menu"]')) return;
        event.preventDefault();
        setShortcutsOpen(true);
      }
    };
    // The setup wizard creates the book from Home, and the business can be renamed in Settings: the
    // header (which shows the name, and is only the wordmark before there is a book) reads it again.
    const reread = () => void book.reload();
    const onWrite = (event: Event) => {
      const name = (event as CustomEvent<{ name?: string }>).detail?.name;
      endOpening();
      if (name === "book.setup" || name === "book.configure" || name === "book.update") reread();
      if (dialog() !== null) wroteWhileOpen = true;
    };
    const needSignIn = () => {
      if (!account) setSignedOut(true);
    };
    const onBillingUpdated = () => {
      void standing.reload();
      void book.reload();
      void loadWorkspaces();
    };
    const onWorkspaceRenamed = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; name?: string }>).detail;
      if (detail?.id && detail?.name) {
        setWorkspaces((prev) =>
          prev.map((item) =>
            item.id === detail.id ? { ...item, name: detail.name as string } : item,
          ),
        );
      }
      void standing.reload();
    };
    // When returning to an open tab after a minute away, silently re-check held views so newly
    // synced bank, Ramp, or Stripe transactions appear without reloading or flashing skeletons.
    const TAB_REFRESH_AFTER_MS = 60_000;
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt > 0 && Date.now() - hiddenAt >= TAB_REFRESH_AFTER_MS) {
        hiddenAt = 0;
        announceChanged();
      }
    };
    if (account) void loadWorkspaces();
    else void loadLocalBusinesses();
    window.addEventListener("keydown", onKey);
    window.addEventListener("rastrata:book-created", reread);
    window.addEventListener(WRITE_EVENT, onWrite);
    window.addEventListener(SIGN_IN_REQUIRED_EVENT, needSignIn);
    window.addEventListener(BILLING_UPDATED_EVENT, onBillingUpdated);
    window.addEventListener(WORKSPACE_RENAMED_EVENT, onWorkspaceRenamed);
    document.addEventListener("visibilitychange", onVisibility);
    onCleanup(() => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("rastrata:book-created", reread);
      window.removeEventListener(WRITE_EVENT, onWrite);
      window.removeEventListener(SIGN_IN_REQUIRED_EVENT, needSignIn);
      window.removeEventListener(BILLING_UPDATED_EVENT, onBillingUpdated);
      window.removeEventListener(WORKSPACE_RENAMED_EVENT, onWorkspaceRenamed);
      document.removeEventListener("visibilitychange", onVisibility);
    });
  });
  // The dialogs the lanes offer (Spend money, Receive money, Transfer) open over any page, so the one that
  // is open is one id at the root. They start from "+ New", from Search, or from `?new=<action id>` in the
  // address (which is taken out of the address as it is used). When one closes, focus goes back to where
  // it started: the "+ New" button, or on a phone the Menu button that holds it.
  let opener: HTMLElement | null = null;
  const showing = (element: Element) => (element as HTMLElement).offsetParent !== null;
  const showDialog = (dialogId: string, from: "new" | "elsewhere") => {
    if (signedOut() || workspaceReadOnly()) return;
    const entry = allDialogs.find((candidate) => candidate.id === dialogId);
    if (!entry) return;
    // Retry any lazy dialog chunk whose idle background preload transiently failed while offline.
    void entry.component.preload?.();
    opener =
      from === "new"
        ? (([...document.querySelectorAll(".rt-appnav-new, .rt-appnav-toggle")].find(showing) as
            | HTMLElement
            | undefined) ?? null)
        : (document.activeElement as HTMLElement | null);
    setDialog(dialogId);
  };
  const startAction = (actionId: string, from: "new" | "elsewhere") => {
    const dialogId = allNewActions.find((candidate) => candidate.id === actionId)?.dialog;
    if (dialogId) showDialog(dialogId, from);
  };
  const closeDialog = () => {
    const back = opener;
    opener = null;
    setDialog(null);
    if (wroteWhileOpen) {
      wroteWhileOpen = false;
      setPageVersion((version) => version + 1);
    }
    // After the dialog has let go of focus (and after the page behind it has opened again, whose title may
    // take focus), so the last word is ours.
    setTimeout(() => {
      if (back?.isConnected) back.focus();
    }, 0);
  };
  // The same page opened again, with another query or the same one (a Search result for `/inbox?item=…` while the Inbox is open, Reports while a report is, Back
  // from `?tab=excluded`), is made again once the router has the address, as a load of the page would make it, but from what this page already holds: each screen
  // reads its query when it opens. Opened means a new entry in the history (a link, or Back and Forward to another one), so the page's own writing of its query
  // into its entry (the dates of a report) is not a visit. Nor is a move to a `#part` of the page.
  onCleanup(
    router.subscribe("onResolved", ({ fromLocation, toLocation, pathChanged }) => {
      if (!fromLocation || pathChanged) return;
      const before = fromLocation.state.__TSR_key;
      const after = toLocation.state.__TSR_key;
      if (before === undefined || after === undefined || before === after) return;
      if (fromLocation.searchStr === toLocation.searchStr && fromLocation.hash !== toLocation.hash)
        return;
      setPageVersion((version) => version + 1);
    }),
  );
  const dialogEntry = () => allDialogs.find((candidate) => candidate.id === dialog());
  createEffect(
    on(
      () => location().href,
      () => {
        if (firstRun()) return;
        const url = new URL(window.location.href);
        const wanted = url.searchParams.get("new");
        if (
          wanted === null ||
          !allNewActions.some((action) => action.id === wanted && action.dialog)
        )
          return;
        url.searchParams.delete("new");
        window.history.replaceState(
          window.history.state,
          "",
          `${url.pathname}${url.search}${url.hash}`,
        );
        startAction(wanted, "elsewhere");
      },
    ),
  );

  return (
    <LinkProvider onNavigate={(href) => goTo(router, href)} onIntent={intendTo}>
      <div class="app-shell rt-theme">
        <a class="skip-link" href="#main">
          Skip to content
        </a>
        {/* A live region without the status role: a page's own messages ("Draft saved") are role=status, and
          a reader or a test that looks for the status of the page must find that one, not this. */}
        <p class="rt-sr-only" aria-live="polite" aria-atomic="true">
          {announced()}
        </p>
        <AppHeader
          name={bookName()}
          book={
            account ? (
              <WorkspaceSwitcher
                currentName={bookName() ?? currentWorkspaceName() ?? "Business"}
                currentId={account.scope()}
                workspaces={workspaceOptions()}
                loading={workspacesLoading()}
                onOpen={() => void loadWorkspaces()}
                onSelect={switchWorkspace}
                onCreate={() => setCreatingWorkspace(true)}
                manageHref="/start?choose=1"
              />
            ) : manyLocalBusinesses() ? (
              <WorkspaceSwitcher
                currentName={bookName() ?? "Business"}
                currentId={localActiveId()}
                workspaces={localBusinesses().map((item) => ({
                  id: item.id,
                  name: item.name,
                }))}
                loading={false}
                onOpen={() => void loadLocalBusinesses()}
                onSelect={(id) => void switchLocalBusiness(id)}
              />
            ) : undefined
          }
          wordmark={
            <Link to="/" class="wordmark">
              <Logo />
            </Link>
          }
          account={
            // Always there, the first run included: quiet desktop trial link (when mutually exclusive with banners), who is signed in, billing status, the theme, and the way out.
            <>
              <Show
                when={!firstRun() ? headerTrialFor(standing.value(), location().pathname) : null}
              >
                {(chip) => (
                  <AppLink
                    href="/settings/billing"
                    class="rt-header-trial"
                    data-attention={chip().attention ? "" : undefined}
                  >
                    <Show when={chip().attention}>
                      <span class="rt-header-trial-cell" aria-hidden="true" />
                    </Show>
                    <span class="rt-header-trial-days">{chip().label}</span>
                    <span class="rt-header-trial-sep" aria-hidden="true" />
                    <span class="rt-header-trial-cta">{chip().cta}</span>
                  </AppLink>
                )}
              </Show>
              <AccountMenu
                email={who()?.email}
                role={roleLabel()}
                // Where people sign in with accounts, the account's own page (passkeys, signing out of every browser, deleting it) is the sign-in page's.
                accountHref={account ? ACCOUNT_PATH : undefined}
                note={who() ? undefined : accessNote(book.value()?.ownerAccess, signedIn())}
                billing={(() => {
                  const row = accountBillingFor(standing.value());
                  return row
                    ? { ...row, onOpen: () => goTo(router, "/settings/billing") }
                    : undefined;
                })()}
                theme={currentTheme()}
                onTheme={chooseTheme}
                // On a service with accounts a person who cannot read the book just now can still leave.
                onSignOut={signedIn() || account ? () => void leave() : undefined}
              />
            </>
          }
        >
          <Show
            when={!firstRun()}
            fallback={
              // Setting up the books: Help stays, and opens on how to set them up.
              <AppNav
                setup
                sections={[]}
                newActions={[]}
                helpHref={helpTopicHref("set-up-your-books", helpAudience())}
                onSearch={() => undefined}
                renderLink={(entry, extras) => (
                  <AppLink
                    href={entry.path}
                    {...extras.attrs}
                    class={extras.class}
                    onClick={extras.onClick}
                  >
                    {extras.children}
                  </AppLink>
                )}
              />
            }
          >
            <AppNav
              business={bookName() ?? currentWorkspaceName() ?? undefined}
              sections={header().sections}
              settings={header().settings}
              helpHref={helpHref(location().pathname, location().searchStr, helpAudience())}
              newActions={workspaceReadOnly() ? [] : newActions}
              location={location().pathname}
              shortcut={searchShortcut()}
              onSearch={() => setSearching(true)}
              onAction={(id) => startAction(id, "new")}
              renderLink={(entry, extras) => (
                <AppLink
                  href={entry.path}
                  {...extras.attrs}
                  class={extras.class}
                  current={entry.current}
                  onClick={extras.onClick}
                >
                  {extras.children}
                </AppLink>
              )}
            />
          </Show>
        </AppHeader>
        <Show when={!firstRun() && header().tabs.length > 0 && header().tabsOf}>
          {(section) => (
            <SectionTabs
              label={`${sectionLabel(section())} pages`}
              tabs={header().tabs}
              renderLink={(entry, extras) => (
                <AppLink href={entry.path} class={extras.class} current={entry.current}>
                  {extras.children}
                </AppLink>
              )}
            />
          )}
        </Show>
        <Show when={!firstRun()}>
          <BillingBanner banner={bannerFor(standing.value(), location().pathname)} />
        </Show>
        {/* The installed service reading its books as it starts, or unable to: said at the top until it is done. */}
        <Show when={warmup()?.failure != null || warmup()?.reading}>
          <div class="app-notice">
            <Notice
              title={
                warmup()?.failure != null
                  ? unreadableNote
                  : readingNote(warmup()?.secondsLeft ?? null)
              }
              tone={warmup()?.failure != null ? "problem" : "calm"}
            />
          </div>
        </Show>
        <div
          class="app-body"
          data-layout={header().settingsList.length > 0 ? "settings" : undefined}
        >
          <Show when={header().settingsList.length > 0}>
            <SectionTabs
              label="Settings"
              orientation="vertical"
              tabs={header().settingsList}
              renderLink={(entry, extras) => (
                <AppLink href={entry.path} class={extras.class} current={entry.current}>
                  {extras.children}
                </AppLink>
              )}
            />
          </Show>
          <main id="main" class="app-main" tabIndex={-1}>
            <Show when={pageVersion()} keyed>
              {(_version) => <Outlet />}
            </Show>
          </main>
        </div>
        <Show when={!firstRun()}>
          <SearchHost
            open={searching}
            setOpen={setSearching}
            sources={sources}
            client={client}
            onChoose={(hit) => {
              if (hit.id === "app:shortcuts") setShortcutsOpen(true);
              else if (hit.id === "workspace:create") setCreatingWorkspace(true);
              else if (hit.id.startsWith("workspace:"))
                switchWorkspace(hit.id.slice("workspace:".length));
              else if (hit.dialog) showDialog(hit.dialog, "elsewhere");
              else if (hit.href) goTo(router, hit.href);
            }}
          />
          <ShortcutsDialog
            open={shortcutsOpen()}
            onOpenChange={setShortcutsOpen}
            mod={searchShortcut().startsWith("⌘") ? "⌘" : "Ctrl+"}
          />
        </Show>
        <Show when={account && creatingWorkspace()}>
          {/* Fetched when it is first wanted, as every dialog is: until it is here nothing shows. */}
          <Suspense fallback={null}>
            <CreateWorkspaceDialog
              open={true}
              account={account as NonNullable<typeof account>}
              onClose={() => setCreatingWorkspace(false)}
              onOpened={() => window.location.assign("/")}
            />
          </Suspense>
        </Show>
        <Show when={dialogEntry()}>
          {(entry) => (
            // The dialog's file is fetched when it is first wanted (routes/screen.ts), usually long before: until it is here nothing shows, and the page behind stays as it is.
            <Suspense fallback={null}>
              <Dynamic component={entry().component} open={true} onClose={closeDialog} />
            </Suspense>
          )}
        </Show>
        <Show when={signedOut()}>
          <SignInScreen
            mode={service.value()?.password ? "password" : "owner-key"}
            notice={notKept() ? SESSION_NOT_KEPT_MESSAGE : undefined}
            onSignedIn={() => {
              signedInAt = Date.now();
              setNotKept(false);
              setSignedOut(false);
              void book.reload();
              setPageVersion((version) => version + 1);
            }}
          />
        </Show>
      </div>
    </LinkProvider>
  );
}

/** A page that failed to draw: the page header and one sheet, what happened in a sentence, and the way
 * on (try again) with the way out beside it. */
function RouteErrorView(props: { readonly reset?: () => void }) {
  return (
    <section class="app-missing" role="alert" aria-labelledby="app-missing-title">
      <PageHeader titleId="app-missing-title" title="This page did not load" />
      <div class="rt-sheet app-missing-sheet">
        <p>Nothing in your books has changed.</p>
        <div class="app-missing-actions">
          <Button
            label="Try again"
            onClick={() => {
              if (props.reset) props.reset();
              else window.location.reload();
            }}
          />
          <Button
            variant="secondary"
            label="Go to Home"
            onClick={() => {
              if (window.location.pathname === "/") window.location.reload();
              else window.location.assign("/");
            }}
          />
        </div>
      </div>
    </section>
  );
}

const rootRoute = createRootRoute({
  component: Shell,
  // An address with no page: the page header and one sheet, as a missing Help topic is, and one way on.
  notFoundComponent: () => (
    <section class="app-missing" aria-labelledby="app-missing-title">
      <PageHeader titleId="app-missing-title" title="There is no page at this address" />
      <div class="rt-sheet app-missing-sheet">
        <p>The link may be old or mistyped.</p>
        <div class="app-missing-actions">
          <Link {...buttonAttrs({ variant: "primary" })} to="/">
            Go to Home
          </Link>
        </div>
      </div>
    </section>
  ),
  errorComponent: ({ reset }) => <RouteErrorView reset={reset} />,
});
// The application's own screens are written out one by one, so the router knows their paths and
// parameters and a `navigate({ to: "/journal" })` or a `useParams` on one is checked. Where each of them
// sits in the navigation is declared in routes/core.ts (a test keeps the two lists the same). The lanes'
// routes come from the registry.
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home });
const journalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/journal",
  component: JournalPage,
});
const newJournalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/journal/new",
  component: NewJournal,
});
const journalDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/journal/$entryId",
  component: JournalDetailPage,
});
const ledgerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ledger",
  component: LedgerPage,
});
const reportsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reports",
  component: ReportsPage,
});
const schedulesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/schedules",
  component: SchedulesPage,
});
const consolidatedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reports/consolidated",
  component: ConsolidatedPage,
});
const accountsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/accounts",
  component: AccountsPage,
});
const periodsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/periods",
  component: PeriodsPage,
});
// A screen that is a tab for one service and a page under a tab for another is registered twice (the navigation reads each); the router makes the one route.
const routedPaths = new Set<string>();
const laneRoutes = lanes
  .flatMap((lane) => lane.routes)
  .filter((route) => !routedPaths.has(route.path) && routedPaths.add(route.path))
  .map((route) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: route.path,
      component: route.component,
    }),
  );
// A link that is pointed at, pressed or focused has its screen's file fetched ahead of the click (preload.ts).
onIntent(preloadAddress);
export const router = createRouter({
  routeTree: rootRoute.addChildren([
    homeRoute,
    journalRoute,
    newJournalRoute,
    journalDetailRoute,
    ledgerRoute,
    reportsRoute,
    schedulesRoute,
    consolidatedRoute,
    accountsRoute,
    periodsRoute,
    ...laneRoutes,
  ]),
  defaultErrorComponent: ({ reset }) => <RouteErrorView reset={reset} />,
  defaultOnCatch: (error) => {
    reportHostedRenderError(error);
  },
});
// The screens read their query from the page's address when they open, and the router's history writes a new address into the browser a moment after it tells
// the router (in a microtask), while the router changes what the page shows at once. Written at once instead, before the router hears of it (this listener is the
// first: the router's own is added when the page is drawn), so a screen opened by a move reads the address it was opened for.
router.history.subscribe(() => router.history.flush());

declare module "@tanstack/solid-router" {
  interface Register {
    router: typeof router;
  }
}
