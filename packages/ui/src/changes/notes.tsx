import { For, Show } from "solid-js";
import { Notice } from "../notice";
import type { ChangeListView, SourceView } from "./types";
import { words } from "./words";

/** The parts of the list that could not be read, with the reason for each, above the list: a short list
 * must never be mistaken for a quiet one. */
export function UnreadNotice(props: { sources: readonly SourceView[] }) {
  return (
    <Notice title={words.unreadTitle} tone="attention">
      <p>{words.unreadBody}</p>
      <ul class="rt-changes-unread">
        <For each={props.sources}>
          {(source) => (
            <li>
              <strong>{source.reason === null ? source.title : `${source.title}:`}</strong>{" "}
              <Show when={source.reason}>{(reason) => <bdi>{reason()}</bdi>}</Show>
            </li>
          )}
        </For>
      </ul>
    </Notice>
  );
}

/** What was left out for this sign-in (one quiet line each). Renders nothing when the full list was visible. */
export function ChangesNotes(props: { list: ChangeListView; timeZone?: string | undefined }) {
  const withheld = () =>
    props.list.sources.flatMap((source) => (source.withheld ? [source.withheld] : []));
  return (
    <Show when={withheld().length > 0}>
      <div class="rt-changes-notes">
        <For each={withheld()}>{(line) => <p class="rt-description">{line}</p>}</For>
      </div>
    </Show>
  );
}
