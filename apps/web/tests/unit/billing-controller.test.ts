// What the Billing page does, plus header trial link, account menu row, and shell banner (src/billing-controller.ts), against a stand-in for the control plane.
import { expect, test } from "bun:test";
import type {
  BillingAnswer,
  BillingSummary,
  Result,
  Role,
  WorkspaceSummary,
} from "../../src/account";
import {
  accountBillingFor,
  BANNER_DAYS,
  BillingController,
  type BillingPageView,
  bannerFor,
  headerTrialFor,
  inWords,
  money,
  monthlyEquivalent,
  URGENT_TRIAL_DAYS,
  yearNote,
} from "../../src/billing-controller";

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const no = (status: number, code: string, message = "Refused."): Result<never> => ({
  ok: false,
  status,
  code,
  message,
  retryAfter: null,
});

const summary = (patch: Partial<BillingSummary> = {}): BillingSummary => ({
  state: "trialing",
  trialEndsAt: "2026-11-17T12:00:00.000Z",
  daysLeft: 12,
  readOnly: false,
  plan: null,
  periodEnd: null,
  cancelAtPeriodEnd: false,
  everSubscribed: false,
  banksStopAt: null,
  ...patch,
});

const PRICES = {
  month: { amount: 1900, currency: "usd" },
  year: { amount: 19000, currency: "usd" },
} as const;

const answer = (patch: Partial<BillingSummary> = {}, canManage = true): BillingAnswer => ({
  available: true,
  ...summary(patch),
  prices: PRICES,
  canManage,
});

const workspace = (
  role: Role,
  billing?: BillingSummary,
  extra: Partial<WorkspaceSummary> = {},
): WorkspaceSummary => ({
  id: "wsp_0000000001",
  name: "Acme Books",
  role,
  state: "ready",
  ...(billing ? { billing } : {}),
  ...extra,
});

/** A control plane that keeps the calls it is asked and answers from what a test sets. */
function control(options: { role?: Role; billing?: BillingAnswer; scope?: string | null } = {}) {
  const calls: string[] = [];
  const gone: string[] = [];
  const state = {
    role: options.role ?? "owner",
    billing: options.billing ?? answer(),
    checkout: ok({ url: "https://checkout.stripe.test/c/pay/cs_test_1" }) as Result<{
      url: string;
    }>,
    portal: ok({ url: "https://billing.stripe.test/p/session/x" }) as Result<{ url: string }>,
    complete: ok({ ...summary({ state: "active", plan: "month" }), completed: true }) as Result<
      BillingSummary & { completed: boolean }
    >,
    scope: options.scope === undefined ? "wsp_0000000001" : options.scope,
  };
  return {
    calls,
    gone,
    state,
    calls_: {
      scope: () => state.scope,
      workspace: async (id: string) => {
        calls.push(`workspace ${id}`);
        return ok({ workspace: workspace(state.role) });
      },
      billing: async (id: string) => {
        calls.push(`billing ${id}`);
        return ok(state.billing);
      },
      billingCheckout: async (id: string, plan: "month" | "year") => {
        calls.push(`checkout ${id} ${plan}`);
        return state.checkout;
      },
      billingComplete: async (id: string, session: string) => {
        calls.push(`complete ${id} ${session}`);
        // After a good checkout the control plane says the workspace is subscribed.
        if (state.complete.ok && state.complete.value.completed)
          state.billing = answer({
            state: "active",
            plan: "month",
            periodEnd: "2026-12-17T12:00:00.000Z",
          });
        return state.complete;
      },
      billingPortal: async (id: string) => {
        calls.push(`portal ${id}`);
        return state.portal;
      },
    },
  };
}

function page(world: ReturnType<typeof control>) {
  const controller = new BillingController({
    control: world.calls_,
    go: (address) => void world.gone.push(address),
  });
  return controller;
}

const viewOf = (controller: BillingController): BillingPageView => {
  const current = controller.state;
  if (current.step !== "ready") throw new Error(`the page is ${current.step}`);
  return current.view;
};

