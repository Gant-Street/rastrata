import { Tooltip, useTooltip } from "@ark-ui/solid/tooltip";
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  type JSX,
  Show,
  splitProps,
} from "solid-js";
import { PageSkeleton } from "./skeleton";
import { Button } from "./button";
import { EmptyState } from "./kit/empty-state";
import {
  formatCompactCount,
  formatCount,
  formatMoney,
  isNegativeMoney,
  moneyDifference,
  moneySum,
} from "./format";
import { barHeight, niceTop, scaleLines, tallest } from "./home-scale";
import type { MoneyMonthView } from "./home-types";
import { homeWords } from "./home-words";
import { useUi } from "./locale";
import { Money } from "./money";
import { Notice } from "./notice";
import { FloatingPortal } from "./portal";

const words = homeWords.money;

/** A month's figures, with its net (in less out) worked out exactly in cents; null for a month that has
 * no figures (before the books began, or not read). */
interface MonthFigures {
  readonly income: string;
  readonly expenses: string;
  readonly net: string;
}

/** Why a month has no figures, from its `gap` or else its note: before the books, or not read. */
const gapOf = (month: MoneyMonthView): "before" | "unread" | undefined =>
  month.income !== null && month.expenses !== null
    ? undefined
    : (month.gap ?? (month.note === words.beforeBooks ? "before" : "unread"));

/** The net of every month drawn, exactly; null while a month in the books could not be read, because a
 * total that leaves a month out would disagree with the bars. Months before the books add nothing. */
const windowNet = (months: readonly MoneyMonthView[]): string | null => {
  if (months.some((month) => gapOf(month) === "unread")) return null;
  const read = months.flatMap((month) => {
    const figures = figuresOf(month);
    return figures ? [figures.net] : [];
  });
  return read.length > 0 ? moneySum(read) : null;
};

/** A tick on the scale: whole units, and from six figures up in short form ("8M"), so it fits the
 * room beside the plot. */
const tickText = (cents: bigint, top: bigint, locale: string): string => {
  const units = Number(cents / 100n);
  return top / 100n >= 100_000n ? formatCompactCount(units, locale) : formatCount(units, locale);
};

const figuresOf = (month: MoneyMonthView): MonthFigures | null =>
  month.income === null || month.expenses === null
    ? null
    : {
        income: month.income,
        expenses: month.expenses,
        net: moneyDifference(month.income, [month.expenses]),
      };

/** "Money in and out": the last six months as two thin square bars a month, solid for what came in and
 * hatched for what went out (so no meaning rests on colour), over a grid cut in four. Each month is a
 * button: pointing at it, focusing it or tapping it opens one small card right above it with the
 * month's in, out and net, and the other months step back. The line under the chart is the net of the
 * months it draws (a loss said as a loss) and never changes while a person looks; where the summary above
 * already says a net profit, there is no such line, so the page never shows two. The same figures are a
 * table for a screen reader. For an accrual book it says income and expenses, because those are not
 * money. A month that could not be read is a dashed outline marked "Not read", and the months before the
 * books began are shaded and labelled, so neither reads as a month with no money; a drawing of nothing
 * is replaced by one sentence. */
