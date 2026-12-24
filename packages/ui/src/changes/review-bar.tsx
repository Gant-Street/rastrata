import { Match, Show, Switch } from "solid-js";
import { Button } from "../button";
import { formatInstant } from "../format";
import { Notice } from "../notice";
import { isCaller, makerName, type MarkVerdict } from "./logic";
import type { LookRecordView, LookState, MakerView } from "./types";
import { words } from "./words";

/** Review feedback and follow-up controls (explains why a filtered/partial list cannot be marked as
 * reviewed, or confirms the saved review state). Renders nothing when idle and reviewable. */
export function ReviewBar(props: {
  verdict: MarkVerdict;
  look: LookState;
  lastReview: LookRecordView | null;
  asOf: string;
  caller?: MakerView | undefined;
  timeZone?: string | undefined;
  embedded?: boolean | undefined;
  onLook: () => void;
  onReload: () => void;
  onClear: () => void;
  onFromLastLook: () => void;
}) {
  const who = (maker: MakerView) =>
    isCaller(maker, props.caller) ? words.youLower : makerName(maker);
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
        <Show when={why()}>
          {(text) => (
            <div class="rt-changes-why-row">
              <p class="rt-description">{text()}</p>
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
            </div>
          )}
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
