import { Menu } from "@ark-ui/solid/menu";
import {
  createEffect,
  createSignal,
  createUniqueId,
  For,
  type JSX,
  on,
  onMount,
  Show,
} from "solid-js";
import { FileField } from "../file-field";
import { isDate, shiftDate } from "../format";
import { SelectField } from "../select-field";
import { PageSkeleton } from "../skeleton";
import { Button, buttonAttrs } from "../button";
import { Ellipsis } from "../icons";
import { UiLink } from "../kit/link";
import { Steps } from "../kit/steps";
import { Notice } from "../notice";
import { FloatingPortal } from "../portal";
import { BalanceTable } from "./balance-table";
import { CutoverStep } from "./cutover-step";
import { EntryReview } from "./entry-review";
import { IssueList } from "./issues";
import type {
  BalanceSection,
  EntryView,
  IssueView,
  OffsetView,
  OpeningStatus,
  SourceView,
  StatementAccountView,
  TotalsView,
} from "./types";
import { NoBook } from "./no-book";
import { words } from "./words";
import { introParts } from "../intro";
import { PageHeader } from "../page-header";

export interface NextStepView {
  readonly id: string;
  readonly href: string;
  readonly title: string;
}

type CutoverProps = Parameters<typeof CutoverStep>[0];

type MenuPartProps = (
  own?: JSX.HTMLAttributes<HTMLAnchorElement>,
) => JSX.HTMLAttributes<HTMLAnchorElement>;

export interface OpeningScreenProps {
  /** `loading` while the accounts are read, `error` when they could not be. */
  state: "loading" | "error" | "ready";
  /** There is no book yet: the screen says so, in place of the rest. */
  noBook?: boolean | undefined;
  onRetry?: (() => void) | undefined;
  /** Move focus to the title when the screen opens, as every route does. */
  focusTitle?: boolean | undefined;
  /** A request failed in a way no field can show. Nothing was changed. */
  error?: string | undefined;
  /** An earlier write was not confirmed: resuming it is the only thing offered. */
  uncertain: { readonly resuming: boolean } | null;
  onResume?: (() => void) | undefined;
  opening: {
    readonly status: OpeningStatus;
    /** The date the opening entry is (or will be) posted on. */
    readonly date?: string | undefined;
    /** The balances were entered by hand as an ordinary journal, not through these tools. */
    readonly byHand?: boolean | undefined;
    readonly entryHref?: string | undefined;
    /** The entry that is posted, so the balances it holds are on the page once it is. */
    readonly entry?: EntryView | undefined;
    /** Reverse the posted entry, so the balances can be entered again. */
    readonly onReverse?: (() => void) | undefined;
  };
  /** The books already hold past years and no start date is saved: the page opens on that, since opening
   * balances may not be needed, with the start date the day after the last entry. */
  history?:
    | {
        readonly entries: number;
        /** The last entry's date. */
        readonly through: string;
        /** The day after it: when live transactions would start. */
        readonly startOn: string;
        readonly pending: boolean;
        readonly onStart: () => void;
        readonly onAnyway: () => void;
      }
    | undefined;
  /** The start date was just saved from the history block: said once above the steps. */
  historyStarted?: string | undefined;
  cutover: Omit<CutoverProps, "held" | "accounts" | "sources"> & {
    accounts: readonly StatementAccountView[];
    sources: readonly SourceView[];
  };
  balances: {
    /** The books' currency, said in the amount headings ("Debit, USD"); none while it is not known. */
    readonly currency?: string | undefined;
    readonly sections: readonly BalanceSection[];
    readonly entered: TotalsView;
    readonly totals: TotalsView;
    readonly offset: OffsetView | null;
    /** The equity accounts that can take the difference when the chart names none for opening balances. */
    readonly offsetChoices: readonly { readonly value: string; readonly label: string }[];
    /** The one chosen, or "" for none yet. */
    readonly offsetValue: string;
    /** No account is named for opening balances: the person chooses which equity account takes the difference.
     * Otherwise the named one takes it and nothing is asked. */
    readonly offsetRequired: boolean;
    readonly file: {
      readonly reading: boolean;
      readonly message?: string | undefined;
      readonly error?: string | undefined;
    };
    readonly problems: number;
    readonly anyEntered: boolean;
    readonly disabled?: boolean | undefined;
    readonly onInput: (accountId: string, value: string) => void;
    readonly onBlur: (accountId: string) => void;
    readonly onToggleSection: (sectionId: string) => void;
    readonly onOffset: (value: string) => void;
    readonly onFile: (file: File) => void;
    readonly onClear: () => void;
  };
  /** The one review: it saves the start date and prepares the exact entry the ledger will post. */
  review: {
    readonly stage: "none" | "reviewing" | "reviewed";
    /** The balances changed after the review was made. */
    readonly stale: boolean;
    /** The exact entry the ledger will post. */
    readonly entry: EntryView | null;
    /** What the review found: errors are fixed in the balances, warnings are read before posting. */
    readonly issues: readonly IssueView[];
    /** The ledger would post it. */
    readonly valid: boolean;
    /** Why the ledger would not post it, when it would not. */
    readonly problems?: readonly string[] | undefined;
    readonly onReview: () => void;
  };
  post: {
    readonly pending: boolean;
    /** The entry was posted from this screen just now (not found already posted). */
    readonly done: boolean;
    readonly error?: string | undefined;
    readonly onPost: () => void;
  };
  nextSteps: readonly NextStepView[];
}

