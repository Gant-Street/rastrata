import { createEffect, createSignal, createUniqueId, type JSX, on, Show } from "solid-js";
import type { AccountKind } from "../chart/account-kinds";
import { AccountPicker } from "../kit/account-picker";
import { Button } from "../button";
import { Dialog } from "../dialog";
import { Notice } from "../notice";
import { RadioField } from "../radio-field";
import { DateField } from "../date-field";
import { TextArea } from "../text-field";
import { words } from "./words";
import { firstDayFor, likelyPlace, sourceName } from "./new-account";
import type { AcceptMode, AccountOption, InboxSourceView } from "./types";

/** The choice in a list of common reasons that stands for one the person types. */
const OTHER = "\u0000other";

/** Set lines aside, or return them to review, with a reason if the person wants to give one. Both keep
 * the reason with the lines and both can be undone, so the dialog is a question and not a warning, and
 * the reason is never demanded: left empty, `fallback` is what is kept. */
export function ReasonDialog(props: {
  open: boolean;
  title: string;
  body: string;
  confirm: string;
  /** What the reason field says under it. */
  hint?: string;
  /** Kept as the reason when none is typed. */
  fallback?: string;
  quick?: readonly string[];
  /** Said when the action applies to everything matching the filter. */
  scope?: string;
  busy?: boolean;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  // Every dialog keeps its own field id: a closed dialog can stay mounted, and two fields with one id
  // would leave a label pointing at the wrong one.
  const REASON_FIELD = `${createUniqueId()}-reason`;
  const [reason, setReason] = createSignal("");
  /** The common reason chosen from the list, `OTHER` for one typed in, "" for none. */
  const [picked, setPicked] = createSignal("");
  createEffect(
    on(
      () => props.open,
      (open) => {
        if (open) {
          setReason("");
          setPicked("");
        }
      },
    ),
  );
  const listed = () => (props.quick?.length ?? 0) > 0;
  const said = () => (listed() && picked() !== OTHER ? picked() : reason().trim());
  const submit = () => props.onConfirm(said() || (props.fallback ?? words.excludedDefault));
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => !open && props.onClose()}
      title={props.title}
      description={props.body}
      closeLabel={words.close}
      footer={
        <>
          <Button variant="quiet" label={words.cancel} onClick={props.onClose} />
          <Button
            label={props.confirm}
            pending={props.busy ?? false}
            pendingLabel={words.working}
            onClick={submit}
          />
        </>
      }
    >
      <Show when={props.scope}>
        <Notice title={props.scope ?? ""} tone="review" />
      </Show>
      {/* The common reasons are a list to choose one from, a line each, with Other for one in the person's
          own words. Choosing none is fine: the reason is never demanded. */}
      <Show
        when={listed()}
        fallback={
          <TextArea
            id={REASON_FIELD}
            label={words.excludeReason}
            hint={props.hint ?? words.excludeReasonHint}
            rows={3}
            value={reason()}
            onInput={(event) => setReason(event.currentTarget.value)}
          />
        }
      >
        <div class="rt-inbox-reasons-pick">
          <RadioField
            class="rt-inbox-quick"
            label={words.excludeReason}
            items={[
              ...(props.quick ?? []).map((text) => ({ value: text, label: text })),
              { value: OTHER, label: words.otherReason },
            ]}
            value={picked()}
            onChange={setPicked}
          />
          <Show when={picked() === OTHER}>
            <TextArea
              id={REASON_FIELD}
              label={words.otherReasonField}
              hideLabel
              rows={3}
              value={reason()}
              onInput={(event) => setReason(event.currentTarget.value)}
            />
          </Show>
          <p class="rt-hint">{props.hint ?? words.excludeReasonHint}</p>
        </div>
      </Show>
    </Dialog>
  );
}

/** Categorize several transactions at once to one category: each is recorded against it, or saved as a
 * draft when that is how the person chose to accept. */
