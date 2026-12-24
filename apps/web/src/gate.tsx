import { Button, buttonAttrs } from "@rastrata/ui/button";
import { Dialog, DialogClose } from "@rastrata/ui/dialog";
import { formatDate } from "@rastrata/ui/format";
import { Logo } from "@rastrata/ui/logo";
import { Notice } from "@rastrata/ui/notice";
import { PinField } from "@rastrata/ui/pin-field";
import { TextField } from "@rastrata/ui/text-field";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import type {
  CaptchaConfig,
  QuickBookBasis,
  QuickBookCurrency,
  QuickBookSetup,
  QuickBookTemplateId,
  Role,
  WorkspaceSummary,
} from "./account";
import { type Captcha, mountCaptcha } from "./captcha";
import { SITE } from "./links";
import {
  type DeleteAccountController,
  type DeleteAccountState,
  sameAddress,
} from "./delete-account-controller";
import {
  type GateController,
  type GateState,
  oauthChoices,
  PROBLEM_TITLES,
} from "./gate-controller";
import type { PasskeysController, PasskeysState } from "./passkeys-controller";

/** A role in a person's words. */

export const ROLE_WORDS: Readonly<Record<Role, string>> = {
  owner: "owner",
  admin: "administrator",
  accountant: "accountant",
  member: "member",
};

/** A role in a sentence: "as an administrator". */
// The screen that asks whether a connector may work in the books is fetched at `/oauth/authorize` and nowhere else:
// someone who is only signing in does not load it. (The size of what the sign-in page waits for is held by
// tests/unit/compiler.test.ts; signin-main.tsx starts this fetch as the page starts, so the screen is not waited for.
// It is fetched by hand: Solid's `lazy` and `Suspense` would be code the sign-in page does not otherwise carry.)
type Consent = typeof import("@rastrata/ui/agent/oauth-consent").OAuthConsent;
const [consentScreen, setConsentScreen] = createSignal<Consent>();
export const fetchConsentScreen = () =>
  void import("@rastrata/ui/agent/oauth-consent").then((module) =>
    setConsentScreen(() => module.OAuthConsent),
  );

type BookDefaultsPanel = typeof import("@rastrata/ui/agent/book-defaults").QuickBookDefaults;
const [bookDefaultsPanel, setBookDefaultsPanel] = createSignal<BookDefaultsPanel>();
const fetchBookDefaultsPanel = () =>
  void import("@rastrata/ui/agent/book-defaults").then((module) =>
    setBookDefaultsPanel(() => module.QuickBookDefaults),
  );

interface BookChoiceState {
  readonly basis: QuickBookBasis;
  readonly currency: QuickBookCurrency;
  readonly templateId: QuickBookTemplateId;
}

const DEFAULT_BOOK_CHOICES: BookChoiceState = {
  basis: "cash",
  currency: "USD",
  templateId: "sole-proprietor",
};

const TEMPLATE_LABEL: Readonly<Record<QuickBookTemplateId, string>> = {
  "sole-proprietor": "Sole proprietor",
  "s-corporation": "S corporation",
  partnership: "Partnership",
  generic: "Other business",
};

const CURRENCY_LABEL: Readonly<Record<QuickBookCurrency, string>> = {
  USD: "US dollars",
  EUR: "Euros",
  GBP: "British pounds",
};

function bookChoicesSummary(choices: BookChoiceState): string {
  const basis = choices.basis === "accrual" ? "Accrual basis" : "Cash basis";
  const currency = CURRENCY_LABEL[choices.currency];
  return choices.templateId === "sole-proprietor"
    ? `${basis}, ${currency}`
    : `${basis}, ${TEMPLATE_LABEL[choices.templateId]}, ${currency}`;
}

const ROLE_PHRASE: Readonly<Record<Role, string>> = {
  owner: "an owner",
  admin: "an administrator",
  accountant: "an accountant",
  member: "a member",
};

const CODE_COOLDOWN_SECONDS = 30;

/** A day as the rest of the application writes it ("Nov 14, 2026"), from the instant the service gives. */
const dayOf = (instant: string | undefined): string =>
  instant === undefined ? "later" : formatDate(instant);

/** The sign-in page of a service with accounts: draws the state of the controller (gate-controller.ts) and passes what the person does to it. It is the whole page:
 * the application's code is not sent to someone who is not in. */
