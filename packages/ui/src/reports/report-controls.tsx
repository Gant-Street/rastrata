import { type JSX, Show } from "solid-js";
import { DateRangeField, type DateRangeValue, type FiscalCalendar } from "../kit";
import { useUi } from "../locale";
import { CompareMenu } from "./compare-menu";
import type { CompareChoice } from "./period";
import { type ReportColumns, reportPeriods, reportRange } from "./url-state";
import { type ViewChoice, type ViewRadioGroup, ViewMenu } from "./view-menu";

/** The choices above a report, on one row: the dates (the kit's `DateRangeField`) and a Compare menu
 * button when comparison applies, and at the end of the row View (Total / By month / By quarter,
 * share of income, zero-balance accounts) and anything the page adds (`children`). Export belongs on the
 * statement's title line (the views' `actions`), not here. The periods come from the book's own fiscal
 * calendar, so an October year has October to December as its first quarter.
 *
 * A comparison and period columns do not combine: when By month or By quarter is active, Compare is
 * hidden rather than shown disabled. */
export function ReportControls(props: {
  /** The book's fiscal years and today: every period is worked out from them. */
  calendar: FiscalCalendar;
  range: DateRangeValue;
  onRange: (range: DateRangeValue) => void;
  compare: CompareChoice;
  onCompare: (compare: CompareChoice) => void;
  /** The statement on screen can be compared with an earlier period. */
  canCompare: boolean;
  /** The comparisons these dates have earlier dates for. Compare is not offered when there are none. */
  compareChoices?: readonly CompareChoice[] | undefined;
  /** Why a comparison is not available for these dates, if it is not. */
  compareNote?: string | undefined;
  by: ReportColumns;
  onBy: (by: ReportColumns) => void;
  /** The statement on screen can be laid out by month or quarter. */
  canBeByMonth: boolean;
  /** Each amount of the profit and loss with its share of total income. Turning it on is the page's cue
   * to take period columns out. */
  share?: boolean | undefined;
  onShare?: ((on: boolean) => void) | undefined;
  /** The statement on screen has income to take a share of (the profit and loss). */
  canShare?: boolean | undefined;
  /** The statement on screen leaves out accounts with no activity (the profit and loss, the balance sheet, the trial
   * balance), and View can show them. */
  canShowEmpty?: boolean | undefined;
  showEmpty?: boolean | undefined;
  onShowEmpty?: ((on: boolean) => void) | undefined;
  disabled?: boolean | undefined;
  /** At the end of the row, after View. */
  children?: JSX.Element;
}): JSX.Element {
  const ui = useUi();
  const t = () => ui.messages.reports;
  const periodInColumns = () => props.canBeByMonth && props.by !== "total";
  /** Column layout choices for statements that support monthly and quarterly breakdowns. */
  const columnGroups = (): ViewRadioGroup[] =>
    props.canBeByMonth
      ? [
          {
            id: "columns",
            value: props.by,
            onChange: (value) => props.onBy(value as ReportColumns),
            items: [
              { value: "total", label: t().toolbar.total },
              { value: "month", label: t().toolbar.byMonth },
              { value: "quarter", label: t().toolbar.byQuarter },
            ],
          },
        ]
      : [];
  /** Toggle choices in View: share of income and zero-balance accounts. */
  const views = (): ViewChoice[] => [
    ...(props.canShare
      ? [
          {
            id: "share",
            label: t().share.label,
            checked: !periodInColumns() && props.share === true,
            onChange: (on: boolean) => props.onShare?.(on),
          },
        ]
      : []),
    ...(props.canShowEmpty
      ? [
          {
            id: "empty",
            label: t().toolbar.emptyAccounts,
            checked: props.showEmpty === true,
            onChange: (on: boolean) => props.onShowEmpty?.(on),
          },
        ]
      : []),
  ];
  const hasViewMenu = () => columnGroups().length > 0 || views().length > 0;
  const showCompare = () => props.canCompare && !periodInColumns();
  /** All dates is a range on a report: the books' first day to today. */
  const chooseRange = (range: DateRangeValue) => {
    const every = range.preset === "all" ? reportRange("all", props.calendar) : undefined;
    props.onRange(every ? { preset: "all", ...every } : range);
  };
  return (
    <fieldset class="rt-report-controls rt-report-no-print" disabled={props.disabled ?? false}>
      <legend class="rt-sr-only">{t().toolbar.group}</legend>
      <div class="rt-period">
        <DateRangeField
          layout="row"
          hideCovers
          value={props.range}
          onChange={chooseRange}
          presets={reportPeriods(props.calendar)}
          calendar={props.calendar}
          disabled={props.disabled ?? false}
        />
      </div>
      {/* The buttons are one row of their own: Compare after the dates and the rest at the end on a wide
          screen, and an even grid on a phone. */}
      <Show when={showCompare() || props.children || hasViewMenu()}>
        <div class="rt-report-actions">
          <Show when={showCompare()}>
            <CompareMenu
              value={props.compare}
              offered={props.compareChoices}
              onChange={props.onCompare}
              disabled={props.disabled ?? false}
            />
          </Show>
          <Show when={hasViewMenu()}>
            <ViewMenu
              label={t().toolbar.view}
              radioGroups={columnGroups()}
              choices={views()}
              disabled={props.disabled ?? false}
            />
          </Show>
          {props.children}
        </div>
      </Show>
      <Show when={props.compareNote && showCompare() && props.compare !== "none"}>
        <p class="rt-hint">{props.compareNote}</p>
      </Show>
    </fieldset>
  );
}
