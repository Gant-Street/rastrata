import { DateValue } from "../date-value";
import { listAccountLabel } from "../entries/display";
import { For, type JSX, onMount, Show } from "solid-js";
import { Button } from "../button";
import { Notice } from "../notice";
import { PageSkeleton } from "../skeleton";
import type { HistoryRow, ImportCommitData } from "./types";
import { words } from "./words";
import { shownName } from "./format";

/** What the import did, in the one sentence the person came for: how many transactions are waiting. The
 * For review link is a slot because the page owns the router. A result that is not known is said to be
 * unknown and offers to resume the original request: it is never shown as a success or a failure. */
export function ImportResult(props: {
  state: "done" | "uncertain";
  result?: ImportCommitData | undefined;
  /** The link to the Inbox, rendered by the page. */
  inboxLink?: JSX.Element;
  resuming?: boolean | undefined;
  onResume?: (() => void) | undefined;
  /** When more statements wait in the batch queue, offer a direct button to review the next file. */
  nextLabel?: string | undefined;
  onNext?: (() => void) | undefined;
  onAnother: () => void;
}) {
  const waiting = () => props.result?.waiting ?? 0;
  let heading: HTMLHeadingElement | undefined;
  // The person pressed Import and the form they were in is gone: focus goes to what replaced it.
  onMount(() => heading?.focus());
  return (
    <Show
      when={props.state === "done" && props.result}
      fallback={
        <Notice title={words.uncertainTitle} tone="review" role="alert">
          <p>{words.uncertainBody}</p>
          <div class="rt-imp-commit-actions">
            <Button
              label={words.resume}
              pending={props.resuming === true}
              pendingLabel={words.importing}
              onClick={() => props.onResume?.()}
            />
          </div>
        </Notice>
      }
    >
      <section class="rt-imp-result" aria-labelledby="rt-imp-result-title">
        <h2 id="rt-imp-result-title" ref={heading} tabindex={-1}>
          {words.resultTitle(waiting())}
        </h2>
        <dl class="rt-imp-facts">
          <div>
            <dt>{words.newLines}</dt>
            <dd>{props.result?.counts.new ?? 0}</dd>
          </div>
          <div>
            <dt>{words.alreadyImported}</dt>
            <dd>{(props.result?.counts.duplicate ?? 0) + (props.result?.counts.overlap ?? 0)}</dd>
          </div>
          <Show when={(props.result?.counts.excluded ?? 0) > 0}>
            <div>
              <dt>{words.keptOut}</dt>
              <dd>{props.result?.counts.excluded}</dd>
            </div>
          </Show>
        </dl>
        <div class="rt-imp-commit-actions">
          <Show when={props.onNext && props.nextLabel}>
            <Button
              label={props.nextLabel as string}
              variant="primary"
              onClick={() => props.onNext?.()}
            />
          </Show>
          {/* With nothing waiting there is nothing to review: the next thing is another file. */}
          <Show when={waiting() > 0}>{props.inboxLink}</Show>
          <Button
            label={words.importAnother}
            variant={waiting() > 0 || (props.onNext && props.nextLabel) ? "secondary" : "primary"}
            onClick={props.onAnother}
          />
        </div>
      </section>
    </Show>
  );
}

/** Recent imports, newest first, as a feed: what each import did in one sentence ("Imported 6 transactions from
 * Chase1234_Activity.csv into Chase Checking. 8 were already there."), its date in grey under it, and a small
 * square on a thin line joining one to the next. The page shows it only when there is one. */
export function ImportHistoryList(props: {
  rows: readonly HistoryRow[];
  state?: "ready" | "loading" | "error";
  /** Read the history again, after it could not be loaded. */
  onRetry?: (() => void) | undefined;
}) {
  return (
    <section class="rt-imp-history" aria-labelledby="rt-imp-history-title">
      <h2 id="rt-imp-history-title">{words.historyTitle}</h2>
      <Show when={props.state === "error"}>
        <Notice title={words.historyFailed} tone="error" role="alert">
          <Show when={props.onRetry}>
            {(retry) => (
              <Button variant="secondary" label={words.historyAgain} onClick={() => retry()()} />
            )}
          </Show>
        </Notice>
      </Show>
      <Show when={props.state === "loading"}>
        <PageSkeleton shape="rows" label="Loading recent imports…" />
      </Show>
      <Show when={props.rows.length > 0}>
        <ol class="rt-imp-history-list">
          <For each={props.rows}>
            {(row) => (
              <li>
                <span class="rt-imp-history-what">
                  {words.historyEvent({
                    fresh: row.counts.new,
                    file: row.file.name ? shownName(row.file.name) : "",
                    account: listAccountLabel(row.account.name, row.account.code),
                    already: row.counts.duplicate + row.counts.overlap,
                    skipped: row.counts.excluded,
                  })}
                </span>
                <span class="rt-imp-history-when">
                  <DateValue value={row.on} />
                </span>
              </li>
            )}
          </For>
        </ol>
      </Show>
    </section>
  );
}