export function GateScreen(props: {
  readonly controller: GateController;
  /** Open on the account's own page once the person is in (the account menu's Account), not on the list of businesses. */
  readonly account?: boolean;
  /** How the bot check is shown; a test replaces it. */
  readonly mount?: typeof mountCaptcha;
}) {
  const [state, setState] = createSignal<GateState>(props.controller.state);
  // The account's page over the list of businesses: kept here, above the steps, so that the list read again (a
  // business being prepared, a refusal to show) leaves the person where they are.
  const [accountOpen, setAccountOpen] = createSignal(props.account ?? false);
  const [pending, setPending] = createSignal(false);
  const [heading, setHeading] = createSignal<HTMLElement | undefined>();
  const unsubscribe = props.controller.subscribe(setState);
  onCleanup(unsubscribe);
  onMount(() => void props.controller.start());
  // The connector's screen is fetched when its step comes, if the page's start did not already ask for it.
  createEffect(() => {
    if (state().step === "oauth") fetchConsentScreen();
  });

  const consent = createMemo(() => {
    const current = state();
    return current.step === "oauth" ? current : null;
  });

  // Each step of the page begins by saying where it is: focus goes to its heading, which a screen reader reads,
  // and the browser tab title tracks whether the person is signing in or choosing a workspace. The one exception
  // is the page as it first opens on the plain sign-in: the cursor is in the email field, as on Stripe's and
  // Notion's, so a person types at once and the browser can offer a passkey there.
  let shownBefore = false;
  createEffect(
    on(
      () => state().step,
      (step, before) => {
        const firstOpen = !shownBefore;
        if (step !== "loading") shownBefore = true;
        // Signed out (of every browser, say): whoever signs in next starts from the list.
        if (step !== "loading" && step !== "workspaces") setAccountOpen(false);
        const current = state();
        const title =
          step === "workspaces"
            ? accountOpen()
              ? "Account — Rastrata"
              : "Businesses — Rastrata"
            : step === "invitation"
              ? "Invitation — Rastrata"
              : step === "oauth" && current.step === "oauth"
                ? `Connect ${current.view.client.clientName} — Rastrata`
                : step === "done"
                  ? "Opening business — Rastrata"
                  : "Sign in — Rastrata";
        if (typeof document !== "undefined") document.title = title;
        const plainSignIn = firstOpen && current.step === "email" && !current.invitation;
        queueMicrotask(() => {
          // A box ticked or a level chosen on the connector's screen: the person is where they were.
          const stays = step === "oauth" && before === step;
          if (stays && document.activeElement !== document.body) return;
          const field = plainSignIn
            ? document.querySelector<HTMLInputElement>('.gate-form input[name="email"]')
            : null;
          (field ?? heading())?.focus();
        });
      },
    ),
  );

  // A workspace that is being prepared: look again every two seconds.
  createEffect(() => {
    const current = state();
    if (current.step !== "workspaces" || !current.waiting) return;
    const timer = setTimeout(() => void props.controller.refresh(), 2000);
    onCleanup(() => clearTimeout(timer));
  });

  async function act(work: () => Promise<void>) {
    if (pending()) return;
    setPending(true);
    try {
      await work();
    } finally {
      setPending(false);
    }
  }

  // Hold the first paint while checking the session so the sign-in card draws once and whole with zero layout shift
  // (if the network takes over a second, `#root:empty::after` shows the quiet top rule).
  return (
    <Show when={state().step !== "loading"}>
      <main class="gate rt-theme">
        <div class={state().step === "oauth" ? "gate-card oauth-card" : "gate-card"}>
          <Show when={state().step !== "oauth"}>
            <Logo class="gate-logo" height={17} />
          </Show>
          <Show when={state().step === "done"}>
            <p role="status">Continuing…</p>
          </Show>
          {/* Not drawn anew at each change, as the steps below are: a box that was just ticked keeps the focus. */}
          <Show when={consent()}>
            {(oauth) => (
              <Show when={consentScreen()} fallback={<p role="status">Continuing…</p>} keyed>
                {(OAuthConsent) => (
                  <OAuthConsent
                    clientName={oauth().view.client.clientName}
                    clientHost={oauth().view.client.host}
                    workspaces={oauth().view.workspaces}
                    several={oauth().view.several}
                    workspaceIds={oauth().workspaceIds}
                    onWorkspaces={(ids) => props.controller.chooseOAuthWorkspaces(ids)}
                    choices={oauthChoices(oauth().view, oauth().workspaceIds)}
                    choice={oauth().choice}
                    onChoice={(choice) => props.controller.chooseOAuthMode(choice)}
                    userEmail={oauth().view.userEmail}
                    renews={oauth().view.renews}
                    pending={pending()}
                    error={oauth().error}
                    heading={setHeading}
                    onApprove={() => void act(() => props.controller.approveOAuth())}
                    onDeny={() => props.controller.denyOAuth()}
                    onCreateBusiness={(name, referralSource, choices) =>
                      void act(() =>
                        props.controller.createOAuthWorkspace(name, referralSource, choices),
                      )
                    }
                    onOpenApp={() => props.controller.openAppFromOAuth()}
                  />
                )}
              </Show>
            )}
          </Show>
          <Show when={state()} keyed>
            {(current) => (
              <>
                <Show when={current.step === "email" ? current : null} keyed>
                  {(email) => (
                    <EmailStep
                      state={email}
                      pending={pending()}
                      heading={setHeading}
                      mount={props.mount ?? mountCaptcha}
                      onSubmit={(address, token) =>
                        void act(() => props.controller.submitEmail(address, token))
                      }
                      onPasskey={() => void act(() => props.controller.signInWithPasskey())}
                    />
                  )}
                </Show>
                <Show when={current.step === "code" ? current : null} keyed>
                  {(code) => (
                    <CodeStep
                      state={code}
                      pending={pending()}
                      heading={setHeading}
                      mount={props.mount ?? mountCaptcha}
                      onSubmit={(value) => void act(() => props.controller.submitCode(value))}
                      onResend={(token) => void act(() => props.controller.resend(token))}
                      onOther={() => void act(() => props.controller.useAnotherAddress())}
                    />
                  )}
                </Show>
                <Show when={current.step === "passkey" ? current : null} keyed>
                  {(offer) => (
                    <PasskeyOffer
                      state={offer}
                      pending={pending()}
                      heading={setHeading}
                      onMake={() => void act(() => props.controller.makePasskey())}
                      onSkip={() => void act(() => props.controller.skipPasskey())}
                    />
                  )}
                </Show>
                <Show when={current.step === "workspaces" ? current : null} keyed>
                  {(workspaces) => {
                    // Made once for this list (a prop written as an expression is read each time it is used).
                    const deletion = props.controller.accountDeletion(workspaces.person.email);
                    const passkeys = props.controller.accountPasskeys();
                    return (
                      <WorkspacesStep
                        state={workspaces}
                        pending={pending()}
                        heading={setHeading}
                        account={accountOpen()}
                        onAccount={(open) => {
                          setAccountOpen(open);
                          if (typeof document !== "undefined")
                            document.title = open ? "Account — Rastrata" : "Businesses — Rastrata";
                        }}
                        deletion={deletion}
                        passkeys={passkeys}
                        onOpen={(id) => props.controller.open(id)}
                        onRestore={(id) => void act(() => props.controller.restore(id))}
                        onCreate={(name, referralSource, setup) =>
                          void act(() =>
                            props.controller.createWorkspace(name, referralSource, setup),
                          )
                        }
                        onOther={() => void act(() => props.controller.useAnotherAddress())}
                        onEverywhere={() => void act(() => props.controller.signOutEverywhere())}
                      />
                    );
                  }}
                </Show>
                <Show when={current.step === "invitation" ? current : null} keyed>
                  {(invitation) => (
                    <section aria-labelledby="gate-title" class="gate-form">
                      <h1 id="gate-title" tabindex="-1" ref={setHeading}>
                        Join {invitation.invitation.workspace}
                      </h1>
                      <p>
                        You were asked to join <strong>{invitation.invitation.workspace}</strong> as{" "}
                        {ROLE_PHRASE[invitation.invitation.role]}. You are signed in as{" "}
                        <strong>{invitation.person.email}</strong>.
                      </p>
                      <Show when={invitation.error}>
                        <Notice tone="problem" role="alert" title={invitation.error ?? ""} />
                      </Show>
                      <div class="gate-actions">
                        <Button
                          label="Accept and open the business"
                          pending={pending()}
                          pendingLabel="Opening…"
                          onClick={() => void act(() => props.controller.acceptInvitation())}
                        />
                        <Button
                          variant="secondary"
                          label="Use a different email"
                          onClick={() => void act(() => props.controller.useAnotherAddress())}
                        />
                      </div>
                    </section>
                  )}
                </Show>
                <Show when={current.step === "problem" ? current : null} keyed>
                  {(problem) => (
                    <section aria-labelledby="gate-title" class="gate-form">
                      <h1 id="gate-title" tabindex="-1" ref={setHeading}>
                        {problem.title ?? PROBLEM_TITLES.fallback}
                      </h1>
                      <Notice tone="problem" role="alert" title={problem.message} />
                      <Show when={problem.retry}>
                        <Button label="Try again" onClick={() => window.location.reload()} />
                      </Show>
                      <Show when={!problem.retry}>
                        <a class="gate-link" href="/">
                          Go to the sign-in page
                        </a>
                      </Show>
                    </section>
                  )}
                </Show>
              </>
            )}
          </Show>
          <Show when={state().step === "email"}>
            <p class="gate-fine">
              By continuing, you agree to the{" "}
              <a
                href={`${SITE}/terms/`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Terms (opens in a new tab)"
              >
                Terms
              </a>{" "}
              and{" "}
              <a
                href={`${SITE}/privacy/`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Privacy Policy (opens in a new tab)"
              >
                Privacy Policy
              </a>
              .
            </p>
          </Show>
        </div>
      </main>
    </Show>
  );
}

/** The bot check's box, when the control plane names a key. The token is read when the form is sent. */
function CaptchaBox(props: {
  readonly config: CaptchaConfig | null;
  readonly nonce: number;
  readonly mount: typeof mountCaptcha;
  readonly set: (captcha: Captcha | null) => void;
}) {
  let box: HTMLDivElement | undefined;
  const [failed, setFailed] = createSignal(false);
  let widget: Captcha | undefined;
  onMount(() => {
    const config = props.config;
    if (!config || !box) return;
    props
      .mount(box, config.siteKey, () => {}, undefined)
      .then((made) => {
        widget = made;
        props.set(made);
      })
      .catch(() => setFailed(true));
    onCleanup(() => {
      widget?.remove();
      props.set(null);
    });
  });
  createEffect(
    on(
      () => props.nonce,
      () => widget?.reset(),
      { defer: true },
    ),
  );
  return (
    <Show when={props.config}>
      <div class="gate-captcha" ref={box} />
      <Show when={failed()}>
        <Notice
          tone="problem"
          role="alert"
          title="The check that you are a person could not load. Allow challenges.cloudflare.com, or try again."
        />
      </Show>
    </Show>
  );
}

function EmailStep(props: {
  readonly state: Extract<GateState, { step: "email" }>;
  readonly pending: boolean;
  readonly heading: (element: HTMLElement) => void;
  readonly mount: typeof mountCaptcha;
  readonly onSubmit: (email: string, token: string | null) => void;
  readonly onPasskey: () => void;
}) {
  const [captcha, setCaptcha] = createSignal<Captcha | null>(null);
  // Which of the two buttons is waiting, for its own words: the page holds one flag for whatever is under way.
  const [using, setUsing] = createSignal<"code" | "passkey">("code");
  return (
    <form
      class="gate-form"
      aria-labelledby="gate-title"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const email = String(new FormData(event.currentTarget).get("email") ?? "");
        setUsing("code");
        props.onSubmit(email, captcha()?.token() ?? null);
      }}
    >
      <h1 id="gate-title" tabindex="-1" ref={props.heading}>
        {props.state.invitation
          ? `Join ${props.state.invitation.workspace}`
          : "Sign in or create an account"}
      </h1>
      <Show when={props.state.invitation}>
        {(invitation) => (
          <p>
            You were asked to join <strong>{invitation().workspace}</strong> as{" "}
            {ROLE_PHRASE[invitation().role]}. Sign in with the address the invitation went to (
            {invitation().email}) to accept it.
          </p>
        )}
      </Show>
      <Show when={props.state.error}>
        <Notice tone="problem" role="alert" title={props.state.error ?? ""} />
      </Show>
      <Show when={!props.state.error && props.state.notice}>
        <Notice tone="attention" role="status" title={props.state.notice ?? ""} />
      </Show>
      <TextField
        label="Email address"
        name="email"
        type="email"
        // "webauthn": the browser may offer a passkey among the field's suggestions (gate-controller.ts waits for one).
        autocomplete="email webauthn"
        inputmode="email"
        value={props.state.email ?? ""}
        // Told to assistive technology only: the one field of its form needs no "(required)" beside its name.
        aria-required="true"
      />
      <CaptchaBox
        config={props.state.captcha}
        nonce={props.state.captchaNonce}
        mount={props.mount}
        set={setCaptcha}
      />
      <Button
        type="submit"
        label="Continue"
        pending={props.pending && using() === "code"}
        pendingLabel="Continuing…"
        disabled={props.pending && using() === "passkey"}
      />
      <Show when={props.state.passkeys}>
        <Button
          type="button"
          variant="secondary"
          label="Sign in with a passkey"
          pending={props.pending && using() === "passkey"}
          pendingLabel="Waiting for your passkey…"
          disabled={props.pending && using() === "code"}
          onClick={() => {
            setUsing("passkey");
            props.onPasskey();
          }}
        />
      </Show>
    </form>
  );
}