export function MoneyInOut(props: {
  months: readonly MoneyMonthView[];
  /** A cash book: the figures are money in and out. Otherwise they are income and expenses. */
  cash: boolean;
  currency: string;
  state: "loading" | "ready" | "error";
  /** Something is recorded in these months. */
  any: boolean;
  /** The summary above says the year's net profit: the chart says no net of its own under it (each month's
   * net is still in its card). */
  hideNet?: boolean | undefined;
  onRetry?: () => void;
  headingLevel?: 2 | 3;
}): JSX.Element {
  const ui = useUi();
  const headingId = createUniqueId();
  // One pattern of hatching per chart, so two charts on a page never share (or lose) one.
  const hatchId = `rt-inout-hatch-${createUniqueId()}`;
  const top = createMemo(() => niceTop(tallest(props.months)));
  const lines = createMemo(() => scaleLines(top()));
  const net = createMemo(() => windowNet(props.months));
  // The months before the books began come first: one shaded run, labelled once.
  const before = createMemo(() => {
    const first = props.months.findIndex((month) => gapOf(month) !== "before");
    return first === -1 ? props.months.length : first;
  });

  // One readout for the chart, shared by every month: Ark moves it to the month that is pointed at or
  // focused, and a tap or Enter opens or closes it. It answers at once (no delay to open).
  const readout = useTooltip({
    openDelay: 0,
    closeDelay: 80,
    closeOnClick: false,
    // Beside the month, over the sibling months that have stepped back, so the heading, legend,
    // and month labels stay uncovered; flips to the other side on the rightmost months.
    positioning: {
      strategy: "fixed",
      placement: "right",
      gutter: 10,
      flip: ["left", "top", "bottom"],
      shift: 8,
      overflowPadding: 8,
    },
  });
  const seen = createMemo(() => (readout().open ? (readout().triggerValue ?? null) : null));
  const seenMonth = createMemo(() => props.months.find((month) => month.month === seen()) ?? null);

  // One stop in the tab order for the whole chart: the arrows move between the months.
  const [current, setCurrent] = createSignal<string | null>(null);
  const tabStop = createMemo(() => current() ?? props.months[0]?.month ?? null);
  const buttons = new Map<string, HTMLButtonElement>();
  let lastPointer: string | null = null;

  const toggle = (month: string) => {
    const api = readout();
    if (api.open && api.triggerValue === month) {
      api.setOpen(false);
      return;
    }
    api.setTriggerValue(month);
    if (!api.open) api.setOpen(true);
  };

  const move = (event: KeyboardEvent, index: number) => {
    const rtl = getComputedStyle(event.currentTarget as Element).direction === "rtl";
    const last = props.months.length - 1;
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? last
          : step === undefined
            ? null
            : Math.min(last, Math.max(0, index + step));
    if (next === null) return;
    event.preventDefault();
    const target = props.months[next];
    if (!target) return;
    setCurrent(target.month);
    buttons.get(target.month)?.focus();
  };

  const label = (month: MoneyMonthView): string => {
    const figures = figuresOf(month);
    if (!figures) return words.monthNote(month.name, month.note ?? "");
    return words.monthLabel(
      props.cash,
      month.name,
      formatMoney(figures.income, ui.locale),
      formatMoney(figures.expenses, ui.locale),
      formatMoney(figures.net, ui.locale),
    );
  };

  /** A swatch of a series: a square of ink, or of the chart's hatching. */
  const swatch = (series: "in" | "out") => (
    <svg class="rt-inout-swatch" data-series={series} aria-hidden="true">
      <rect
        width="100%"
        height="100%"
        fill={series === "in" ? "currentColor" : `url(#${hatchId})`}
      />
    </svg>
  );

  return (
    <section
      class="rt-sheet rt-inout"
      aria-labelledby={headingId}
      aria-busy={props.state === "loading"}
    >
      <div class="rt-inout-head">
        <Show
          when={props.headingLevel === 3}
          fallback={
            <h2 id={headingId} class="rt-home-heading">
              {words.heading(props.cash)}
            </h2>
          }
        >
          <h3 id={headingId} class="rt-home-heading">
            {words.heading(props.cash)}
          </h3>
        </Show>
      </div>

      <Show when={props.state === "loading"}>
        <PageSkeleton shape="chart" label={words.loading} />
      </Show>

      <Show when={props.state === "error"}>
        <Notice title={words.failedTitle} tone="error" role="alert">
          <p>{words.failedBody}</p>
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

      <Show when={props.state === "ready"}>
        <Show when={props.any} fallback={<EmptyState live>{words.nothing}</EmptyState>}>
          {/* The hatching, drawn once in device pixels, so it stays sharp at any zoom. */}
          <svg class="rt-inout-defs" aria-hidden="true">
            <defs>
              <pattern
                id={hatchId}
                width="4"
                height="4"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="1.5" height="4" fill="currentColor" />
              </pattern>
            </defs>
          </svg>

          <ul class="rt-inout-legend" aria-hidden="true">
            <li>
              {swatch("in")}
              {words.in(props.cash)}
            </li>
            <li>
              {swatch("out")}
              {words.out(props.cash)}
            </li>
          </ul>

          <Tooltip.RootProvider value={readout} lazyMount unmountOnExit>
            {/* A figure, not an image: the months inside it are buttons a person can reach. */}
            <figure
              class="rt-inout-chart"
              aria-label={words.chartLabel(props.cash, props.months.length)}
            >
              <div class="rt-inout-plot">
                <div class="rt-inout-grid" aria-hidden="true">
                  <For each={lines()}>
                    {(line, index) => (
                      <div
                        class="rt-inout-line"
                        data-axis={index() === 0 ? "" : undefined}
                        style={{ bottom: `${(index() * 100) / (lines().length - 1)}%` }}
                      >
                        <span class="rt-inout-tick">{tickText(line, top(), ui.locale)}</span>
                      </div>
                    )}
                  </For>
                </div>
                <Show when={before() > 0}>
                  <div
                    class="rt-inout-before"
                    aria-hidden="true"
                    style={{ "inline-size": `${(before() * 100) / props.months.length}%` }}
                  >
                    <span>{words.beforeBooks}</span>
                  </div>
                </Show>
                <div class="rt-inout-cols" data-active={seen() !== null ? "" : undefined}>
                  <For each={props.months}>
                    {(month, index) => (
                      <Tooltip.Trigger
                        value={month.month}
                        type="button"
                        class="rt-inout-col"
                        data-gap={gapOf(month)}
                        data-seen={seen() === month.month ? "" : undefined}
                        tabIndex={tabStop() === month.month ? 0 : -1}
                        aria-label={label(month)}
                        onPointerDown={(event: PointerEvent) => {
                          lastPointer = event.pointerType;
                        }}
                        // A mouse already shows the month by pointing at it; a tap, Enter or Space opens
                        // it, and a second one puts it away. (A finger that scrolls the page ends in a
                        // cancel, not a click.)
                        onClick={() => {
                          const pointer = lastPointer;
                          lastPointer = null;
                          if (pointer !== "mouse") toggle(month.month);
                        }}
                        onFocus={() => setCurrent(month.month)}
                        onKeyDown={(event: KeyboardEvent) => move(event, index())}
                        asChild={(attrs) => {
                          // The button's own name already says the figures the card shows: it is not
                          // also described by the card, which would read them twice.
                          const [, rest] = splitProps(attrs(), ["aria-describedby"]);
                          return (
                            <button
                              {...(rest as JSX.ButtonHTMLAttributes<HTMLButtonElement>)}
                              ref={(element: HTMLButtonElement) =>
                                buttons.set(month.month, element)
                              }
                            >
                              <span class="rt-inout-bars" aria-hidden="true">
                                <Show when={gapOf(month) === "unread"}>
                                  <span class="rt-inout-unread" />
                                </Show>
                                <svg
                                  class="rt-inout-bar"
                                  aria-hidden="true"
                                  data-series="in"
                                  style={{ height: `${barHeight(month.income, top())}%` }}
                                >
                                  <rect width="100%" height="100%" fill="currentColor" />
                                </svg>
                                <svg
                                  class="rt-inout-bar"
                                  aria-hidden="true"
                                  data-series="out"
                                  style={{ height: `${barHeight(month.expenses, top())}%` }}
                                >
                                  <rect width="100%" height="100%" fill={`url(#${hatchId})`} />
                                </svg>
                              </span>
                              <span class="rt-inout-month" aria-hidden="true">
                                {month.short}
                                <Show when={gapOf(month) === "unread"}>
                                  <span class="rt-inout-month-note">{words.notReadShort}</span>
                                </Show>
                              </span>
                            </button>
                          );
                        }}
                      />
                    )}
                  </For>
                </div>
              </div>
            </figure>

            <FloatingPortal>
              <Tooltip.Positioner>
                <Tooltip.Content class="rt-popup rt-inout-readout">
                  <Show when={seenMonth()}>
                    {(month) => (
                      <>
                        <p class="rt-inout-readout-month">{month().name}</p>
                        <Show
                          when={figuresOf(month())}
                          fallback={<p class="rt-inout-readout-note">{month().note}</p>}
                        >
                          {(figures) => (
                            <dl class="rt-inout-readout-rows">
                              <div>
                                <dt>
                                  {swatch("in")}
                                  {words.in(props.cash)}
                                </dt>
                                <dd>
                                  <Money value={figures().income} />
                                </dd>
                              </div>
                              <div>
                                <dt>
                                  {swatch("out")}
                                  {words.out(props.cash)}
                                </dt>
                                <dd>
                                  <Money value={figures().expenses} />
                                </dd>
                              </div>
                              <div data-net="">
                                <dt>{words.net}</dt>
                                <dd>
                                  <Money value={figures().net} />
                                </dd>
                              </div>
                            </dl>
                          )}
                        </Show>
                      </>
                    )}
                  </Show>
                </Tooltip.Content>
              </Tooltip.Positioner>
            </FloatingPortal>
          </Tooltip.RootProvider>

          <table class="rt-sr-only">
            <caption class="rt-sr-only">
              {words.tableCaption(props.cash)} ({props.currency})
            </caption>
            <thead>
              <tr>
                <th scope="col">{words.month}</th>
                <th scope="col" class="rt-number">
                  {words.in(props.cash)}
                </th>
                <th scope="col" class="rt-number">
                  {words.out(props.cash)}
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={props.months}>
                {(month) => (
                  <tr>
                    <th scope="row">{month.name}</th>
                    <Show
                      when={month.income !== null && month.expenses !== null}
                      fallback={
                        <td colSpan={2} class="rt-inout-note">
                          {month.note}
                        </td>
                      }
                    >
                      <td class="rt-number">
                        <Money value={month.income as string} />
                      </td>
                      <td class="rt-number">
                        <Money value={month.expenses as string} />
                      </td>
                    </Show>
                  </tr>
                )}
              </For>
            </tbody>
          </table>

          <Show when={!props.hideNet && net()}>
            {(total) => (
              <dl class="rt-inout-facts">
                <div>
                  <dt>{words.window(props.months.length)}</dt>
                  <dd>
                    <span>
                      {isNegativeMoney(total()) ? words.netLoss : words.netProfit}{" "}
                      <Money value={isNegativeMoney(total()) ? total().slice(1) : total()} />
                    </span>
                  </dd>
                </div>
              </dl>
            )}
          </Show>
        </Show>
      </Show>
    </section>
  );
}
