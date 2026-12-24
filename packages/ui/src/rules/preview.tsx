import { createUniqueId, For, Show, type JSX } from "solid-js";
import { Button } from "../button";
import { Notice } from "../notice";
import { ToneMarker } from "../kit";
import { RuleSelect } from "./fields";
import type { RulePreviewState, RulePreviewData, RuleSampleRow, RuleSection } from "./types";
import { ruleNotes, words } from "./words";
import { formatMoney } from "../format";
import { DateValue } from "../date-value";

/** A transaction the rule matches, as two paired rows: its description with its amount, then in grey its date and
 * what the rule makes of it. A posted one the rule would book somewhere else says from where to where, and is
 * marked, as is one the rule cannot be applied to: those are the ones to look at. */
function Sample(props: { sample: RuleSampleRow }) {
  /** Where the rule would put it: the account, or a split's accounts with their parts. */
  const would = () =>
    props.sample.wouldBook.length === 1
      ? (props.sample.wouldBook[0]?.account ?? "")
      : props.sample.wouldBook.map((leg) => `${leg.account} ${formatMoney(leg.amount)}`).join(", ");
  /** Booked somewhere else than the rule would put it. */
  const moves = () =>
    props.sample.outcome === "applies" &&
    props.sample.differs === true &&
    props.sample.bookedTo !== undefined &&
    props.sample.wouldBook.length > 0;
  const marked = () => moves() || props.sample.outcome === "unusable";
  const becomes = () => {
    const sample = props.sample;
    if (sample.outcome === "applies")
      return sample.wouldBook.length > 0 ? would() : words.sampleMatches;
    if (sample.outcome === "shadowed") return sample.detail ?? words.outcomeWord.shadowed;
    if (sample.outcome === "unusable")
      return sample.detail ? words.sampleCannot(sample.detail) : words.outcomeWord.unusable;
    return words.outcomeWord.no_match;
  };
  return (
    <li class="rt-rules-sample">
      <p class="rt-rules-sample-top">
        <span class="rt-rules-sample-text">
          <bdi>{props.sample.description}</bdi>
        </span>
        <span class="rt-rules-sample-amount">{formatMoney(props.sample.amount)}</span>
      </p>
      <p class="rt-rules-sample-sub">
        <span class="rt-rules-sample-date">
          <DateValue value={props.sample.date} />
        </span>
        <span class="rt-rules-sample-becomes">
          <Show when={marked()}>
            <ToneMarker tone="attention" />
          </Show>
          <Show
            when={moves() ? props.sample.bookedTo : undefined}
            fallback={<bdi>{becomes()}</bdi>}
          >
            {(booked) => (
              <>
                <span aria-hidden="true">
                  <bdi>{booked()}</bdi> → <bdi>{would()}</bdi>
                </span>
                <span class="rt-sr-only">{words.sampleMoves(booked(), would())}</span>
              </>
            )}
          </Show>
        </span>
      </p>
    </li>
  );
}

function Samples(props: { title: string; section: RuleSection }) {
  const headingId = createUniqueId();
  return (
    <Show when={props.section.samples.length > 0}>
      <section class="rt-rules-samples" aria-labelledby={headingId}>
        <h4 id={headingId}>{props.title}</h4>
        <p class="rt-hint">
          {words.samplesShown(props.section.samples.length, props.section.matched)}
        </p>
        <ul>
          <For each={props.section.samples}>{(sample) => <Sample sample={sample} />}</For>
        </ul>
      </section>
    </Show>
  );
}

/** What a rule would do to the lines already in the book: how many it matches, whether past
 * bookings agree with where it would book them, which lines an earlier rule would decide first,
 * and samples that show the entry it would suggest. It checks a draft as it is typed and changes
 * nothing. While it is checking it says so (and keeps the last answer, marked as updating); when
 * it cannot check it says why; it never shows a figure for a rule it has not checked. */
export function RulePreview(props: {
  state: RulePreviewState;
  data?: RulePreviewData | null | undefined;
  days: number;
  dayChoices: readonly number[];
  onDays: (days: number) => void;
  onRetry?: (() => void) | undefined;
  /** The test-a-line panel, or anything else that belongs with the check. */
  children?: JSX.Element;
}) {
  const headingId = createUniqueId();
  const data = () => (props.state === "ready" || props.state === "loading" ? props.data : null);
  return (
    <section
      class="rt-rules-preview"
      aria-labelledby={headingId}
      aria-busy={props.state === "loading"}
    >
      <h2 id={headingId}>{words.previewTitle}</h2>
      <RuleSelect
        label={words.windowLabel}
        value={String(props.days)}
        options={props.dayChoices.map((days) => ({
          value: String(days),
          label: words.windowDays(days),
        }))}
        onChange={(value) => props.onDays(Number(value))}
      />
      <div class="rt-rules-preview-body" role="status" aria-live="polite">
        <Show when={props.state === "idle"}>
          <p class="rt-hint">{words.previewIdle}</p>
        </Show>
        <Show when={props.state === "incomplete"}>
          <p class="rt-hint">{words.previewIncomplete}</p>
        </Show>
        <Show when={props.state === "loading"}>
          <p class="rt-hint">{data() ? words.previewUpdating : words.previewLoading}</p>
        </Show>
      </div>
      <Show when={props.state === "error"}>
        <Notice title={words.previewFailedTitle} tone="error" role="alert">
          <Show when={props.onRetry}>
            <Button
              variant="secondary"
              size="sm"
              label={words.retry}
              onClick={() => props.onRetry?.()}
            />
          </Show>
        </Notice>
      </Show>
      <Show when={data()}>
        {(current) => {
          const shadowed = () => current().inbox.shadowed + current().history.shadowed;
          const unusable = () => current().inbox.unusable + current().history.unusable;
          return (
            <div class="rt-rules-preview-result">
              {/* One line says what it catches; a line under it only when something is not as the rule
                  would have it. */}
              <p class="rt-rules-preview-headline">
                {words.previewCatches(
                  current().inbox.matched,
                  current().history.matched,
                  current().days,
                )}
              </p>
              <Show when={current().agreement.differed > 0 || shadowed() > 0 || unusable() > 0}>
                <ul class="rt-rules-facts">
                  <Show when={current().agreement.differed > 0}>
                    <li>
                      <strong>{words.previewWentElsewhere(current().agreement.differed)}</strong>
                    </li>
                  </Show>
                  <Show when={shadowed() > 0}>
                    <li>{words.previewCaughtEarlier(shadowed())}</li>
                  </Show>
                  <Show when={unusable() > 0}>
                    <li>{words.previewCannotApply(unusable())}</li>
                  </Show>
                </ul>
              </Show>
              <Show when={current().inbox.truncated || current().history.truncated}>
                <p class="rt-hint">{words.samplesTruncated}</p>
              </Show>
              <For each={ruleNotes(current().notes, { days: current().days })}>
                {(note) => <p class="rt-hint">{note}</p>}
              </For>
            </div>
          );
        }}
      </Show>
      {props.children}
      <Show when={data()}>
        {(current) => (
          <div class="rt-rules-preview-result">
            <Samples title={words.samplesInbox} section={current().inbox} />
            <Samples title={words.samplesHistory(current().days)} section={current().history} />
          </div>
        )}
      </Show>
    </section>
  );
}