/** Offered once, after the first code: the device's own check (Touch ID, Face ID, a phone's lock) makes the passkey, and the next sign-in needs no code. */
function PasskeyOffer(props: {
  readonly state: Extract<GateState, { step: "passkey" }>;
  readonly pending: boolean;
  readonly heading: (element: HTMLElement) => void;
  readonly onMake: () => void;
  readonly onSkip: () => void;
}) {
  const [using, setUsing] = createSignal<"make" | "skip">("make");
  return (
    <section aria-labelledby="gate-title" class="gate-form">
      <h1 id="gate-title" tabindex="-1" ref={props.heading}>
        Sign in faster next time
      </h1>
      <p>Make a passkey, and next time sign in with your face, your finger or your screen lock.</p>
      <Show when={props.state.error}>
        <Notice tone="problem" role="alert" title={props.state.error ?? ""} />
      </Show>
      <Show when={!props.state.error && props.state.notice}>
        <Notice tone="attention" role="status" title={props.state.notice ?? ""} />
      </Show>
      <Button
        label="Make a passkey"
        pending={props.pending && using() === "make"}
        pendingLabel="Waiting for your device…"
        disabled={props.pending && using() === "skip"}
        onClick={() => {
          setUsing("make");
          props.onMake();
        }}
      />
      <Button
        variant="secondary"
        label="Not now"
        disabled={props.pending}
        onClick={() => {
          setUsing("skip");
          props.onSkip();
        }}
      />
    </section>
  );
}

