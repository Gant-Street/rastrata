import {
  createEffect,
  createMemo,
  createSelector,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { RowCheck } from "../row-check";
import { PageSkeleton } from "../skeleton";
import { words } from "./words";
import { formatDate, formatMoneyAbsolute } from "../format";
import { Money } from "../money";
import { lineName, withoutSign } from "./format";
import { DateValue } from "../date-value";
import {
  ReconcileEntryLink,
  type ReconcileEntryLine,
  type ReconcileOpenEntry,
} from "./record-lines";
import { scrollEdges } from "../scroll-edges";

const VIRTUAL_THRESHOLD = 150;
const ROW_HEIGHT_PX = 44;
const OVERSCAN_ROWS = 40;

/** One column of lines (money out, or money in) with a checkbox on each. It is a list you drive
 * from the keyboard: one tab stop for the whole column, then j and k or the arrow keys to move,
 * space or x to tick, shift with an arrow to tick a run, and shift-click for a range. The component
 * holds no selection and does no arithmetic: the parent owns both and passes exact strings. */
export function ReconcileLines(props: {
  title: string;
  /** What the column holds, for names and empty states: "money out". */
  noun: string;
  /** The lines to show (already narrowed by any search). */
  lines: readonly ReconcileEntryLine[];
  /** How many lines the column has before a search narrowed it. */
  totalCount: number;
  selected: ReadonlySet<string>;
  /** How many of the column's lines are selected, and their exact total, supplied by the parent. */
  selectedCount: number;
  selectedTotal: string;
  disabled?: boolean;
  state?: "ready" | "loading" | "error";
  onToggle: (ids: readonly string[], on: boolean) => void;
  /** Opens a line's entry beside the reconciliation instead of leading away from it. */
  onOpenEntry?: ReconcileOpenEntry | undefined;
}) {
  const uid = createUniqueId();
  const headingId = `${uid}-heading`;
  const [current, setCurrent] = createSignal(0);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [viewportHeight, setViewportHeight] = createSignal(640);
  /** A row's height as drawn: one line on a wide screen, two where a phone stacks the date under the
   * description. Measured, so the space kept for the rows not drawn matches the rows that are. */
  const [rowHeight, setRowHeight] = createSignal(ROW_HEIGHT_PX);
  let anchor = 0;
  let shiftHeld = false;
  let body: HTMLTableSectionElement | undefined;
  let scroller: HTMLDivElement | undefined;

  // Fine-grained selection selector so ticking 1 row updates O(1) rows instead of re-evaluating all N.
  const isSelected = createSelector<ReadonlySet<string>, string>(
    () => props.selected,
    (lineId, set) => set.has(lineId),
  );
  const isCurrent = createSelector(current);

  const visibleSelected = createMemo(
    () => props.lines.filter((line) => props.selected.has(line.id)).length,
  );
  const allSelected = () => props.lines.length > 0 && visibleSelected() === props.lines.length;
  // If a search or a refresh shortens the list, keep the single tab stop on a row that exists.
  createEffect(() => {
    if (current() >= props.lines.length) setCurrent(Math.max(0, props.lines.length - 1));
  });

  const virtualized = () => props.lines.length > VIRTUAL_THRESHOLD;
  const windowRange = createMemo(
    () => {
      const total = props.lines.length;
      if (total <= VIRTUAL_THRESHOLD) return { start: 0, end: total };
      const top = scrollTop();
      const height = Math.max(viewportHeight(), 320);
      const firstVisible = Math.floor(top / rowHeight());
      const visibleCount = Math.ceil(height / rowHeight());
      let start = Math.max(0, firstVisible - OVERSCAN_ROWS);
      let end = Math.min(total, firstVisible + visibleCount + OVERSCAN_ROWS);
      // Keep the keyboard-focused row mounted even if scrolled out of range, while focus is in the list.
      if (body?.contains(document.activeElement)) {
        const focused = current();
        if (focused < start) start = Math.max(0, focused - 5);
        if (focused >= end) end = Math.min(total, focused + 6);
      }
      return { start, end };
    },
    undefined,
    { equals: (a, b) => a.start === b.start && a.end === b.end },
  );
  const visibleLines = createMemo(() => {
    const { start, end } = windowRange();
    return props.lines.slice(start, end);
  });
  const topSpacerHeight = () => windowRange().start * rowHeight();
  const bottomSpacerHeight = () =>
    Math.max(0, (props.lines.length - windowRange().end) * rowHeight());

  /** Whether the column scrolls inside its own box (a wide screen) or with the page (a phone, where the
   * page has one scroll and the difference stays in reach at the bottom). */
  const ownScroll = () =>
    scroller !== undefined && scroller.scrollHeight > scroller.clientHeight + 1;
  const measure = () => {
    const row = body?.querySelector<HTMLTableRowElement>("tr:not(.rt-recon-spacer)");
    const height = row?.getBoundingClientRect().height ?? 0;
    if (height > 0 && Math.abs(height - rowHeight()) > 1) setRowHeight(height);
  };
  createEffect(() => {
    if (virtualized() && visibleLines().length > 0) queueMicrotask(measure);
  });
  // When the page scrolls the rows, the window of drawn rows follows the page.
  onMount(() => {
    const follow = () => {
      if (!virtualized() || !body || ownScroll()) return;
      setScrollTop(Math.max(0, -body.getBoundingClientRect().top));
      setViewportHeight(window.innerHeight);
    };
    window.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("resize", follow, { passive: true });
    onCleanup(() => {
      window.removeEventListener("scroll", follow);
      window.removeEventListener("resize", follow);
    });
  });

  const rowInput = (index: number) =>
    body?.querySelector<HTMLInputElement>(`input[data-index="${index}"]`) ?? null;
  const focusRow = (index: number) => {
    const target = Math.min(Math.max(index, 0), props.lines.length - 1);
    setCurrent(target);
    if (virtualized() && scroller && ownScroll()) {
      const targetTop = target * rowHeight();
      const viewTop = scroller.scrollTop;
      const viewBottom = viewTop + scroller.clientHeight;
      if (targetTop < viewTop || targetTop + rowHeight() > viewBottom) {
        const nextTop = Math.max(0, targetTop - Math.floor(scroller.clientHeight / 2));
        scroller.scrollTop = nextTop;
        setScrollTop(nextTop);
      }
    }
    queueMicrotask(() => rowInput(target)?.focus());
    return target;
  };

  const toggleRange = (from: number, to: number, on: boolean) => {
    const [start, end] = from <= to ? [from, to] : [to, from];
    props.onToggle(
      props.lines.slice(start, end + 1).map((line) => line.id),
      on,
    );
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") return;
    if (event.ctrlKey || event.metaKey || event.altKey || props.disabled) return;
    const at = Number(input.dataset.index);
    const key = event.key;
    const down = key === "ArrowDown" || key === "j" || key === "J";
    const up = key === "ArrowUp" || key === "k" || key === "K";
    if (down || up) {
      event.preventDefault();
      const next = Math.min(Math.max(at + (down ? 1 : -1), 0), props.lines.length - 1);
      // Shift carries the current line's state along, so holding it ticks (or unticks) a run.
      if (event.shiftKey && next !== at) toggleRange(next, next, input.checked);
      focusRow(next);
    } else if (key === "Home" || key === "End") {
      event.preventDefault();
      focusRow(key === "Home" ? 0 : props.lines.length - 1);
    } else if (key === "PageDown" || key === "PageUp") {
      event.preventDefault();
      focusRow(at + (key === "PageDown" ? 10 : -10));
    } else if (key === "x" || key === "X") {
      event.preventDefault();
      toggleRange(at, at, !input.checked);
      anchor = at;
    }
  };

  return (
    <section class="rt-sheet rt-recon-column" aria-labelledby={headingId}>
      <header class="rt-recon-column-head">
        <h2 id={headingId}>{props.title}</h2>
        <span class="rt-recon-column-count">
          {words.columnCount(props.selectedCount, props.totalCount)}
          <Show when={props.totalCount > 0}>
            {words.countAndTotal}
            <Money value={props.selectedTotal} />
          </Show>
        </span>
      </header>
      <Show
        when={props.state !== "loading" && props.state !== "error"}
        fallback={
          <Show
            when={props.state === "error"}
            fallback={<PageSkeleton shape="table" label={words.columnLoading} />}
          >
            <p class="rt-recon-state" role="alert">
              {words.columnFailed}
            </p>
          </Show>
        }
      >
        <Show
          when={props.lines.length > 0}
          fallback={
            <p class="rt-recon-state">
              {props.totalCount > 0 ? words.noMatches(props.noun) : words.empty(props.noun)}
            </p>
          }
        >
          <div
            class="rt-table-scroll rt-recon-scroll"
            ref={(element) => {
              scroller = element;
              scrollEdges(element);
              if (element.clientHeight > 0) setViewportHeight(element.clientHeight);
            }}
            onScroll={(event) => {
              if (!virtualized()) return;
              const target = event.currentTarget;
              setScrollTop(target.scrollTop);
              if (target.clientHeight > 0 && target.clientHeight !== viewportHeight()) {
                setViewportHeight(target.clientHeight);
              }
            }}
          >
            <table class="rt-table rt-recon-table rt-recon-ticks">
              <caption class="rt-sr-only">
                {words.tableCaption(props.title, props.lines.length)}
              </caption>
              <thead>
                <tr>
                  <th scope="col" class="rt-recon-check">
                    <RowCheck
                      label={words.selectAll(props.noun)}
                      checked={
                        allSelected() ? true : visibleSelected() > 0 ? "indeterminate" : false
                      }
                      disabled={props.disabled}
                      input={{ class: "rt-recon-checkbox" }}
                      onChange={(checked) =>
                        props.onToggle(
                          props.lines.map((line) => line.id),
                          checked,
                        )
                      }
                    />
                  </th>
                  <th scope="col" class="rt-recon-date">
                    {words.date}
                  </th>
                  <th scope="col" class="rt-recon-description">
                    {words.description}
                  </th>
                  <th scope="col" class="amount">
                    {words.amount}
                  </th>
                </tr>
              </thead>
              <tbody
                ref={(element) => {
                  body = element;
                }}
                onKeyDown={onKeyDown}
                onFocusIn={(event) => {
                  const index = Number((event.target as HTMLElement).dataset.index);
                  if (!Number.isNaN(index)) setCurrent(index);
                }}
              >
                <Show when={topSpacerHeight() > 0}>
                  <tr class="rt-recon-spacer">
                    <td
                      colspan={4}
                      style={{ height: `${topSpacerHeight()}px`, padding: "0", border: "0" }}
                    />
                  </tr>
                </Show>
                <For each={visibleLines()}>
                  {(line, offset) => {
                    const idx = () => windowRange().start + offset();
                    const inputId = `${uid}-${line.id}`;
                    const checked = () => isSelected(line.id);
                    return (
                      <tr classList={{ "rt-recon-selected": checked() }}>
                        <td class="rt-recon-check">
                          <RowCheck
                            id={inputId}
                            label={`${formatDate(line.date)}, ${lineName(line)}, ${formatMoneyAbsolute(line.amount)}`}
                            checked={checked()}
                            disabled={props.disabled}
                            input={{
                              class: "rt-recon-checkbox",
                              "data-index": idx(),
                              tabindex: isCurrent(idx()) ? 0 : -1,
                            }}
                            onPress={(shiftKey) => {
                              shiftHeld = shiftKey;
                            }}
                            onChange={(on) => {
                              const at = idx();
                              if (shiftHeld && anchor !== at) toggleRange(anchor, at, on);
                              else props.onToggle([line.id], on);
                              anchor = at;
                              shiftHeld = false;
                            }}
                          />
                        </td>
                        <td class="rt-recon-date">
                          <DateValue value={line.date} />
                        </td>
                        <td class="rt-recon-description">
                          <label for={inputId}>
                            <bdi>{lineName(line)}</bdi>
                          </label>{" "}
                          <ReconcileEntryLink line={line} onOpenEntry={props.onOpenEntry} />
                        </td>
                        <td class="amount rt-recon-amount">
                          <Money value={withoutSign(line.amount)} />
                        </td>
                      </tr>
                    );
                  }}
                </For>
                <Show when={bottomSpacerHeight() > 0}>
                  <tr class="rt-recon-spacer">
                    <td
                      colspan={4}
                      style={{ height: `${bottomSpacerHeight()}px`, padding: "0", border: "0" }}
                    />
                  </tr>
                </Show>
              </tbody>
            </table>
          </div>
        </Show>
      </Show>
    </section>
  );
}
