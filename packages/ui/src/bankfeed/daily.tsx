import { createEffect, createSignal, createUniqueId, on, Show } from "solid-js";
import { Button } from "../button";
import { Notice } from "../notice";
import { SwitchField } from "../switch-field";
import type { BankfeedSettingsView } from "./types";
import { words } from "./words";

/** The daily sync, as one row: a switch and the time it runs. Save is there only once something changed. A copy of
 * Rastrata that does not run the timer says so in one sentence. */
export function BankfeedDaily(props: {
  settings: BankfeedSettingsView;
  /** Whether this copy of Rastrata runs the daily sync at all. */
  scheduler: boolean;
  saving?: boolean;
  saved?: boolean;
  failure?: string | null;
  onSave: (settings: BankfeedSettingsView) => void;
}) {
  const uid = createUniqueId();
  const [enabled, setEnabled] = createSignal(props.settings.dailySync);
  const [at, setAt] = createSignal(props.settings.dailyAt);
  createEffect(
    on(
      () => props.settings,
      (settings) => {
        setEnabled(settings.dailySync);
        setAt(settings.dailyAt);
      },
      { defer: true },
    ),
  );
  const changed = () =>
    enabled() !== props.settings.dailySync || (enabled() && at() !== props.settings.dailyAt);
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    props.onSave({ dailySync: enabled(), dailyAt: at() });
  };
  return (
    <form class="rt-bankfeed-daily" onSubmit={submit} noValidate aria-label={words.dailyTitle}>
      <Show when={props.failure}>
        <Notice title={words.dailyFailed} tone="error" role="alert">
          <bdi>{props.failure}</bdi>
        </Notice>
      </Show>
      <div class="rt-bankfeed-daily-row">
        <SwitchField label={words.dailyOn} checked={enabled()} onCheckedChange={setEnabled} />
        <Show when={enabled()}>
          <div class="rt-bankfeed-daily-at">
            <label for={`${uid}-at`}>{words.dailyAt}</label>
            <input
              id={`${uid}-at`}
              class="rt-input"
              type="time"
              value={at()}
              onInput={(event) => setAt(event.currentTarget.value)}
            />
          </div>
        </Show>
        <Show when={changed() || props.saving}>
          <Button
            type="submit"
            size="sm"
            label={words.dailySave}
            pendingLabel={words.dailySaving}
            pending={props.saving ?? false}
          />
        </Show>
        <Show when={props.saved && !props.saving && !changed()}>
          <p class="rt-bankfeed-saved" role="status">
            {words.dailySaved}
          </p>
        </Show>
      </div>
      <Show when={!props.scheduler}>
        <p class="rt-hint">{words.dailyNotRunning}</p>
      </Show>
    </form>
  );
}