function CodeStep(props: {
  readonly state: Extract<GateState, { step: "code" }>;
  readonly pending: boolean;
  readonly heading: (element: HTMLElement) => void;
  readonly mount: typeof mountCaptcha;
  readonly onSubmit: (code: string) => void;
  readonly onResend: (token: string | null) => void;
  readonly onOther: () => void;
}) {
  const [captcha, setCaptcha] = createSignal<Captcha | null>(null);
  const [wait, setWait] = createSignal(CODE_COOLDOWN_SECONDS);
  onMount(() => {
    const timer = setInterval(() => setWait((seconds) => Math.max(0, seconds - 1)), 1000);
    onCleanup(() => clearInterval(timer));
  });
  // A new code was sent: the wait begins again.
  createEffect(
    on(
      () => props.state.notice,
      () => setWait(CODE_COOLDOWN_SECONDS),
      { defer: true },
    ),
  );
  return (
    <form
      class="gate-form"
      aria-labelledby="gate-title"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit(String(new FormData(event.currentTarget).get("code") ?? ""));
      }}
    >
      <h1 id="gate-title" tabindex="-1" ref={props.heading}>
        Check your email
      </h1>
      <p>
        Enter the code we sent to <strong class="gate-address">{props.state.email}</strong>.
      </p>
      <Show when={props.state.error}>
        <Notice tone="problem" role="alert" title={props.state.error ?? ""} />
      </Show>
      <Show when={!props.state.error && props.state.notice}>
        <p role="status">{props.state.notice}</p>
      </Show>
      <PinField
        label="Code"
        name="code"
        count={6}
        otp
        onComplete={(code) => props.onSubmit(code)}
      />
      <CaptchaBox
        config={props.state.captcha}
        nonce={props.state.captchaNonce}
        mount={props.mount}
        set={setCaptcha}
      />
      <div class="gate-actions">
        <Button type="submit" label="Sign in" pending={props.pending} pendingLabel="Signing in…" />
        <Button
          variant="secondary"
          label={wait() > 0 ? `Send a new code (${wait()})` : "Send a new code"}
          disabled={wait() > 0}
          onClick={() => props.onResend(captcha()?.token() ?? null)}
        />
        <Button variant="quiet" label="Use a different email" onClick={props.onOther} />
      </div>
    </form>
  );
}

