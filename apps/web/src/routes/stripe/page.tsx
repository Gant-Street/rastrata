import {
  Button,
  buttonAttrs,
  DateField,
  Dialog,
  DialogClose,
  Notice,
  PageHeader,
  PageSkeleton,
  RowMenu,
  STRIPE_NEW_ACCOUNT,
  StripeAccount,
  StripeAppConnect,
  type StripeAttention,
  StripeBlock,
  StripeConnection,
  StripeKeyForm,
  type StripePayoutView,
  type StripeRoleKey,
  type StripeSyncState,
  stripeWords as words,
} from "@rastrata/ui";
import {
  formatDate,
  formatInstant,
  formatMoneyAbsolute,
  isNegativeMoney,
  shiftDate,
} from "@rastrata/ui/format";
import type { StripeSyncResult } from "@rastrata/application/client-contracts";
import { createMemo, createSignal, onMount, Show } from "solid-js";
import { AppLink, useGoTo } from "../../app-link";
import {
  ApplicationRequestError,
  BrowserApplicationClient,
  type PendingRequest,
} from "../../application-client";
import { currentAccount } from "../../boot";
import { clear as forgetHeld } from "../../held";
import { capabilities } from "../../capabilities";
import { type StripeApp, useStripeApp } from "./app";
import { createKeyedLoader, createLoader } from "../../loader";
import {
  accountOptions,
  balanceView,
  mappingWith,
  payoutView,
  roleView,
  runView,
  SETTINGS,
  stripeToReview,
  SYNC,
} from "./controller";
import { keyRefusal } from "./key";
import { createStripeAccount } from "./new-account";

/** A client that keeps nothing it sends beyond the page: the ordinary client keeps every write in the browser's
 * storage until it is answered, so that a lost reply can be resumed. A Stripe key must never sit there, so it goes
 * through this one, and a lost reply is answered by reading the status again (it says how the key it holds ends). */
function clientThatKeepsNothing(): BrowserApplicationClient {
  const held = new Map<string, string>();
  return new BrowserApplicationClient({
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, value) => void held.set(key, value),
    removeItem: (key) => void held.delete(key),
  });
}

/** Each call to the service works within a few seconds so the browser's own reply timeout is never
 * the limit; a long first sync is simply several calls. */
const BUDGET_SECONDS = 4;
const MAX_CALLS = 400;

/** Settings, Stripe: the connection. The way to connect it, and once it is connected the account, when it was
 * read, what needs the person, and the way to its payouts. Connecting is set once and left, so it is a page of
 * Settings (docs/reference/program/settings.md). */
export function StripePage() {
  return <StripeScreen show="connection" />;
}

/** Accounts, Stripe payouts: the account and its payouts, each with where it stands and the way to match its
 * deposit. Reading and matching payouts is work, so it is with the accounts (where QuickBooks and Xero show
 * Stripe's money), and Home's row about payouts and the Stripe row on Accounts open it. */
export function StripePayoutsPage() {
  return <StripeScreen show="payouts" />;
}

/** Stripe: the way to connect it, and once it is connected the account drawn as a bank is on Banks and cards (the
 * block, with where each kind of Stripe money goes in the books folded under it), or its payouts. The page says what
 * needs the person and nothing about what works: when Stripe was read and what that booked, a balance that agrees and
 * a payout that is in the books are the normal state. Nothing about accounts is asked: Rastrata uses the accounts the
 * chart names and makes the ones it lacks, and the one question left is an account Stripe used that is no longer in
 * the books. Where the service is given a Stripe key (one a person runs themselves) the key is pasted here, checked
 * with Stripe and kept by the service; the block says only how it ends. A write whose reply is lost is "uncertain;
 * resume", never a silent retry or a pretend success.
 *
 * It is one screen drawn two ways, so the two pages cannot disagree about what Stripe says: `connection` is the block
 * (and the key, the start date and disconnecting); `payouts` is the account with its list. */
