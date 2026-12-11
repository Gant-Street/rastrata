import { Tabs as ArkTabs } from "@ark-ui/solid/tabs";
import { createEffect, For, type JSX, on, onMount, Show } from "solid-js";
import { formatCount } from "./format";
import { revealSelected, scrollEdges } from "./scroll-edges";

export type TabItem = {
  value: string;
  label: string;
  content: JSX.Element;
  disabled?: boolean;
  /** How many things the tab holds, set after its label as a small figure ("Closed months 9"), as every tab count is. */
  count?: number;
};

/** Arrow keys move between related views of the same thing. Tabs are not primary navigation. On a phone a row of
 * tabs wider than the screen scrolls sideways, fades at the edge that has more, and keeps the selected tab in view. */
export function Tabs(props: {
  items: readonly TabItem[];
  /** Names the tab list for assistive technology. */
  label?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
}) {
  let list: HTMLDivElement | undefined;
  const reveal = () => requestAnimationFrame(() => revealSelected(list));
  onMount(() => {
    reveal();
    void document.fonts?.ready.then(reveal);
  });
  // A tab chosen from outside (an address, a button elsewhere on the page) is brought into view too.
  createEffect(on(() => props.value, reveal, { defer: true }));
  return (
    <ArkTabs.Root
      class="rt-tabs"
      {...(props.value !== undefined ? { value: props.value } : {})}
      defaultValue={props.defaultValue ?? props.items[0]?.value ?? ""}
      onValueChange={(detail) => {
        props.onChange?.(detail.value);
        reveal();
      }}
    >
      <ArkTabs.List
        aria-label={props.label}
        ref={(element: HTMLDivElement) => {
          list = element;
          scrollEdges(element);
        }}
      >
        <For each={props.items}>
          {(item) => (
            <ArkTabs.Trigger value={item.value} disabled={item.disabled ?? false}>
              {item.label}
              <Show when={item.count !== undefined}>
                {" "}
                <span class="rt-tab-count">{formatCount(item.count ?? 0)}</span>
              </Show>
            </ArkTabs.Trigger>
          )}
        </For>
        <ArkTabs.Indicator />
      </ArkTabs.List>
      <For each={props.items}>
        {(item) => <ArkTabs.Content value={item.value}>{item.content}</ArkTabs.Content>}
      </For>
    </ArkTabs.Root>
  );
}