function WorkspacesStep(props: {
  readonly state: Extract<GateState, { step: "workspaces" }>;
  readonly pending: boolean;
  readonly heading: (element: HTMLElement) => void;
  /** The account's own page is open over the list. */
  readonly account: boolean;
  readonly onAccount: (open: boolean) => void;
  readonly deletion: DeleteAccountController;
  readonly passkeys: PasskeysController;
  readonly onOpen: (id: string) => void;
  readonly onRestore: (id: string) => void;
  readonly onCreate: (
    name: string,
    referralSource?: string,
    setup?: Omit<QuickBookSetup, "name">,
  ) => void;
  readonly onOther: () => void;
  readonly onEverywhere: () => void;
}) {
  const none = () => props.state.workspaces.length === 0;
  const [defaultsOpen, setDefaultsOpen] = createSignal(false);
  const [bookChoices, setBookChoices] = createSignal<BookChoiceState>(DEFAULT_BOOK_CHOICES);
  // The account's own settings are a page of their own, reached from the foot of the card and from the application's
  // account menu, as most services do it.
  // Going to a page or back moves focus to its heading, as each step of the card does.
  const heading = (element: HTMLElement) => {
    props.heading(element);
    queueMicrotask(() => element.focus());
  };
  return (
    <Show
      when={!props.account}
      fallback={
        <AccountView
          state={props.state}
          heading={heading}
          deletion={props.deletion}
          passkeys={props.passkeys}
          onEverywhere={props.onEverywhere}
          onBack={() => props.onAccount(false)}
        />
      }
    >
      <section class="gate-form" aria-labelledby="gate-title">
        <h1 id="gate-title" class="ph-unmask" tabindex="-1" ref={props.heading}>
          {none() ? "Add your business" : "Choose a business"}
        </h1>
        <Show when={props.state.error}>
          <Notice tone="problem" role="alert" title={props.state.error ?? ""} />
        </Show>
        <Show when={!none()}>
          <ul class="gate-list" aria-label="Your businesses">
            <For each={props.state.workspaces}>
              {(workspace: WorkspaceSummary) => (
                <li>
                  <span class="gate-choice">
                    <span class="gate-choice-name">{workspace.name}</span>
                    <span class="gate-choice-role">{ROLE_WORDS[workspace.role]}</span>
                  </span>
                  <Show
                    when={workspace.state === "ready"}
                    fallback={
                      <Show
                        when={workspace.state === "deleting"}
                        fallback={<span role="status">Preparing…</span>}
                      >
                        <span class="gate-deleting">
                          <span>
                            Being deleted: its books are erased on {dayOf(workspace.deleteAfter)}.
                          </span>
                          <Show when={workspace.role === "owner"}>
                            <Button
                              size="sm"
                              variant="secondary"
                              label="Bring back"
                              aria-label={`Bring back ${workspace.name}`}
                              onClick={() => props.onRestore(workspace.id)}
                            />
                          </Show>
                        </span>
                      </Show>
                    }
                  >
                    <Button
                      size="sm"
                      label="Open"
                      aria-label={`Open ${workspace.name}`}
                      onClick={() => props.onOpen(workspace.id)}
                    />
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <form
          class={none() ? "gate-form" : "gate-form gate-section"}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const name = String(form.get("name") ?? "");
            const referralSource = String(form.get("referralSource") ?? "").trim();
            props.onCreate(name, referralSource || undefined, bookChoices());
          }}
        >
          <Show when={!none()}>
            <h2 class="ph-unmask">New business</h2>
          </Show>
          <TextField
            label="Business name"
            name="name"
            autocomplete="organization"
            maxlength={120}
            aria-required="true"
          />
          <div class="rt-book-defaults">
            <div class="rt-book-defaults-row">
              <span class="rt-book-defaults-summary ph-unmask">
                {bookChoicesSummary(bookChoices())}
              </span>
              <Button
                type="button"
                variant="quiet"
                size="sm"
                class="ph-unmask"
                label={defaultsOpen() ? "Done" : "Change"}
                aria-expanded={defaultsOpen()}
                disabled={props.pending}
                onClick={() => {
                  const next = !defaultsOpen();
                  setDefaultsOpen(next);
                  if (next) fetchBookDefaultsPanel();
                }}
              />
            </div>
            <Show when={defaultsOpen()}>
              <Show when={bookDefaultsPanel()} fallback={<p role="status">Loading…</p>} keyed>
                {(Panel) => (
                  <Panel value={bookChoices()} onChange={setBookChoices} disabled={props.pending} />
                )}
              </Show>
            </Show>
          </div>
          <Show when={none()}>
            <TextField
              label="How did you hear about Rastrata?"
              hint="Optional"
              name="referralSource"
              placeholder="ChatGPT, Claude, Google, a friend, GitHub"
              maxlength={160}
            />
          </Show>
          <Button
            class="ph-unmask"
            type="submit"
            variant={none() ? "primary" : "secondary"}
            label="Add business"
            pending={props.pending}
            pendingLabel="Creating…"
          />
        </form>
        <Show when={props.state.waiting}>
          <p role="status">Setting up your business. This takes a few seconds.</p>
        </Show>
        <div class="gate-foot">
          <span class="gate-foot-who">{props.state.person.email}</span>
          <span class="gate-foot-links">
            <Button
              variant="quiet"
              size="sm"
              label="Account"
              onClick={() => props.onAccount(true)}
            />
            <Button variant="quiet" size="sm" label="Sign out" onClick={props.onOther} />
          </span>
        </div>
      </section>
    </Show>
  );
}

