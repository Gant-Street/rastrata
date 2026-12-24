import { Menu } from "@ark-ui/solid/menu";
import { For, Index, Show, type JSX } from "solid-js";
import { buttonAttrs } from "../button";
import { Check, ChevronDown } from "../icons";
import { FloatingPortal } from "../portal";

/** One way a report can be laid out, on or off. */
export interface ViewChoice {
  readonly id: string;
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (on: boolean) => void;
}

/** A group of mutually exclusive view choices (e.g., Total / By month / By quarter). */
export interface ViewRadioGroup {
  readonly id: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly items: readonly { readonly value: string; readonly label: string }[];
}

/** The report's View button: the ways the same figures can be laid out (total, by month, by quarter,
 * share of income, zero-balance accounts), using Ark's radio and checkbox menu items. Ark keeps the
 * keyboard (arrows, Enter, Escape) and puts focus back on the button; a selected choice has a tick
 * and says so to a screen reader. Choosing one closes the menu, so the report is what is looked at next. */
export function ViewMenu(props: {
  /** The button's visible name: "View". */
  label: string;
  radioGroups?: readonly ViewRadioGroup[] | undefined;
  choices: readonly ViewChoice[];
  disabled?: boolean | undefined;
}): JSX.Element {
  const hasRadios = () => (props.radioGroups?.length ?? 0) > 0;
  return (
    <Menu.Root
      // Keep the small menu mounted (hidden when closed) so Zag's highlightFirstItem and
      // trackInteractOutside resolve in a microtask instead of an animation frame.
      positioning={{ strategy: "fixed", placement: "bottom-end", gutter: 6, flip: true }}
    >
      <Menu.Trigger {...buttonAttrs({ variant: "secondary" })} disabled={props.disabled ?? false}>
        {props.label}
        <ChevronDown aria-hidden="true" class="rt-export-chevron" />
      </Menu.Trigger>
      <FloatingPortal>
        <Menu.Positioner>
          <Menu.Content class="rt-popup rt-view-menu">
            <For each={props.radioGroups ?? []}>
              {(group) => (
                <Menu.RadioItemGroup
                  value={group.value}
                  onValueChange={(details) => group.onChange(details.value)}
                >
                  <Index each={group.items}>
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
              )}
            </For>
            <Show when={hasRadios() && props.choices.length > 0}>
              <Menu.Separator class="rt-view-sep" />
            </Show>
            <Index each={props.choices}>
              {(choice) => (
                <Menu.CheckboxItem
                  class="rt-item"
                  value={choice().id}
                  checked={choice().checked}
                  onCheckedChange={(on) => choice().onChange(on)}
                >
                  <Menu.ItemText>{choice().label}</Menu.ItemText>
                  <Menu.ItemIndicator class="rt-view-tick">
                    <Check aria-hidden="true" />
                  </Menu.ItemIndicator>
                </Menu.CheckboxItem>
              )}
            </Index>
          </Menu.Content>
        </Menu.Positioner>
      </FloatingPortal>
    </Menu.Root>
  );
}
