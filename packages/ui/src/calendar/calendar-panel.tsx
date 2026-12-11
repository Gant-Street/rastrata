import { type JSX, Show } from "solid-js";
import type { CalendarView } from "./types";
import { words } from "./words";

/** When a fiscal year starts, said only for a year that does not start in January, because January is what
 * everyone expects. What the calendar covers is not said: it grows on its own (an entry dated after its last
 * day adds the fiscal years it needs, 2026-11-05), so there is nothing here to press, and the year above
 * already says its dates. */
export function CalendarLine(props: { calendar: CalendarView }): JSX.Element {
  const starts = () => words.yearStarts(props.calendar.fiscalYearStartMonth);
  return (
    <Show when={starts()}>
      <p>{starts()}</p>
    </Show>
  );
}

/** The calendar's line under its own heading, for a page that sets it out as a section. */
export function CalendarSummary(props: { calendar: CalendarView }): JSX.Element {
  return (
    <section class="rt-cal-summary" aria-labelledby="rt-cal-summary-title">
      <h2 id="rt-cal-summary-title" class="rt-cal-label">
        {words.calendar}
      </h2>
      <CalendarLine calendar={props.calendar} />
    </section>
  );
}
