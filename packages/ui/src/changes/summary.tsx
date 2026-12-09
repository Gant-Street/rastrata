import { For, type JSX, Show } from "solid-js";
import { Button } from "../button";
import { formatDate } from "../format";
import { changesInWindow, isCaller, labelMentionsAgent, makerName, whoValue } from "./logic";
import type { ChangeListView, MakerView } from "./types";
import { words } from "./words";

/** Compact summary & clickable actor filter strip inside the unified Activity sheet. */
export function ChangesSummary(props: {
  list: ChangeListView;
  timeZone?: string | undefined;
  selectedWho?: string | undefined;
  filtered?: boolean | undefined;
  onSelectWho?: ((who: string) => void) | undefined;
  onClear?: (() => void) | undefined;
  /** Optional inline review notice or status rendered beneath the strip. */
  footer?: JSX.Element;
}) {
  const all = () => changesInWindow(props.list);
  const since = () => {
    const window = props.list.window;
    const review = props.list.lastReview;
    // Format the last-review date in the viewer's timezone so it matches the header timestamp.
    if (review && window.sinceAt === review.upToAt && window.until === null) {
      const localDay = formatDate(review.at, { timeZone: props.timeZone });
      return words.sinceSentence(`last review (${localDay})`);
    }
    const start = words.sinceSentence(window.since);
    return window.until === null ? start : `${start}, ${words.untilSentence(window.until)}`;
  };
  // Count every actor so counts add up to the window total; group unattributed entries under System.
  const visibleActors = () => {
    const named = props.list.actors.filter((maker) => maker.by.kind !== "unknown");
    const system = props.list.actors
      .filter((maker) => maker.by.kind === "unknown")
      .reduce((sum, maker) => sum + maker.count, 0);
    return system > 0
      ? [...named, { by: { kind: "unknown" as const, label: "" }, count: system }]
      : named;
  };
  const makerLabel = (maker: MakerView) =>
    maker.kind === "unknown" ? words.makerSystem : makerName(maker, props.list.caller);
  const showAgentTag = (maker: MakerView) =>
    maker.kind === "agent" &&
    !isCaller(maker, props.list.caller) &&
    !labelMentionsAgent(maker.label);

  return (
    <div class="rt-changes-summary" data-facts>
      <div class="rt-changes-summary-row">
        <div class="rt-changes-headline" aria-live="polite" aria-atomic="true">
          <span class="rt-changes-count">{words.changesShown(props.list.count, all())}</span>
          <span class="rt-changes-since">{since()}</span>
          <Show when={props.filtered && props.onClear}>
            {(clear) => (
              <Button
                type="button"
                label={words.clear}
                variant="quiet"
                size="sm"
                onClick={() => clear()()}
              />
            )}
          </Show>
        </div>
        <Show when={visibleActors().length > 0}>
          <ul class="rt-changes-makers" aria-label={words.makersLabel}>
            <For each={visibleActors()}>
              {(maker) => {
                const value = whoValue(maker.by);
                const active = () => props.selectedWho === value;
                return (
                  <li>
                    <button
                      type="button"
                      class="rt-changes-maker"
                      data-maker={maker.by.kind}
                      data-active={active() ? "" : undefined}
                      aria-pressed={active()}
                      onClick={() => props.onSelectWho?.(active() ? "" : value)}
                    >
                      <bdi>{makerLabel(maker.by)}</bdi>
                      <Show when={showAgentTag(maker.by)}>
                        <span class="rt-changes-maker-role">{words.agentRole}</span>
                      </Show>
                      <span class="rt-changes-maker-count">{maker.count}</span>
                      <span class="rt-sr-only"> {words.changesNoun(maker.count)}</span>
                    </button>
                  </li>
                );
              }}
            </For>
          </ul>
        </Show>
      </div>
      {props.footer}
    </div>
  );
}
