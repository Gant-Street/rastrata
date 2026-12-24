import type { BankfeedSyncResult } from "@rastrata/application/client-contracts";
import {
  BANKFEED_NEW_ACCOUNT,
  BANKFEED_SKIP,
  BankBlock,
  BankfeedAccounts,
  BankfeedActions,
  BankfeedAttentionList,
  BankfeedConnection,
  BankfeedDaily,
  type BankfeedPauseView,
  BankfeedReview,
  BankfeedSyncPanel,
  type BankfeedSyncState,
  bankfeedWords as words,
  Button,
  Notice,
  PageHeader,
  waitingAccounts,
} from "@rastrata/ui";
import { formatInstant } from "@rastrata/ui/format";
import { createMemo, createSignal, onMount, Show } from "solid-js";
import { AppLink, useGoTo } from "../../app-link";
import {
  ApplicationRequestError,
  BrowserApplicationClient,
  type PendingRequest,
} from "../../application-client";
import { createLoader } from "../../loader";
import { createBankAccount } from "../accounting/create-bank-account";
import { bankingSummary } from "../ingest/summary";
import { stripeBankGroup } from "../stripe/bank-group";
import {
  accountView,
  attentionView,
  chartOptions,
  createKey,
  DISCONNECT,
  linkKey,
  messageOf,
  newAccountFor,
  overlapsOf,
  pauseFromStatus,
  pauseOf,
  REFRESH,
  runView,
  SETTINGS,
  SYNC,
  syncBlocked,
  takenAccounts,
  unlinkKey,
} from "./controller";

/** Each call to the service works within a few seconds so the browser's own reply timeout is never
 * the limit; a long first sync is simply several calls. */
const BUDGET_SECONDS = 4;
const MAX_CALLS = 400;

/** A client that keeps nothing. The setup token is the one secret this screen handles, and the
 * ordinary client keeps every write in the browser's storage until it is answered, so that a lost
 * reply can be resumed. A setup token cannot be resumed (it works once), so it goes through this one:
 * it leaves no copy of the token behind, however the attempt ends. */
function clientThatKeepsNothing(): BrowserApplicationClient {
  const held = new Map<string, string>();
  return new BrowserApplicationClient({
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, value) => void held.set(key, value),
    removeItem: (key) => void held.delete(key),
  });
}

const lost = (cause: unknown): boolean =>
  cause instanceof ApplicationRequestError && cause.code === "operation_unresolved";

/** Settings, Banks and cards, on a Rastrata a person runs themselves: connect SimpleFIN Bridge with a setup token,
 * say once where each account it brings goes in the books (the evidence's answer chosen already, a new account made
 * when the books hold none it could be, or not read at all), sync into For review, and sync by itself once a day. A
 * suggestion is saved only when the person presses Save. A write whose reply is lost is "uncertain; resume", never a
 * silent retry or a pretend success. */