export function CategorizeDialog(props: {
  open: boolean;
  count: number;
  accounts: readonly AccountOption[];
  /** Whether it records them or saves drafts; the words say which. */
  mode?: AcceptMode;
  scope?: string;
  busy?: boolean;
  /** Add a category from the list ("New category…"): the host opens its form with what was typed, and calls
   * `chosen` with the new account's id once it is saved, which this then holds. */
  onCreate?: ((typed: string, chosen: (accountId: string) => void) => void) | undefined;
  onConfirm: (choice: { accountId: string; narration?: string }) => void;
  onClose: () => void;
}) {
  const [accountId, setAccountId] = createSignal("");
  const [narration, setNarration] = createSignal("");
  createEffect(
    on(
      () => props.open,
      (open) => {
        if (open) {
          setAccountId("");
          setNarration("");
        }
      },
    ),
  );
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => !open && props.onClose()}
      title={words.categorizeDialogTitle(props.count)}
      description={
        props.mode === "draft" ? words.categorizeDialogBodyDraft : words.categorizeDialogBody
      }
      closeLabel={words.close}
      footer={
        <>
          <Button variant="quiet" label={words.cancel} onClick={props.onClose} />
          <Button
            label={
              props.mode === "draft"
                ? words.categorizeConfirmManyDraft(props.count)
                : words.categorizeConfirmMany(props.count)
            }
            disabled={accountId() === "" || (props.busy ?? false)}
            pending={props.busy ?? false}
            pendingLabel={words.working}
            onClick={() =>
              props.onConfirm({
                accountId: accountId(),
                ...(narration().trim() ? { narration: narration().trim() } : {}),
              })
            }
          />
        </>
      }
    >
      <Show when={props.scope}>
        <Notice title={props.scope ?? ""} tone="review" />
      </Show>
      <AccountPicker
        label={words.chooseAccount}
        accounts={props.accounts}
        value={accountId()}
        onChange={setAccountId}
        createLabel={words.newCategory}
        noMatchLabel={words.noCategoryCalled}
        onCreate={props.onCreate ? (typed) => props.onCreate?.(typed, setAccountId) : undefined}
      />
      <TextArea
        label={words.narration}
        hint={words.narrationHint}
        rows={2}
        value={narration()}
        onInput={(event) => setNarration(event.currentTarget.value)}
      />
    </Dialog>
  );
}

/** Posting changes the books, so it asks once, plainly, and says what happens. */
export function PostDialog(props: {
  open: boolean;
  count: number;
  scope?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => !open && props.onClose()}
      role="alertdialog"
      title={words.postDialogTitle(props.count)}
      description={words.postDialogBody}
      closeLabel={words.close}
      footer={
        <>
          <Button variant="quiet" label={words.cancel} onClick={props.onClose} />
          <Button
            label={words.postConfirm(props.count)}
            pending={props.busy ?? false}
            pendingLabel={words.working}
            onClick={props.onConfirm}
          />
        </>
      }
    >
      <Show when={props.scope}>
        <Notice title={props.scope ?? ""} tone="review" />
      </Show>
    </Dialog>
  );
}

/** A connected account as its file names it: what it is, and its last digits muted in mono as Banks and cards
 * shows them ("Bank account 4417"), never its key. */
export function SourceNameView(props: {
  source: Pick<InboxSourceView, "accountKey">;
}): JSX.Element {
  const name = () => sourceName(props.source);
  return (
    <bdi>
      {name().name}
      <Show when={name().ending}>
        {(ending) => (
          <>
            {" "}
            <span class="rt-inbox-ending">
              <span class="rt-sr-only">{words.ending} </span>
              {ending()}
            </span>
          </>
        )}
      </Show>
    </bdi>
  );
}

/** Where a connected account goes in the books, and the first day that belongs there, asked the way Banks and
 * cards asks it: the account is chosen already where its name holds the last digits, the list ends with a new
 * account named as the file names it, and the first day is the day after what that account already holds, or
 * the day the books start. */
