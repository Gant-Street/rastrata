import { createSignal, For, Show } from "solid-js";
import { RowMenu } from "../accounting/row-menu";
import { Button, buttonAttrs } from "../button";
import { Dialog, DialogClose } from "../dialog";
import { formatCount, formatInstant } from "../format";
import { UiLink } from "../kit/link";
import { Notice } from "../notice";
import { PasswordField } from "../password-field";
import { scrollEdges } from "../scroll-edges";
import { PageSkeleton } from "../skeleton";
import type { BankfeedListState, BankfeedRunView } from "./types";
import { words } from "./words";

/** The Help topic on connecting through SimpleFIN Bridge: what it costs, who sees the data, the steps. */
const HELP_TOPIC = "/help/connect-your-bank";

/** The way to connect the bank, and what is wrong with a connection that is saved.
 *
 * Not connected, it is the page: one sentence, the setup token and one button, as the hosted connect page is (what
 * connecting does and that it is safe, and one button). The setup token is the one secret this screen ever handles.
 * It is typed into a masked field, sent once, and the field is emptied the moment Connect is pressed, whether or not
 * the attempt works: a token that was claimed is spent, and one that was not is pasted again in a second. The page
 * keeps it nowhere else (not in the address, not in storage, not in the page's own state), and what comes back is
 * never shown: it lives in a private file beside the book.
 *
 * Connected, it says nothing while the connection works: the banks below are the page. Disconnecting is in the page's
 * menu (`BankfeedActions`). */
export function BankfeedConnection(props: {
  state?: BankfeedListState;
  connected: boolean;
  /** Why a saved connection cannot be used, in words. */
  problem?: string | null;
  connecting?: boolean;
  connectFailure?: string | null;
  /** The reply to a connect was lost: the token may be spent. */
  connectUncertain?: boolean;
  disconnecting?: boolean;
  disconnectFailure?: string | null;
  onConnect: (token: string) => void;
  /** Where How to connect goes: the Help topic on SimpleFIN Bridge, unless the host says otherwise. */
  helpHref?: string;
}) {
  const [token, setToken] = createSignal("");
  const [missing, setMissing] = createSignal(false);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const value = token().trim();
    if (value === "") {
      setMissing(true);
      return;
    }
    setMissing(false);
    props.onConnect(value);
    setToken("");
  };

  return (
    <Show
      when={props.state !== "loading" && props.state !== "error"}
      fallback={
        props.state === "error" ? (
          <Notice title={words.unavailable} tone="error" role="alert">
            {words.unavailableBody}
          </Notice>
        ) : (
          <PageSkeleton shape="statement" label={words.checking} />
        )
      }
    >
      <Show
        when={props.connected}
        fallback={
          <section
            class="rt-bankacct-empty rt-bankfeed-connect"
            aria-labelledby="rt-bankfeed-connection"
          >
            <h2 id="rt-bankfeed-connection" class="rt-sr-only">
              {words.connectionTitle}
            </h2>
            <p class="rt-bankacct-empty-lead">{words.connectLead}</p>
            <Show when={props.problem}>
              <Notice title={words.unusable} tone="error">
                <bdi>{props.problem}</bdi>
              </Notice>
            </Show>
            <Show when={props.connectUncertain}>
              <Notice title={words.uncertainTitle} tone="review" role="status">
                {words.connectUncertain}
              </Notice>
            </Show>
            <Show when={props.connectFailure && !props.connectUncertain}>
              <Notice title={words.connectFailed} tone="error" role="alert">
                <bdi>{props.connectFailure}</bdi>
              </Notice>
            </Show>
            <form class="rt-bankfeed-token" onSubmit={submit} noValidate>
              <PasswordField
                label={words.tokenLabel}
                hint={words.tokenHint}
                name="setup-token"
                autocomplete="off"
                autocapitalize="off"
                spellcheck={false}
                data-lpignore="true"
                data-1p-ignore
                maxLength={4096}
                value={token()}
                {...(missing() ? { error: words.tokenMissing } : {})}
                onInput={setToken}
              />
              <div class="rt-bankacct-buttons">
                <Button
                  type="submit"
                  label={words.connect}
                  pendingLabel={words.connecting}
                  pending={props.connecting ?? false}
                />
                <UiLink
                  {...buttonAttrs({ variant: "secondary" })}
                  href={props.helpHref ?? HELP_TOPIC}
                >
                  {words.howToConnect}
                </UiLink>
              </div>
            </form>
          </section>
        }
      >
        <Show when={props.problem}>
          <Notice title={words.unusable} tone="error">
            <bdi>{props.problem}</bdi>
          </Notice>
        </Show>
        <Show when={props.disconnectFailure}>
          <Notice title={words.disconnectFailed} tone="error" role="alert">
            <bdi>{props.disconnectFailure}</bdi>
          </Notice>
        </Show>
      </Show>
    </Show>
  );
}