/** The account's settings: its passkeys, signing out of every browser, and deleting it. Here, and not in the application,
 * because a person with no workspace open (or none at all) has nowhere else to find them. */
function AccountView(props: {
  readonly state: Extract<GateState, { step: "workspaces" }>;
  readonly heading: (element: HTMLElement) => void;
  readonly deletion: DeleteAccountController;
  readonly passkeys: PasskeysController;
  readonly onEverywhere: () => void;
  readonly onBack: () => void;
}) {
  return (
    <section class="gate-form" aria-labelledby="gate-title">
      <h1 id="gate-title" tabindex="-1" ref={props.heading}>
        Account
      </h1>
      <p class="gate-address">{props.state.person.email}</p>
      <Show when={props.state.error}>
        <Notice tone="problem" role="alert" title={props.state.error ?? ""} />
      </Show>
      <PasskeysSection controller={props.passkeys} />
      <div class="gate-section">
        <h2>Sessions</h2>
        <Button
          variant="secondary"
          label="Sign out of every browser"
          onClick={props.onEverywhere}
        />
      </div>
      <DeleteAccountSection controller={props.deletion} address={props.state.person.email} />
      <Button variant="quiet" label="Back to businesses" onClick={props.onBack} />
    </section>
  );
}

/** The person's passkeys, read when the account's page opens. Not drawn in a browser that cannot do passkeys: the
 * emailed code is always there. */
