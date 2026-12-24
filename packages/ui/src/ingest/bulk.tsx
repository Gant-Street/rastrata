import { For, Show } from "solid-js";
import { Button } from "../button";
import { Notice } from "../notice";
import { Progress } from "../progress";
import { words } from "./words";
import type { InboxActionNote, InboxProgress } from "./types";

/** What can be done to the transactions that are selected. The parent works it out from their statuses
 * (or from the tab, when "all matching" is selected), so a button is only offered when it can apply. */
export interface BulkAbilities {
  readonly accept: boolean;
  readonly categorize: boolean;
  readonly exclude: boolean;
  readonly post: boolean;
  readonly restore: boolean;
}

/** "14 come from your rules and payees or match your books. [Accept 14]": the quick way through a first
 * import, above the list where it is seen, and the page's one main button. It acts on every suggestion a
 * rule, a payee's category or a match made in the list as it is filtered, not only on this page. A guess
 * learned from history is not counted: it waits on its own row. */
export function AcceptBar(props: { count: number; busy?: boolean; onAccept: () => void }) {
  return (
    <section class="rt-inbox-accept" aria-label={words.acceptAllLabel}>
      <p>{words.suggestionsReady(props.count)}</p>
      <Button
        size="sm"
        label={words.acceptAll(props.count)}
        disabled={props.busy ?? false}
        onClick={props.onAccept}
      />
    </section>
  );
}

/** The bar that appears when transactions are ticked. It says exactly how many an action will touch, and
 * offers to extend a page's selection to everything that matches the filter: the way a first import of
 * a thousand transactions is worked through, in a few steps and not a thousand clicks. */
export function InboxSelectionBar(props: {
  /** Transactions ticked on this page. */
  pageCount: number;
  /** Rows shown on this page. Selecting every match is offered once all of them are ticked. */
  pageRows?: number;
  /** Every transaction matching the filter. */
  matchingCount: number;
  allMatching: boolean;
  /** How many transactions are ready to post among the selection, for the Post button. */
  postCount: number;
  abilities: BulkAbilities;
  busy?: boolean;
  onSelectMatching: () => void;
  onClear: () => void;
  onAccept: () => void;
  onCategorize: () => void;
  onExclude: () => void;
  onPost: () => void;
  onRestore: () => void;
}) {
  const count = () => (props.allMatching ? props.matchingCount : props.pageCount);
  const offerMatching = () =>
    !props.allMatching &&
    props.pageCount >= (props.pageRows ?? props.pageCount) &&
    props.matchingCount > props.pageCount;
  return (
    <section class="rt-inbox-selection" aria-label={words.selectionLabel}>
      {/* What is ticked, with the ways to change the selection beside it as links: they change what is
          selected, not the transactions, so they are not among the buttons. */}
      <div class="rt-inbox-selection-head">
        <div class="rt-inbox-selection-said">
          <p class="rt-inbox-selection-text" role="status">
            {props.allMatching
              ? words.allMatching(props.matchingCount)
              : words.selectedPage(props.pageCount)}
          </p>
          <Show when={offerMatching()}>
            <button
              type="button"
              class="rt-inbox-link-button"
              disabled={props.busy ?? false}
              onClick={props.onSelectMatching}
            >
              {words.selectMatching(props.matchingCount)}
            </button>
          </Show>
        </div>
        <button
          type="button"
          class="rt-inbox-link-button rt-inbox-selection-clear"
          onClick={props.onClear}
        >
          {words.clearSelection}
        </button>
      </div>
      <div class="rt-inbox-selection-actions">
        <Show when={props.abilities.accept}>
          <Button
            size="sm"
            label={words.acceptSelected}
            disabled={props.busy ?? false}
            onClick={props.onAccept}
          />
        </Show>
        <Show when={props.abilities.categorize}>
          <Button
            size="sm"
            variant="secondary"
            label={words.categorizeMore}
            disabled={props.busy ?? false}
            onClick={props.onCategorize}
          />
        </Show>
        <Show when={props.abilities.post}>
          <Button
            size="sm"
            label={words.postReady(props.allMatching ? count() : props.postCount)}
            disabled={props.busy ?? false}
            onClick={props.onPost}
          />
        </Show>
        <Show when={props.abilities.exclude}>
          <Button
            size="sm"
            variant="secondary"
            label={words.excludeMore}
            disabled={props.busy ?? false}
            onClick={props.onExclude}
          />
        </Show>
        <Show when={props.abilities.restore}>
          <Button
            size="sm"
            variant="secondary"
            label={words.restore}
            disabled={props.busy ?? false}
            onClick={props.onRestore}
          />
        </Show>
      </div>
    </section>
  );
}

/** What an action did, in words, with the reason for every transaction it could not do. It stays until it
 * is dismissed, so a person can read it, and it never says more than the service confirmed. */
export function InboxNote(props: {
  note: InboxActionNote;
  onDismiss: () => void;
  /** Show just the transactions the action could not do, or (`showing`) every transaction again. */
  onShowFailed?: ((show: boolean) => void) | undefined;
  showing?: boolean | undefined;
}) {
  const problem = () => props.note.tone === "problem" || props.note.tone === "error";
  const failed = () => props.note.failed?.length ?? 0;
  return (
    <div class="rt-inbox-note">
      <Notice title={props.note.title} tone={props.note.tone} role={problem() ? "alert" : "status"}>
        <Show when={props.note.lines.length > 0}>
          <ul class="rt-inbox-note-lines">
            <For each={props.note.lines}>
              {(line) => (
                <li>
                  <bdi>{line}</bdi>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <div class="rt-inbox-note-actions">
          <Show when={props.onShowFailed && failed() > 0}>
            <Button
              size="sm"
              variant="secondary"
              label={props.showing ? words.results.showAll : words.results.showThese(failed())}
              onClick={() => props.onShowFailed?.(!props.showing)}
            />
          </Show>
          <Button size="sm" variant="quiet" label={words.close} onClick={props.onDismiss} />
        </div>
      </Notice>
    </div>
  );
}

/** A long action in steps. It says how far it has got and can be stopped between steps. */
export function InboxProgressBar(props: { progress: InboxProgress; onStop: () => void }) {
  return (
    <div class="rt-inbox-progress" role="status">
      <Progress
        label={words.progress(props.progress.label, props.progress.done, props.progress.total)}
        value={
          props.progress.total > 0
            ? Math.min(100, Math.floor((props.progress.done * 100) / props.progress.total))
            : null
        }
      />
      <Button size="sm" variant="secondary" label={words.stop} onClick={props.onStop} />
    </div>
  );
}

/** A write whose reply was lost. The original request is resumed, never replaced. */
export function InboxUncertain(props: { onResume: () => void; busy?: boolean }) {
  return (
    <Notice title={words.uncertainTitle} tone="attention" role="alert">
      <p>{words.uncertainBody}</p>
      <Button
        label={words.resume}
        pending={props.busy ?? false}
        pendingLabel={words.working}
        onClick={props.onResume}
      />
    </Notice>
  );
}
