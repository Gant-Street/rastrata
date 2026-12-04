import { Button, Notice, PageHeader, PageSkeleton } from "@rastrata/ui";
import { type Accessor, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js";
import {
  type BillingController as Controller,
  BillingController,
  type BillingPageState,
  type BillingPageView,
} from "../../billing-controller";
import { currentAccount } from "../../boot";
import { BILLING_UPDATED_EVENT } from "../../standing";
import { peekView, putView } from "../../view-cache";
import { billingWords as words } from "./words";

/** Settings, Billing: how the workspace stands as to its trial and subscription, and, for an owner, subscribing on Stripe's page and managing the subscription in Stripe's portal. It exists only
 * where the service charges for workspaces; a page opened by its address elsewhere says so. */
export function BillingPage() {
  const account = currentAccount();
  return (
    <section aria-labelledby="billing-title">
      <PageHeader titleId="billing-title" title={words.title} description={words.description} />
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

  return (
    <>
      <Show when={view().error}>
        {(message) => <Notice title={message()} tone="problem" role="alert" />}
      </Show>
      <Show when={!view().error && view().notice}>
        {(message) => <Notice title={message()} tone="calm" role="status" />}
      </Show>

      <section class="rt-settings-block billing-standing" aria-labelledby="billing-standing">
        <div class="rt-settings-head">
          <h2 id="billing-standing" class="rt-settings-label">
            {words.planEyebrow}
          </h2>
          <Show when={view().canManage}>
            <Button
              variant="secondary"
              size="sm"
              label={words.manage}
              pending={busy()}
              pendingLabel={words.opening}
              onClick={() => void act(() => props.controller.manage())}
            />
          </Show>
        </div>

        <p class="billing-headline">
          {view().state === "complimentary" ? words.complimentaryHeadline : view().headline}
        </p>
        <Show when={view().detail}>{(detail) => <p class="billing-detail">{detail()}</p>}</Show>
        <Show when={view().coverage}>
          {(coverage) => <p class="billing-coverage">{coverage()}</p>}
        </Show>

        <Show when={view().canSubscribe && view().prices}>
          {(prices) => (
            <div class="billing-subscribe-band">
              <p class="billing-detail">{words.subscribeBody}</p>
              <div class="billing-plans">
                <Button
                  label={words.subscribe(prices().month)}
                  pending={busy()}
                  pendingLabel={words.opening}
                  onClick={() => void act(() => props.controller.startCheckout("month"))}
                />
                <Button
                  variant="secondary"
                  label={words.subscribe(prices().year)}
                  pending={busy()}
                  pendingLabel={words.opening}
                  onClick={() => void act(() => props.controller.startCheckout("year"))}
                />
              </div>
              <Show when={prices().note}>{(note) => <p class="billing-note">{note()}</p>}</Show>
            </div>
          )}
        </Show>

        <Show
          when={
            view().available &&
            !view().isBillingOwner &&
            (view().state === "trialing" ||
              view().state === "read_only" ||
              view().state === "past_due")
          }
        >
          <p class="billing-note">{words.onlyOwner}</p>
        </Show>
      </section>
    </>
  );
}
