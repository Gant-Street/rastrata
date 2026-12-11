import { children, createMemo, createSignal, createUniqueId, For, Show, type JSX } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { CalendarLine } from "../calendar/calendar-panel";
import { PeriodHistoryList } from "../calendar/period-history";
import { periodActionId } from "../calendar/period-action";
import type { CalendarView, FiscalYearView, HistoryEntry } from "../calendar/types";
import { FiscalYearPicker, YearSummary } from "../calendar/year-picker";
import { CloseNotes } from "../catchall/close-notes";
import type { CloseNote } from "../catchall/types";
import { Dialog } from "../dialog";
import { EmptyState } from "../kit";
import { Details } from "../kit/details";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Tabs } from "../tabs";
import type { CloseLine, CloseVarianceSummary } from "./close-logic";
import { closeWords, type PeriodUnit } from "./close-words";

/** The line under the title: how far the books are closed. Until a month is closed it says what closing is,
 * once; after that the date is the whole line. It takes the cursor after a close or a reopening, so a screen
 * reader says where the books now stand. */
export function CloseLead(props: {
  id?: string | undefined;
  /** The last day the books are closed through, as it is shown ("Oct 31, 2026"); null when none is. */
  through: string | null;
  /** Something can be closed now. */
  hasWork: boolean;
  unit?: PeriodUnit | undefined;
}): JSX.Element {
  const w = closeWords;
  return (
    <p class="rt-close-through" id={props.id} tabindex="-1">
      <Show
        when={props.through}
        fallback={
          <>
            <strong>{props.hasWork ? w.nothingClosed : w.nothingToClose}</strong>{" "}
            {w.explanation(props.unit)}
          </>
        }
      >
        {(date) => <strong>{w.closedThrough(date())}</strong>}
      </Show>
    </p>
  );
}

/** The scheduled entries that are due through the card's month, and the one quiet way to post them. */
export interface CloseDue {
  readonly count: number;
  /** What they come to, as an exact money string. */
  readonly amount: string;
  /** The person may post. One who may not is shown where the schedules are instead. */
  readonly mayPost: boolean;
  readonly posting: boolean;
  readonly onPost: () => void;
  /** Where the schedules are listed. */
  readonly schedulesHref?: string | undefined;
}

/** What is left before something can close, under "Before October 2026 can close": the book's own facts, set
 * out as sentences, each with the one place that deals with it. It sits right above the button it keeps
 * waiting, which points at it with `aria-describedby` (the heading's id and the list's id). */