/** What to do once the balances are in: the first is the main button, the others are quiet. */
function NextSteps(props: { steps: readonly NextStepView[] }) {
  return (
    <Show when={props.steps.length > 0}>
      <section class="rt-shadow-next" aria-labelledby="rt-shadow-next-title">
        <h3 id="rt-shadow-next-title">{words.nextTitle}</h3>
        <ol>
          <For each={props.steps}>
            {(step, index) => (
              <li>
                <UiLink
                  {...buttonAttrs({ variant: index() === 0 ? "primary" : "quiet" })}
                  href={step.href}
                >
                  {step.title}
                </UiLink>
              </li>
            )}
          </For>
        </ol>
      </section>
    </Show>
  );
}

/** The page's menu once the entry is posted: open it, or reverse it to enter the balances again. */
function PostedMenu(props: {
  entryHref?: string | undefined;
  onReverse?: (() => void) | undefined;
}) {
  return (
    <Menu.Root
      loopFocus
      lazyMount
      unmountOnExit
      positioning={{ strategy: "fixed", placement: "bottom-end", gutter: 6, flip: true }}
      navigate={(detail) =>
        detail.node.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true, ...detail.modifiers }),
        )
      }
      onSelect={(detail) => {
        if (detail.value === "reverse") props.onReverse?.();
      }}
    >
      <Menu.Trigger
        {...buttonAttrs({ variant: "secondary", iconOnly: true })}
        aria-label={words.moreActions}
        data-opening-actions=""
      >
        <Ellipsis aria-hidden="true" />
      </Menu.Trigger>
      <FloatingPortal>
        <Menu.Positioner>
          <Menu.Content class="rt-popup">
            <Show when={props.entryHref}>
              {(href) => (
                <Menu.Item
                  value="open"
                  asChild={(part) => (
                    <UiLink
                      {...(part as unknown as MenuPartProps)({
                        class: "rt-item rt-shadow-menu-link",
                      })}
                      href={href()}
                    >
                      {words.entryLink}
                    </UiLink>
                  )}
                />
              )}
            </Show>
            <Show when={props.onReverse}>
              <Menu.Item class="rt-item" value="reverse">
                {words.reverse}
              </Menu.Item>
            </Show>
          </Menu.Content>
        </Menu.Positioner>
      </FloatingPortal>
    </Menu.Root>
  );
}