function StripeScreen(props: { readonly show: "connection" | "payouts" }) {
  const payoutsShown = props.show === "payouts";
  const goTo = useGoTo();
  const client = new BrowserApplicationClient(window.localStorage);
  // Where the service keeps no Stripe credential (a hosted one), Stripe is connected with the button and Rastrata reads it itself; there is no key and no sync to run from here.
  const connectedByButton = !capabilities().connections;
  const account = connectedByButton ? currentAccount() : null;
  // Every read is held in plain signals (see loader.ts): the page is never suspended, so the control
  // a person just used keeps its focus when the figures are read again.
  const status = createLoader(() => client.read("stripe.status", {}), {
    peek: () => client.peek("stripe.status", {}),
  });
  const chart = createLoader(() => client.read("accounts.list", {}), {
    peek: () => client.peek("accounts.list", {}),
  });
  // What of Stripe waits for review, for the block's count; the payouts page does not need it.
  const inbox = createKeyedLoader(
    () => (payoutsShown ? undefined : {}),
    () => client.read("inbox.summary", {}),
    { peek: () => client.peek?.("inbox.summary", {}) },
  );
  /** Only the payouts that do not add up, which is where the page sends a person who is told of them. */
  const [onlyOff, setOnlyOff] = createSignal(false);
  const [page, setPage] = createSignal(1);
  const payouts = createKeyedLoader(
    () =>
      payoutsShown
        ? { filter: onlyOff() ? ("mismatch" as const) : ("all" as const), page: page() }
        : undefined,
    (query) => client.read("stripe.payouts", query),
    { peek: (query) => client.peek?.("stripe.payouts", query) },
  );
  const [savingRole, setSavingRole] = createSignal<StripeRoleKey | null>(null);
  const [roleErrors, setRoleErrors] = createSignal<Partial<Record<StripeRoleKey, string>>>({});
  const [saving, setSaving] = createSignal(false);
  const [editingStart, setEditingStart] = createSignal(false);
  const [draftStart, setDraftStart] = createSignal("");
  const [startError, setStartError] = createSignal<string | undefined>(undefined);
  const [syncState, setSyncState] = createSignal<StripeSyncState>("idle");
  const [failure, setFailure] = createSignal<string | null>(null);
  const [progress, setProgress] = createSignal<number | null>(null);
  // The key: sent from the page before Stripe is connected, or from the dialog that changes it.
  const [connecting, setConnecting] = createSignal(false);
  const [refused, setRefused] = createSignal<string | null>(null);
  const [changingKey, setChangingKey] = createSignal(false);
  let heading: HTMLHeadingElement | undefined;

  const app: StripeApp | null = account
    ? useStripeApp({
        account,
        link: () => {
          const linked = status.value()?.link;
          return linked
            ? { accountId: linked.accountId, livemode: linked.livemode, since: linked.since }
            : null;
        },
        onChanged: () => {
          // A reading the control plane made (it ended, or the connection changed) booked payouts behind the page's own requests: what the page holds is let go, so that the books are read and not remembered.
          forgetHeld();
          void Promise.all([status.reload(), payouts.reload(), chart.reload(), inbox.reload()]);
        },
      })
    : null;
  const view = () => app?.ready()?.view ?? null;

  const retained = (key: string): PendingRequest | null => {
    try {
      return client.pending(key);
    } catch {
      return null;
    }
  };
  onMount(() => {
    if (retained(SYNC)) setSyncState("uncertain");
    heading?.focus();
  });

  const options = createMemo(() => accountOptions(chart.value()?.accounts ?? []));
  const roles = createMemo(() => (status.value()?.roles ?? []).map(roleView));
  /** An account every payout books was closed or taken out of the chart: nothing is read until the person answers. */
  const blocked = () => roles().some((role) => role.removed === true && role.required);
  const removed = () => roles().some((role) => role.removed === true);
  // What the latest reading did as a whole, which is what a person asks, and not what the last of its calls did.
  const lastRun = createMemo(() => {
    const last = status.value()?.lastRead ?? status.value()?.lastSync;
    return last ? runView(last) : null;
  });
  const keyInfo = () => status.value()?.key ?? null;
  const keyWorks = () => keyInfo()?.present === true && keyInfo()?.problem === null;
  /** The key is the one pasted here, so it can be changed here; one set where Rastrata runs wins, and is not. */
  const keyChangeable = () => !connectedByButton && keyInfo()?.source !== "environment";

  async function sync(resumeFirst: boolean) {
    setFailure(null);
    setSyncState("running");
    setProgress(0);
    try {
      let first = resumeFirst;
      for (let call = 1; call <= MAX_CALLS; call++) {
        let outcome: StripeSyncResult | null;
        if (first) {
          // The reply to the original request was lost: send exactly what was retained.
          const done = await client.resume(SYNC);
          outcome = done.name === "stripe.sync" ? done.data : null;
        } else {
          outcome = await client.write("stripe.sync", { budgetSeconds: BUDGET_SECONDS }, SYNC);
        }
        first = false;
        if (!outcome) break;
        const booked = outcome.run.payouts;
        setProgress((current) => (current ?? 0) + booked);
        if (!outcome.more) break;
      }
      setSyncState("idle");
    } catch (cause) {
      if (cause instanceof ApplicationRequestError && cause.uncertain) setSyncState("uncertain");
      else if (cause instanceof ApplicationRequestError && cause.code === "stripe_account_removed")
        // The block says it, on the row that asks.
        setSyncState("idle");
      else {
        setFailure(cause instanceof Error ? cause.message : words.syncFailed);
        setSyncState("failed");
      }
    } finally {
      setProgress(null);
      // A reading may have made accounts: the chart is read again with the rest.
      await Promise.all([status.reload(), payouts.reload(), chart.reload(), inbox.reload()]);
    }
  }

  /** Send the key once, through a client that keeps nothing. A key Stripe accepted is the service's to keep; the page
   * reads the status again and starts the first reading. */
  async function connectKey(key: string) {
    setRefused(null);
    setConnecting(true);
    try {
      await clientThatKeepsNothing().write("stripe.connectKey", { key }, "stripe:connect-key");
      setChangingKey(false);
      await status.reload();
      void sync(false);
    } catch (cause) {
      setRefused(
        cause instanceof ApplicationRequestError
          ? keyRefusal({ code: cause.code, uncertain: cause.code === "operation_unresolved" })
          : words.keyRefusal(null),
      );
      await status.reload();
    } finally {
      setConnecting(false);
    }
  }

  /** Put one kind of Stripe money in another account. A new account is made first, with its plain name; then the
   * Stripe settings name it, with every other choice kept. */
  async function changeAccount(role: StripeRoleKey, chosen: string) {
    const current = status.value();
    if (!current) return;
    setRoleErrors({});
    setSavingRole(role);
    try {
      let accountId = chosen;
      if (chosen === STRIPE_NEW_ACCOUNT) {
        const list = chart.value() ?? (await client.read("accounts.list", {}, { fresh: true }));
        accountId = (await createStripeAccount(client, list, role, `stripe:new-account:${role}`))
          .id;
      }
      await client.write(
        "stripe.configure",
        { mapping: mappingWith(current, role, accountId) },
        SETTINGS,
      );
      forgetHeld();
      await Promise.all([status.reload(), chart.reload()]);
    } catch (cause) {
      setRoleErrors({
        [role]:
          cause instanceof ApplicationRequestError
            ? cause.uncertain
              ? words.saveUncertain
              : cause.message
            : cause instanceof Error
              ? cause.message
              : words.changeFailed,
      });
      await Promise.all([status.reload(), chart.reload()]);
    } finally {
      setSavingRole(null);
    }
  }

  /** There is an account to show: Stripe is connected, or was, or something of it is in the books. Until then the page is the way to connect it. */
  const hasAccount = () => {
    const current = status.value();
    if (!connectedByButton) return keyWorks() || !!current?.through;
    const stage = view()?.stage;
    return (
      stage === "connected" ||
      stage === "stopped" ||
      !!current?.link ||
      !!current?.through ||
      (payouts.value()?.count ?? 0) > 0
    );
  };
  const reading = () => view()?.reading === true || app?.ready()?.busy === "readNow";

  const dateline = (): string | null => {
    if (reading()) return words.reading;
    if (syncState() === "running") return words.syncing;
    const current = view();
    const at = connectedByButton
      ? (current?.syncedAt ?? null)
      : (lastRun()?.finishedAt ?? lastRun()?.startedAt ?? null);
    if (at === null) return null;
    return (current?.stage === "stopped" ? words.lastUpdated : words.updated)(formatInstant(at));
  };

  const note = (): string | undefined => {
    const current = view();
    if (current?.stage === "stopped") return words.disconnected;
    const practice = connectedByButton
      ? current?.stage === "connected" && current.live === false
      : keyInfo()?.mode === "test";
    return practice ? words.practice : undefined;
  };

  /** What needs the person, most pressing first. Nothing here is said while things work. The account that is gone is
   * said by the block itself, on its row. */
  const attention = (): StripeAttention[] => {
    const current = status.value();
    const list: StripeAttention[] = [];
    const asked = app?.ready()?.error;
    if (asked) list.push({ text: asked });
    const problem = view()?.problem ?? null;
    if (problem !== null && problem !== words.removedAttention) list.push({ text: problem });
    if (syncState() === "uncertain")
      list.push({
        text: words.syncUncertain,
        action: { label: words.resume, onSelect: () => void sync(true) },
      });
    if (syncState() === "failed") list.push({ text: failure() ?? words.syncFailed });
    // What is said of the payouts themselves is said where they are listed.
    if (!payoutsShown) return list;
    // Beside the payouts, the account that is gone is said with the way to where it is answered.
    if (removed())
      list.unshift({
        text: words.removedAttention,
        action: { label: words.connection, onSelect: () => goTo("/settings/stripe") },
      });
    const off = current?.payouts.mismatched ?? 0;
    if (off > 0)
      list.push({
        text: words.offPayouts(off),
        action: onlyOff()
          ? {
              label: words.showAll,
              onSelect: () => {
                setPage(1);
                setOnlyOff(false);
              },
            }
          : {
              label: words.showThem,
              onSelect: () => {
                setPage(1);
                setOnlyOff(true);
              },
            },
      });
    // The balance is spoken of only when it does not agree, after a reading that finished: one that agrees is the normal state.
    const balance = current ? balanceView(current) : null;
    if (
      balance &&
      balance.difference !== null &&
      balance.stripeTotal !== null &&
      !balance.ties &&
      lastRun()?.disposition === "complete" &&
      !reading() &&
      syncState() !== "running"
    ) {
      const negative = isNegativeMoney(balance.difference);
      const figure = `${formatMoneyAbsolute(balance.difference)} ${balance.currency.toUpperCase()}`;
      list.push({ text: (negative ? words.moreInRastrata : words.moreInStripe)(figure) });
    }
    return list;
  };

  async function saveStartDate() {
    const next = draftStart().trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) {
      setStartError(words.needDate);
      return;
    }
    setStartError(undefined);
    setSaving(true);
    try {
      await client.write("stripe.configure", { syncFrom: next }, SETTINGS);
      setEditingStart(false);
      forgetHeld();
      await Promise.all([status.reload(), payouts.reload()]);
    } catch (cause) {
      if (cause instanceof ApplicationRequestError) {
        setStartError(cause.uncertain ? words.saveUncertain : cause.message);
      } else setStartError(words.saveNothing);
    } finally {
      setSaving(false);
    }
  }

  const openChangeStart = () => {
    setDraftStart(status.value()?.settings?.syncFrom ?? status.value()?.defaultSyncFrom ?? "");
    setStartError(undefined);
    setEditingStart(true);
  };

  const openChangeKey = () => {
    setRefused(null);
    setChangingKey(true);
  };

  const overflowActions = () => {
    const list: { id: string; label: string; onSelect: () => void }[] = [];
    // Beside the payouts the menu holds one thing: the way to the connection, where its options are.
    if (payoutsShown) {
      if (hasAccount())
        list.push({
          id: "connection",
          label: words.connection,
          onSelect: () => goTo("/settings/stripe"),
        });
      return list;
    }
    const current = view();
    const busy = app?.ready()?.busy ?? null;
    if (connectedByButton) {
      if (current?.stage === "connected" && busy === null) {
        list.push({
          id: "change-start",
          label: words.changeStartDate,
          onSelect: openChangeStart,
        });
        if (current.canDisconnect) {
          list.push({
            id: "disconnect",
            label: words.disconnect,
            onSelect: () => app?.askToStop(),
          });
        }
      }
      return list;
    }
    if (hasAccount()) {
      if (keyChangeable())
        list.push({ id: "change-key", label: words.changeKey, onSelect: openChangeKey });
      list.push({
        id: "change-start",
        label: words.changeStartDate,
        onSelect: openChangeStart,
      });
    }
    return list;
  };

  const payoutHref = (row: StripePayoutView): string => {
    const windowDays = status.value()?.settings?.matchWindowDays ?? 2;
    const from = shiftDate(row.arrivalOn, -windowDays);
    const to = shiftDate(row.arrivalOn, windowDays);
    return `/inbox?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  };

  const connectButton = () => (
    <Button
      label={words.appConnect}
      pendingLabel={words.appConnecting}
      pending={app?.ready()?.busy === "connect"}
      disabled={(app?.ready()?.busy ?? null) !== null}
      onClick={() => app?.connect()}
    />
  );

  /** The page's top actions: Sync now and the menu, or Connect Stripe where a connection was stopped. Before anything
   * is connected the page has none: the way to connect is the page itself. */
  const headerAction = () => {
    if (connectedByButton) {
      const current = view();
      const busy = app?.ready()?.busy ?? null;
      if (hasAccount() && current?.stage === "connected") {
        const actions = overflowActions();
        return (
          <div class="rt-stripe-head-actions">
            <Show when={current.canReadNow}>
              <Button
                variant="secondary"
                label={words.syncNow}
                pendingLabel={words.syncing}
                pending={reading()}
                disabled={reading() || busy !== null}
                onClick={() => app?.readNow()}
              />
            </Show>
            <Show when={actions.length > 0}>
              <RowMenu id="rt-stripe-page-actions" label={words.actionsLabel} actions={actions} />
            </Show>
          </div>
        );
      }
      return (
        <Show
          when={
            !payoutsShown && hasAccount() && current?.stage !== "connected" && current?.canConnect
          }
        >
          {connectButton()}
        </Show>
      );
    }
    const actions = overflowActions();
    return (
      <Show when={hasAccount()}>
        <div class="rt-stripe-head-actions">
          <Show when={keyWorks()}>
            <Button
              variant="secondary"
              label={words.syncNow}
              pendingLabel={words.syncing}
              pending={syncState() === "running"}
              disabled={blocked() || syncState() === "uncertain" || connecting()}
              onClick={() => void sync(false)}
            />
          </Show>
          <Show when={actions.length > 0}>
            <RowMenu id="rt-stripe-page-actions" label={words.actionsLabel} actions={actions} />
          </Show>
        </div>
      </Show>
    );
  };

  const appState = () => app?.state() ?? null;

  /** The connected block: the account, Stripe balance with what waits for review and what Stripe holds, and folded
   * under it where each kind of Stripe money goes. It is drawn once and its figures follow the status, so a fold the
   * person opened stays open when a change they saved is read back. */
  const block = () => (
    <Show when={status.value()}>
      {(current) => (
        <StripeBlock
          name={current().account?.displayName ?? null}
          keyEnding={!connectedByButton && keyWorks() ? (current().key.ending ?? null) : null}
          keyCanWrite={!connectedByButton && keyWorks() && current().key.restricted === false}
          note={note()}
          dateline={dateline()}
          progress={
            syncState() === "running" && progress() !== null
              ? progress() === 0 && current().through === null
                ? current().settings?.syncFrom
                  ? words.importingFrom(formatDate(current().settings?.syncFrom ?? ""))
                  : words.importingGeneric
                : words.syncProgress(progress() ?? 0)
              : null
          }
          attention={attention()}
          currency={current().bookCurrency}
          balance={current().balance.snapshot?.total ?? null}
          review={(() => {
            const count = stripeToReview(inbox.value());
            return count === null ? null : { count, href: "/inbox?provider=stripe" };
          })()}
          roles={roles()}
          accounts={options()}
          salesTax={current().settings?.salesTax ?? "stripe"}
          accountHref={(id) => `/ledger?accountId=${encodeURIComponent(id)}`}
          saving={savingRole()}
          errors={roleErrors()}
          onChangeAccount={
            view()?.stage === "stopped"
              ? undefined
              : (role, accountId) => void changeAccount(role, accountId)
          }
          onViewPayouts={() => goTo("/accounts/stripe")}
          renderLink={(href, children) => <AppLink href={href}>{children}</AppLink>}
        />
      )}
    </Show>
  );

  return (
    <section class="rt-stripe-page" aria-labelledby="stripe-title">
      <PageHeader
        titleId="stripe-title"
        titleRef={(element) => {
          heading = element;
        }}
        title={payoutsShown ? words.payoutsPage : words.title}
        description={
          !payoutsShown && connectedByButton && view()?.stage === "connected"
            ? words.lead
            : undefined
        }
        actions={headerAction()}
      />
      <Show
        when={status.error() === undefined}
        fallback={
          <Notice title={words.unavailableTitle} tone="error" role="alert">
            <p>{words.connectionFailed}</p>
            <Button
              variant="secondary"
              label={words.tryAgain}
              onClick={() => void status.reload()}
            />
          </Notice>
        }
      >
        <Show when={app?.told()}>
          {(notice) => (
            <Notice
              title={notice().text}
              tone={notice().tone === "problem" ? "problem" : "info"}
              role={notice().tone === "problem" ? "alert" : "status"}
            />
          )}
        </Show>
        <Show when={appState()?.step === "problem"}>
          <Notice title={words.unavailableTitle} tone="problem" role="alert">
            <p>
              {(() => {
                const current = appState();
                return current?.step === "problem" ? current.message : "";
              })()}
            </p>
          </Notice>
        </Show>
        <Show
          when={!connectedByButton || appState()?.step !== "loading"}
          fallback={<PageSkeleton shape="statement" label={words.checking} />}
        >
          <Show when={!hasAccount() && payoutsShown}>
            {/* Nothing of Stripe is here yet: the one thing to do is to connect it, which is done in Settings. */}
            <div class="rt-stripe-empty">
              <p class="rt-stripe-empty-lead">{words.empty}</p>
              <AppLink {...buttonAttrs({})} href="/settings/stripe">
                {words.appConnect}
              </AppLink>
            </div>
          </Show>
          <Show when={!hasAccount() && !payoutsShown}>
            <Show
              when={connectedByButton}
              fallback={
                <Show
                  when={keyInfo()}
                  fallback={<PageSkeleton shape="statement" label={words.checking} />}
                >
                  {(info) => (
                    <StripeConnection
                      keyInfo={info()}
                      onConnect={(key) => void connectKey(key)}
                      connecting={connecting()}
                      refused={refused()}
                    />
                  )}
                </Show>
              }
            >
              <Show when={appState()?.step === "ready"}>
                <StripeAppConnect
                  canConnect={view()?.canConnect === true}
                  unavailable={view()?.stage === "unavailable"}
                  connecting={app?.ready()?.busy === "connect"}
                  onConnect={() => app?.connect()}
                />
              </Show>
            </Show>
          </Show>
          <Show when={hasAccount() && !payoutsShown}>
            {/* A key that was kept and stopped working: the way to paste a new one, above what it read. */}
            <Show when={!connectedByButton && keyInfo() && !keyWorks()}>
              <StripeConnection
                keyInfo={keyInfo() as NonNullable<ReturnType<typeof keyInfo>>}
                onConnect={(key) => void connectKey(key)}
                connecting={connecting()}
                refused={refused()}
              />
            </Show>
            {block()}
          </Show>
          <Show when={hasAccount() && payoutsShown}>
            <StripeAccount
              accountId={
                view()?.accountId ??
                status.value()?.link?.accountId ??
                status.value()?.account?.id ??
                null
              }
              accountName={status.value()?.account?.displayName ?? null}
              syncFrom={
                status.value()?.settings?.syncFrom ?? status.value()?.defaultSyncFrom ?? null
              }
              reading={reading() || syncState() === "running"}
              note={note()}
              dateline={dateline()}
              attention={attention()}
              progress={
                syncState() === "running" && progress() !== null
                  ? words.syncProgress(progress() ?? 0)
                  : null
              }
              rows={(payouts.value()?.payouts ?? []).map(payoutView)}
              count={payouts.value()?.count ?? 0}
              page={page()}
              pageSize={payouts.value()?.pageSize ?? 25}
              state={
                payouts.error() !== undefined
                  ? "error"
                  : payouts.loading() && !payouts.value()
                    ? "loading"
                    : "ready"
              }
              currency={status.value()?.bookCurrency ?? "USD"}
              inboxHref="/inbox"
              payoutHref={payoutHref}
              onPageChange={setPage}
              onRetry={() => void payouts.reload()}
              busy={(app?.ready()?.busy ?? null) !== null}
              renderLink={(href, children) => <AppLink href={href}>{children}</AppLink>}
            />
          </Show>
        </Show>
      </Show>
      <Show when={changingKey()}>
        <Dialog
          open={true}
          title={words.changeKey}
          description={words.changeKeyLead}
          onOpenChange={(open) => {
            if (!open && !connecting()) setChangingKey(false);
          }}
        >
          <StripeKeyForm
            onConnect={(key) => void connectKey(key)}
            connecting={connecting()}
            error={refused()}
            submitLabel={words.save}
            pendingLabel={words.saving}
          />
        </Dialog>
      </Show>
      <Show when={editingStart()}>
        <Dialog
          open={true}
          title={words.changeStartTitle}
          onOpenChange={(open) => {
            if (!open && !saving()) setEditingStart(false);
          }}
          footer={
            <>
              <DialogClose {...buttonAttrs({ variant: "secondary" })}>{words.keep}</DialogClose>
              <Button
                label={words.save}
                pendingLabel={words.saving}
                pending={saving()}
                onClick={() => void saveStartDate()}
              />
            </>
          }
        >
          <div class="rt-stripe-start-dialog">
            <DateField
              id="stripe-change-start-date"
              label={words.syncFrom}
              hint={words.syncFromHint}
              error={startError()}
              value={draftStart()}
              onChange={(value) => {
                setDraftStart(value);
                setStartError(undefined);
              }}
            />
          </div>
        </Dialog>
      </Show>
      <Show when={app?.ready()?.stopping}>
        <Dialog
          open={true}
          role="alertdialog"
          title={words.disconnectTitle}
          description={words.disconnectBody}
          onOpenChange={(open) => {
            if (!open) app?.keepReading();
          }}
          footer={
            <>
              <DialogClose {...buttonAttrs({ variant: "secondary" })}>{words.keep}</DialogClose>
              <Button
                variant="danger"
                label={words.disconnect}
                pending={app?.ready()?.busy === "disconnect"}
                onClick={() => app?.stop()}
              />
            </>
          }
        />
      </Show>
    </section>
  );
}