test("money, monthly equivalent, and yearly savings are formatted cleanly", () => {
  expect(money({ amount: 1900, currency: "usd" })).toBe("$19");
  expect(money({ amount: 1950, currency: "usd" })).toBe("$19.50");
  expect(money({ amount: 19000, currency: "usd" })).toBe("$190");
  expect(monthlyEquivalent(PRICES.year)).toBe("$15.83");
  expect(yearNote(PRICES.month, PRICES.year)).toBe("Two months free");
  expect(yearNote(PRICES.month, { amount: 20900, currency: "usd" })).toBe("One month free");
  expect(yearNote(PRICES.month, { amount: 21000, currency: "usd" })).toBe("Saves $18 a year");
  expect(yearNote(PRICES.month, { amount: 22800, currency: "usd" })).toBeNull();
});

test("how a workspace stands is said in plain active words for every state", () => {
  expect(inWords(summary())).toEqual({
    headline: "12 days left in your free trial",
    detail: null,
  });
  expect(inWords(summary({ daysLeft: 1 }))).toEqual({
    headline: "Your free trial ends tomorrow",
    detail: null,
  });
  const active = inWords(
    summary({ state: "active", plan: "year", periodEnd: "2027-10-18T12:00:00.000Z" }),
  );
  expect(active).toEqual({ headline: "Subscribed", detail: null });
  const ending = inWords(
    summary({ state: "active", cancelAtPeriodEnd: true, periodEnd: "2026-12-01T12:00:00.000Z" }),
  );
  expect(ending.headline).toBe("Subscribed, and ending");
  expect(ending.detail).toContain("Your subscription ends on");
  const late = inWords(summary({ state: "past_due" }));
  expect(late).toEqual({
    headline: "Your last payment failed",
    detail: "Update your card to keep your books running.",
  });
  // Stripe decides how long it tries: no date is promised.
  expect(late.detail).not.toMatch(/\b(20\d\d|by [A-Z][a-z]+ \d)/);

  const trialEnded = inWords(summary({ state: "read_only", readOnly: true }));
  expect(trialEnded).toEqual({
    headline: "Your free trial has ended",
    detail: "Your books are safe and ready to export. Subscribe to keep them up to date.",
  });
  const trialEndedWithBanks = inWords(
    summary({
      state: "read_only",
      readOnly: true,
      banksStopAt: "2027-01-12T12:00:00.000Z",
    }),
  );
  expect(trialEndedWithBanks.headline).toBe("Your free trial has ended");
  expect(trialEndedWithBanks.detail).toContain("Subscribe before");
  expect(trialEndedWithBanks.detail).toContain("bank connections active");

  const subEnded = inWords(summary({ state: "read_only", readOnly: true, everSubscribed: true }));
  expect(subEnded.headline).toBe("Your subscription has ended");

  expect(inWords(summary({ state: "complimentary" }))).toEqual({
    headline: "Included in your plan",
    detail: null,
  });
});

test("an owner in a trial may subscribe, for a month or a year, and is sent to Stripe's page; nothing is typed here", async () => {
  const world = control();
  const controller = page(world);
  await controller.load();
  const view = viewOf(controller);
  expect(view).toMatchObject({
    available: true,
    state: "trialing",
    headline: "12 days left in your free trial",
    daysLeft: 12,
    trialEndsAt: "2026-11-17T12:00:00.000Z",
    canSubscribe: true,
    canManage: false,
    prices: {
      month: "$19 a month",
      year: "$190 a year",
      monthAmount: "$19",
      yearAmount: "$190",
      yearPerMonth: "$15.83",
      note: "Two months free",
    },
  });
  await controller.startCheckout("year");
  expect(world.calls).toContain("checkout wsp_0000000001 year");
  expect(world.gone).toEqual(["https://checkout.stripe.test/c/pay/cs_test_1"]);
  // A refusal is said, and nowhere is gone.
  world.state.checkout = no(
    409,
    "already_subscribed",
    "This workspace already has a subscription.",
  );
  await controller.startCheckout("month");
  expect(viewOf(controller).error).toBe("This workspace already has a subscription.");
  expect(world.gone).toHaveLength(1);
});

