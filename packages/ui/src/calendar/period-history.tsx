import { createSignal, For, Show } from "solid-js";
import { Button } from "../button";
import { formatInstant } from "../format";
import type { HistoryEntry } from "./types";

const PAGE = 25;

/** Every close and reopening the book has recorded, newest first: which period, when, and why. A reopening
 * names the later months it left needing a close again. It is a record to look
 * something up in, under its heading with its count ("Change history (10)"). Long histories show a
 * page at a time, so a book with years of closes stays quick and short. */
export function PeriodHistory(props: { entries: readonly HistoryEntry[] }) {
  return (
    <Show when={props.entries.length > 0}>
      <section aria-label={history.label} class="rt-cal-history">
        <h3 class="rt-cal-history-title">{history.title(props.entries.length)}</h3>
        <PeriodHistoryList entries={props.entries} />
      </section>
    </Show>
  );
}

/** The list itself, for a page that sets it under a heading or a view of its own. */
export function PeriodHistoryList(props: { entries: readonly HistoryEntry[] }) {
  const [shown, setShown] = createSignal(PAGE);
  return (
    <Show when={props.entries.length > 0}>
      <div class="rt-cal-history-list">
        <ol aria-label={history.label}>
          <For each={props.entries.slice(0, shown())}>
            {(entry) => (
              <li>
                {entry.kind === "close" ? history.closed : history.reopened}{" "}
                <bdi>{entry.periodLabel}</bdi> {history.onWord}{" "}
                <bdi>{formatInstant(entry.recordedAt)}</bdi>.
                <Show when={entry.reason}>
                  <small>
                    {history.reason} <bdi>{entry.reason}</bdi>
                  </small>
                </Show>
                <Show when={entry.superseded.length > 0}>
                  <small>
                    <bdi>{history.superseded(entry.superseded)}</bdi>
                  </small>
                </Show>
              </li>
            )}
          </For>
        </ol>
        <Show when={props.entries.length > shown()}>
          <Button
            label={history.more(props.entries.length - shown())}
            variant="quiet"
            onClick={() => setShown((count) => count + PAGE)}
          />
        </Show>
      </div>
    </Show>
  );
}

/** "April 2028", "April 2028 and May 2028", "April 2028, May 2028 and June 2028". */
const joined = (names: readonly string[]): string =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const history = {
  label: "Period change history",
  title: (count: number) => `Change history (${count})`,
  closed: "Closed",
  reopened: "Reopened",
  onWord: "on",
  reason: "Reason:",
  /** The later closes a reopening undid, named. */
  superseded: (names: readonly string[]) => `So ${joined(names)} needed closing again.`,
  more: (count: number) =>
    `Show ${Math.min(count, PAGE)} older ${count === 1 ? "change" : "changes"}`,
} as const;
