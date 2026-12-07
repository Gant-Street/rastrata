/** What the Billing page does, as a state machine with no screen in it: how the workspace stands as to its trial and subscription, and the few things an owner may do about it (subscribe for a month or a
 * year on Stripe's own page, manage the subscription in Stripe's customer portal). The Solid view (routes/billing/page.tsx) draws the state and calls these functions; the tests drive them with a
 * stand-in for the control plane. Nothing here knows about the DOM. The same words drive the quiet header trial link (`headerTrialFor`), the account menu row (`accountBillingFor`), and the escalated
 * shell banner (`bannerFor`).
 *
 * The control plane decides everything: who may subscribe (an owner), what a subscription costs, and how the workspace stands. The page repeats the roles' rule so that it offers only what will be accepted,
 * never so that it decides. A card is never typed here: the person is sent to Stripe's page and comes back, and then the control plane asks Stripe how it went. */
import { formatDate, formatMoney } from "@rastrata/ui/format";
import type {
  BillingAnswer,
  BillingPrice,
  BillingState,
  BillingSummary,
  Result,
  Role,
  WorkspaceSummary,
} from "./account.ts";

/** The control plane's side. */
export interface BillingCalls {
  scope(): string | null;
  workspace(id: string): Promise<Result<{ workspace: WorkspaceSummary }>>;
  billing(workspace: string): Promise<Result<BillingAnswer>>;
  billingCheckout(workspace: string, plan: "month" | "year"): Promise<Result<{ url: string }>>;
  billingComplete(
    workspace: string,
    session: string,
  ): Promise<Result<BillingSummary & { completed: boolean }>>;
  billingPortal(workspace: string): Promise<Result<{ url: string }>>;
}

/** Roles that may subscribe a workspace and manage the subscription: the control plane's rule. */
const MAY_MANAGE: ReadonlySet<Role> = new Set(["owner"]);

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

const CURRENCY_SIGNS: Readonly<Record<string, string>> = { USD: "$" };

/** Total length of the no-card trial in days (used for the 30-cell Rastrata trial progress bar). */
export const TOTAL_TRIAL_DAYS = 30;
/** Days before trial end from which Home's Needs you sheet reminds the billing owner. */
export const BANNER_DAYS = 10;
/** Final trial days that escalate to Penguin Orange attention (and show a top banner on working sub-pages). */
export const URGENT_TRIAL_DAYS = 3;

const isBillingPath = (pathname?: string): boolean =>
  pathname === "/settings/billing" || pathname?.startsWith("/settings/billing/") === true;

const isHomePath = (pathname?: string): boolean => pathname === "/" || pathname === "/home";

const isBillingOwnerOf = (workspace: WorkspaceSummary): boolean =>
  MAY_MANAGE.has(workspace.role) && workspace.billingOwner !== false;

/** An amount in the smallest unit of its currency, as a person writes it: `$19`, `$19.50`. The figure is the formatter's, made from the whole cents as text (no number is divided or rounded here). */
export function money(price: BillingPrice): string {
  const digits = String(Math.max(0, Math.trunc(price.amount))).padStart(3, "0");
  const figure = formatMoney(`${digits.slice(0, -2)}.${digits.slice(-2)}`);
  const written = digits.endsWith("00") ? figure.replace(/\.00$/, "") : figure;
  const code = price.currency.toUpperCase();
  const sign = CURRENCY_SIGNS[code];
  return sign ? `${sign}${written}` : `${written} ${code}`;
}

/** Monthly equivalent of a yearly price (e.g. `$15.83` for `$190 / year`). */
export function monthlyEquivalent(year: BillingPrice): string {
  return money({ amount: Math.round(year.amount / 12), currency: year.currency });
}