export function SourceDialog(props: {
  open: boolean;
  source: InboxSourceView | null;
  /** How the provider account is named to a person, once it is in the books. */
  sourceLabel: (source: InboxSourceView) => string;
  accounts: readonly AccountOption[];
  /** Every connected account: what is already in the account chosen decides the first day. */
  sources?: readonly InboxSourceView[];
  /** The day the books start (the cutover date where there is one): the first day of an account nothing
   * else covers yet. */
  firstDay?: string | undefined;
  busy?: boolean;
  error?: string;
  /** Add the account to the books ("New account: Bank account 4417"): the host opens its form with this name
   * and kind, and calls `chosen` with the new account's id once it is saved, which this then holds. */
  onCreate?:
    | ((name: string, kind: AccountKind, chosen: (accountId: string) => void) => void)
    | undefined;
  onSave: (change: { ledgerAccountId?: string; startOn?: string }) => void;
  onClose: () => void;
}) {
  const [accountId, setAccountId] = createSignal("");
  const [startOn, setStartOn] = createSignal("");
  /** The first day was typed: a different account no longer moves it. */
  const [dayTyped, setDayTyped] = createSignal(false);
  const offered = () =>
    props.accounts.filter((account) => account.role === "asset" || account.role === "liability");
  // An account already in the books keeps the day it has; only one being placed is given a first day.
  const dayFor = (source: InboxSourceView, account: string) =>
    source.ledgerAccountId != null
      ? (source.startOn ?? "")
      : firstDayFor(source, account, props.sources ?? [], props.firstDay);
  createEffect(
    on(
      () => [props.open, props.source] as const,
      ([open, source]) => {
        if (open && source) {
          const account = source.ledgerAccountId ?? likelyPlace(source, offered());
          setAccountId(account);
          setStartOn(dayFor(source, account));
          setDayTyped(false);
        } else if (open) {
          setAccountId("");
          setStartOn("");
        }
      },
    ),
  );
  const choose = (account: string) => {
    setAccountId(account);
    const source = props.source;
    if (source && !dayTyped()) setStartOn(dayFor(source, account));
  };
  // The day the books start may arrive after the dialog opened: it is used unless a day was typed.
  createEffect(
    on(
      () => props.firstDay,
      () => {
        const source = props.source;
        if (props.open && source && !dayTyped()) setStartOn(dayFor(source, accountId()));
      },
      { defer: true },
    ),
  );
  const mapped = () => props.source?.ledgerAccountId != null;
  const name = () => (props.source ? sourceName(props.source) : undefined);
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => !open && props.onClose()}
      title={
        !mapped() && name()
          ? words.sourceDialogTitleFor(name()?.text ?? "")
          : words.sourceDialogTitle
      }
      closeLabel={words.close}
      footer={
        <>
          <Button variant="quiet" label={words.cancel} onClick={props.onClose} />
          <Button
            label={words.sourceSave}
            pending={props.busy ?? false}
            pendingLabel={words.sourceSaving}
            disabled={accountId() === "" && startOn() === ""}
            onClick={() =>
              props.onSave({
                ...(accountId() !== "" && accountId() !== props.source?.ledgerAccountId
                  ? { ledgerAccountId: accountId() }
                  : {}),
                ...(startOn() !== "" && startOn() !== props.source?.startOn
                  ? { startOn: startOn() }
                  : {}),
              })
            }
          />
        </>
      }
    >
      <Show when={props.error}>
        <Notice title={props.error ?? ""} tone="error" role="alert" />
      </Show>
      <Show when={mapped() ? props.source : undefined}>
        {(source) => (
          <p>
            <strong>
              <bdi>{props.sourceLabel(source())}</bdi>
            </strong>
          </p>
        )}
      </Show>
      <AccountPicker
        label={words.sourceChartAccount}
        accounts={offered()}
        value={accountId()}
        disabled={
          mapped() && (props.source?.counts.drafted ?? 0) + (props.source?.counts.posted ?? 0) > 0
        }
        onChange={choose}
        createLabel={(typed) => words.sourceNewAccount(typed || (name()?.text ?? ""))}
        onCreate={
          props.onCreate && !mapped()
            ? (typed) =>
                props.onCreate?.(typed || (name()?.text ?? ""), name()?.kind ?? "bank", choose)
            : undefined
        }
      />
      <DateField
        label={words.sourceStartOn}
        hint={words.sourceStartHint}
        value={startOn()}
        onChange={(value) => {
          setDayTyped(true);
          setStartOn(value);
        }}
      />
    </Dialog>
  );
}
