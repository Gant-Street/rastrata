import { type JSX, Show } from "solid-js";
import { useUi } from "../locale";

/** What a report is, above its table: which statement, then for which book, which dates and on which
 * basis ("Profit and loss", then "Willow Lane Studio, Jan 1 to Oct 4, 2026, Cash basis"). It prints
 * with the statement, so a page torn from a binder still says what it is. When the page header above
 * already carries the statement title (`hideTitle`), no duplicate heading element is emitted. What can be
 * done with the statement (Export) sits at the end of the title line. */
export function ReportContext(props: {
  title: string;
  /** The dates in words: "Jan 1 to Oct 4, 2026", or "As of Oct 4, 2026". */
  period: string;
  basis: "cash" | "accrual";
  bookName?: string | undefined;
  /** Names the heading so the statement's region can point at it. */
  headingId: string;
  /** Omit the inner h2 when the page header already shows the statement title. */
  hideTitle?: boolean | undefined;
  /** What can be done with the statement, such as Export, at the end of the title line. */
  actions?: JSX.Element;
}) {
  const ui = useUi();
  const t = () => ui.messages.reports.header;
  return (
    <header class="rt-report-context" data-facts>
      <Show when={!props.hideTitle}>
        <h2 id={props.headingId}>{props.title}</h2>
      </Show>
      <p class="rt-report-line">
        <Show when={props.bookName}>
          <span class="rt-report-book">{props.bookName}</span>
        </Show>
        <span class="rt-report-when">
          <span class="rt-report-period">{props.period}</span>
          <span class="rt-report-basis">
            {props.basis === "cash" ? t().basisCash : t().basisAccrual}
          </span>
        </span>
      </p>
      <Show when={props.actions}>
        <div class="rt-report-context-actions rt-report-no-print">{props.actions}</div>
      </Show>
    </header>
  );
}
