import { Switch } from "@ark-ui/solid/switch";
import { For, Show } from "solid-js";
import { Button } from "../button";
import { Notice } from "../notice";
import type { ClassifierConfigView, ClassifierView, RulesLoadState } from "./types";
import { words } from "./words";

/** Threshold limits kept for backwards-compatible exports; internal tuning stays in the API and CLI. */
export const CLASSIFIER_LIMITS = {
  minAgreement: { min: 50, max: 100 },
  minMargin: { min: 0, max: 99 },
  minExamples: { min: 1, max: 100 },
  minKnownWords: { min: 1, max: 5 },
} as const;

/** Whether the classifier has anything to say yet: something learned, a training on record, a history
 * too long to learn from on its own, or switched off by the user. On a new book with none of these,
 * the bar stays hidden. */
export const classifierHasSomethingToSay = (view: ClassifierView): boolean =>
  view.examples > 0 || view.trainedAt !== null || view.heldBack > 0 || !view.config.enabled;

/** Suggested accounts learned from the book's own history, as one quiet bar under the rules: a switch, one
 * line on what it has learned, and the one button when the history is too long for it to learn from on its
 * own. Internal evaluation tables and tuning thresholds stay in the API and CLI. */
export function ClassifierCard(props: {
  state: RulesLoadState;
  view?: ClassifierView | null | undefined;
  training?: boolean | undefined;
  saving?: boolean | undefined;
  /** A message after a train or a save: what happened, or what went wrong. */
  message?: { tone: "ok" | "error"; text: string } | undefined;
  onTrain: () => void;
  onSave: (config: ClassifierConfigView) => void;
  onRetry?: (() => void) | undefined;
}) {
  const shown = () =>
    props.state === "error" ||
    (props.state === "ready" && !!props.view && classifierHasSomethingToSay(props.view));
  const status = (view: ClassifierView) =>
    !view.config.enabled
      ? words.classifierOff
      : view.examples > 0
        ? words.classifierLearned(view.examples, view.accounts)
        : words.classifierLearnedNothing;
  return (
    <Show when={shown()}>
      <section class="rt-rules-classifier" aria-label={words.classifierTitle}>
        <Show when={props.state === "error"}>
          <Notice title={words.classifierFailed} tone="error" role="alert">
            <Show when={props.onRetry}>
              <Button variant="secondary" label={words.retry} onClick={() => props.onRetry?.()} />
            </Show>
          </Notice>
        </Show>
        <Show when={props.state === "ready" && props.view}>
          {(view) => (
            <div class="rt-rules-classifier-bar">
              <Switch.Root
                class="rt-rules-switch rt-rules-classifier-switch"
                checked={view().config.enabled}
                disabled={props.saving ?? false}
                onCheckedChange={(detail) =>
                  props.onSave({ ...view().config, enabled: detail.checked })
                }
              >
                <Switch.Control class="rt-rules-switch-control">
                  <Switch.Thumb class="rt-rules-switch-thumb" />
                </Switch.Control>
                <Switch.Label class="rt-rules-classifier-label">
                  {words.classifierEnabled}
                </Switch.Label>
                <Switch.HiddenInput role="switch" />
              </Switch.Root>
              <p class="rt-rules-classifier-status">
                <span>{status(view())}</span>
                <Show when={view().trainedAt}>
                  {(when) => (
                    <>
                      {" "}
                      <span>{words.classifierTrained(when())}</span>
                    </>
                  )}
                </Show>
              </p>
              <Show when={view().heldBack > 0}>
                <Button
                  variant="secondary"
                  size="sm"
                  label={words.classifierTrain}
                  pendingLabel={words.classifierTraining}
                  pending={props.training ?? false}
                  onClick={() => props.onTrain()}
                />
              </Show>
              <For each={view().notes}>
                {(note) => <p class="rt-hint rt-rules-classifier-note">{note}</p>}
              </For>
              <Show when={props.message}>
                {(message) => (
                  <p
                    class={`rt-rules-classifier-note ${message().tone === "error" ? "rt-error" : "rt-hint"}`}
                    role={message().tone === "error" ? "alert" : "status"}
                  >
                    {message().text}
                  </p>
                )}
              </Show>
            </div>
          )}
        </Show>
      </section>
    </Show>
  );
}
