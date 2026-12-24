import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
  type JSX,
} from "solid-js";
import { chartWords } from "../accounting/chart-words";
import { Button } from "../button";
import { Dialog } from "../dialog";
import { Details } from "../kit/details";
import { Notice } from "../notice";
import { DateField } from "../date-field";
import { formatDate } from "../format";
import { TextField } from "../text-field";
import { editAccountProblems, type EditAccountValues } from "./account-form";
import { enterSubmits } from "./enter-submits";

export interface EditAccountDrawerProps {
  open: boolean;
  /** The account as it stands: its name is what a rename starts from, and what the footer names. */
  account: { readonly name: string; readonly code: string };
  values: EditAccountValues;
  onChange: (patch: Partial<EditAccountValues>) => void;
  stage: "compose" | "working" | "review";
  warnings: readonly string[];
  problems: readonly string[];
  error?: string | undefined;
  uncertain?: boolean | undefined;
  onResume?: (() => void) | undefined;
  onSubmit: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  returnFocus?: (() => HTMLElement | null) | undefined;
  extra?: JSX.Element | undefined;
}

/** Words of the step that asks once more before an account is closed. */
const closeWords = {
  keepOpen: "Keep it open",
} as const;

const CLOSE_ID = "edit-account-close";
const KEEP_OPEN_ID = "edit-account-keep-open";

/** "Edit account": rename an account or close it. The bar at the bottom has Save changes, and Close account at its
 * start; Close account asks once more there (what it does, Keep it open or Close account) before anything is sent.
 * As in the new-account drawer the form is the review: what the service says comes back in the panel. */
