import { Popover } from "@ark-ui/solid/popover";
import { createEffect, createMemo, createUniqueId, For, on, Show, type JSX } from "solid-js";
import { CloseLeftBlock } from "../accounting/close-books";
import type { CloseLine } from "../accounting/close-logic";
import type { PeriodUnit } from "../accounting/close-words";
import { Details } from "../kit/details";
import { Button, buttonAttrs } from "../button";
import { FloatingPortal } from "../portal";
import { StepIndicator } from "../chart/step-indicator";
import { ErrorSummary } from "../error-summary";
import { UiLink } from "../kit/link";
import { ProblemText } from "../kit/problem-text";
import { Notice } from "../notice";
import type { PlainProblem } from "../problem-words";
import { TextField } from "../text-field";
import { type ChecklistAction, YearEndChecklist, YearStatements } from "./year-end-checklist";
import type {
  ChecklistItem,
  StatementsView,
  YearEndPlanView,
  YearEndReceiptView,
  YearEndStage,
  YearEndStepView,
} from "./types";
import { words } from "./words";
import { formatDateRange } from "../format";
import { scrollEdges } from "../scroll-edges";

const REASON_ID = "rt-cal-year-end-reason";

const commandWord = (step: YearEndStepView): string =>
  step.commands.length === 0
    ? words.stepKeep
    : step.commands.length > 1
      ? words.stepReopenClose
      : words.stepClose;

/** What the books or another part of Rastrata wants said about a step, each said once. */
const stepNotes = (step: YearEndStepView): string[] => [
  ...new Set(step.commands.flatMap((command) => command.warnings)),
];

const notedSteps = (plan: YearEndPlanView): number =>
  plan.steps.filter((step) => stepNotes(step).length > 0).length;

/** The prepared year-end, in order: for each period what will happen to it, and a count of the notes
 * that go with it. The notes are advisories (a reconciliation not done, a period not over): a year
 * of twelve periods can have twelve long ones, so each row's count opens its own in a small floating
 * panel (the rows stay one line tall), and the line above the table says that they exist. A period with
 * no notes leaves the cell empty. On a phone a period is two rows that pair up: its name with what happens
 * to it, and its dates in grey with its notes. */