export function CloseLeftBlock(props: {
  heading: string;
  headingId: string;
  listId: string;
  lines: readonly CloseLine[];
}): JSX.Element {
  return (
    <div class="rt-close-before">
      <h3 id={props.headingId}>{props.heading}</h3>
      <ul class="rt-close-left" id={props.listId} data-facts="">
        <For each={props.lines}>
          {(line) => (
            <li class="rt-close-line">
              <span class="rt-close-text">
                <bdi dir="auto">{line.text}</bdi>
              </span>
              <Show when={line.action}>
                {(action) => (
                  <UiLink
                    class="rt-button"
                    data-variant="secondary"
                    data-size="sm"
                    href={action().href}
                    aria-label={action().name}
                  >
                    {action().label}
                  </UiLink>
                )}
              </Show>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

/** The scheduled entries that are due: one line of the card, with a secondary button. Close stays the only
 * main button on the page. */
function CloseDueLine(props: { due: CloseDue }): JSX.Element {
  const w = closeWords;
  return (
    <div class="rt-close-due">
      <span class="rt-cell" data-tone="attention" aria-hidden="true" />
      <p>
        {w.dueLead(props.due.count)} <Money value={props.due.amount} />
        {w.dueTail(props.due.count)}
      </p>
      <Show
        when={props.due.mayPost}
        fallback={
          <Show when={props.due.schedulesHref}>
            {(href) => (
              <UiLink class="rt-button" data-variant="secondary" data-size="sm" href={href()}>
                {w.openSchedules}
              </UiLink>
            )}
          </Show>
        }
      >
        <Button
          variant="secondary"
          size="sm"
          label={w.postDue}
          pending={props.due.posting}
          pendingLabel={w.postingDue}
          onClick={props.due.onPost}
        />
      </Show>
    </div>
  );
}

export interface CloseCardProps {
  /** The month the books would be closed through: "October 2026". */
  label: string;
  /** `checking` until the month's checklist has been read; `failed` when it could not be, so nothing here
   * is current. */
  state: "checking" | "ready" | "failed";
  /** What is left, each with the one place that deals with it. Empty when the month can be closed. */
  left: readonly CloseLine[];
  /** What does not stand in the way and is worth a look first, as sentences. */
  look?: readonly string[] | undefined;
  /** What the month notes without making it a thing to do: money collecting in an account for what fits
   * nowhere else. A note never keeps a month from closing. */
  notes?: readonly CloseNote[] | undefined;
  /** Period-over-period variances, missing recurring payees and unusual balances, folded out of the way.
   * Never keeps a month from closing. */
  variance?: CloseVarianceSummary | null | undefined;
  /** The close is on its way. */
  closing?: boolean | undefined;
  /** A write is retained or under way: the button waits. */
  blocked?: boolean | undefined;
  /** Why the button waits while `blocked`, said beside it ("Check whether your last change saved, then close."). */
  blockedReason?: string | undefined;
  /** The latest month cannot close yet, so the card is about this earlier one: its short name ("January"), for
   * the line that says why ("Months close in order. Finish January first."). */
  inOrder?: string | undefined;
  /** The person may close. One who may not is told who does, in place of the button. */
  mayClose?: boolean | undefined;
  /** Scheduled entries that are due through the month, said as one line with a quiet button. */
  due?: CloseDue | null | undefined;
  /** How a close ended short: which month would not close. */
  stopped?: string | null | undefined;
  /** The button's id, so the page can put the cursor back on it. */
  buttonId?: string | undefined;
  onClose: () => void;
  onRetry: () => void;
  /** What the host puts in the card: the review of a close whose plan has something to read. */
  panel?: JSX.Element;
  unit?: PeriodUnit | undefined;
}

/** The one card of Close the books: the months that can be closed now, named by the last of them, what is
 * left before they can (each line with its one button), and "Close through October 2026", which works when
 * nothing is left. What is done is not listed: the list is only what a person still has to do. What is left
 * sits right above the button it keeps waiting, under "Before October 2026 can close", and is the button's
 * description; anything else that keeps it waiting is said beside it. */
export function CloseCard(props: CloseCardProps): JSX.Element {
  const w = closeWords;
  const titleId = createUniqueId();
  const leftId = createUniqueId();
  const listId = createUniqueId();
  const reasonId = createUniqueId();
  const ready = () => props.state === "ready" && props.left.length === 0;
  /** Said beside the button: why it waits, when a change is still in hand and nothing else is left. */
  const reason = () =>
    ready() && props.blocked === true && props.closing !== true ? props.blockedReason : undefined;
  const describedBy = () =>
    props.left.length > 0 ? `${leftId} ${listId}` : reason() ? reasonId : undefined;
  return (
    <section
      class="rt-close-card"
      aria-labelledby={titleId}
      data-state={props.state}
      data-ready={ready() ? "" : undefined}
    >
      <h2 id={titleId}>{w.through(props.label)}</h2>
      <Show when={props.inOrder}>
        {(period) => <p class="rt-close-order">{w.inOrder(period(), props.unit)}</p>}
      </Show>
      <Show when={props.stopped}>
        {(message) => (
          <p class="rt-close-run-stopped" role="alert">
            {message()}
          </p>
        )}
      </Show>
      <Show when={props.state === "checking"}>
        <p role="status" class="rt-hint">
          {w.checking}
        </p>
      </Show>
      <Show when={props.state === "failed"}>
        <p role="alert">{w.checkFailed(props.unit)}</p>
        <div class="rt-close-actions">
          <Button variant="secondary" size="sm" label={w.retry} onClick={props.onRetry} />
        </div>
      </Show>
      <Show when={props.due && props.due.count > 0 ? props.due : undefined}>
        {(due) => <CloseDueLine due={due()} />}
      </Show>
      <Show when={props.state === "ready"}>
        <CloseNotes notes={props.notes ?? []} onRetry={props.onRetry} />
        <Show when={(props.look ?? []).length > 0}>
          <div class="rt-close-look">
            <Details summary={w.look((props.look ?? []).length)}>
              <ul data-facts="">
                <For each={props.look}>
                  {(text) => (
                    <li>
                      <bdi dir="auto">{text}</bdi>
                    </li>
                  )}
                </For>
              </ul>
            </Details>
          </div>
        </Show>
        <Show when={props.variance && props.variance.items.length > 0 ? props.variance : undefined}>
          {(found) => <CloseVariances found={found()} />}
        </Show>
        {props.panel}
        <Show when={props.left.length > 0}>
          <CloseLeftBlock
            heading={w.before(props.label)}
            headingId={leftId}
            listId={listId}
            lines={props.left}
          />
        </Show>
        <div class="rt-close-actions">
          <Show when={props.mayClose !== false} fallback={<p class="rt-hint">{w.ownerCloses}</p>}>
            <Button
              id={props.buttonId}
              label={w.closeThrough(props.label)}
              disabled={!ready() || props.blocked === true}
              pending={props.closing === true}
              pendingLabel={w.closing.working(props.label)}
              aria-describedby={describedBy()}
              onClick={props.onClose}
            />
            <Show when={reason()}>
              {(text) => (
                <p class="rt-hint" id={reasonId}>
                  {text()}
                </p>
              )}
            </Show>
          </Show>
        </div>
      </Show>
    </section>
  );
}

/** A month that is closed, with the way to open it again. */
export interface ClosedMonth {
  readonly id: string;
  readonly label: string;
  /** Its close no longer matches the books (an earlier month was reopened since). */
  readonly superseded: boolean;
  readonly reportHref: string | null;
}

/** The variances (period-over-period changes, recurring payees that did not come, unusual balances): one
 * line in the card that says how many, and a button that opens them in a sheet at the side, where each has
 * its way to look closer. They never keep a month from closing. */
function CloseVariances(props: { found: CloseVarianceSummary }): JSX.Element {
  const w = closeWords.variance;
  const [open, setOpen] = createSignal(false);
  return (
    <div class="rt-close-variance-bar">
      <span class="rt-close-variance-summary">{props.found.summary}</span>
      <Button variant="secondary" size="sm" label={w.review} onClick={() => setOpen(true)} />
      <Dialog
        open={open()}
        onOpenChange={setOpen}
        placement="end"
        title={props.found.summary}
        closeLabel={w.close}
        class="rt-close-variance-sheet"
      >
        <ul class="rt-close-variance-list" data-facts="">
          <For each={props.found.items}>
            {(item) => (
              <li class="rt-close-variance-row">
                <span class="rt-close-variance-name">
                  <bdi dir="auto">{item.label}</bdi>
                  <small>
                    <bdi dir="auto">{item.detail}</bdi>
                  </small>
                </span>
                <span class="rt-number">
                  <Money value={item.amount} />
                </span>
                <Show when={item.href && item.actionLabel}>
                  <UiLink
                    class="rt-close-variance-link"
                    href={item.href as string}
                    aria-label={item.actionName ?? item.actionLabel}
                  >
                    {item.actionLabel}
                  </UiLink>
                </Show>
              </li>
            )}
          </For>
        </ul>
        <Show when={props.found.compareHref}>
          {(href) => (
            <p class="rt-close-variance-actions">
              <UiLink class="rt-button" data-variant="secondary" data-size="sm" href={href()}>
                {w.compareReport}
              </UiLink>
            </p>
          )}
        </Show>
      </Dialog>
    </div>
  );
}

/** The closed months, newest first, each with Reopen. Reopening is rare and may undo later closes, so the
 * list is a view of its own beside the close. When a close no longer matches the books it says so first:
 * that is the one thing here a person has to do something about. */
export function ClosedMonths(props: {
  months: readonly ClosedMonth[];
  blocked?: boolean | undefined;
  /** The person may reopen. One who may not sees the list and the reports, and no button. */
  mayReopen?: boolean | undefined;
  onReopen: (id: string) => void;
  /** What the host puts after the list (its review panel for a reopening). */
  panel: JSX.Element;
  unit?: PeriodUnit | undefined;
}): JSX.Element {
  const w = closeWords.closedMonths;
  const stale = () => props.months.filter((month) => month.superseded).length;
  return (
    <Show when={props.months.length > 0}>
      <div class="rt-close-closed">
        <Show when={stale() > 0}>
          <p class="rt-close-stale" role="status">
            {w.stale(stale(), props.unit)}
          </p>
        </Show>
        <ul class="rt-close-closed-list" aria-label={w.title(props.months.length, props.unit)}>
          <For each={props.months}>
            {(month) => (
              <li class="rt-close-closed-row">
                <span>
                  <bdi>{month.label}</bdi>
                  <Show when={month.superseded}>
                    <small>
                      {" "}
                      ({w.superseded}. {w.closeAgainHint})
                    </small>
                  </Show>
                </span>
                <Show when={month.reportHref && !month.superseded}>
                  <UiLink href={month.reportHref as string}>{w.report}</UiLink>
                </Show>
                <Show when={props.mayReopen !== false}>
                  {/* The row names the month; the button's own name says it again for a screen reader. */}
                  <button
                    {...buttonAttrs({ variant: "secondary", size: "sm" })}
                    type="button"
                    id={periodActionId(month.id)}
                    aria-label={w.reopenNamed(month.label)}
                    disabled={props.blocked === true}
                    onClick={() => props.onReopen(month.id)}
                  >
                    {w.reopen}
                  </button>
                </Show>
              </li>
            )}
          </For>
        </ul>
        {props.panel}
      </div>
    </Show>
  );
}

/** The fiscal year: its dates, how many of its periods are closed and the way into closing it; a book with
 * several years chooses one here. */
export function CloseYear(props: {
  year: FiscalYearView;
  years: readonly FiscalYearView[];
  onYear: (year: number) => void;
  booksBegan?: string | null | undefined;
  blocked?: boolean | undefined;
  /** The page's main button is this one: nothing else on it can be closed. */
  main?: boolean | undefined;
  /** The person may close. */
  mayClose?: boolean | undefined;
  unit?: PeriodUnit | undefined;
  onCloseYear: () => void;
}): JSX.Element {
  return (
    <div class="rt-close-year">
      <Show when={props.years.length > 1}>
        <FiscalYearPicker
          years={props.years}
          value={props.year.fiscalYear}
          onChange={props.onYear}
        />
      </Show>
      <YearSummary
        year={props.year}
        booksBegan={props.booksBegan ?? null}
        blocked={props.blocked ?? false}
        secondary={props.main !== true}
        mayClose={props.mayClose}
        unit={props.unit}
        onCloseYear={props.onCloseYear}
      />
    </div>
  );
}

/** When a fiscal year starts (only when it is not January), and every close and reopening the book has
 * recorded: a record to look something up in, under the year. Who made each change is on the list of
 * changes, which the history links to with only the closes and reopenings shown. */
export function CloseCalendar(props: {
  calendar: CalendarView;
  history: readonly HistoryEntry[];
  /** Where the closes and reopenings are listed with who made each one. */
  whoHref?: string | undefined;
}): JSX.Element {
  return (
    <div class="rt-close-calendar">
      <CalendarLine calendar={props.calendar} />
      <PeriodHistoryList entries={props.history} />
      <Show when={props.history.length > 0 ? props.whoHref : undefined}>
        {(href) => (
          <p class="rt-close-who">
            <UiLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href={href()}>
              {closeWords.calendar.who}
            </UiLink>
          </p>
        )}
      </Show>
    </div>
  );
}

/** The views of Close the books. */
export type CloseTab = "now" | "closed" | "year";

/** Close the books as one sheet under one rule, with three views across its top: what can be closed now,
 * the closed months, and the fiscal year with the calendar's history. It opens on the view that needs the
 * person: the closed months when a close no longer matches the books, the year when it has ended and only
 * the year is left, and otherwise what can be closed now. When every completed period is closed, "Close
 * now" says so as the work done. */
export function CloseTabs(props: {
  /** How far the books are closed, as it is shown ("Oct 31, 2026"); null when nothing is. */
  through: string | null;
  /** The id of the line that says how far, where the page puts the cursor after a close. */
  leadId?: string | undefined;
  /** Something can be closed now: the card is shown. */
  hasCard: boolean;
  /** The card of what can be closed now. */
  card?: JSX.Element;
  /** The year has ended and something in it is left to close. */
  yearNeeds?: boolean | undefined;
  closedCount: number;
  /** How many closes no longer match the books. */
  stale?: number | undefined;
  unit?: PeriodUnit | undefined;
  /** The view, when the page holds it (it opens the year after a year-end); otherwise the sheet does. */
  value?: CloseTab | undefined;
  onChange?: ((tab: CloseTab) => void) | undefined;
  closed: JSX.Element;
  year: JSX.Element;
  history: JSX.Element;
}): JSX.Element {
  const w = closeWords;
  // Each view is made once: switching views, or a count changing in a tab's name, never rebuilds one (a
  // review panel half filled in stays as it was).
  const card = children(() => props.card);
  const closed = children(() => props.closed);
  const year = children(() => props.year);
  const history = children(() => props.history);
  const [own, setOwn] = createSignal<CloseTab | undefined>(undefined);
  const first = (): CloseTab =>
    (props.stale ?? 0) > 0 ? "closed" : props.yearNeeds === true && !props.hasCard ? "year" : "now";
  const current = (): CloseTab => {
    const wanted = props.value ?? own() ?? first();
    return wanted === "closed" && props.closedCount === 0 ? "now" : wanted;
  };
  const done = () => !props.hasCard && props.yearNeeds !== true && props.through !== null;
  const now = (
    <div class="rt-close-now">
      <Show
        when={!done()}
        fallback={
          <div class="rt-close-done" id={props.leadId} tabindex="-1">
            <EmptyState
              mark="closed-book"
              tone="accomplished"
              title={w.doneTitle(props.through ?? "")}
              headingLevel={2}
            >
              {w.doneBody(props.unit)}
            </EmptyState>
          </div>
        }
      >
        <CloseLead
          id={props.leadId}
          through={props.through}
          hasWork={props.hasCard}
          unit={props.unit}
        />
        <Show when={props.hasCard}>{card()}</Show>
      </Show>
    </div>
  );
  const yearView = (
    <div class="rt-close-year-view">
      {year()}
      {history()}
    </div>
  );
  const items = createMemo(() => [
    { value: "now", label: w.tabs.now, content: now },
    ...(props.closedCount > 0
      ? [
          {
            value: "closed",
            label: w.tabs.closed(props.unit),
            count: props.closedCount,
            content: closed(),
          },
        ]
      : []),
    { value: "year", label: w.tabs.year, content: yearView },
  ]);
  return (
    <div class="rt-sheet rt-close-sheet">
      <Tabs
        label={w.tabs.label}
        value={current()}
        onChange={(value) => {
          setOwn(value as CloseTab);
          props.onChange?.(value as CloseTab);
        }}
        items={items()}
      />
    </div>
  );
}