/** The page's buttons once the bank is connected, where Stripe's page has them: Sync now, and a menu with what is done
 * now and then (check for accounts added at the bank, the earlier syncs, disconnect). Each of those opens what it
 * needs here, so the page only says what happens. */
export function BankfeedActions(props: {
  /** Why a sync cannot start now (nothing is read yet, or it is paused); Sync now is not offered while it is set, and
   * the page says why where it applies (the rows ask, the pause is said above them). */
  blocked?: string | null | undefined;
  syncing: boolean;
  onSync: () => void;
  onRefresh: () => void;
  history: readonly BankfeedRunView[];
  disconnecting?: boolean | undefined;
  onDisconnect: () => void;
}) {
  const [historyOpen, setHistoryOpen] = createSignal(false);
  const [asking, setAsking] = createSignal(false);
  const actions = () => [
    { id: "check", label: words.checkAccounts, onSelect: props.onRefresh },
    ...(props.history.length > 0
      ? [{ id: "history", label: words.history, onSelect: () => setHistoryOpen(true) }]
      : []),
    { id: "disconnect", label: words.disconnect, onSelect: () => setAsking(true) },
  ];
  return (
    <div class="rt-bankfeed-head-actions">
      <Show when={!props.blocked}>
        <Button
          variant="secondary"
          label={words.syncNow}
          pendingLabel={words.syncing}
          pending={props.syncing}
          onClick={props.onSync}
        />
      </Show>
      <RowMenu id="rt-bankfeed-actions" label={words.actionsLabel} actions={actions()} />
      <Dialog
        open={historyOpen()}
        onOpenChange={setHistoryOpen}
        title={words.historyTitle}
        closeLabel={words.historyClose}
        class="rt-bankfeed-history"
      >
        <div class="rt-table-scroll" ref={scrollEdges}>
          <table class="rt-table">
            <caption class="rt-sr-only">{words.historyTitle}</caption>
            <thead>
              <tr>
                <th scope="col">{words.columns.when}</th>
                <th scope="col">{words.columns.by}</th>
                <th scope="col">{words.columns.result}</th>
                <th scope="col" class="amount">
                  {words.columns.transactions}
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={props.history}>
                {(item) => (
                  <tr>
                    <th scope="row">{formatInstant(item.startedAt)}</th>
                    <td>{words.triggers[item.trigger]}</td>
                    <td>{words.runResult(item)}</td>
                    <td class="amount">{formatCount(item.newLines)}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Dialog>
      <Dialog
        open={asking()}
        onOpenChange={(open) => {
          if (!open && !props.disconnecting) setAsking(false);
        }}
        role="alertdialog"
        title={words.disconnectTitle}
        description={words.disconnectBody}
        footer={
          <>
            <DialogClose {...buttonAttrs({ variant: "secondary" })}>
              {words.disconnectKeep}
            </DialogClose>
            <Button
              type="button"
              label={words.disconnectDo}
              pendingLabel={words.disconnecting}
              variant="danger"
              pending={props.disconnecting ?? false}
              onClick={() => {
                props.onDisconnect();
                setAsking(false);
              }}
            />
          </>
        }
      />
    </div>
  );
}
