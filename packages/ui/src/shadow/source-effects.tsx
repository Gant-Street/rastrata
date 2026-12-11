// biome-ignore-all lint/a11y/noRedundantRoles: on a phone each row is laid out as a block, and a table whose elements are not laid out as a table stops being read as one in Safari and older Chromium; the roles are said outright to keep it one
import { For, Show } from "solid-js";
import type { SourceView } from "./types";
import { words } from "./words";
import { DateValue } from "../date-value";
import { scrollEdges } from "../scroll-edges";

/** What a source's row says will happen: the action in words, then what it does to lines. */
function effect(source: SourceView): string[] {
  const parts: string[] = [words.actions[source.action]];
  if (source.wouldExclude > 0) parts.push(words.wouldExclude(source.wouldExclude));
  if (source.wouldRestore > 0) parts.push(words.wouldRestore(source.wouldRestore));
  if (source.excluded > 0 && source.action === "unchanged")
    parts.push(words.alreadyExcluded(source.excluded));
  return parts;
}

/** Where each statement source of the Inbox starts, and where it would start with the cutover date
 * given. Every figure comes from the service; a source the lane never touches (Stripe) says so.
 * `current` is for a date that can no longer move: it shows where each source starts and how many
 * lines are set aside, with nothing about what a change would do. With no source there is nothing
 * to show, and the section is not rendered at all: the step's own sentence covers that case. */
export function SourceEffects(props: {
  sources: readonly SourceView[];
  busy?: boolean;
  current?: boolean | undefined;
}) {
  return (
    <Show when={props.sources.length > 0}>
      <section class="rt-shadow-sources" aria-labelledby="rt-shadow-sources-title">
        <h3 id="rt-shadow-sources-title">{words.sourcesCaption}</h3>
        <Show when={props.busy}>
          <p role="status" class="rt-hint">
            {words.previewing}
          </p>
        </Show>
        <section
          class="rt-table-scroll"
          tabindex="0"
          aria-label={words.sourcesCaption}
          ref={scrollEdges}
        >
          {/* On a phone each source is a block (shadow.css): its name, then each date as a label and a value,
              then what happens. The roles are said outright because the table is then not laid out as one. */}
          <table class="rt-table rt-shadow-stack" role="table">
            <caption class="rt-sr-only">{words.sourcesCaption}</caption>
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">
                  {words.source}
                </th>
                <th scope="col" role="columnheader">
                  {props.current ? words.startsAfter : words.startsNow}
                </th>
                <Show
                  when={!props.current}
                  fallback={
                    <th scope="col" role="columnheader">
                      {words.setAside}
                    </th>
                  }
                >
                  <th scope="col" role="columnheader">
                    {words.startsAfter}
                  </th>
                  <th scope="col" role="columnheader">
                    {words.whatHappens}
                  </th>
                </Show>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <For each={props.sources}>
                {(source) => (
                  <tr role="row">
                    <th scope="row" role="rowheader" data-full="">
                      <bdi title={source.accountKey}>{source.account ?? source.accountKey}</bdi>
                    </th>
                    <td
                      role="cell"
                      class="rt-shadow-nowrap"
                      data-label={props.current ? words.startsAfter : words.startsNow}
                    >
                      <Show when={source.startOn} fallback={words.notSet}>
                        {(on) => <DateValue value={on()} />}
                      </Show>
                    </td>
                    <Show
                      when={!props.current}
                      fallback={
                        <td role="cell" data-label={words.setAside}>
                          {source.excluded > 0
                            ? words.alreadyExcluded(source.excluded)
                            : words.noneSetAside}
                        </td>
                      }
                    >
                      <td role="cell" class="rt-shadow-nowrap" data-label={words.startsAfter}>
                        <Show when={source.after} fallback="—">
                          {(on) => <DateValue value={on()} />}
                        </Show>
                      </td>
                      <td role="cell" data-full="">
                        <For each={effect(source)}>
                          {(part) => <p class="rt-shadow-effect">{part}</p>}
                        </For>
                        <Show when={source.note}>
                          <p class="rt-hint">
                            <bdi>{source.note}</bdi>
                          </p>
                        </Show>
                      </td>
                    </Show>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </section>
      </section>
    </Show>
  );
}