export function BankfeedPage() {
  const client = new BrowserApplicationClient(window.localStorage);
  // Every read is held in plain signals (see loader.ts): the page is never suspended, so the control a
  // person just used keeps its focus when the figures are read again.
  const status = createLoader(() => client.read("bankfeed.status", {}), {
    peek: () => client.peek("bankfeed.status", {}),
  });
  const chart = createLoader(() => client.read("accounts.list", {}), {
    peek: () => client.peek("accounts.list", {}),
  });
  // What the books hold in each account and what waits for review, as Banks and cards shows it.
  const banking = bankingSummary();
  const goTo = useGoTo();
  // Connected Stripe, listed after the banks as the hosted Banks and cards lists it. Its Sync now is on its own page,
  // as each bank's is in this page's header.
  const stripe = createMemo(() => {
    const read = banking.stripe();
    return stripeBankGroup({
      status: read?.status ?? null,
      tile: banking.tiles().find((tile) => tile.kind === "stripe"),
      ledger: read?.ledger
        ? {
            id: read.ledger.id,
            // As this page names the account of each bank: its number, then its name.
            label: [read.ledger.code, read.ledger.name].filter(Boolean).join(" "),
          }
        : null,
      canAct: true,
      when: formatInstant,
      go: goTo,
    });
  });

  const [connecting, setConnecting] = createSignal(false);
  const [connectFailure, setConnectFailure] = createSignal<string | null>(null);
  const [connectUncertain, setConnectUncertain] = createSignal(false);
  const [reviewing, setReviewing] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [disconnecting, setDisconnecting] = createSignal(false);
  const [disconnectFailure, setDisconnectFailure] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal<string | null>(null);
  const [refreshing, setRefreshing] = createSignal(false);
  const [refreshFailure, setRefreshFailure] = createSignal<string | null>(null);
  const [errors, setErrors] = createSignal<Readonly<Record<string, string>>>({});
  const [notes, setNotes] = createSignal<Readonly<Record<string, readonly string[]>>>({});
  const [syncState, setSyncState] = createSignal<BankfeedSyncState>("idle");
  const [failure, setFailure] = createSignal<string | null>(null);
  const [pause, setPause] = createSignal<BankfeedPauseView | null>(null);
  const [progress, setProgress] = createSignal<{ calls: number; lines: number } | null>(null);
  const [savingDaily, setSavingDaily] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const [settingsFailure, setSettingsFailure] = createSignal<string | null>(null);
  const [uncertain, setUncertain] = createSignal<string | null>(null);
  let heading: HTMLHeadingElement | undefined;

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
    void banking.reload(30_000);
  });

  const noBook = createMemo(() => {
    const failed = status.error();
    return failed instanceof ApplicationRequestError && failed.code === "book_not_configured";
  });
  const options = createMemo(() => chartOptions(chart.value()?.accounts ?? []));
  const figures = (ledgerAccountId: string) => {
    const tile = banking.tiles().find((item) => item.accountId === ledgerAccountId);
    return tile ? { bookBalance: tile.bookBalance, toReview: tile.toReview } : null;
  };
  const accounts = createMemo(() => {
    const listed = status.value()?.accounts ?? [];
    const taken = takenAccounts(listed);
    const rows = chart.value()?.accounts ?? [];
    return listed.map((account) => accountView(account, rows, taken, figures));
  });
  const overlaps = createMemo(() => overlapsOf(status.value()?.accounts ?? []));
  const history = createMemo(() => (status.value()?.history ?? []).map(runView));
  const lastRun = createMemo(() => {
    const last = status.value()?.lastSync;
    return last ? runView(last) : null;
  });
  const standingPause = createMemo(() => {
    const current = status.value();
    return current ? pauseFromStatus(current, new Date()) : null;
  });
  const blocked = createMemo(() => {
    const current = status.value();
    return current ? syncBlocked(current, new Date()) : words.checking;
  });

  async function connect(token: string) {
    setConnectFailure(null);
    setConnectUncertain(false);
    setConnecting(true);
    try {
      await clientThatKeepsNothing().write("bankfeed.connect", { setupToken: token }, "connect");
      await Promise.all([status.reload(), chart.reload()]);
      // One review of every account the bank brought, each with its answer chosen already.
      setReviewing(true);
    } catch (cause) {
      if (lost(cause)) setConnectUncertain(true);
      else setConnectFailure(messageOf(cause, "The bank connection could not be made."));
      await status.reload();
    } finally {
      setConnecting(false);
    }
  }

  async function disconnect() {
    setDisconnectFailure(null);
    setDisconnecting(true);
    try {
      await client.write("bankfeed.disconnect", {}, DISCONNECT);
      setReviewing(false);
      setPause(null);
      setFailure(null);
      setSyncState("idle");
      await status.reload();
    } catch (cause) {
      if (lost(cause)) setUncertain(DISCONNECT);
      else setDisconnectFailure(messageOf(cause, "The bank connection could not be disconnected."));
    } finally {
      setDisconnecting(false);
    }
  }

  async function refresh() {
    setRefreshFailure(null);
    setRefreshing(true);
    try {
      await client.write("bankfeed.accounts", {}, REFRESH);
    } catch (cause) {
      if (lost(cause)) setUncertain(REFRESH);
      else setRefreshFailure(messageOf(cause, "The accounts could not be read."));
    } finally {
      setRefreshing(false);
      await status.reload();
    }
  }

  const remember = (accountId: string, message: string | null) =>
    setErrors((current) => {
      const { [accountId]: _dropped, ...rest } = current;
      return message === null ? rest : { ...rest, [accountId]: message };
    });

  /** Say where one account goes: an account in the books, a new one made for it first, or not read at all. With no
   * first day the books start the day after the last line already in that account. True when it was saved. */
  async function place(accountId: string, choice: string, startOn: string): Promise<boolean> {
    remember(accountId, null);
    let ledgerAccountId = choice;
    if (choice === BANKFEED_NEW_ACCOUNT) {
      const listed = status.value()?.accounts.find((account) => account.id === accountId);
      const list = chart.value();
      if (!listed || !list) {
        remember(
          accountId,
          "That account is no longer listed. Check for new accounts and try again.",
        );
        return false;
      }
      try {
        const made = await createBankAccount(
          client,
          list,
          newAccountFor(listed),
          createKey(accountId),
        );
        ledgerAccountId = made.account.id;
        await chart.reload();
      } catch (cause) {
        remember(accountId, messageOf(cause, "The account could not be made."));
        return false;
      }
    }
    try {
      const input =
        choice === BANKFEED_SKIP
          ? { accountId, skip: true }
          : { accountId, ledgerAccountId, ...(startOn ? { startOn } : {}) };
      const result = await client.write("bankfeed.link", input, linkKey(accountId));
      setNotes((current) => ({ ...current, [accountId]: result.notes }));
      return true;
    } catch (cause) {
      if (lost(cause)) setUncertain(linkKey(accountId));
      else remember(accountId, messageOf(cause, "The account could not be saved."));
      return false;
    }
  }

  async function link(accountId: string, choice: string, startOn: string) {
    setBusy(accountId);
    try {
      await place(accountId, choice, startOn);
    } finally {
      setBusy(null);
      await status.reload();
      void banking.reload();
    }
  }

  /** The answers of the review after connecting, one account after another; an account left unanswered waits on its
   * row. */
  async function saveReview(
    choices: readonly { readonly account: string; readonly choice: string }[],
  ) {
    setSaving(true);
    try {
      for (const item of choices)
        if (item.choice !== "") await place(item.account, item.choice, "");
    } finally {
      setSaving(false);
      setReviewing(false);
      await status.reload();
      void banking.reload();
    }
  }

  async function unlink(accountId: string) {
    remember(accountId, null);
    setBusy(accountId);
    try {
      await client.write("bankfeed.unlink", { accountId }, unlinkKey(accountId));
      setNotes((current) => {
        const { [accountId]: _dropped, ...rest } = current;
        return rest;
      });
      await status.reload();
    } catch (cause) {
      if (lost(cause)) setUncertain(unlinkKey(accountId));
      else remember(accountId, messageOf(cause, "The account could not be unlinked."));
    } finally {
      setBusy(null);
    }
  }

  async function saveSettings(next: { dailySync: boolean; dailyAt: string }) {
    setSettingsFailure(null);
    setSaved(false);
    setSavingDaily(true);
    try {
      await client.write("bankfeed.settings", next, SETTINGS);
      setSaved(true);
      await status.reload();
    } catch (cause) {
      if (lost(cause)) setUncertain(SETTINGS);
      else setSettingsFailure(messageOf(cause, "The setting could not be saved."));
    } finally {
      setSavingDaily(false);
    }
  }

  /** Send exactly what was sent before, for a write whose reply was lost. */
  async function resume(key: string) {
    try {
      await client.resume(key);
      setUncertain(null);
    } catch (cause) {
      if (!lost(cause)) setUncertain(null);
    } finally {
      await status.reload();
    }
  }

  async function sync(resumeFirst: boolean) {
    setFailure(null);
    setPause(null);
    setSyncState("running");
    setProgress({ calls: 0, lines: 0 });
    try {
      let first = resumeFirst;
      for (let call = 1; call <= MAX_CALLS; call++) {
        let outcome: BankfeedSyncResult | null;
        if (first) {
          // The reply to the original request was lost: send exactly what was retained.
          const done = await client.resume(SYNC);
          outcome = done.name === "bankfeed.sync" ? done.data : null;
        } else {
          outcome = await client.write("bankfeed.sync", { budgetSeconds: BUDGET_SECONDS }, SYNC);
        }
        first = false;
        if (!outcome) break;
        const lines = outcome.run.newLines;
        setProgress((current) => ({
          calls: (current?.calls ?? 0) + 1,
          lines: (current?.lines ?? 0) + lines,
        }));
        // A pause is the Bridge's limit, or its request to slow down: asking again would only spend
        // what is left, so stop and say when it may be asked again.
        const stopped = pauseOf(outcome);
        if (stopped) {
          setPause(stopped);
          break;
        }
        if (!outcome.more) break;
      }
      setSyncState("idle");
    } catch (cause) {
      if (lost(cause)) setSyncState("uncertain");
      else {
        setFailure(messageOf(cause, "The sync stopped. Nothing was posted."));
        setSyncState("failed");
      }
    } finally {
      setProgress(null);
      await status.reload();
      void banking.reload();
    }
  }

  const connected = () => status.value()?.connected === true;
  const listState = () =>
    status.value() ? "ready" : status.error() !== undefined ? "error" : "loading";
  // Imported by themselves only where the daily sync is on and this copy of Rastrata runs it.
  const daily = () =>
    status.value()?.settings.dailySync === true && status.value()?.scheduler === true;
  const reading = () => accounts().some((account) => account.state === "linked");
  const waiting = () => waitingAccounts(accounts());

  return (
    <section class="rt-bankfeed-page" aria-labelledby="bankfeed-title">
      <PageHeader
        titleId="bankfeed-title"
        titleRef={(element) => {
          heading = element;
        }}
        title={words.title}
        description={connected() ? (daily() ? words.pageLine : words.pageLineManual) : undefined}
        actions={
          connected() && !noBook() ? (
            <BankfeedActions
              blocked={syncState() === "uncertain" ? words.syncUncertain : blocked()}
              syncing={syncState() === "running"}
              onSync={() => void sync(false)}
              onRefresh={() => void refresh()}
              history={history()}
              disconnecting={disconnecting()}
              onDisconnect={() => void disconnect()}
            />
          ) : undefined
        }
      />
      <Show
        when={!noBook()}
        fallback={
          <Notice title={words.noBookTitle} tone="review">
            <p>{words.noBook}</p>
            <AppLink href="/">{words.home}</AppLink>
          </Notice>
        }
      >
        <Show
          when={status.error() === undefined || status.value() !== undefined}
          fallback={
            <Notice title={words.unavailable} tone="error" role="alert">
              <p>{words.unavailableBody}</p>
              <Button
                variant="secondary"
                label={words.tryAgain}
                onClick={() => void status.reload()}
              />
            </Notice>
          }
        >
          <Show when={uncertain()}>
            {(key) => (
              <Notice title={words.uncertainTitle} tone="review" role="status">
                <p>{words.uncertainBody}</p>
                <Button
                  variant="secondary"
                  label={words.resume}
                  onClick={() => void resume(key())}
                />
              </Notice>
            )}
          </Show>
          <BankfeedConnection
            state={listState()}
            connected={connected()}
            problem={status.value()?.credential.problem ?? null}
            connecting={connecting()}
            connectFailure={connectFailure()}
            connectUncertain={connectUncertain()}
            disconnectFailure={disconnectFailure()}
            onConnect={(token) => void connect(token)}
          />
          <Show when={connected() || (status.value()?.attention.length ?? 0) > 0}>
            <BankfeedAttentionList items={attentionView(status.value()?.attention ?? [])} />
          </Show>
          <Show when={connected()}>
            <BankfeedSyncPanel
              state={syncState()}
              progress={progress()}
              pause={pause() ?? standingPause()}
              lastRun={lastRun()}
              failure={failure()}
              onSync={() => void sync(false)}
              onResume={() => void sync(true)}
            />
          </Show>
          <Show when={connected() || accounts().length > 0}>
            <Show when={refreshFailure()}>
              <Notice title={words.accountsFailed} tone="error" role="alert">
                <bdi>{refreshFailure()}</bdi>
              </Notice>
            </Show>
            <BankfeedAccounts
              state={listState()}
              accounts={accounts()}
              chart={options()}
              bookCurrency={status.value()?.bookCurrency ?? ""}
              busy={busy()}
              refreshing={refreshing()}
              errors={errors()}
              notes={notes()}
              overlaps={overlaps()}
              offers={{ newAccount: true, skip: true }}
              connected={connected()}
              onRefresh={() => void refresh()}
              onRetry={() => void Promise.all([status.reload(), chart.reload()])}
              onLink={(accountId, choice, startOn) => void link(accountId, choice, startOn)}
              onUnlink={(accountId) => void unlink(accountId)}
              renderLink={(href, children, label) => (
                <AppLink href={href} {...(label ? { "aria-label": label } : {})}>
                  {children}
                </AppLink>
              )}
            />
          </Show>
          <Show when={stripe()}>
            {(group) => (
              <BankBlock
                group={group()}
                currency={
                  status.value()?.bookCurrency ?? banking.stripe()?.status.bookCurrency ?? "USD"
                }
                link={(href, children, label) => (
                  <AppLink href={href} {...(label ? { "aria-label": label } : {})}>
                    {children}
                  </AppLink>
                )}
              />
            )}
          </Show>
          <Show when={connected() && reading() ? status.value()?.settings : undefined}>
            {(settings) => (
              <BankfeedDaily
                settings={settings()}
                scheduler={status.value()?.scheduler === true}
                saving={savingDaily()}
                saved={saved()}
                failure={settingsFailure()}
                onSave={(next) => void saveSettings(next)}
              />
            )}
          </Show>
          <Show when={reviewing() && connected() && chart.value() && waiting().length > 0}>
            <BankfeedReview
              accounts={accounts()}
              chart={options()}
              offers={{ newAccount: true, skip: true }}
              busy={saving()}
              onSave={(choices) => void saveReview(choices)}
              onLater={() => setReviewing(false)}
            />
          </Show>
        </Show>
      </Show>
    </section>
  );
}
