import { Popover } from "@ark-ui/solid/popover";
import type { JSX } from "solid-js";
import { buttonAttrs } from "../button";
import { Info } from "../icons";
import { FloatingPortal } from "../portal";

/** A rule's figures, or the figures behind the page's one line, in a small floating panel: the row or the
 * line stays one line tall, and the numbers are a click (or Enter) away. The trigger is the figure itself
 * when it has words ("24 matches"), or a quiet info button beside a figure that already says them. */
export function FactsPopover(props: {
  /** The trigger's visible words; without them it is an info icon. */
  text?: JSX.Element;
  /** The trigger's name for assistive technology, where the words alone do not say what it opens. */
  label: string;
  /** The panel's heading. */
  title: string;
  children: JSX.Element;
}) {
  return (
    <Popover.Root
      lazyMount
      unmountOnExit
      positioning={{ strategy: "fixed", placement: "bottom-end", gutter: 6, flip: true }}
    >
      <Popover.Trigger
        {...buttonAttrs({ variant: "quiet", size: "sm", iconOnly: props.text === undefined })}
        aria-label={props.label}
      >
        {props.text ?? <Info aria-hidden="true" />}
      </Popover.Trigger>
      <FloatingPortal>
        <Popover.Positioner>
          <Popover.Content class="rt-popup rt-help rt-theme rt-rules-facts-pop">
            <Popover.Title class="rt-help-title">{props.title}</Popover.Title>
            <div class="rt-help-body">{props.children}</div>
          </Popover.Content>
        </Popover.Positioner>
      </FloatingPortal>
    </Popover.Root>
  );
}