test("only an owner is offered the buttons; an admin and a member are told whom to ask, and the page does nothing for them even if asked", async () => {
  for (const role of ["admin", "accountant", "member"] as const) {
    const world = control({ role, billing: answer({}, false) });
    const controller = page(world);
    await controller.load();
    expect(viewOf(controller), role).toMatchObject({ canSubscribe: false, canManage: false });
    await controller.startCheckout("month");
    await controller.manage();
    expect(
      world.calls.filter((call) => /^(checkout|portal)/.test(call)),
      role,
    ).toEqual([]);
    expect(world.gone, role).toEqual([]);
  }
});

test("a subscribed owner may open Stripe's portal, and a workspace that is read-only may subscribe", async () => {
  const subscribed = control({
    billing: answer({ state: "active", plan: "month", periodEnd: "2026-12-17T12:00:00.000Z" }),
  });
  const controller = page(subscribed);
  await controller.load();
  expect(viewOf(controller)).toMatchObject({
    canSubscribe: false,
    canManage: true,
    headline: "Subscribed",
    plan: "month",
    periodEnd: "2026-12-17T12:00:00.000Z",
  });
  await controller.manage();
  expect(subscribed.gone).toEqual(["https://billing.stripe.test/p/session/x"]);
  subscribed.state.portal = no(
    503,
    "unavailable",
    "That could not be done just now. Try again in a moment.",
  );
  await controller.manage();
  expect(viewOf(controller).error).toContain("Try again");

  const frozen = control({
    billing: answer({ state: "read_only", readOnly: true, daysLeft: null, trialEndsAt: null }),
  });
  const second = page(frozen);
  await second.load();
  expect(viewOf(second)).toMatchObject({
    canSubscribe: true,
    canManage: false,
    headline: "Your free trial has ended",
  });
  // A payment that failed: the owner manages the card in the portal.
  const late = control({
    billing: answer({ state: "past_due" }),
  });
  const third = page(late);
  await third.load();
  expect(viewOf(third)).toMatchObject({ canSubscribe: false, canManage: true });
});

test("coming back from Stripe the page asks the control plane how it went, and says so; leaving without paying changes nothing", async () => {
  const world = control();
  const controller = page(world);
  await controller.returned({ checkout: "done", session: "cs_test_abc" });
  expect(world.calls).toContain("complete wsp_0000000001 cs_test_abc");
  expect(viewOf(controller)).toMatchObject({
    state: "active",
    headline: "Subscribed",
    notice: "Thank you. This business is subscribed.",
  });
  // A checkout that was not finished.
  const unfinished = control();
  unfinished.state.complete = ok({ ...summary(), completed: false });
  const again = page(unfinished);
  await again.returned({ checkout: "done", session: "cs_test_abc" });
  expect(viewOf(again)).toMatchObject({
    state: "trialing",
    notice: "The checkout was not finished. Nothing was charged.",
  });
  // The person closed Stripe's page.
  const left = control();
  const third = page(left);
  await third.returned({ checkout: "cancelled", session: null });
  expect(left.calls.some((call) => call.startsWith("complete"))).toBe(false);
  expect(viewOf(third).notice).toBe("Nothing was charged.");
  // Stripe could not be asked.
  const broken = control();
  broken.state.complete = no(
    503,
    "unavailable",
    "That could not be done just now. Try again in a moment.",
  );
  const fourth = page(broken);
  await fourth.returned({ checkout: "done", session: "cs_test_abc" });
  expect(viewOf(fourth).error).toContain("Try again");
});

