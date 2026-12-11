import { createUniqueId, For, Show } from "solid-js";
import { Button } from "../button";
import { TriangleAlert } from "../icons";
import { CopyValue } from "../kit/details";
import { Notice } from "../notice";
import { PageSkeleton } from "../skeleton";
import { backupHealth } from "./health";
import { words } from "./words";
import type { SafetyClock, SafetyStatusView, SafetyTone, WarningView } from "./types";

export type SummaryState = "loading" | "error" | "unavailable" | "no-book" | "ready";

/** The worst tone among the warnings. */
export function overallTone(warnings: readonly WarningView[]): SafetyTone {
  if (warnings.some((warning) => warning.tone === "error")) return "error";
  if (warnings.some((warning) => warning.tone === "review")) return "review";
  return "info";
}

const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/**
 * Whether the books are safe right now, as Time Machine says it: one block with the last backup and whether it
 * passed its check, when the next one runs, and where backups go. Backups run in the background, so the block
 * says that they do and asks for something only when something is wrong: then its rule turns orange (something to
 * do) or red (something failed) and each thing is a line with a cell, in the page's own words. Never a stale
 * answer: while loading it says it is checking, and a failed read says so and offers to try again.
 */
export function BackupSummary(props: {
  state: SummaryState;
  status?: SafetyStatusView | undefined;
  clock: SafetyClock;
  /** A job is running: the block's own button waits. */
  busy?: boolean | undefined;
  /** This page is checking a backup: the block's button shows it. */
  checking?: boolean | undefined;
  onRetry?: () => void;
  onVerify?: () => void;
}) {
  const titleId = createUniqueId();
  return (
    <Show
      when={props.state === "ready" && props.status}
      fallback={
        <Show
          when={props.state === "loading"}
          fallback={
            <Show
              when={props.state === "error"}
              fallback={
                <Notice
                  title={props.state === "no-book" ? words.needsBook : words.unavailable}
                  role="status"
                >
                  {props.state === "no-book" ? words.needsBookBody : words.unavailableBody}
                </Notice>
              }
            >
              <Notice title={words.statusFailed} tone="error" role="alert">
                <p>{words.statusFailedBody}</p>
                <Button label={words.retry} variant="secondary" onClick={() => props.onRetry?.()} />
              </Notice>
            </Show>
          }
        >
          <PageSkeleton shape="statement" label={words.statusLoading} />
        </Show>
      }
    >
      {(status) => {
        const health = () => backupHealth(status(), props.clock);
        return (
          <section class="rt-safe-status" data-tone={health().tone} aria-labelledby={titleId}>
            <div class="rt-safe-status-head">
              <h2 id={titleId}>
                <Show when={health().tone === "problem"}>
                  <TriangleAlert class="rt-safe-summary-icon" aria-hidden="true" />
                </Show>
                {health().headline}
              </h2>
              <Show when={health().schedule}>{(line) => <p>{line()}</p>}</Show>
            </div>
            <Show when={health().lines.length > 0}>
              <ul class="rt-safe-lines">
                <For each={health().lines}>
                  {(line) => (
                    <li data-tone={line.tone}>
                      <span class="rt-cell" data-tone={line.tone} aria-hidden="true" />
                      <p>{line.text}</p>
                      <Show when={line.action === "verify"}>
                        <Button
                          size="sm"
                          variant="secondary"
                          label={words.checkNow}
                          pending={props.checking === true}
                          pendingLabel={words.checking}
                          disabled={props.busy === true && props.checking !== true}
                          onClick={() => props.onVerify?.()}
                        />
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <dl class="rt-facts">
              <div class="rt-fact">
                <dt>{words.lastBackup}</dt>
                <dd>
                  <Show when={health().last} fallback={words.none}>
                    {(last) => (
                      <>
                        <span>{capital(last().when)}</span>
                        <small>
                          {last().exact}. {last().check}
                        </small>
                      </>
                    )}
                  </Show>
                </dd>
              </div>
              <Show when={health().next}>
                {(next) => (
                  <div class="rt-fact">
                    <dt>{words.nextBackup}</dt>
                    <dd>{capital(next())}</dd>
                  </div>
                )}
              </Show>
              <div class="rt-fact" data-action="">
                <dt>{words.folder}</dt>
                <dd>
                  <bdi class="rt-safe-path">{status().directory}</bdi>
                  <Show when={health().sameDisk}>
                    <small>{words.sameDisk}</small>
                  </Show>
                </dd>
                <dd class="rt-fact-action">
                  <CopyValue value={status().directory} label="folder" />
                </dd>
              </div>
            </dl>
          </section>
        );
      }}
    </Show>
  );
}
