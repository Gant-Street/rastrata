import { Button, formatDate, Notice, PageHeader, PageSkeleton, Segment } from "@rastrata/ui";
import { Check } from "@rastrata/ui/icons";
import { type Accessor, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import {
  type BillingController as Controller,
  BillingController,
  type BillingPageState,
  type BillingPageView,
  TOTAL_TRIAL_DAYS,
  URGENT_TRIAL_DAYS,
} from "../../billing-controller";
import { currentAccount } from "../../boot";
import { BILLING_UPDATED_EVENT } from "../../standing";
import { peekView, putView } from "../../view-cache";
import { billingWords as words } from "./words";

/** Settings, Billing: single Swiss Ledger sheet showing standing, 30-cell trial meter, centered Yearly/Monthly offer, and Cloud scope. */
export function BillingPage() {
  const account = currentAccount();
  return (
    <section aria-labelledby="billing-title">
      <PageHeader titleId="billing-title" title={words.title} />
      <Show
        when={account}
        fallback={
          <Notice title={words.notHere} tone="info">
            <p>{words.notHereBody}</p>
          </Notice>
        }
      >
        {(present) => {
          // Made once: the page talks to the one controller it listens to.
          const returning = new URLSearchParams(window.location.search).has("checkout");
          const cached = returning ? undefined : peekView<BillingPageView>("settings:billing");
          const controller = new BillingController({
            control: present(),
            go: (address) => window.location.assign(address),
            onChanged: () => window.dispatchEvent(new CustomEvent(BILLING_UPDATED_EVENT)),
            ...(cached ? { initial: cached } : {}),
          });
          return <BillingBody controller={controller} />;
        }}
      </Show>
    </section>
  );
}

function BillingBody(props: { readonly controller: Controller }) {
  const [state, setState] = createSignal<BillingPageState>(props.controller.state);
  const unsubscribe = props.controller.subscribe((next) => {
    setState(next);
    if (next.step === "ready") {
      const { error: _error, notice: _notice, ...clean } = next.view;
      putView("settings:billing", clean);
    }
  });
  onCleanup(unsubscribe);
  onMount(() => {
    // Stripe's page sends the person back with `?checkout=done&session=…` (or `?checkout=cancelled`): the controller asks the control plane how it went, and the address is cleaned.
    const query = new URLSearchParams(window.location.search);
    const checkout = query.get("checkout");
    if (checkout === null) return void props.controller.load();
    const session = query.get("session");
    window.history.replaceState(window.history.state, "", window.location.pathname);
    void props.controller.returned({ checkout, session });
  });
  const view = createMemo<BillingPageView | null>(() => {
    const current = state();
    return current.step === "ready" ? current.view : null;
  });
  const problem = () => {
    const current = state();
    return current.step === "problem" ? current.message : null;
  };
  return (
    <>
      <Show when={state().step === "loading"}>
        <PageSkeleton shape="statement" label={words.loading} />
      </Show>
      <Show when={problem()}>
        {(message) => (
          <Notice title={words.failed} tone="problem" role="alert">
            <p>{message()}</p>
            <Button
              variant="secondary"
              label={words.retry}
              onClick={() => void props.controller.load()}
            />
          </Notice>
        )}
      </Show>
      <Show when={view()}>{(ready) => <Ready view={ready} controller={props.controller} />}</Show>
    </>
  );
}

function Ready(props: {
  readonly view: Accessor<BillingPageView>;
  readonly controller: Controller;
}) {
  const view = props.view;
  const [plan, setPlan] = createSignal<"year" | "month">("year");
  const [busy, setBusy] = createSignal(false);

  async function act(work: () => Promise<unknown>) {
    if (busy()) return;
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }

  const sheetAttention = () => {
    const current = view();
    return (
      current.state === "read_only" ||
      current.state === "past_due" ||
      (current.state === "trialing" && (current.daysLeft ?? TOTAL_TRIAL_DAYS) <= URGENT_TRIAL_DAYS)
    );
  };

  const elapsedDays = () => {
    const left = Math.max(0, Math.min(TOTAL_TRIAL_DAYS, view().daysLeft ?? 0));
    return TOTAL_TRIAL_DAYS - left;
  };

  const trialCells = createMemo(() => {
    const left = Math.max(0, Math.min(TOTAL_TRIAL_DAYS, view().daysLeft ?? 0));
    const elapsed = TOTAL_TRIAL_DAYS - left;
    const urgent = left > 0 && left <= URGENT_TRIAL_DAYS;
    return Array.from({ length: TOTAL_TRIAL_DAYS }, (_, index) => {
      if (index < elapsed) return "elapsed";
      return urgent ? "remaining-urgent" : "remaining";
    });
  });

  const activePlanLabel = () => {
    const current = view();
    if (!current.prices) return current.plan === "year" ? words.yearly : words.monthly;
    return current.plan === "year"
      ? words.facts.yearlyPlan(current.prices.yearAmount)
      : words.facts.monthlyPlan(current.prices.monthAmount);
  };

  const businessesLabel = () => {
    const { ownedWorkspaces, workspaceLimit } = view();
    if (ownedWorkspaces === null) return null;
    if (workspaceLimit !== null) return words.facts.businessesUsed(ownedWorkspaces, workspaceLimit);
    return words.facts.businessesCount(ownedWorkspaces);
  };

  return (
    <>
      <Show when={view().error}>
        {(message) => <Notice title={message()} tone="problem" role="alert" />}
      </Show>
      <Show when={!view().error && view().notice}>
        {(message) => <Notice title={message()} tone="calm" role="status" />}
      </Show>

      <section
        class="billing-sheet"
        data-tone={sheetAttention() ? "attention" : undefined}
        aria-labelledby="billing-standing-heading"
      >
        <div class="billing-top">
          <h2 id="billing-standing-heading" class="billing-standing-title">
            {view().headline}
          </h2>
          <Show
            when={view().canManage}
            fallback={
              <Show when={view().state === "trialing" && view().trialEndsAt}>
                {(endsAt) => (
                  <p class="billing-standing-date">{words.trialEnds(formatDate(endsAt()))}</p>
                )}
              </Show>
            }
          >
            <Button
              variant={view().state === "past_due" ? "primary" : "secondary"}
              size="sm"
              label={view().state === "past_due" ? words.updateCard : words.manage}
              pending={busy()}
              pendingLabel={words.opening}
              onClick={() => void act(() => props.controller.manage())}
            />
          </Show>
        </div>

        <Show when={view().state === "trialing"}>
          <div
            class="billing-meter"
            role="progressbar"
            aria-label={words.trialProgressLabel}
            aria-valuemin={0}
            aria-valuemax={TOTAL_TRIAL_DAYS}
            aria-valuenow={elapsedDays()}
          >
            <div class="billing-cells" aria-hidden="true">
              <For each={trialCells()}>
                {(cell) => <span class="billing-cell" data-state={cell} />}
              </For>
            </div>
            <div class="billing-meter-foot">
              <span class="billing-meter-day">
                {words.trialDayOf(Math.max(1, elapsedDays()), TOTAL_TRIAL_DAYS)}
              </span>
            </div>
          </div>
        </Show>

        <Show when={view().detail}>
          {(detail) => <p class="billing-standing-note">{detail()}</p>}
        </Show>

        <Show when={view().state === "active"}>
          <div class="billing-active-facts">
            <dl class="rt-facts">
              <div class="rt-fact">
                <dt>{words.facts.plan}</dt>
                <dd>{activePlanLabel()}</dd>
              </div>
              <Show when={view().periodEnd}>
                {(periodEnd) => (
                  <div class="rt-fact">
                    <dt>{view().cancelAtPeriodEnd ? words.facts.ends : words.facts.renews}</dt>
                    <dd>{formatDate(periodEnd())}</dd>
                  </div>
                )}
              </Show>
              <Show when={businessesLabel()}>
                {(count) => (
                  <div class="rt-fact">
                    <dt>{words.facts.businesses}</dt>
                    <dd>{count()}</dd>
                  </div>
                )}
              </Show>
            </dl>
          </div>
        </Show>

        <Show when={view().canSubscribe && view().prices}>
          {(prices) => (
            <>
              <div class="billing-offer">
                <Segment
                  label={words.billingPeriodLabel}
                  value={plan()}
                  options={[
                    { value: "year", label: words.yearly },
                    { value: "month", label: words.monthly },
                  ]}
                  onChange={(value) => setPlan(value)}
                />

                <div class="billing-price-group">
                  <div class="billing-price-line">
                    <span class="billing-price-figure">
                      {plan() === "year" ? prices().yearPerMonth : prices().monthAmount}
                    </span>
                    <span class="billing-price-unit">{words.perMonth}</span>
                  </div>
                  <p class="billing-price-sub">
                    {plan() === "year"
                      ? words.billedYearly(prices().yearAmount, prices().note)
                      : words.billedMonthly}
                  </p>
                </div>

                <div class="billing-cta-group">
                  <Button
                    variant="primary"
                    label={words.subscribe}
                    pending={busy()}
                    pendingLabel={words.opening}
                    onClick={() => void act(() => props.controller.startCheckout(plan()))}
                  />
                  <p class="billing-cta-fine">{words.cancelAnytime}</p>
                </div>
              </div>

              <div class="billing-scope-band">
                <ul class="billing-scope" aria-label={words.includedLabel}>
                  <For each={words.included}>
                    {(item) => (
                      <li>
                        <Check aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    )}
                  </For>
                </ul>
              </div>
            </>
          )}
        </Show>

        <Show
          when={
            view().available &&
            !view().isBillingOwner &&
            view().state !== "active" &&
            view().state !== "complimentary"
          }
        >
          <p class="billing-owner-note">{words.onlyOwner}</p>
        </Show>
      </section>
    </>
  );
}
