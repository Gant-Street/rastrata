import { createUniqueId, onMount, Show } from "solid-js";
import { Button } from "../button";
import { TriangleAlert } from "../icons";
import { CheckList } from "./checks";
import { exactTime, sizeText, spokenDuration } from "./format";
import { spaceNeeded, words } from "./words";
import type { JobResultView, SafetyClock } from "./types";

const passed = (result: JobResultView): boolean | null =>
  result.state === "failed"
    ? false
    : result.kind === "verify"
      ? result.passed
      : result.kind === "drill"
        ? result.drill.passed
        : null;

const title = (result: JobResultView): string => {
  if (result.state === "failed") return words.jobFailed;
  switch (result.kind) {
    case "backup":
      return words.resultBackup;
    case "verify":
      return result.passed ? words.resultVerifyPassed : words.resultVerifyFailed;
    case "drill":
      return result.drill.passed ? words.resultDrillPassed : words.resultDrillFailed;
    case "export":
      return words.resultExport;
  }
};

/**
 * What a finished job found. It takes focus when it appears, because the person asked for it and is waiting
 * for it: a keyboard or screen-reader user lands on the answer, which is announced by the move itself rather
 * than by a live region that would read the whole list again. It says what happened in the page's words (the
 * service's own message is never shown), and for a failure what to do next. A backup that was made asks for
 * nothing more: it is checked in the background.
 */
export function BackupResult(props: {
  result: JobResultView;
  clock: SafetyClock;
  onDismiss?: () => void;
}) {
  const titleId = createUniqueId();
  let heading: HTMLHeadingElement | undefined;
  onMount(() => queueMicrotask(() => heading?.focus()));
  const ok = () => passed(props.result) !== false;
  return (
    <section class="rt-safe-result" data-tone={ok() ? "info" : "error"} aria-labelledby={titleId}>
      <h2 id={titleId} tabindex="-1" ref={(element) => (heading = element)}>
        <Show when={!ok()}>
          <TriangleAlert class="rt-safe-summary-icon" aria-hidden="true" />
        </Show>
        {title(props.result)}
      </h2>
      {(() => {
        const result = props.result;
        if (result.state === "failed") {
          const space = spaceNeeded(result.message);
          return (
            <p>{space ? words.jobFailedNoSpace(space.needed, space.free) : words.jobFailedOther}</p>
          );
        }
        if (result.kind === "backup")
          return (
            <p>
              {exactTime(props.clock, result.backup.createdAt)}, {sizeText(result.backup.bytes)}.
            </p>
          );
        if (result.kind === "export")
          return <p>{words.resultExportBody(result.export.location)}</p>;
        if (result.kind === "verify")
          return (
            <>
              <Show when={result.replayMs !== null}>
                <p>{words.checkTook(spokenDuration(result.replayMs ?? 0))}</p>
              </Show>
              <CheckList checks={result.checks} />
            </>
          );
        return (
          <>
            <Show when={result.drill.passed}>
              <p>{words.resultDrillPassedBody}</p>
            </Show>
            <CheckList checks={result.drill.checks} />
          </>
        );
      })()}
      <Button label={words.dismiss} variant="quiet" onClick={() => props.onDismiss?.()} />
    </section>
  );
}
