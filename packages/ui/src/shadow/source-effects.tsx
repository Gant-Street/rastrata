// biome-ignore-all lint/a11y/noRedundantRoles: on a phone each row is laid out as a block, and a table whose elements are not laid out as a table stops being read as one in Safari and older Chromium; the roles are said outright to keep it one
import { For, Show } from "solid-js";
import type { SourceView } from "./types";
import { words } from "./words";
import { DateValue } from "../date-value";
import { formatCount } from "../format";
import { scrollEdges } from "../scroll-edges";

/** Where each statement source of the books starts, once the start date can no longer move, and how many earlier
 * transactions it set aside. A row is named by the account it feeds, and by where its statements come from when
 * one account has more than one source; a file not linked to an account says so. Every figure comes from the
 * service. With no source there is nothing to show, and the section is not rendered at all.
 *
 * `current` is kept for the screens that still pass it: the table always shows where each source starts now. */
export function SourceEffects(props: {
  sources: readonly SourceView[];
  busy?: boolean;
  current?: boolean | undefined;
  /** How a source's account is named on this page, so the table says it as the rest of the page does. */
  labelOf?: ((source: SourceView) => string | null) | undefined;
}) {
  const label = (source: SourceView) => props.labelOf?.(source) ?? source.account;
  const shared = (source: SourceView) =>
    label(source) !== null &&
    props.sources.filter((other) => label(other) === label(source)).length > 1;
  return (
    <Show when={props.sources.length > 0}>
      <div class="rt-shadow-sources">
        <h3>{words.sourcesCaption}</h3>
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
          {/* On a phone each source is two rows that pair up (shadow.css): its account with the start date at the
              right, then where its statements come from in grey with how many were set aside at the right. The
              roles are said outright because the table is then not laid out as one. */}
          <table class="rt-table rt-shadow-stack" role="table">
            <caption class="rt-sr-only">{words.sourcesCaption}</caption>
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">
                  {words.account}
                </th>
                <th scope="col" role="columnheader">
                  {words.startsAfter}
                </th>
                <th scope="col" role="columnheader" class="rt-number">
                  {words.setAside}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <For each={props.sources}>
                {(source) => (
                  <tr role="row">
                    <th scope="row" role="rowheader" data-full="">
                      <Show when={label(source)} fallback={words.notLinked}>
                        {(account) => <bdi>{account()}</bdi>}
                      </Show>
                      <Show when={shared(source)}>
                        <small class="rt-shadow-source-kind">
                          {words.provider(source.provider)}
                        </small>
                      </Show>
                    </th>
                    <td role="cell" class="rt-shadow-nowrap" data-label={words.startsAfter}>
                      <Show when={source.startOn} fallback={words.notSet}>
                        {(on) => <DateValue value={on()} />}
                      </Show>
                    </td>
                    <td
                      role="cell"
                      class="rt-number rt-shadow-source-aside"
                      data-label={words.setAside}
                    >
                      {formatCount(source.excluded)}
                      <span class="rt-shadow-source-aside-word">{words.setAsideAfter}</span>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </section>
      </div>
    </Show>
  );
}
