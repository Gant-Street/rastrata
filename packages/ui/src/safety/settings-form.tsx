import { createEffect, createSignal, createUniqueId, on, Show } from "solid-js";
import { Button } from "../button";
import { SelectField } from "../select-field";
import { scheduleItems, scheduleOf, withSchedule } from "./schedule";
import { words } from "./words";
import type { SettingsView } from "./types";

export type SettingsFormState = "idle" | "saving" | "saved" | "error";

/**
 * How backups run, folded under the page: one choice, the schedule, and Save. Everything else about backups
 * runs with its defaults and is set from the command line. Only the owner changes it; anyone else sees it with
 * the reason under it. A refusal is said in the page's words, never the service's.
 */
export function BackupSettingsForm(props: {
  settings: SettingsView;
  ownerAccess: boolean;
  state: SettingsFormState;
  onSave: (values: SettingsView) => void;
}) {
  const prefix = createUniqueId();
  const [choice, setChoice] = createSignal(scheduleOf(props.settings));
  // New settings from the service (after a save, or another window) replace what is chosen.
  createEffect(
    on(
      () => props.settings,
      (next) => setChoice(scheduleOf(next)),
      { defer: true },
    ),
  );
  const locked = () => !props.ownerAccess;
  const changed = () => choice() !== scheduleOf(props.settings);

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (locked() || props.state === "saving") return;
    props.onSave(withSchedule(props.settings, choice()));
  }

  return (
    <form class="rt-safe-settings" onSubmit={submit} novalidate>
      <SelectField
        id={`${prefix}-schedule`}
        label={words.schedule}
        items={scheduleItems(props.settings)}
        value={choice()}
        disabled={locked()}
        {...(locked() ? { hint: words.settingsOwnerOnly } : {})}
        onChange={(value) => setChoice(value)}
      />
      <Show when={!locked()}>
        <div class="rt-safe-form-actions">
          <Button
            type="submit"
            variant="secondary"
            label={words.save}
            pending={props.state === "saving"}
            pendingLabel={words.saving}
          />
          <Show when={props.state === "saved" && !changed()}>
            <p role="status">{words.saved}</p>
          </Show>
          <Show when={props.state === "error"}>
            <p role="alert" class="rt-safe-form-error">
              {words.saveFailed}
            </p>
          </Show>
        </div>
      </Show>
    </form>
  );
}