test("a service that is not set up says so and offers nothing; no workspace open, or a failed read, is a problem the page can try again", async () => {
  const off = control({ billing: { available: false } });
  const controller = page(off);
  await controller.load();
  expect(viewOf(controller)).toMatchObject({
    available: false,
    canSubscribe: false,
    canManage: false,
    prices: null,
    headline: "Billing is not set up yet",
  });
  const none = control({ scope: null });
  const second = page(none);
  await second.load();
  expect(second.state).toEqual({ step: "problem", message: "No business is open." });
  const failing = control();
  failing.calls_.billing = async () => no(500, "boom", "Billing could not be read.");
  const third = page(failing);
  await third.load();
  expect(third.state).toEqual({ step: "problem", message: "Billing could not be read." });

  // Once hydrated, a transient refresh failure preserves the Billing screen with an inline error notice.
  const hydrated = control();
  const fourth = page(hydrated);
  await fourth.load();
  expect(fourth.state.step).toBe("ready");
  hydrated.calls_.billing = async () => no(503, "unavailable", "Temporarily unavailable.");
  await fourth.load();
  expect(fourth.state.step).toBe("ready");
  expect(viewOf(fourth).error).toBe("Temporarily unavailable.");
});

test("global banner escalates only on sub-pages at <= 3 days, on view-only, past-due, or scheduled cancellation, and never duplicates on Billing or Home during trial", () => {
  expect(BANNER_DAYS).toBe(10);
  expect(URGENT_TRIAL_DAYS).toBe(3);

  const trial = (days: number, role: Role, pathname = "/inbox") =>
    bannerFor(workspace(role, summary({ daysLeft: days })), pathname);

  // Days 4..30: no top banner anywhere (header link / Home Needs you handle it calmly).
  expect(trial(11, "owner")).toBeNull();
  expect(trial(10, "owner")).toBeNull();
  expect(trial(4, "owner")).toBeNull();

  // Final 3 days: top attention banner on working sub-pages, suppressed on Home and Billing.
  expect(trial(3, "owner", "/inbox")).toMatchObject({
    tone: "attention",
    primaryCta: true,
    title: "3 days left in your free trial",
    link: "Subscribe",
  });
  expect(trial(1, "owner", "/inbox")).toMatchObject({
    tone: "attention",
    primaryCta: true,
    title: "Your free trial ends tomorrow",
    text: "Subscribe to keep your books running.",
    link: "Subscribe",
  });
  expect(trial(2, "owner", "/")).toBeNull();
  expect(trial(2, "owner", "/settings/billing")).toBeNull();
  expect(trial(3, "member", "/inbox")).toMatchObject({
    tone: "attention",
    primaryCta: false,
    link: "Billing",
  });

  // Past due: shown on Home and sub-pages, suppressed on Billing.
  const late = bannerFor(workspace("owner", summary({ state: "past_due" })), "/");
  expect(late).toMatchObject({
    tone: "attention",
    primaryCta: true,
    title: "Your last payment failed",
    link: "Update card",
  });
  expect(
    bannerFor(workspace("owner", summary({ state: "past_due" })), "/settings/billing"),
  ).toBeNull();
  expect(bannerFor(workspace("accountant", summary({ state: "past_due" })), "/inbox")?.link).toBe(
    "Billing",
  );

  // Read-only (trial ended vs subscription ended, with and without bank disconnect date).
  const frozen = bannerFor(
    workspace("owner", summary({ state: "read_only", readOnly: true, daysLeft: null })),
    "/",
  );
  expect(frozen).toMatchObject({
    tone: "attention",
    primaryCta: true,
    title: "Your free trial has ended",
    link: "Subscribe",
  });
  expect(
    bannerFor(
      workspace(
        "owner",
        summary({
          state: "read_only",
          readOnly: true,
          banksStopAt: "2027-01-12T12:00:00.000Z",
        }),
      ),
      "/",
    )?.text,
  ).toContain("bank connections active");
  expect(
    bannerFor(
      workspace("owner", summary({ state: "read_only", readOnly: true, everSubscribed: true })),
      "/inbox",
    )?.title,
  ).toBe("Your subscription has ended");
  expect(
    bannerFor(
      workspace("owner", summary({ state: "read_only", readOnly: true })),
      "/settings/billing",
    ),
  ).toBeNull();
  expect(
    bannerFor(workspace("admin", summary({ state: "read_only", readOnly: true })), "/inbox")?.text,
  ).toContain("Ask the owner to subscribe");

  // Active, complimentary, unbilled, deleting: silent.
  expect(
    bannerFor(workspace("owner", summary({ state: "active", plan: "month" })), "/"),
  ).toBeNull();
  expect(
    bannerFor(
      workspace(
        "owner",
        summary({
          state: "active",
          cancelAtPeriodEnd: true,
          periodEnd: "2026-12-01T12:00:00.000Z",
        }),
      ),
      "/",
    ),
  ).toMatchObject({ tone: "info", primaryCta: false, link: "Manage subscription" });
  expect(bannerFor(workspace("owner", summary({ state: "complimentary" })), "/")).toBeNull();
  expect(bannerFor(workspace("owner"), "/")).toBeNull();
  expect(bannerFor(null, "/")).toBeNull();
  expect(
    bannerFor({ ...workspace("owner", summary({ state: "read_only" })), state: "deleting" }, "/"),
  ).toBeNull();
});

