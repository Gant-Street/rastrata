import { createEffect, createSignal, For, Show, type JSX } from "solid-js";
import { chartWords } from "../accounting/chart-words";
import { Button } from "../button";
import { DateField } from "../date-field";
import { Dialog } from "../dialog";
import { formatDate } from "../format";
import { Details } from "../kit/details";
import { Notice } from "../notice";

export interface ReopenAccountDialogProps {
  open: boolean;
  account: { readonly name: string; readonly code: string };
  effectiveOn: string;
  onChangeDate: (date: string) => void;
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
}

/** Reopen a closed account so it can accept new entries again. Uses the same prepare-and-commit
 * workflow as creating or editing an account: clean plans commit on one click, while warnings or
 * refusals stay open to be read first. */
export function ReopenAccountDialog(props: ReopenAccountDialogProps): JSX.Element {
  const w = chartWords.reopen;
  const working = () => props.stage === "working";
  const review = () => props.stage === "review";
  const locked = () => working() || review();
  const [asked, setAsked] = createSignal(false);
  const [advancedOpen, setAdvancedOpen] = createSignal(false);
  createEffect(() => {
    if (!props.open) {
      setAsked(false);
      setAdvancedOpen(false);
    }
  });
  const dateMissing = () => props.effectiveOn.trim() === "";
  const accountLabel = () => props.account.name;

  const submit = () => {
    if (dateMissing()) {
      setAsked(true);
      setAdvancedOpen(true);
      queueMicrotask(() => document.getElementById("reopen-account-date")?.focus());
      return;
    }
    props.onSubmit();
  };

  return (
    <Dialog
      open={props.open}
      closeOnInteractOutside={!working() && !review()}
      title={w.title}
      description={w.description}
      closeLabel={w.close}
      onOpenChange={(open) => {
        if (!open && !working()) props.onCancel();
      }}
      {...(props.returnFocus ? { finalFocusEl: props.returnFocus } : {})}
      footer={
        <div class="rt-account-drawer-foot">
          <div class="rt-account-drawer-actions">
            <Button
              variant="quiet"
              label={w.cancel}
              disabled={working()}
              onClick={props.onCancel}
            />
            <Show
              when={review()}
              fallback={
                <Button
                  label={w.submit}
                  pending={working()}
                  pendingLabel={w.working}
                  disabled={props.uncertain === true}
                  onClick={submit}
                />
              }
            >
              <Button
                label={w.confirm}
                disabled={props.problems.length > 0 || props.uncertain === true}
                onClick={props.onConfirm}
              />
            </Show>
          </div>
        </div>
      }
    >
      <p>
        {dateMissing() ? accountLabel() : w.summary(accountLabel(), formatDate(props.effectiveOn))}
      </p>
      <Details summary={w.advanced} open={advancedOpen()} onOpenChange={setAdvancedOpen}>
        <div class="rt-account-advanced">
          <DateField
            id="reopen-account-date"
            label={w.effective}
            required
            disabled={locked()}
            value={props.effectiveOn}
            onChange={(value) => props.onChangeDate(value)}
            {...(asked() && dateMissing() ? { error: w.effectiveRequired } : {})}
          />
        </div>
      </Details>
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
    </Dialog>
  );
}
