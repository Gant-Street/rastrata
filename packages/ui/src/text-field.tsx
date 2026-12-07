import { createEffect, createSignal, Show, splitProps, type JSX } from "solid-js";
import { FieldLabel, FieldMessages, useField } from "./field";

/** Load `HelpTip` (Ark Popover + `@floating-ui/dom`) only when a field actually renders a `help` prop,
 * keeping popover positioning code out of lightweight entrypoints such as the sign-in page. */
type HelpTipComponent = typeof import("./help-tip").HelpTip;
const [helpTipComponent, setHelpTipComponent] = createSignal<HelpTipComponent>();
let loadingHelpTip: Promise<void> | undefined;

function loadHelpTip(): void {
  if (helpTipComponent() || loadingHelpTip) return;
  const request = import("./help-tip")
    .then((mod) => {
      setHelpTipComponent(() => mod.HelpTip);
    })
    .finally(() => {
      if (loadingHelpTip === request) loadingHelpTip = undefined;
    });
  loadingHelpTip = request;
}

function LazyHelpTip(props: { readonly topic: string; readonly children: JSX.Element }) {
  createEffect(() => {
    if (!helpTipComponent()) loadHelpTip();
  });
  return (
    <Show when={helpTipComponent()} fallback={<span class="rt-help-trigger" aria-hidden="true" />}>
      {(HelpTip) => {
        const Tip = HelpTip();
        return <Tip topic={props.topic}>{props.children}</Tip>;
      }}
    </Show>
  );
}

type FieldExtras = {
  label: string;
  /** Keep the label for assistive technology only, where neighboring controls already name the field. */
  hideLabel?: boolean | undefined;
  /** Extra class on the outer `.rt-field` container. */
  fieldClass?: string | undefined;
  /** Persistent guidance. Placeholders are examples, never instructions. */
  hint?: string | undefined;
  /** Says what is wrong and what to do. Presence marks the field invalid. */
  error?: string | undefined;
  /** Longer explanation, shown on demand beside the label (help in context). */
  help?: JSX.Element;
};

export type TextFieldProps = Omit<JSX.InputHTMLAttributes<HTMLInputElement>, "children"> &
  FieldExtras;

export function TextField(props: TextFieldProps) {
  const [local, rest] = splitProps(props, [
    "label",
    "hideLabel",
    "fieldClass",
    "hint",
    "error",
    "help",
    "id",
    "class",
    "aria-describedby",
    "aria-invalid",
    "value",
  ]);
  const field = useField(local);
  return (
    <div class={local.fieldClass ? `rt-field ${local.fieldClass}` : "rt-field"}>
      <Show
        when={!local.hideLabel}
        fallback={
          <label class="rt-sr-only" for={field.id()}>
            {local.label}
          </label>
        }
      >
        <FieldLabel
          for={field.id()}
          required={props.required}
          help={
            local.help ? <LazyHelpTip topic={local.label}>{local.help}</LazyHelpTip> : undefined
          }
        >
          {local.label}
        </FieldLabel>
      </Show>
      <input
        {...rest}
        id={field.id()}
        class={`rt-input ${local.class ?? ""}`}
        value={local.value}
        aria-invalid={field.invalid()}
        aria-describedby={field.describedBy()}
      />
      <FieldMessages
        hintId={field.hintId()}
        errorId={field.errorId()}
        hint={local.hint}
        error={local.error}
      />
    </div>
  );
}

export type TextAreaProps = Omit<JSX.TextareaHTMLAttributes<HTMLTextAreaElement>, "children"> &
  FieldExtras;

/** Multi-line text with the same label, hint, error and help contract as TextField. */
export function TextArea(props: TextAreaProps) {
  const [local, rest] = splitProps(props, [
    "label",
    "hideLabel",
    "fieldClass",
    "hint",
    "error",
    "help",
    "id",
    "class",
    "aria-describedby",
    "aria-invalid",
    "value",
  ]);
  const field = useField(local);
  return (
    <div class={local.fieldClass ? `rt-field ${local.fieldClass}` : "rt-field"}>
      <Show
        when={!local.hideLabel}
        fallback={
          <label class="rt-sr-only" for={field.id()}>
            {local.label}
          </label>
        }
      >
        <FieldLabel
          for={field.id()}
          required={props.required}
          help={
            local.help ? <LazyHelpTip topic={local.label}>{local.help}</LazyHelpTip> : undefined
          }
        >
          {local.label}
        </FieldLabel>
      </Show>
      <textarea
        {...rest}
        id={field.id()}
        class={`rt-input ${local.class ?? ""}`}
        value={local.value}
        aria-invalid={field.invalid()}
        aria-describedby={field.describedBy()}
      />
      <FieldMessages
        hintId={field.hintId()}
        errorId={field.errorId()}
        hint={local.hint}
        error={local.error}
      />
    </div>
  );
}
