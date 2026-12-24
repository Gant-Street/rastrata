import { Tooltip as ArkTooltip } from "@ark-ui/solid/tooltip";
import type { JSX } from "solid-js";
import { FloatingPortal } from "./portal";

type TriggerProps = (
  userProps?: JSX.ButtonHTMLAttributes<HTMLButtonElement>,
) => JSX.ButtonHTMLAttributes<HTMLButtonElement>;

/**
 * A short clarification on hover or focus. It never holds essential instructions (touch users
 * cannot hover); use HelpTip for anything a person must be able to read.
 *
 * The trigger is yours, so any button can have one:
 * `<Tooltip content="About posting">{(attrs) => <Button {...attrs()} iconOnly … />}</Tooltip>`
 */
export function Tooltip(props: {
  content: JSX.Element;
  openDelay?: number;
  children: (attrs: TriggerProps) => JSX.Element;
}) {
  return (
    <ArkTooltip.Root
      lazyMount
      unmountOnExit
      openDelay={props.openDelay ?? 150}
      positioning={{ strategy: "fixed", gutter: 6, flip: true }}
    >
      <ArkTooltip.Trigger asChild={(attrs) => props.children(attrs as unknown as TriggerProps)} />
      <FloatingPortal>
        <ArkTooltip.Positioner>
          <ArkTooltip.Content class="rt-tooltip rt-theme">{props.content}</ArkTooltip.Content>
        </ArkTooltip.Positioner>
      </FloatingPortal>
    </ArkTooltip.Root>
  );
}