/** Opening balances, in two steps. The first is the start date and the balances, typed or read from a file; the
 * second is one review of the exact entry they make, with one button that posts it. "Review the entry" saves the
 * start date and prepares the entry in one press, so the entry is on the page once and nothing posts until the
 * person has read it and chosen Post. While the review stands, the first step is one line that says what it holds
 * and opens again to change it; a change takes the review away, and the main button is Review again.
 *
 * Once posted, the page shows the balances it holds, the day the books start and the next thing to do; reversing it
 * is in the page's menu. The screen is a controlled view: the application owns every request and every figure. */
export function OpeningScreen(props: OpeningScreenProps): JSX.Element {
  const uid = createUniqueId();
  const intro = introParts(words.openingIntro);
  let heading: HTMLHeadingElement | undefined;
  onMount(() => {
    if (props.focusTitle) heading?.focus();
  });
  // Posting removes the button that had the focus: the confirmation takes it. The heading may be
  // made before or after the screen learns the entry was posted from here, so both are covered.
  let confirmation: HTMLHeadingElement | undefined;
  const focusConfirmation = () => queueMicrotask(() => confirmation?.focus());
  createEffect(
    on(
      () => props.post.done,
      (done) => {
        if (done) focusConfirmation();
      },
      { defer: true },
    ),
  );
  const held = () => props.uncertain !== null;
  const posted = () => props.opening.status === "posted";

  // ---- The one review --------------------------------------------------------------------------------------
  const stage = () => props.review.stage;
  const entry = () => props.review.entry;
  const errors = () => props.review.issues.filter((issue) => issue.severity === "error");
  const warnings = () => props.review.issues.filter((issue) => issue.severity === "warning");
  const problems = () => props.review.problems ?? [];
  const valid = () => props.review.valid;
  /** A review that stands: the balances have not changed since, nothing in them is wrong, and there is an entry. */
  const fresh = () =>
    stage() === "reviewed" && !props.review.stale && errors().length === 0 && entry() !== null;

  const offsetMissing = () => props.balances.offsetRequired && props.balances.offsetValue === "";
  const canReview = () =>
    isDate(props.cutover.date) &&
    !props.cutover.dateError &&
    !held() &&
    props.balances.disabled !== true &&
    props.balances.problems === 0 &&
    props.balances.anyEntered &&
    !offsetMissing() &&
    stage() !== "reviewing";
  const reviewHint = (): string | null =>
    !isDate(props.cutover.date)
      ? words.dateNeeded
      : props.balances.problems > 0
        ? words.fixAmounts(props.balances.problems)
        : !props.balances.anyEntered
          ? words.nothingEntered
          : offsetMissing()
            ? words.offsetNeeded
            : null;
  const entered = () =>
    props.balances.sections.reduce(
      (count, section) => count + section.rows.filter((row) => row.value.trim() !== "").length,
      0,
    );

  // ---- Which step is open ------------------------------------------------------------------------------------
  // The review while one stands, the balances otherwise, until the person opens the other. A review that arrives,
  // or one that goes because the balances changed, opens the step it belongs to again; the entry takes the focus
  // when it arrives, since the button that was pressed has gone with the step it was in.
  const [chosen, setChosen] = createSignal<string | null | undefined>(undefined);
  const open = () => (chosen() === undefined ? (fresh() ? "review" : "balances") : chosen());
  let caption: HTMLElement | undefined;
  createEffect(
    on(
      fresh,
      (now) => {
        setChosen(undefined);
        if (now) queueMicrotask(() => caption?.focus());
      },
      { defer: true },
    ),
  );

  const ReviewAction = () => (
    <>
      <div class="rt-shadow-actions">
        <Button
          label={words.reviewButton}
          pendingLabel={words.reviewing}
          pending={stage() === "reviewing"}
          disabled={!canReview()}
          onClick={() => props.review.onReview()}
        />
      </div>
      <Show when={reviewHint()}>{(hint) => <p class="rt-hint">{hint()}</p>}</Show>
    </>
  );

  const BalancesStep = () => (
    <div class="rt-shadow-step rt-shadow-stepbody">
      <CutoverStep {...props.cutover} held={held()} />
      <div class="rt-shadow-part">
        <p class="rt-shadow-instruction">
          {isDate(props.cutover.date)
            ? words.balancesOn(shiftDate(props.cutover.date, -1))
            : words.balancesIntro}
        </p>
        <div class="rt-shadow-tools">
          <FileField
            label={words.importCsv}
            hideLabel
            button={words.importCsv}
            accept=".csv,text/csv,text/plain"
            disabled={held() || props.balances.disabled === true}
            onFile={(file) => props.balances.onFile(file)}
          />
          <Button
            variant="quiet"
            label={words.clearAll}
            disabled={!props.balances.anyEntered || held()}
            onClick={() => props.balances.onClear()}
          />
        </div>
        <p class="rt-hint">{words.importHint}</p>
        <Show when={props.balances.file.reading}>
          <p role="status">{words.importReading}</p>
        </Show>
        <Show when={props.balances.file.message}>
          <p role="status">{props.balances.file.message}</p>
        </Show>
        <Show when={props.balances.file.error}>
          <Notice title={words.importFailed} tone="error" role="alert">
            {props.balances.file.error}
          </Notice>
        </Show>
        <Show when={props.balances.offsetRequired}>
          <SelectField
            class="rt-shadow-offset-choice"
            label={words.offsetChoice}
            placeholder={words.offsetPlaceholder}
            value={props.balances.offsetValue}
            disabled={held()}
            items={props.balances.offsetChoices}
            onChange={props.balances.onOffset}
          />
        </Show>
        <BalanceTable
          currency={props.balances.currency}
          sections={props.balances.sections}
          offset={props.balances.offset}
          entered={props.balances.entered}
          totals={props.balances.totals}
          disabled={held() || props.balances.disabled === true}
          onInput={props.balances.onInput}
          onBlur={props.balances.onBlur}
          onToggle={props.balances.onToggleSection}
        />
      </div>
      <Show when={stage() === "reviewed" && !props.review.stale}>
        <IssueList issues={props.review.issues} only="error" />
      </Show>
      {/* A date the field can speak for says so under the field, and only there. */}
      <Show when={props.cutover.error && !props.cutover.dateError}>
        <Notice title={words.recordFailed} tone="error" role="alert">
          {props.cutover.error}
        </Notice>
      </Show>
      <ReviewAction />
    </div>
  );

  const ReviewStep = () => (
    <div class="rt-shadow-step rt-shadow-stepbody">
      <Show when={fresh()} fallback={<ReviewAction />}>
        <IssueList issues={warnings()} only="warning" />
        <Show when={problems().length > 0}>
          <Notice title={words.cannotPost} tone="error" role="alert">
            <ul class="rt-shadow-issues">
              <For each={problems()}>{(problem) => <li>{problem}</li>}</For>
            </ul>
          </Notice>
        </Show>
        <Show when={entry()}>
          {(shown) => (
            <EntryReview
              entry={shown()}
              captionRef={(element) => {
                caption = element;
              }}
            />
          )}
        </Show>
        <Show when={props.post.error && !props.uncertain}>
          <Notice title={words.postRejected} tone="error" role="alert">
            {props.post.error}
          </Notice>
        </Show>
        <div class="rt-shadow-actions">
          <Button
            label={words.post}
            pendingLabel={words.posting}
            pending={props.post.pending}
            disabled={!valid() || held()}
            onClick={() => props.post.onPost()}
          />
        </div>
      </Show>
    </div>
  );

  return (
    <section class="rt-shadow-screen" aria-labelledby={`${uid}-title`}>
      <PageHeader
        titleId={`${uid}-title`}
        titleRef={(element) => {
          heading = element;
        }}
        title={words.openingTitle}
        description={intro.line}
        actions={
          <Show
            when={
              props.state === "ready" &&
              posted() &&
              (props.opening.entryHref !== undefined || props.opening.onReverse !== undefined)
            }
          >
            <PostedMenu entryHref={props.opening.entryHref} onReverse={props.opening.onReverse} />
          </Show>
        }
      />

      <Show when={props.noBook}>
        <NoBook />
      </Show>
      <Show when={!props.noBook && props.state === "loading"}>
        <PageSkeleton shape="form" label={words.loading} />
      </Show>
      <Show when={!props.noBook && props.state === "error"}>
        <Notice title={words.loadFailed} tone="error" role="alert">
          <Show when={props.onRetry}>
            <Button variant="secondary" label={words.retry} onClick={() => props.onRetry?.()} />
          </Show>
        </Notice>
      </Show>

      <Show when={!props.noBook && props.state === "ready"}>
        <Show when={props.error && !props.uncertain}>
          <Notice title={words.requestFailed} tone="error" role="alert">
            {props.error}
          </Notice>
        </Show>
        <Show when={props.uncertain}>
          {(uncertain) => (
            <Notice title={words.uncertainTitle} tone="review" role="alert">
              <p>{words.uncertainBody}</p>
              <Button
                label={words.resume}
                pendingLabel={words.resuming}
                pending={uncertain().resuming}
                onClick={() => props.onResume?.()}
              />
            </Notice>
          )}
        </Show>

        <Show
          when={posted()}
          fallback={
            <>
              <Show when={props.opening.status === "reversed"}>
                <Notice title={words.reversedNote} tone="info" />
              </Show>
              <Show when={props.opening.status === "planned" && stage() !== "reviewed"}>
                <Notice title={words.plannedWaiting} tone="info" />
              </Show>
              <Show when={props.historyStarted}>
                {(on) => (
                  <p class="rt-shadow-history-done" role="status">
                    {words.historyStarted(on())}
                  </p>
                )}
              </Show>
              <Show
                when={props.history}
                fallback={
                  <Steps
                    label={words.stepsLabel}
                    steps={[
                      {
                        id: "balances",
                        title: words.stepBalances,
                        done: fresh(),
                        said: fresh()
                          ? words.saidBalances(entered(), props.cutover.date)
                          : undefined,
                      },
                      { id: "review", title: words.stepReview },
                    ]}
                    open={open() ?? null}
                    onOpen={setChosen}
                    changeLabel={words.change}
                  >
                    {(id) => (id === "balances" ? <BalancesStep /> : <ReviewStep />)}
                  </Steps>
                }
              >
                {(history) => (
                  <section
                    class="rt-shadow-step rt-shadow-history"
                    aria-labelledby={`${uid}-history`}
                  >
                    <h2 id={`${uid}-history`}>
                      {words.historyTitle(history().entries, history().through)}
                    </h2>
                    <p>{words.historyBody}</p>
                    <div class="rt-shadow-actions">
                      <Button
                        label={words.historyStart(history().startOn)}
                        pendingLabel={words.historyStarting}
                        pending={history().pending}
                        disabled={held()}
                        onClick={() => history().onStart()}
                      />
                      <Button
                        variant="quiet"
                        label={words.historyAnyway}
                        disabled={history().pending}
                        onClick={() => history().onAnyway()}
                      />
                    </div>
                  </section>
                )}
              </Show>
            </>
          }
        >
          <section class="rt-shadow-step rt-shadow-posted" aria-labelledby={`${uid}-posted`}>
            <h2
              id={`${uid}-posted`}
              tabindex="-1"
              ref={(element) => {
                confirmation = element;
                if (props.post.done) focusConfirmation();
              }}
            >
              {props.opening.byHand ? words.alreadyByHand : words.posted}
            </h2>
            <Show when={props.opening.byHand}>
              <p>{words.alreadyByHandBody(props.opening.date ?? "")}</p>
            </Show>
            <Show when={props.opening.entry}>
              {(shown) => (
                <EntryReview
                  entry={shown()}
                  title={words.postedCaption(props.opening.date ?? shown().date)}
                />
              )}
            </Show>
            <NextSteps steps={props.nextSteps} />
          </section>
          <Show when={!props.opening.byHand}>
            <section class="rt-shadow-step" aria-labelledby={`${uid}-start`}>
              <h2 id={`${uid}-start`}>{words.stepDate}</h2>
              <CutoverStep {...props.cutover} held={held()} locked />
            </section>
          </Show>
        </Show>
      </Show>
    </section>
  );
}
