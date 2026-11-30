import { For, type JSX, Show } from "solid-js";
import { Button } from "../button";
import { formatInstant } from "../format";
import { changesInWindow, isCaller, makerName } from "./logic";
import type { ChangeListView, MakerView } from "./types";
import { words } from "./words";

/** How many changes there are, since when, who made them, and actions (Refresh + optional review controls)
 * in one compact band above the activity list. */
export function ChangesSummary(props: {
  list: ChangeListView;
  timeZone?: string | undefined;
  /** A newer list is being read. */
  busy?: boolean | undefined;
  onReload: () => void;
  /** Primary review action placed alongside Refresh. */
  action?: JSX.Element;
  /** Optional status or explanation rendered beneath the summary row inside the same card. */
  footer?: JSX.Element;
}) {
  const all = () => changesInWindow(props.list);
  const since = () => {
    const window = props.list.window;
    const start = words.sinceSentence(window.since);
    return window.until === null ? start : `${start}, ${words.untilSentence(window.until)}`;
  };
  // Every maker is counted, so the counts add up to the total: the changes no one is named on are one
  // "System" count at the end, never dropped.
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
  const who = (maker: MakerView) =>
    isCaller(maker, props.list.caller) ? words.you : makerName(maker);
  return (
    <div class="rt-changes-summary" data-facts>
      <div class="rt-changes-summary-top">
        <div class="rt-changes-headline" aria-live="polite" aria-atomic="true">
          <h2 class="rt-changes-count">{words.changesShown(props.list.count, all())}</h2>
          <p class="rt-changes-since">{since()}</p>
          <Show when={props.list.lastReview}>
            {(review) => (
              <p class="rt-changes-lastlook">
                {words.lastLook(
                  formatInstant(review().at, { timeZone: props.timeZone }),
                  who(review().by),
                )}
              </p>
            )}
          </Show>
        </div>
        <div class="rt-changes-actions">
          <Button
            type="button"
            label={words.readAgain}
            pendingLabel={words.refreshing}
            variant="quiet"
            size="sm"
            pending={props.busy === true}
            onClick={() => props.onReload()}
          />
          {props.action}
        </div>
      </div>
      <Show when={visibleActors().length > 0}>
        <ul class="rt-changes-makers" aria-label={words.makersLabel}>
          <For each={visibleActors()}>
            {(maker) => (
              <li class="rt-changes-maker" data-maker={maker.by.kind}>
                <bdi>{makerLabel(maker.by)}</bdi>
                <span class="rt-changes-maker-count">{maker.count}</span>
                <span class="rt-sr-only"> {words.changesNoun(maker.count)}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      {props.footer}
    </div>
  );
}
