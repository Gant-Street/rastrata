import { Switch } from "@ark-ui/solid/switch";
import type { JSX } from "solid-js";

export interface SwitchFieldProps {
  checked: boolean;
  disabled?: boolean | undefined;
  onCheckedChange: (checked: boolean) => void;
  /** Visible and/or screen-reader label content rendered inside `Switch.Label`. */
  label: JSX.Element;
  class?: string | undefined;
  labelClass?: string | undefined;
}

/** Shared Ark UI toggle switch with keyboard support, focus ring, and `role="switch"` hidden input. */
export function SwitchField(props: SwitchFieldProps): JSX.Element {
  return (
    <Switch.Root
      class={props.class ? `rt-switch ${props.class}` : "rt-switch"}
      checked={props.checked}
      disabled={props.disabled ?? false}
      onCheckedChange={(detail) => props.onCheckedChange(detail.checked)}
    >
      <Switch.Control class="rt-switch-control">
        <Switch.Thumb class="rt-switch-thumb" />
      </Switch.Control>
      <Switch.Label
        class={props.labelClass ? `rt-switch-label ${props.labelClass}` : "rt-switch-label"}
      >
        {props.label}
      </Switch.Label>
      <Switch.HiddenInput role="switch" />
    </Switch.Root>
  );
}
