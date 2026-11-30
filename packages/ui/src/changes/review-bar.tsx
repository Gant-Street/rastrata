import { Match, Show, Switch } from "solid-js";
import { Button } from "../button";
import { formatInstant } from "../format";
import { Notice } from "../notice";
import { isCaller, makerName, type MarkVerdict } from "./logic";
import type { LookRecordView, LookState, MakerView } from "./types";
import { words } from "./words";

/** The review status and follow-up controls (why the list cannot be marked as reviewed, or the result
 * of marking it). Rendered standalone or tucked inside `ChangesSummary`. */
export function ReviewBar(props: {
  verdict: MarkVerdict;
  look: LookState;
  lastReview: LookRecordView | null;
  /** The instant the list was read at: what the statement would cover. */
  asOf: string;
  caller?: MakerView | undefined;
  timeZone?: string | undefined;
  /** Omit the last-reviewed line and Mark as reviewed button when `ChangesSummary` already renders them. */
  embedded?: boolean | undefined;
  onLook: () => void;
  onReload: () => void;
  /** Put the choices back, so that the list is all there is. */
  onClear: () => void;
  /** Start the list at the last look, so that it holds what has not been looked at. */
  onFromLastLook: () => void;
}) {
  const who = (maker: MakerView) => (isCaller(maker, props.caller) ? words.you : makerName(maker));
  const showButton = () =>
    !props.embedded &&
    props.verdict.ok &&
    (props.look.kind === "idle" || props.look.kind === "saving");
  const why = () => {
    const verdict = props.verdict;
    return verdict.ok || verdict.reason === "nothing" ? null : words.whyNot[verdict.reason];
  };
  const hasNotice = () => props.look.kind !== "idle" && props.look.kind !== "saving";
  const hasContent = () =>
    (!props.embedded && props.lastReview !== null) || showButton() || why() !== null || hasNotice();
  return (
    <Show when={hasContent()}>
      <section
        class={props.embedded ? "rt-changes-look-inline" : "rt-changes-look"}
        data-look={props.look.kind}
      >
        <Show when={!props.embedded && props.lastReview ? props.lastReview : undefined}>
          {(review) => (
            <p class="rt-changes-lastlook" data-facts>
              {words.lastLook(
                formatInstant(review().at, { timeZone: props.timeZone }),
                who(review().by),
              )}
            </p>
          )}
        </Show>
        <Show when={showButton()}>
          <div class="rt-changes-look-action">
            <Button
              type="button"
              label={words.lookButton}
              pendingLabel={words.lookSaving}
              pending={props.look.kind === "saving"}
              onClick={() => props.onLook()}
            />
          </div>
        </Show>
        <Show when={why()}>{(text) => <p class="rt-description">{text()}</p>}</Show>
        <Show when={!props.verdict.ok && props.verdict.reason === "filtered"}>
          <Button
            type="button"
            label={words.clear}
            variant="secondary"
            size="sm"
            onClick={() => props.onClear()}
          />
        </Show>
        <Show when={!props.verdict.ok && props.verdict.reason === "window"}>
          <Button
            type="button"
            label={words.showWhatIsNew}
            variant="secondary"
            size="sm"
            onClick={() => props.onFromLastLook()}
          />
        </Show>
        <Switch>
          <Match when={props.look.kind === "saved" ? props.look : undefined}>
            {(saved) => (
              <Notice
                title={words.lookSaved(formatInstant(saved().at, { timeZone: props.timeZone }))}
                tone="calm"
                role="status"
              />
            )}
          </Match>
          <Match when={props.look.kind === "uncertain"}>
            <Notice title={words.lookUncertain.title} tone="attention" role="alert">
              <p>{words.lookUncertain.body}</p>
              <Button
                type="button"
                label={words.lookUncertain.action}
                variant="secondary"
                size="sm"
                onClick={() => props.onLook()}
              />
            </Notice>
          </Match>
          <Match when={props.look.kind === "stale"}>
            <Notice title={words.lookStale.title} tone="attention" role="alert">
              <p>{words.lookStale.body}</p>
              <Button
                type="button"
                label={words.lookStale.action}
                variant="secondary"
                size="sm"
                onClick={() => props.onReload()}
              />
            </Notice>
          </Match>
          <Match when={props.look.kind === "incomplete"}>
            <Notice title={words.lookIncomplete.title} tone="attention" role="alert">
              <p>{words.lookIncomplete.body}</p>
            </Notice>
          </Match>
          <Match when={props.look.kind === "denied"}>
            <Notice title={words.lookDenied.title} tone="attention" role="alert">
              <p>{words.lookDenied.body}</p>
            </Notice>
          </Match>
          <Match when={props.look.kind === "failed"}>
            <Notice title={words.lookFailed.title} tone="problem" role="alert">
              <p>{words.lookFailed.body}</p>
              <Button
                type="button"
                label={words.lookFailed.action}
                variant="secondary"
                size="sm"
                onClick={() => props.onLook()}
              />
            </Notice>
          </Match>
        </Switch>
      </section>
    </Show>
  );
}