/** What a year costs against twelve months, in words (`Two months free`), or null when it costs no less. */
export function yearNote(month: BillingPrice, year: BillingPrice): string | null {
  const saved = 12 * month.amount - year.amount;
  if (saved <= 0 || month.amount <= 0) return null;
  const months = saved / month.amount;
  if (Number.isInteger(months))
    return months === 1 ? "One month free" : `${months === 2 ? "Two" : months} months free`;
  return `Saves ${money({ amount: saved, currency: year.currency })} a year`;
}

export interface Headline {
  /** What stands out: one line. */
  readonly headline: string;
  /** What it means, and what to do, in a sentence or two; null when there is nothing to add. */
  readonly detail: string | null;
}

/** How a workspace stands, in words, for the Billing page. */
export function inWords(billing: BillingSummary): Headline {
  switch (billing.state) {
    case "trialing": {
      const days = billing.daysLeft ?? 0;
      return {
        headline:
          days === 1
            ? "Your free trial ends tomorrow"
            : `${days} ${plural(days, "day", "days")} left in your free trial`,
        detail: null,
      };
    }
    case "active": {
      if (billing.cancelAtPeriodEnd) {
        return {
          headline: "Subscribed, and ending",
          detail: `Your subscription ends on ${
            billing.periodEnd ? formatDate(billing.periodEnd) : "the end of the period"
          }.`,
        };
      }
      return {
        headline: "Subscribed",
        detail: null,
      };
    }
    case "past_due":
      return {
        headline: "Your last payment failed",
        detail: "Update your card to keep your books running.",
      };
    case "read_only":
      return {
        headline: billing.everSubscribed
          ? "Your subscription has ended"
          : "Your free trial has ended",
        detail: billing.banksStopAt
          ? `Your books are safe and ready to export. Subscribe before ${formatDate(billing.banksStopAt)} to keep your bank connections active.`
          : "Your books are safe and ready to export. Subscribe to keep them up to date.",
      };
    case "complimentary":
      return { headline: "Included in your plan", detail: null };
  }
}

export interface BillingPageView {
  readonly workspace: WorkspaceSummary;
  readonly role: Role;
  /** The service charges for workspaces and has its prices (billing is set up). */
  readonly available: boolean;
  readonly state: BillingState | null;
  readonly headline: string;
  readonly detail: string | null;
  /** While trialing: days left and end timestamp for the 30-cell progress meter and date caption. */
  readonly daysLeft: number | null;
  readonly trialEndsAt: string | null;
  /** While active/past_due: plan interval, renewal/end date, and cancel-at-period-end flag. */
  readonly plan: "month" | "year" | null;
  readonly periodEnd: string | null;
  readonly cancelAtPeriodEnd: boolean;
  /** True when the owning account previously held a subscription. */
  readonly everSubscribed: boolean;
  /** When connected bank accounts stop syncing after lapse, or null. */
  readonly banksStopAt: string | null;
  /** True when the signed-in user is this workspace's billing owner. */
  readonly isBillingOwner: boolean;
  /** Number of active businesses owned by the billing owner, and the self-serve plan limit. */
  readonly ownedWorkspaces: number | null;
  readonly workspaceLimit: number | null;
  /** The billing owner may subscribe: the account has none. */
  readonly canSubscribe: boolean;
  /** The billing owner may open Stripe's portal: the account has a subscription. */
  readonly canManage: boolean;
  /** What a subscription costs, as a person writes it, plus exact figures for the centered offer toggle. */
  readonly prices: {
    readonly month: string;
    readonly year: string;
    readonly monthAmount: string;
    readonly yearAmount: string;
    readonly yearPerMonth: string;
    readonly note: string | null;
  } | null;
  readonly error?: string;
  readonly notice?: string;
}

export type BillingPageState =
  | { readonly step: "loading" }
  | { readonly step: "problem"; readonly message: string }
  | { readonly step: "ready"; readonly view: BillingPageView };

export interface BillingOptions {
  readonly control: BillingCalls;
  /** Where the browser goes next: Stripe's own page. */
  readonly go: (address: string) => void;
  /** Called after checkout completes so the shell refreshes the workspace banner immediately. */
  readonly onChanged?: () => void;
  /** Last known view for this workspace, so returning to Billing paints on Frame 0 while `load()` confirms. */
  readonly initial?: BillingPageView;
}

