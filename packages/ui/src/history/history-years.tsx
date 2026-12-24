import { For, type JSX, Show } from "solid-js";
import { Button } from "../button";
import { formatCount, localToday } from "../format";
import { Notice } from "../notice";
import type { HistoryYearStatusView } from "./types";
import { historyWords } from "./words";
import { scrollEdges } from "../scroll-edges";

const w = historyWords.ledger;

/** Persistent ledger of every fiscal year brought into the book. Follows Bank accounts / Stripe:
 * one 2px ink rule at top (orange only when a year differs), light 1px hairlines inside, plain English
 * status words, and one contextual action right on each row that still needs a step. */
export function HistoryYears(props: {
  years: readonly HistoryYearStatusView[];
  /** Current calendar day (YYYY-MM-DD); an in-progress fiscal year does not offer an inline Close button. */
  today?: string | undefined;
  closingYear?: number | null | undefined;
  closeError?: string | undefined;
  onCloseYear?: ((fiscalYear: number) => void) | undefined;
  onCheckYear?: ((fiscalYear: number) => void) | undefined;
}): JSX.Element {
  const today = () => props.today ?? localToday();
  const hasDiff = () => props.years.some((year) => year.tieOut !== null && !year.tieOut.tied);
  return (
    <div class={hasDiff() ? "rt-history-block rt-history-block--attention" : "rt-history-block"}>
      <Show when={props.closeError}>
        {(message) => <Notice title={message()} tone="problem" role="alert" />}
      </Show>
      <section
        class="rt-table-scroll rt-history-ledger"
        tabindex="0"
        aria-label={w.title}
        ref={scrollEdges}
      >
        <table class="rt-table">
          <thead>
            <tr>
              <th scope="col">{w.year}</th>
              <th scope="col" class="rt-number">
                {w.entries}
              </th>
              <th scope="col">{w.check}</th>
              <th scope="col" class="rt-history-col-status">
                {w.status}
              </th>
              <th scope="col" class="rt-history-col-action">
                <span class="rt-sr-only">{w.action}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={props.years}>
              {(year) => {
                const tied = () => year.tieOut?.tied === true;
                const differs = () => year.tieOut !== null && !year.tieOut.tied;
                const unchecked = () => year.tieOut === null;
                const checkText = () =>
                  year.tieOut === null
                    ? w.notChecked
                    : year.tieOut.tied
                      ? w.tied
                      : w.differs(year.tieOut.differing, formatCount(year.tieOut.differing));
                const closing = () => props.closingYear === year.fiscalYear;
                return (
                  <tr>
                    <th scope="row" class="rt-history-year">
                      {year.fiscalYear}
                      {/* On a phone the status is a grey line under the year, in place of its column. */}
                      <span class="rt-history-year-status">{year.closed ? w.closed : w.open}</span>
                    </th>
                    <td class="rt-number">{formatCount(year.entries)}</td>
                    <td>
                      <span
                        class={
                          differs()
                            ? "rt-history-cell rt-history-cell--attention"
                            : unchecked()
                              ? "rt-history-cell rt-history-cell--muted"
                              : "rt-history-cell"
                        }
                      >
                        <Show when={differs()}>
                          <span class="rt-cell" data-tone="attention" aria-hidden="true" />
                        </Show>
                        {checkText()}
                      </span>
                    </td>
                    <td
                      class={
                        year.closed
                          ? "rt-history-col-status rt-history-cell--muted"
                          : "rt-history-col-status"
                      }
                    >
                      {year.closed ? w.closed : w.open}
                    </td>
                    <td class="rt-history-col-action">
                      <Show when={!year.closed}>
                        <Show
                          when={tied() && year.endsOn <= today() && props.onCloseYear}
                          fallback={
                            <Show when={!tied() && props.onCheckYear}>
                              {(check) => (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  label={differs() ? w.viewDifference : w.checkTrialBalance}
                                  onClick={() => check()(year.fiscalYear)}
                                />
                              )}
                            </Show>
                          }
                        >
                          {(close) => (
                            <Button
                              variant="secondary"
                              size="sm"
                              label={
                                closing()
                                  ? w.closingYear(year.fiscalYear)
                                  : w.closeYear(year.fiscalYear)
                              }
                              disabled={
                                props.closingYear !== null && props.closingYear !== undefined
                              }
                              onClick={() => close()(year.fiscalYear)}
                            />
                          )}
                        </Show>
                      </Show>
                    </td>
                  </tr>
                );
              }}
            </For>
          </tbody>
        </table>
      </section>
    </div>
  );
}