test("header trial link and account menu billing row enforce strict deduplication and single-line copy", () => {
  const trial24 = workspace("owner", summary({ daysLeft: 24 }));
  const trial7 = workspace("owner", summary({ daysLeft: 7 }));
  const trial2 = workspace("owner", summary({ daysLeft: 2 }));
  const readOnly = workspace("owner", summary({ state: "read_only", readOnly: true }));
  const pastDue = workspace("owner", summary({ state: "past_due" }));

  // Days 11-30: header shows quiet Nd left | Subscribe on Home and sub-pages, hidden on Billing.
  expect(headerTrialFor(trial24, "/")).toEqual({
    label: "24d left",
    cta: "Subscribe",
    attention: false,
  });
  expect(headerTrialFor(trial24, "/inbox")).toEqual({
    label: "24d left",
    cta: "Subscribe",
    attention: false,
  });
  expect(headerTrialFor(trial24, "/settings/billing")).toBeNull();

  // Days 4-10: hidden on Home (Needs you owns it), shown on sub-pages.
  expect(headerTrialFor(trial7, "/")).toBeNull();
  expect(headerTrialFor(trial7, "/inbox")).toEqual({
    label: "7d left",
    cta: "Subscribe",
    attention: false,
  });

  // Days 1-3: hidden on Home (Needs you owns it) AND hidden on sub-pages (BillingBanner owns it).
  expect(headerTrialFor(trial2, "/")).toBeNull();
  expect(headerTrialFor(trial2, "/inbox")).toBeNull();

  // Read-only, past-due, non-owner, co-owner who is not billingOwner: header link hidden.
  expect(headerTrialFor(readOnly, "/")).toBeNull();
  expect(headerTrialFor(pastDue, "/")).toBeNull();
  expect(headerTrialFor(workspace("accountant", summary({ daysLeft: 24 })), "/")).toBeNull();
  expect(
    headerTrialFor(workspace("owner", summary({ daysLeft: 24 }), { billingOwner: false }), "/"),
  ).toBeNull();

  // AccountMenu single-line rows (always reachable for billing owner).
  expect(accountBillingFor(trial24)).toEqual({
    title: "Free trial",
    meta: "24 days left",
    cta: "Subscribe",
    attention: false,
  });
  expect(accountBillingFor(workspace("owner", summary({ daysLeft: 1 })))).toEqual({
    title: "Free trial",
    meta: "Ends tomorrow",
    cta: "Subscribe",
    attention: true,
  });
  expect(accountBillingFor(readOnly)).toEqual({
    title: "Trial ended",
    meta: "View-only",
    cta: "Subscribe",
    attention: true,
  });
  expect(
    accountBillingFor(workspace("owner", summary({ state: "read_only", everSubscribed: true }))),
  ).toEqual({
    title: "Subscription ended",
    meta: "View-only",
    cta: "Subscribe",
    attention: true,
  });
  expect(accountBillingFor(pastDue)).toEqual({
    title: "Payment failed",
    meta: "Card declined",
    cta: "Update",
    attention: true,
  });
  expect(accountBillingFor(workspace("owner", summary({ state: "active" })))).toBeNull();
  expect(accountBillingFor(workspace("member", summary({ daysLeft: 2 })))).toBeNull();
});