const messageOf = (cause: unknown, fallback: string): string =>
  cause instanceof Error && cause.message !== "" ? cause.message : fallback;

/** What the address the person came back to says: Stripe's page sends them to `?checkout=done&session=<id>`, or `?checkout=cancelled`. */
export interface Returned {
  readonly checkout: string | null;
  readonly session: string | null;
}

export class BillingController {
  #state: BillingPageState = { step: "loading" };
  readonly #listeners = new Set<(state: BillingPageState) => void>();
  readonly #options: BillingOptions;

  constructor(options: BillingOptions) {
    this.#options = options;
    if (options.initial) this.#state = { step: "ready", view: options.initial };
  }

  get state(): BillingPageState {
    return this.#state;
  }

  subscribe(listener: (state: BillingPageState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #set(state: BillingPageState): void {
    this.#state = state;
    for (const listener of this.#listeners) listener(state);
  }

  #fail(message: string): void {
    // Preserve an already-hydrated Billing view with an inline error notice rather than wiping the screen on a transient refresh failure.
    if (this.#state.step === "ready") {
      this.#set({ step: "ready", view: { ...this.#state.view, error: message } });
      return;
    }
    this.#set({ step: "problem", message });
  }

  /** Read the page: when it opens, and again after a change. A notice or an error stays until the next action. */
  async load(): Promise<void> {
    const view = await this.#read();
    if (view === null) return;
    if (this.#state.step === "ready") {
      const { error, notice } = this.#state.view;
      this.#set({
        step: "ready",
        view: { ...view, ...(error ? { error } : {}), ...(notice ? { notice } : {}) },
      });
      return;
    }
    this.#set({ step: "ready", view });
  }

  async #read(): Promise<BillingPageView | null> {
    const { control } = this.#options;
    const id = control.scope();
    if (id === null) {
      this.#fail("No business is open.");
      return null;
    }
    const [detail, answer] = await Promise.all([control.workspace(id), control.billing(id)]);
    if (!detail.ok) {
      this.#fail(detail.message);
      return null;
    }
    if (!answer.ok) {
      this.#fail(answer.message);
      return null;
    }
    const workspace = detail.value.workspace;
    const role = workspace.role;
    if (!answer.value.available)
      return {
        workspace,
        role,
        available: false,
        state: null,
        headline: "Billing is not set up yet",
        detail: null,
        daysLeft: null,
        trialEndsAt: null,
        plan: null,
        periodEnd: null,
        cancelAtPeriodEnd: false,
        everSubscribed: false,
        banksStopAt: null,
        isBillingOwner: false,
        ownedWorkspaces: null,
        workspaceLimit: null,
        canSubscribe: false,
        canManage: false,
        prices: null,
      };
    const billing = answer.value;
    const words = inWords(billing);
    const isBillingOwner = MAY_MANAGE.has(role) && billing.canManage;
    const subscribed = billing.state === "active" || billing.state === "past_due";
    const ownedWorkspaces =
      typeof billing.ownedWorkspaces === "number" ? billing.ownedWorkspaces : null;
    const workspaceLimit =
      typeof billing.workspaceLimit === "number" ? billing.workspaceLimit : null;
    const monthAmount = money(billing.prices.month);
    const yearAmount = money(billing.prices.year);
    return {
      workspace,
      role,
      available: true,
      state: billing.state,
      headline: words.headline,
      detail: words.detail,
      daysLeft: billing.daysLeft,
      trialEndsAt: billing.trialEndsAt,
      plan: billing.plan,
      periodEnd: billing.periodEnd,
      cancelAtPeriodEnd: billing.cancelAtPeriodEnd,
      everSubscribed: billing.everSubscribed === true,
      banksStopAt: billing.banksStopAt ?? null,
      isBillingOwner,
      ownedWorkspaces,
      workspaceLimit,
      canSubscribe:
        isBillingOwner && (billing.state === "trialing" || billing.state === "read_only"),
      canManage: isBillingOwner && subscribed,
      prices: {
        month: `${monthAmount} a month`,
        year: `${yearAmount} a year`,
        monthAmount,
        yearAmount,
        yearPerMonth: monthlyEquivalent(billing.prices.year),
        note: yearNote(billing.prices.month, billing.prices.year),
      },
    };
  }

  /** The person is back from Stripe's page: the control plane asks Stripe how it went, and the page says so. */
  async returned(came: Returned): Promise<void> {
    const { control } = this.#options;
    const id = control.scope();
    await this.load();
    if (id === null || this.#state.step !== "ready") return;
    if (came.checkout === "done" && came.session !== null) {
      const done = await control.billingComplete(id, came.session);
      await this.load();
      if (!done.ok) return this.#say({ error: done.message });
      if (done.value.completed) this.#options.onChanged?.();
      return this.#say(
        done.value.completed
          ? { notice: "Thank you. This business is subscribed." }
          : { notice: "The checkout was not finished. Nothing was charged." },
      );
    }
    if (came.checkout === "cancelled") this.#say({ notice: "Nothing was charged." });
  }

  #say(note: { readonly error?: string; readonly notice?: string }): void {
    if (this.#state.step !== "ready") return;
    const { error: _error, notice: _notice, ...view } = this.#state.view;
    this.#set({ step: "ready", view: { ...view, ...note } });
  }

  /** An owner subscribes: Stripe's page opens. */
  async startCheckout(plan: "month" | "year"): Promise<void> {
    const { control, go } = this.#options;
    const id = control.scope();
    if (id === null || this.#state.step !== "ready" || !this.#state.view.canSubscribe) return;
    const made = await control.billingCheckout(id, plan);
    if (!made.ok) return this.#say({ error: made.message });
    go(made.value.url);
  }

  /** An owner opens Stripe's customer portal. */
  async manage(): Promise<void> {
    const { control, go } = this.#options;
    const id = control.scope();
    if (id === null || this.#state.step !== "ready" || !this.#state.view.canManage) return;
    try {
      const made = await control.billingPortal(id);
      if (!made.ok) return this.#say({ error: made.message });
      go(made.value.url);
    } catch (cause) {
      this.#say({ error: messageOf(cause, "That could not be done. Try again in a moment.") });
    }
  }
}

// ---- Header ambient trial control & AccountMenu billing row -------------------------------------------------------------------------

export interface HeaderTrial {
  readonly label: string;
  readonly cta: string;
  readonly attention: boolean;
}

/** Quiet desktop header trial link (`Nd left | Subscribe`), mutually exclusive with `BillingBanner` and Home's `Needs you` trial row so Subscribe never duplicates on one screen. */
export function headerTrialFor(
  workspace: WorkspaceSummary | null | undefined,
  pathname?: string,
): HeaderTrial | null {
  const billing = workspace?.billing;
  if (!workspace || !billing || workspace.state !== "ready") return null;
  if (!isBillingOwnerOf(workspace) || isBillingPath(pathname)) return null;
  if (bannerFor(workspace, pathname) !== null) return null;
  if (billing.state !== "trialing") return null;
  const days = billing.daysLeft ?? 0;
  if (isHomePath(pathname) && days <= BANNER_DAYS) return null;
  return {
    label: days === 1 ? "1d left" : `${days}d left`,
    cta: "Subscribe",
    attention: days <= URGENT_TRIAL_DAYS,
  };
}

export interface AccountBillingView {
  readonly title: string;
  readonly meta: string;
  readonly cta: string;
  readonly attention: boolean;
}

/** Quiet single-line billing status row inside `AccountMenu` (always reachable, primary path on phones). */
export function accountBillingFor(
  workspace: WorkspaceSummary | null | undefined,
): AccountBillingView | null {
  const billing = workspace?.billing;
  if (!workspace || !billing || workspace.state !== "ready") return null;
  if (!isBillingOwnerOf(workspace)) return null;
  switch (billing.state) {
    case "trialing": {
      const days = billing.daysLeft ?? 0;
      return {
        title: "Free trial",
        meta: days === 1 ? "Ends tomorrow" : `${days} days left`,
        cta: "Subscribe",
        attention: days <= URGENT_TRIAL_DAYS,
      };
    }
    case "read_only":
      return {
        title: billing.everSubscribed ? "Subscription ended" : "Trial ended",
        meta: "View-only",
        cta: "Subscribe",
        attention: true,
      };
    case "past_due":
      return {
        title: "Payment failed",
        meta: "Card declined",
        cta: "Update",
        attention: true,
      };
    default:
      return null;
  }
}

// ---- Global top banner --------------------------------------------------------------------------------------------------------------

export interface Banner {
  readonly tone: "info" | "attention";
  readonly primaryCta: boolean;
  readonly title: string;
  readonly text: string;
  /** What the link to the Billing page says. */
  readonly link: string;
}

/** Global top banner: shown only when the user actually needs to act:
 * - Never on Settings -> Billing (no duplicate CTA above the checkout offer)
 * - Never on Home during trial (Home's NeedsYou sheet carries trial reminders cleanly)
 * - Shown on working sub-pages during the final 3 trial days, and everywhere (except Billing) on trial ended, past due, or scheduled cancellation. */
export function bannerFor(
  workspace: WorkspaceSummary | null | undefined,
  pathname?: string,
): Banner | null {
  const billing = workspace?.billing;
  if (!workspace || !billing || workspace.state !== "ready") return null;
  if (isBillingPath(pathname)) return null;
  const owner = isBillingOwnerOf(workspace);
  switch (billing.state) {
    case "trialing": {
      const days = billing.daysLeft ?? 0;
      if (days > URGENT_TRIAL_DAYS || isHomePath(pathname)) return null;
      const title =
        days === 1 ? "Your free trial ends tomorrow" : `${days} days left in your free trial`;
      const text = owner
        ? days === 1
          ? "Subscribe to keep your books running."
          : billing.trialEndsAt
            ? `Subscribe to keep your books running after ${formatDate(billing.trialEndsAt)}.`
            : "Subscribe to keep your books running."
        : "Ask the owner of this business to subscribe.";
      return {
        tone: "attention",
        primaryCta: owner,
        title,
        text,
        link: owner ? "Subscribe" : "Billing",
      };
    }
    case "active": {
      if (!billing.cancelAtPeriodEnd) return null;
      const ends = billing.periodEnd ? formatDate(billing.periodEnd) : "the end of the period";
      return {
        tone: "info",
        primaryCta: false,
        title: "Your subscription will not renew",
        text: owner
          ? `It ends on ${ends}, and then your books become view-only.`
          : `It ends on ${ends}, and then these books become view-only.`,
        link: owner ? "Manage subscription" : "Billing",
      };
    }
    case "past_due":
      return {
        tone: "attention",
        primaryCta: owner,
        title: "Your last payment failed",
        text: owner
          ? "Update your card to keep your books running."
          : "Ask the owner of this business to update the card.",
        link: owner ? "Update card" : "Billing",
      };
    case "read_only":
      return {
        tone: "attention",
        primaryCta: owner,
        title: billing.everSubscribed ? "Your subscription has ended" : "Your free trial has ended",
        text: owner
          ? billing.banksStopAt
            ? `Subscribe before ${formatDate(billing.banksStopAt)} to keep your bank connections active.`
            : "Your books are safe to read and export. Subscribe to keep them up to date."
          : "Your books are safe to read and export. Ask the owner to subscribe.",
        link: owner ? "Subscribe" : "Billing",
      };
    default:
      return null;
  }
}
