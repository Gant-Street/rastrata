import { PasswordInput } from "@ark-ui/solid/password-input";
import { createUniqueId, Show } from "solid-js";
import { FieldError, FieldHint } from "./field";
import { useUi } from "./locale";
import { buttonAttrs } from "./button";

export type PasswordFieldProps = {
  label: string;
  hint?: string;
  error?: string;
  name?: string;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  autocomplete?: "current-password" | "new-password" | "off";
  autocapitalize?: "off" | "none" | "sentences" | "words" | "characters";
  spellcheck?: boolean;
  maxLength?: number;
  "data-lpignore"?: string;
  "data-1p-ignore"?: boolean;
  value?: string;
  onInput?: (value: string) => void;
};

/** A familiar control with an explicit reveal action and password-manager support. */
export function PasswordField(props: PasswordFieldProps) {
  const ui = useUi();
  const generated = createUniqueId();
  const id = () => props.id ?? generated;
  const describedBy = () =>
    [props.hint && `${id()}-hint`, props.error && `${id()}-error`].filter(Boolean).join(" ") ||
    undefined;
  return (
    <PasswordInput.Root
      class="rt-field"
      ids={{ input: id() }}
      disabled={props.disabled ?? false}
      invalid={Boolean(props.error)}
    >
      <PasswordInput.Label>{props.label}</PasswordInput.Label>
      <PasswordInput.Control class="rt-control">
        <PasswordInput.Input
          class="rt-input"
          autocomplete={props.autocomplete ?? "current-password"}
          required={props.required ?? false}
          aria-invalid={props.error ? true : undefined}
          aria-describedby={describedBy()}
          {...(props.name ? { name: props.name } : {})}
          {...(props.autocapitalize ? { autocapitalize: props.autocapitalize } : {})}
          {...(props.spellcheck !== undefined ? { spellcheck: props.spellcheck } : {})}
          {...(props.maxLength !== undefined ? { maxLength: props.maxLength } : {})}
          {...(props["data-lpignore"] ? { "data-lpignore": props["data-lpignore"] } : {})}
          {...(props["data-1p-ignore"] ? { "data-1p-ignore": props["data-1p-ignore"] } : {})}
          {...(props.value !== undefined ? { value: props.value } : {})}
          onInput={(event) => props.onInput?.(event.currentTarget.value)}
        />
        <PasswordInput.VisibilityTrigger {...buttonAttrs({ variant: "secondary" })}>
          <PasswordInput.Indicator fallback={ui.messages.password.show}>
            {ui.messages.password.hide}
          </PasswordInput.Indicator>
        </PasswordInput.VisibilityTrigger>
      </PasswordInput.Control>
      <Show when={props.hint}>
        <FieldHint id={`${id()}-hint`}>{props.hint}</FieldHint>
      </Show>
      <Show when={props.error}>
        <FieldError id={`${id()}-error`}>{props.error}</FieldError>
      </Show>
    </PasswordInput.Root>
  );
}
