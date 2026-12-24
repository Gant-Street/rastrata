import { Show } from "solid-js";
import { Button } from "../button";
import { Notice } from "../notice";
import type { BankfeedPauseView, BankfeedRunView, BankfeedSyncState } from "./types";
import { words } from "./words";

/** What the latest sync means for the person, and only when it means something: it is running, it did not finish, its
 * reply was lost, or it is paused. Sync now, beside the title, is the way to try again; a lost reply is resumed instead,
 * so Sync now is not offered while one waits. Transactions it set aside are said once, with what needs you. A sync that worked says nothing here: each bank's
 * dateline says when it was read and each row what waits for review, as Banks and cards does. A lost reply is "not
 * known; resume", never a failure or a silent retry, and only the newest attempt is spoken of, so the panel never says
 * two outcomes at once. How many requests were made, and the earlier syncs, are in the page's menu and the command
 * line. */
export function BankfeedSyncPanel(props: {
  state: BankfeedSyncState;
  progress?: { calls: number; lines: number } | null;
  /** Why a sync stopped without finishing, and when it may be asked again. */
  pause?: BankfeedPauseView | null;
  lastRun: BankfeedRunView | null;
  /** The message of a failure that is not a run's own (the service could not be reached). */
  failure?: string | null;
  onSync: () => void;
  onResume: () => void;
}) {
  const running = () => props.state === "running";
  const last = () => (running() ? null : props.lastRun);
  /** The newest attempt failed: the call itself, or the run it made. */
  const failed = (): string | null | undefined => {
    if (props.state === "failed") return props.failure ?? null;
    const run = last();
    return props.state === "idle" && run?.disposition === "failed" ? run.errorMessage : undefined;
  };
  return (
    <div class="rt-bankfeed-sync" aria-live="polite">
      <Show when={running()}>
        <p class="rt-bankfeed-progress" role="status">
          {props.progress ? words.syncProgress(props.progress.lines) : words.syncing}
        </p>
      </Show>
      <Show when={props.state === "uncertain"}>
        <Notice title={words.syncUncertain} tone="review" role="status">
          <Button variant="secondary" size="sm" label={words.resume} onClick={props.onResume} />
        </Notice>
      </Show>
      <Show when={failed() !== undefined}>
        <Notice title={words.syncFailed} tone="error" role="alert">
          <Show when={failed()}>
            <bdi>{failed()}</bdi>
          </Show>
        </Notice>
      </Show>
      <Show
        when={!running() && props.state !== "uncertain" && failed() === undefined && props.pause}
      >
        {(pause) => (
          <Notice
            title={pause().until ? words.pausedUntil(pause().until as string) : words.paused}
            tone="calm"
            role="status"
          >
            <p>{words.pausedWhy}</p>
          </Notice>
        )}
      </Show>
      <Show when={props.state === "idle" && !props.pause && last()?.disposition === "more"}>
        <Notice title={words.syncPartial} tone="calm" role="status" />
      </Show>
    </div>
  );
}
