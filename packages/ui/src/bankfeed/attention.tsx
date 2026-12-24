import { For, Show } from "solid-js";
import { Notice } from "../notice";
import type { BankfeedAttentionView } from "./types";
import { words } from "./words";

/** What needs the owner, most important first, each a notice that says which bank and what to do. Nothing is said
 * while nothing needs them, and what the rows already ask (an account that is not read yet) is not said again above
 * them. SimpleFIN Bridge's own words are raw text from outside and stay in the command line (2026-11-28). */
export function BankfeedAttentionList(props: { items: readonly BankfeedAttentionView[] }) {
  const titleOf = (item: BankfeedAttentionView): string =>
    words.attentionTitles[item.code] ?? words.attentionFallback[item.severity];
  const shown = () => props.items.filter((item) => !words.askedOnRows.includes(item.code));
  return (
    <Show when={shown().length > 0}>
      <ul class="rt-bankfeed-attention" aria-label={words.attentionLabel}>
        <For each={shown()}>
          {(item) => (
            <li data-severity={item.severity}>
              <Notice
                title={titleOf(item)}
                tone={
                  item.severity === "error"
                    ? "error"
                    : item.severity === "warning"
                      ? "review"
                      : "info"
                }
              >
                <bdi>{item.message}</bdi>
              </Notice>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}