function PasskeysSection(props: { readonly controller: PasskeysController }) {
  const [state, setState] = createSignal<PasskeysState>(props.controller.state);
  const unsubscribe = props.controller.subscribe(setState);
  onCleanup(unsubscribe);
  onMount(() => {
    if (props.controller.available) void props.controller.load();
  });
  const ready = createMemo(() => {
    const current = state();
    return current.step === "ready" ? current : null;
  });
  const failed = createMemo(() => {
    const current = state();
    return current.step === "failed" ? current.message : null;
  });
  const [confirmRemove, setConfirmRemove] = createSignal<{
    readonly id: string;
    readonly name: string;
  } | null>(null);
  return (
    <Show when={props.controller.available}>
      <div class="gate-section">
        <h2>Passkeys</h2>
        <Show when={state().step === "loading"}>
          <div class="rt-page-skeleton" role="status" aria-busy="true">
            <span class="rt-sr-only">Loading passkeys…</span>
            <div class="rt-page-skeleton-body rt-skeleton-report" aria-hidden="true">
              <div class="rt-skeleton-tr">
                <div class="rt-skeleton rt-skeleton-cell" style={{ width: "54%" }} />
                <div class="rt-skeleton rt-skeleton-cell rt-skeleton-figure" />
              </div>
              <div class="rt-skeleton-tr">
                <div class="rt-skeleton rt-skeleton-cell" style={{ width: "42%" }} />
                <div class="rt-skeleton rt-skeleton-cell rt-skeleton-figure" />
              </div>
            </div>
          </div>
        </Show>
        <Show when={failed()}>
          {(message) => <Notice tone="problem" role="alert" title={message()} />}
        </Show>
        <Show when={ready()}>
          {(current) => (
            <>
              <Show when={current().error}>
                <Notice tone="problem" role="alert" title={current().error ?? ""} />
              </Show>
              <Show when={!current().error && current().notice}>
                <p role="status">{current().notice}</p>
              </Show>
              <Show
                when={current().passkeys.length > 0}
                fallback={<p>Sign in with your face, your finger or your screen lock.</p>}
              >
                <ul class="gate-list" aria-label="Your passkeys">
                  <For each={current().passkeys}>
                    {(passkey) => (
                      <li>
                        <span class="gate-choice">
                          <span class="gate-choice-name">{passkey.name}</span>
                          <span class="gate-choice-role">
                            Added {formatDate(passkey.createdAt)}
                          </span>
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          label="Remove"
                          aria-label={`Remove passkey ${passkey.name}`}
                          disabled={current().busy !== null}
                          onClick={() => setConfirmRemove({ id: passkey.id, name: passkey.name })}
                        />
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
              <Button
                variant="secondary"
                label="Add a passkey"
                pending={current().busy === "adding"}
                pendingLabel="Waiting for your device…"
                disabled={current().busy === "removing"}
                onClick={() => void props.controller.add()}
              />
              <Show when={confirmRemove()}>
                {(target) => (
                  <Dialog
                    open
                    role="alertdialog"
                    title="Remove passkey"
                    description={`Remove ${target().name}? You can add it again later.`}
                    onOpenChange={(open) => {
                      if (!open) setConfirmRemove(null);
                    }}
                    footer={
                      <>
                        <DialogClose class="rt-button" data-variant="secondary" data-size="md">
                          Cancel
                        </DialogClose>
                        <Button
                          variant="danger"
                          label="Remove passkey"
                          pending={current().busy === "removing"}
                          pendingLabel="Removing…"
                          onClick={async () => {
                            const id = target().id;
                            await props.controller.remove(id);
                            setConfirmRemove(null);
                          }}
                        />
                      </>
                    }
                  />
                )}
              </Show>
            </>
          )}
        </Show>
      </div>
    </Show>
  );
}

/** Deleting the account: a button, and a dialog that asks for the address before it does anything. */
function DeleteAccountSection(props: {
  readonly controller: DeleteAccountController;
  readonly address: string;
}) {
  const [state, setState] = createSignal<DeleteAccountState>(props.controller.state);
  const unsubscribe = props.controller.subscribe(setState);
  onCleanup(unsubscribe);
  const [asking, setAsking] = createSignal(false);
  const [typed, setTyped] = createSignal("");
  const busy = createMemo(() => ["deleting", "done"].includes(state().step));
  const failure = createMemo(() => {
    const current = state();
    return current.step === "failed" ? current.message : null;
  });
  const blocked = createMemo(() => {
    const current = state();
    return current.step === "blocked" ? current.workspaces : null;
  });
  return (
    <div class="gate-section">
      <h2>Delete account</h2>
      <Button variant="danger" label="Delete account" onClick={() => setAsking(true)} />
      <Show when={asking()}>
        <Dialog
          open={true}
          role="alertdialog"
          title="Delete your account?"
          description="You'll be signed out everywhere and removed from every business. This can't be undone."
          closeOnInteractOutside={false}
          onOpenChange={(open) => {
            if (!open) {
              setAsking(false);
              setTyped("");
            }
          }}
          footer={
            <>
              <DialogClose {...buttonAttrs({ variant: "secondary" })}>Cancel</DialogClose>
              <Button
                variant="danger"
                label="Delete account"
                pending={busy()}
                pendingLabel="Deleting…"
                disabled={!sameAddress(typed(), props.address)}
                onClick={() => void props.controller.run(typed())}
              />
            </>
          }
        >
          <Show when={failure()}>
            {(message) => <Notice tone="problem" role="alert" title={message()} />}
          </Show>
          <Show when={blocked()}>
            {(workspaces) => (
              <Notice
                tone="problem"
                role="alert"
                title={
                  workspaces().length === 1
                    ? "You're the only owner of a business"
                    : `You're the only owner of ${workspaces().length} businesses`
                }
              >
                <ul>
                  <For each={workspaces()}>
                    {(workspace) => (
                      <li>
                        <strong>{workspace.name}</strong>
                      </li>
                    )}
                  </For>
                </ul>
                <p>Make someone else an owner, or delete the business, first.</p>
              </Notice>
            )}
          </Show>
          <TextField
            label="Type your email to confirm"
            name="confirm"
            autocomplete="off"
            value={typed()}
            onInput={(event) => setTyped(event.currentTarget.value)}
          />
        </Dialog>
      </Show>
    </div>
  );
}