export function YearEndPlanTable(props: { plan: YearEndPlanView; unit?: PeriodUnit | undefined }) {
  return (
    <section
      class="rt-table-scroll rt-cal-scroll"
      tabindex="0"
      aria-label={words.planTable}
      ref={scrollEdges}
    >
      <table class="rt-table rt-cal-table rt-cal-plan">
        <caption class="rt-sr-only">{words.planTitle}</caption>
        <thead>
          <tr>
            <th scope="col">
              {props.unit === "quarter" ? words.stepColumnQuarter : words.stepColumn}
            </th>
            <th scope="col">{words.commandColumn}</th>
            <th scope="col">{words.warningsColumn}</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.plan.steps}>
            {(step) => (
              <tr data-keep={step.commands.length === 0 || undefined}>
                <th scope="row" class="rt-cal-plan-period">
                  <bdi>{step.label}</bdi>
                  <small>
                    <bdi>{formatDateRange(step.startsOn, step.endsOn)}</bdi>
                  </small>
                </th>
                <td class="rt-cal-plan-what">{commandWord(step)}</td>
                <td class="rt-cal-plan-notes">
                  <Show when={stepNotes(step).length > 0}>
                    <Popover.Root
                      lazyMount
                      unmountOnExit
                      positioning={{
                        strategy: "fixed",
                        placement: "bottom-end",
                        gutter: 6,
                        flip: true,
                      }}
                    >
                      <Popover.Trigger {...buttonAttrs({ variant: "quiet", size: "sm" })}>
                        <span class="rt-sr-only">{step.label}: </span>
                        {words.noteCount(stepNotes(step).length)}
                      </Popover.Trigger>
                      <FloatingPortal>
                        <Popover.Positioner>
                          <Popover.Content class="rt-popup rt-help rt-theme rt-cal-notes-pop">
                            <Popover.Title class="rt-help-title">
                              <bdi>{step.label}</bdi>
                            </Popover.Title>
                            <ul class="rt-cal-notes rt-help-body">
                              <For each={stepNotes(step)}>{(note) => <li>{note}</li>}</For>
                            </ul>
                          </Popover.Content>
                        </Popover.Positioner>
                      </FloatingPortal>
                    </Popover.Root>
                  </Show>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </section>
  );
}

/** The line of the checklist that a thing left before the year can close belongs to, so that its button sits on
 * that line and it is said once: transactions to review on the review line, an account to reconcile on the
 * reconciliation line. Anything else left keeps its own line above the button. */
const checklistLineOf = (line: CloseLine): string | undefined =>
  line.id === "review" ? "inbox" : line.id.startsWith("reconcile-") ? "reconcile" : undefined;

/** Closing a fiscal year, as three steps on one page: check the books, say why, review the
 * prepared year-end and close. Once the year-end is prepared, the checklist and the year's figures fold
 * to one line ("4 of 5 checks need attention.") so the plan and its button are near the top. A year with
 * nothing to close says so first, in place of the steps. Nothing here changes the books until the last
 * button, and that one names the year. A write that was sent and not answered is shown first, with the
 * only thing that can safely be done about it: resume it. Once the year-end has run, the page says what
 * happened and nothing else, so it never shows a checklist or a plan as if they were still to come. */
export function YearEndFlow(props: {
  fiscalYear: number;
  startsOn: string;
  endsOn: string;
  stage: YearEndStage;
  checklist: readonly ChecklistItem[];
  statements: StatementsView | null;
  reason: string;
  onReason: (value: string) => void;
  reasonError?: string | undefined;
  /** Counts failed attempts, so the summary takes focus again each time. */
  attempt?: number;
  /** A request failed in a way the person can act on, in the app's words (`plainProblem`). */
  error?: PlainProblem | undefined;
  plan: YearEndPlanView | null;
  /** The plan on screen was prepared for the reason as typed now. */
  planCurrent: boolean;
  receipt: YearEndReceiptView | null;
  /** A write was sent and not answered. */
  uncertain: boolean;
  /** A request is in flight. */
  busy?: boolean;
  /** The periods the year-end would close, before a plan exists; null until the year is read. */
  periodsToClose: number | null;
  /** What is left before the year can close: a year waits for what a month waits for (transactions to review,
   * reconciliation), said in the same lines as the month's card. Empty or absent when nothing is left. */
  left?: readonly CloseLine[] | undefined;
  onPrepare: () => void;
  onCommit: () => void;
  onResume: () => void;
  onBack: () => void;
  onReviewAgain: () => void;
  /** Leaves the flow after a year-end that closed only part of the year. Left out, it goes where `onBack` goes. */
  onDone?: (() => void) | undefined;
  /** What the book's periods are called: months unless it is told otherwise. */
  unit?: PeriodUnit | undefined;
}): JSX.Element {
  let heading: HTMLHeadingElement | undefined;
  let planHeading: HTMLHeadingElement | undefined;
  createEffect(() => queueMicrotask(() => heading?.focus()));
  createEffect(
    on(
      () => props.plan,
      (plan) => {
        if (plan) queueMicrotask(() => planHeading?.focus());
      },
      { defer: true },
    ),
  );
  const step = () => (props.plan ? 2 : props.stage === "checking" ? 0 : 1);
  const closes = () => props.plan?.closes ?? props.periodsToClose;
  const finished = () => props.stage === "done" && props.receipt !== null;
  /** The year has been read and every period already has a current close. */
  const nothing = () => props.plan === null && props.periodsToClose === 0;
  const leftId = createUniqueId();
  const listId = createUniqueId();
  const hintId = createUniqueId();
  const waiting = () => (props.left ?? []).length > 0;
  /** What is left that has a line of the checklist to sit on: that line needs attention, so it is in view. */
  const placed = createMemo(() => {
    const open = new Map(
      props.checklist
        .filter((item) => item.state === "attention" || item.state === "unavailable")
        .map((item) => [item.id, item] as const),
    );
    const byLine = new Map<string, CloseLine[]>();
    for (const line of props.left ?? []) {
      const id = checklistLineOf(line);
      if (id === undefined || !open.has(id) || !line.action) continue;
      byLine.set(id, [...(byLine.get(id) ?? []), line]);
    }
    return { open, byLine };
  });
  /** Each checklist line's button: the one thing left on it, or where all of them are dealt with. */
  const actions = createMemo(() => {
    const found = new Map<string, ChecklistAction>();
    for (const [id, lines] of placed().byLine) {
      const first = lines[0]?.action;
      if (!first) continue;
      found.set(
        id,
        lines.length === 1
          ? first
          : { label: first.label, href: placed().open.get(id)?.href ?? first.href },
      );
    }
    return found;
  });
  const isPlaced = (line: CloseLine) => {
    const id = checklistLineOf(line);
    return id !== undefined && (placed().byLine.get(id) ?? []).includes(line);
  };
  /** What is left with no line of the checklist to sit on: said above the button, as a month says it. */
  const unplaced = () => (props.left ?? []).filter((line) => !isPlaced(line));
  const hint = () => {
    const review = (props.left ?? []).some((line) => isPlaced(line) && line.id === "review");
    const reconcile = (props.left ?? []).some(
      (line) => isPlaced(line) && line.id.startsWith("reconcile-"),
    );
    return review || reconcile ? words.leftAbove(review, reconcile) : undefined;
  };
  const describedBy = () =>
    waiting()
      ? [unplaced().length > 0 ? `${leftId} ${listId}` : "", hint() ? hintId : ""]
          .filter((id) => id !== "")
          .join(" ") || undefined
      : undefined;
  /** The checklist as one line, once the year-end is prepared and the checklist has been read, unless something
   * on it keeps the year waiting. */
  const folded = () => props.plan !== null && props.checklist.length > 0 && !waiting();
  const checklistLine = () =>
    words.checklistCount(
      props.checklist.filter((item) => item.state === "attention" || item.state === "unavailable")
        .length,
      props.checklist.length,
      props.checklist.some((item) => item.state === "loading"),
    );
  const checklist = () => (
    <>
      <YearEndChecklist items={props.checklist} actions={actions()} />
      <Show when={props.statements}>
        {(statements) => <YearStatements statements={statements()} />}
      </Show>
    </>
  );
  return (
    <section class="rt-cal-flow" aria-labelledby="rt-cal-flow-title">
      <h2 id="rt-cal-flow-title" tabindex="-1" ref={heading}>
        {words.yearEndTitle(props.fiscalYear)}
      </h2>
      <p class="rt-cal-lead">
        <bdi>{formatDateRange(props.startsOn, props.endsOn)}</bdi>.
        <Show when={!nothing()}> {words.yearEndLead(closes(), props.unit)}</Show>
      </p>
      <Show
        when={!nothing()}
        fallback={
          <Notice title={words.nothingToCloseTitle} role="status">
            <p>{words.yearEndNothing(props.unit)}</p>
            <Button label={words.back} variant="secondary" onClick={props.onBack} />
          </Notice>
        }
      >
        <StepIndicator
          label={words.stepsLabel}
          steps={words.steps}
          current={finished() ? 3 : step()}
          doneLabel={words.stepDone}
        />
      </Show>

      <Show when={!props.uncertain ? props.error : undefined}>
        {(message) => (
          <Notice title={words.requestFailedTitle} tone="error" role="alert">
            <ProblemText problem={message()} />
          </Notice>
        )}
      </Show>

      <Show when={props.uncertain}>
        <Notice title={words.uncertainTitle} tone="review" role="status">
          <p>{words.uncertainBody}</p>
          <Button
            label={words.resume}
            variant="secondary"
            disabled={props.busy ?? false}
            onClick={props.onResume}
          />
        </Notice>
      </Show>

      <Show when={!finished() && !nothing()}>
        <section class="rt-cal-step" aria-labelledby="rt-cal-checklist-title">
          <h3 id="rt-cal-checklist-title">{words.checklist}</h3>
          <Show
            when={folded()}
            fallback={
              <>
                <p class="rt-cal-note">{checklistLine()}</p>
                {checklist()}
              </>
            }
          >
            <Details summary={checklistLine()} class="rt-cal-checklist-fold">
              {checklist()}
            </Details>
          </Show>
        </section>

        <form
          class="rt-cal-step"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            props.onPrepare();
          }}
        >
          <h3>{words.steps[1]}</h3>
          <Show when={props.reasonError}>
            {(message) => (
              <ErrorSummary
                errors={[{ id: REASON_ID, message: message() }]}
                attempt={props.attempt ?? 0}
              />
            )}
          </Show>
          <TextField
            id={REASON_ID}
            label={words.yearEndReason}
            hint={words.yearEndReasonHint}
            required
            maxLength={400}
            value={props.reason}
            disabled={props.stage === "preparing" || props.stage === "committing"}
            onInput={(event) => props.onReason(event.currentTarget.value)}
            {...(props.reasonError ? { error: props.reasonError } : {})}
          />
          <Show when={unplaced().length > 0}>
            <CloseLeftBlock
              heading={words.yearBefore(props.fiscalYear)}
              headingId={leftId}
              listId={listId}
              lines={unplaced()}
            />
          </Show>
          <div class="rt-cal-actions">
            <Button
              type="submit"
              label={words.reviewYearEnd}
              variant={props.plan && props.planCurrent ? "secondary" : "primary"}
              pending={props.stage === "preparing"}
              pendingLabel={words.preparing}
              disabled={props.uncertain || props.stage === "committing" || waiting()}
              aria-describedby={describedBy()}
            />
            <Button
              label={words.cancel}
              variant="quiet"
              disabled={props.stage === "preparing" || props.stage === "committing"}
              onClick={props.onBack}
            />
            <Show when={hint()}>
              {(text) => (
                <p class="rt-hint" id={hintId}>
                  {text()}
                </p>
              )}
            </Show>
          </div>
        </form>

        <Show when={props.plan}>
          {(plan) => (
            <section class="rt-cal-step rt-cal-review" aria-label={words.planTitle}>
              <h3 tabindex="-1" ref={planHeading}>
                {words.planTitle}
              </h3>
              <p>{words.planLead(plan().closes, props.unit)}</p>
              <Show when={plan().superseded > 0}>
                <p class="rt-cal-note">{words.planReopen(plan().superseded, props.unit)}</p>
              </Show>
              <Show when={!plan().valid}>
                <Notice title={words.planInvalid} tone="error" role="alert">
                  <ul>
                    <For each={plan().problems}>
                      {(problem) => (
                        <li>
                          <ProblemText problem={problem} />
                        </li>
                      )}
                    </For>
                  </ul>
                </Notice>
              </Show>
              <Show when={notedSteps(plan()) > 0}>
                <p class="rt-cal-note">{words.planNotes(notedSteps(plan()), props.unit)}</p>
              </Show>
              <YearEndPlanTable plan={plan()} unit={props.unit} />
              <Show when={!props.planCurrent}>
                <p role="status">{words.inputsChanged}</p>
              </Show>
              <div class="rt-cal-actions">
                <Button
                  label={words.confirmClose(props.fiscalYear)}
                  variant="primary"
                  pending={props.stage === "committing"}
                  pendingLabel={words.committing}
                  disabled={
                    !plan().valid ||
                    !props.planCurrent ||
                    props.uncertain ||
                    props.stage === "committing" ||
                    (props.busy ?? false) ||
                    waiting()
                  }
                  aria-describedby={describedBy()}
                  onClick={props.onCommit}
                />
              </div>
            </section>
          )}
        </Show>
      </Show>

      <Show when={props.receipt}>
        {(receipt) => (
          <Show
            when={receipt().disposition === "committed"}
            fallback={
              <Notice title={words.partialTitle} tone="error" role="alert">
                <ProblemText
                  problem={{
                    text: words.partialBody(
                      receipt().closed,
                      receipt().total,
                      receipt().stoppedAt ?? null,
                      receipt().changed ?? false,
                      props.unit,
                    ),
                    ...(receipt().raw ? { raw: receipt().raw } : {}),
                  }}
                />
                <div class="rt-cal-actions rt-cal-notice-actions">
                  <Button
                    label={words.back}
                    variant="secondary"
                    onClick={() => (props.onDone ?? props.onBack)()}
                  />
                  <Button label={words.reviewAgain} onClick={props.onReviewAgain} />
                </div>
              </Notice>
            }
          >
            <Notice title={words.doneTitle(props.fiscalYear)} role="status">
              <p>{words.doneBody(receipt().closed, props.unit)}</p>
              <div class="rt-cal-actions rt-cal-notice-actions">
                <Show when={props.statements}>
                  {(statements) => (
                    <UiLink
                      {...buttonAttrs({ variant: "secondary" })}
                      href={statements().reportHref}
                    >
                      {words.seeStatements}
                    </UiLink>
                  )}
                </Show>
                <Button label={words.back} onClick={props.onBack} />
              </div>
            </Notice>
          </Show>
        )}
      </Show>
    </section>
  );
}
