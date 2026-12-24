import { Menu } from "@ark-ui/solid/menu";
import { Index, type JSX } from "solid-js";
import { buttonAttrs } from "../button";
import { Check, ChevronDown } from "../icons";
import { useUi } from "../locale";
import { FloatingPortal } from "../portal";
import type { CompareChoice } from "./period";

/** The report's Compare menu button: reads "Compare" when no comparison is active (never a form
 * field showing "None"), and names the active comparison when chosen. Hidden completely on views
 * where a comparison does not apply (By month, By quarter, Trial balance, General ledger). */
export function CompareMenu(props: {
  value: CompareChoice;
  onChange: (value: CompareChoice) => void;
  /** The comparisons these dates have something to read for. Default: both. */
  offered?: readonly CompareChoice[] | undefined;
  disabled?: boolean | undefined;
}): JSX.Element {
  const ui = useUi();
  const c = () => ui.messages.reports.compare;
  const items = () =>
    [
      { value: "none" as const, label: c().none },
      { value: "previousPeriod" as const, label: c().previousPeriod },
      { value: "previousYear" as const, label: c().previousYear },
    ].filter(
      (item) =>
        item.value === "none" ||
        item.value === props.value ||
        (props.offered ?? ["previousPeriod", "previousYear"]).includes(item.value),
    );
  const triggerLabel = () => {
    if (props.value === "previousPeriod") return c().previousPeriod;
    if (props.value === "previousYear") return c().previousYear;
    return c().label;
  };
  const ariaLabel = () => (props.value === "none" ? undefined : `${c().label}: ${triggerLabel()}`);
  return (
    <Menu.Root
      // Keep the small menu mounted (hidden when closed) so Zag's highlightFirstItem and
      // trackInteractOutside resolve in a microtask instead of an animation frame.
      positioning={{ strategy: "fixed", placement: "bottom-start", gutter: 6, flip: true }}
    >
      <Menu.Trigger
        {...buttonAttrs({ variant: "secondary" })}
        disabled={props.disabled ?? false}
        data-value={props.value}
        data-compare=""
        aria-label={ariaLabel()}
      >
        {triggerLabel()}
        <ChevronDown aria-hidden="true" class="rt-export-chevron" />
      </Menu.Trigger>
      <FloatingPortal>
        <Menu.Positioner>
          <Menu.Content class="rt-popup rt-view-menu">
            <Menu.RadioItemGroup
              value={props.value}
              onValueChange={(details) => props.onChange(details.value as CompareChoice)}
            >
              <Index each={items()}>
                {(item) => (
                  <Menu.RadioItem class="rt-item" value={item().value}>
                    <Menu.ItemText>{item().label}</Menu.ItemText>
                    <Menu.ItemIndicator class="rt-view-tick">
                      <Check aria-hidden="true" />
                    </Menu.ItemIndicator>
                  </Menu.RadioItem>
                )}
              </Index>
            </Menu.RadioItemGroup>
          </Menu.Content>
        </Menu.Positioner>
      </FloatingPortal>
    </Menu.Root>
  );
}