export function EditAccountDrawer(props: EditAccountDrawerProps): JSX.Element {
  const w = chartWords.edit;
  const v = () => props.values;
  const working = () => props.stage === "working";
  const review = () => props.stage === "review";
  const locked = () => working() || review();
  const problems = createMemo(() => editAccountProblems(v(), props.account));
  const [asked, setAsked] = createSignal(false);
  const [advancedOpen, setAdvancedOpen] = createSignal(false);
  createEffect(() => {
    if (!props.open) {
      setAsked(false);
      setAdvancedOpen(false);
    }
  });
  const dirty = () => v().name.trim() !== props.account.name || v().close || review();
  /** What closing will do, said in the bar before it is sent: "This closes Software and subscriptions on Mar 21,
   * 2026." (and renames it too, when a new name was typed). */
  const closeSummary = () => {
    const to = v().name.trim();
    const on = formatDate(v().effectiveOn);
    return to !== "" && to !== props.account.name
      ? w.summaryRenameClose(props.account.name, to, on)
      : w.summaryClose(props.account.name, on);
  };
  let nameInput: HTMLInputElement | undefined;
  const submit = () => {
    const found = problems();
    if (found.name || found.effectiveOn || found.nothing) {
      setAsked(true);
      if (found.effectiveOn) setAdvancedOpen(true);
      queueMicrotask(() =>
        document
          .getElementById(
            found.name
              ? "edit-account-name"
              : found.effectiveOn
                ? "edit-account-date"
                : "edit-account-name",
          )
          ?.focus(),
      );
      return;
    }
    props.onSubmit();
  };
  return (
    <Dialog
      open={props.open}
      placement="end"
      closeOnInteractOutside={!dirty() && !working()}
      title={w.title}
      description={w.description}
      closeLabel={w.close}
      onOpenChange={(open) => {
        if (!open && !working()) props.onCancel();
      }}
      initialFocusEl={() => nameInput ?? null}
      {...(props.returnFocus ? { finalFocusEl: props.returnFocus } : {})}
      footer={
        <div class="rt-account-drawer-foot">
          <Switch>
            <Match when={review()}>
              <div class="rt-account-drawer-actions">
                <Button
                  variant="quiet"
                  label={w.cancel}
                  disabled={working()}
                  onClick={props.onCancel}
                />
                <Button
                  label={w.confirm}
                  disabled={props.problems.length > 0 || props.uncertain === true}
                  onClick={props.onConfirm}
                />
              </div>
            </Match>
            {/* Closing is asked once more in the bar: what it does, and a way to keep the account open. */}
            <Match when={v().close}>
              <p class="rt-account-summary">{closeSummary()}</p>
              <p class="rt-hint">{w.closeHint}</p>
              <div class="rt-account-drawer-actions">
                <Button
                  id={KEEP_OPEN_ID}
                  variant="secondary"
                  label={closeWords.keepOpen}
                  disabled={working()}
                  onClick={() => {
                    props.onChange({ close: false });
                    queueMicrotask(() => document.getElementById(CLOSE_ID)?.focus());
                  }}
                />
                <Button
                  label={w.submitClose}
                  pending={working()}
                  pendingLabel={w.working}
                  disabled={props.uncertain === true}
                  onClick={submit}
                />
              </div>
            </Match>
            <Match when={!v().close}>
              <div class="rt-account-drawer-actions">
                <Button
                  id={CLOSE_ID}
                  class="rt-account-close-button"
                  variant="secondary"
                  label={w.submitClose}
                  disabled={locked() || props.uncertain === true}
                  onClick={() => {
                    props.onChange({ close: true });
                    queueMicrotask(() => document.getElementById(KEEP_OPEN_ID)?.focus());
                  }}
                />
                <Button
                  variant="quiet"
                  label={w.cancel}
                  disabled={working()}
                  onClick={props.onCancel}
                />
                <Button
                  label={w.submit}
                  pending={working()}
                  pendingLabel={w.working}
                  disabled={props.uncertain === true}
                  onClick={submit}
                />
              </div>
            </Match>
          </Switch>
        </div>
      }
    >
      <form
        class="rt-account-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!locked()) submit();
        }}
        onKeyDown={(event) =>
          enterSubmits(event, () => {
            if (!locked()) submit();
          })
        }
      >
        <TextField
          id="edit-account-name"
          ref={nameInput}
          label={w.name}
          required
          maxLength={120}
          autocomplete="off"
          disabled={locked()}
          value={v().name}
          onInput={(event) => props.onChange({ name: event.currentTarget.value })}
          {...(asked() && problems().name ? { error: problems().name as string } : {})}
        />
        <Details summary={w.advanced} open={advancedOpen()} onOpenChange={setAdvancedOpen}>
          <div class="rt-account-advanced">
            <DateField
              id="edit-account-date"
              label={w.effective}
              required
              disabled={locked()}
              value={v().effectiveOn}
              onChange={(value) => props.onChange({ effectiveOn: value })}
              {...(asked() && problems().effectiveOn
                ? { error: problems().effectiveOn as string }
                : {})}
            />
          </div>
        </Details>
      </form>
      <Show when={asked() && problems().nothing}>
        <p class="rt-hint" role="status">
          {problems().nothing}
        </p>
      </Show>
      <Show when={props.warnings.length > 0}>
        <Notice title={w.checkTitle} tone="attention" role="status">
          <ul>
            <For each={props.warnings}>{(warning) => <li>{warning}</li>}</For>
          </ul>
        </Notice>
      </Show>
      <Show when={props.problems.length > 0}>
        <Notice title={w.problemTitle} tone="problem" role="alert">
          <ul>
            <For each={props.problems}>{(problem) => <li>{problem}</li>}</For>
          </ul>
        </Notice>
      </Show>
      <Show when={!props.uncertain ? props.error : undefined}>
        {(message) => (
          <Notice title={w.problemTitle} tone="problem" role="alert">
            <p>{message()}</p>
          </Notice>
        )}
      </Show>
      <Show when={props.uncertain}>
        <Notice title={chartWords.add.waitingTitle} tone="attention" role="status">
          <p>{chartWords.add.retained}</p>
          <Show when={props.onResume}>
            <Button
              variant="secondary"
              label={chartWords.resume}
              disabled={working()}
              onClick={() => props.onResume?.()}
            />
          </Show>
        </Notice>
      </Show>
      {props.extra}
    </Dialog>
  );
}
