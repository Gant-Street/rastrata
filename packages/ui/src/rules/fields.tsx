import { createMemo, type JSX } from "solid-js";
import { SelectField } from "../select-field";
import { TextField } from "../text-field";
import type { RuleOption } from "./types";

type Common = {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  id?: string | undefined;
  disabled?: boolean | undefined;
  required?: boolean | undefined;
  /** Keep the label for assistive technology but not on the page, for a control whose neighbours
   * already say what it is (the "how" of a condition). */
  hideLabel?: boolean | undefined;
};

/** Options without a group first, then each group in the order it first appears. */
function ordered(options: readonly RuleOption[]): RuleOption[] {
  const names: string[] = [];
  for (const option of options)
    if (option.group !== undefined && !names.includes(option.group)) names.push(option.group);
  return [
    ...options.filter((option) => option.group === undefined),
    ...names.flatMap((name) => options.filter((option) => option.group === name)),
  ];
}

/** One from a short list inside a dense form, as the kit's select. It has the same label, hint and error
 * contract as the other fields: an error marks it invalid, says what is wrong beside it and is read out with
 * the control. */
export function RuleSelect(
  props: Common & {
    value: string;
    options: readonly RuleOption[];
    onChange: (value: string) => void;
    /** A first, empty choice that says what to do ("Choose an account"). */
    placeholder?: string | undefined;
  },
): JSX.Element {
  const items = createMemo(() => [
    ...(props.placeholder !== undefined ? [{ value: "", label: props.placeholder }] : []),
    ...ordered(props.options),
  ]);
  return (
    <SelectField
      class="rt-rules-field"
      label={props.label}
      hideLabel={props.hideLabel}
      hint={props.hint}
      error={props.error}
      id={props.id}
      disabled={props.disabled}
      required={props.required}
      value={props.value}
      items={items()}
      onChange={props.onChange}
    />
  );
}

/** A labelled text box that delegates to the shared `TextField` and can hide its visual label.
 * Everything typed is data: it is held as text and never interpreted. */
export function RuleInput(
  props: Common & {
    value: string;
    onInput: (value: string) => void;
    placeholder?: string | undefined;
    maxLength?: number | undefined;
    inputMode?: "decimal" | "text" | undefined;
    type?: "text" | "number" | undefined;
    min?: number | undefined;
    max?: number | undefined;
    autocomplete?: "off" | undefined;
    /** Enter does this instead of submitting the form the box sits in. */
    onEnter?: (() => void) | undefined;
  },
): JSX.Element {
  return (
    <TextField
      fieldClass="rt-rules-field"
      label={props.label}
      hideLabel={props.hideLabel}
      hint={props.hint}
      error={props.error}
      {...(props.id !== undefined ? { id: props.id } : {})}
      type={props.type ?? "text"}
      value={props.value}
      disabled={props.disabled ?? false}
      required={props.required ?? false}
      autocomplete={props.autocomplete ?? "off"}
      {...(props.placeholder !== undefined ? { placeholder: props.placeholder } : {})}
      {...(props.maxLength !== undefined ? { maxLength: props.maxLength } : {})}
      {...(props.inputMode !== undefined ? { inputMode: props.inputMode } : {})}
      {...(props.min !== undefined ? { min: props.min } : {})}
      {...(props.max !== undefined ? { max: props.max } : {})}
      onInput={(event) => props.onInput(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !props.onEnter) return;
        event.preventDefault();
        props.onEnter();
      }}
    />
  );
}
