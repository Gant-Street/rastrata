import { createEffect, createMemo, createSignal, createUniqueId, For, on, Show } from "solid-js";
import { PageSkeleton } from "../skeleton";
import { SwitchField } from "../switch-field";
import { Button, buttonAttrs } from "../button";
import { ArrowDown, ArrowUp } from "../icons";
import { EmptyState } from "../kit";
import { FactsPopover } from "./facts-popover";
import { UiLink } from "../kit/link";
import { Notice, Status } from "../notice";
import type { RulesLoadState, RuleRow } from "./types";
import { words } from "./words";
import { DateValue } from "../date-value";
import { formatCount } from "../format";
import { scrollEdges } from "../scroll-edges";

type Direction = "up" | "down";

const sameIds = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((id, at) => id === right[at]);

const author = (by: RuleRow["madeBy"]) =>
  by.kind === "agent"
    ? words.agentName(by.name)
    : by.kind === "service"
      ? words.madeByRastrata
      : words.madeByPerson;

/** The rules in the order they are tried: the first enabled rule that matches a transaction decides, so
 * the order is the point of the screen. Each row says its name, when it applies and what it then suggests
 * in words, how often it was used, and has a switch. It is an ordered list a person can change from the
 * keyboard (Alt with the arrow keys on any control in a row, or the move buttons) and from a pointer, and
 * every move is announced. The rows stay in place while their data changes, so a move or a switch never
 * throws away what has focus. How each rule is doing (matched, decided, overridden) is measured by the
 * service over the transactions waiting in For review and posted lately; the row's match count opens it in
 * a small panel (the row never grows), and until it arrives the cell says so. With no rules the list is an
 * empty state with the one way to start. */
export function RuleList(props: {
  rows: readonly RuleRow[];
  state?: RulesLoadState | undefined;
  /** Whether the counts beside each rule are measured, being measured, or could not be. */
  usage?: "ready" | "loading" | "unavailable" | undefined;
  days: number;
  /** Optional link for the empty state when shown without a page header action. */
  newHref?: string | undefined;
  /** A change to the order is being saved: the moves wait for it. */
  saving?: boolean | undefined;
  /** The rule being switched on or off. */
  busyId?: string | null | undefined;
  onMove: (id: string, direction: Direction) => void;
  onToggle: (id: string, enabled: boolean) => void;
  onRetry?: (() => void) | undefined;
}) {
  const listId = createUniqueId();
  const byId = createMemo(() => new Map(props.rows.map((row) => [row.id, row] as const)));
  const ids = createMemo(() => props.rows.map((row) => row.id), [], { equals: sameIds });
  const [announcement, setAnnouncement] = createSignal("");
  let restore: { id: string; direction: Direction } | null = null;

  const moveId = (id: string, direction: Direction) => `${listId}-${id}-${direction}`;
  const focusMove = () => {
    if (!restore) return;
    const wanted = document.getElementById(moveId(restore.id, restore.direction));
    const other = document.getElementById(
      moveId(restore.id, restore.direction === "up" ? "down" : "up"),
    );
    const target =
      wanted instanceof HTMLButtonElement && !wanted.disabled
        ? wanted
        : other instanceof HTMLButtonElement && !other.disabled
          ? other
          : null;
    restore = null;
    target?.focus();
  };
  // Moving a row moves its nodes, and a moved node loses focus; hand it back once the order has
  // changed on the page.
  createEffect(on(ids, focusMove, { defer: true }));

  function move(id: string, direction: Direction) {
    if (props.saving) return;
    const at = ids().indexOf(id);
    const to = direction === "up" ? at - 1 : at + 1;
    if (at < 0 || to < 0 || to >= ids().length) return;
    restore = { id, direction };
    setAnnouncement(words.moved(byId().get(id)?.name ?? "", to + 1, ids().length));
    props.onMove(id, direction);
    // A move that changes nothing on the page (the order was refused) still returns focus.
    queueMicrotask(() => {
      if (restore && restore.id === id) focusMove();
    });
  }

  return (
    <section class="rt-rules-list" aria-label={words.listLabel}>
      <Show
        when={props.state !== "loading" && props.state !== "error"}
        fallback={
          props.state === "error" ? (
            <Notice title={words.listFailedTitle} tone="error" role="alert">
              <Show when={props.onRetry}>
                <Button variant="secondary" label={words.retry} onClick={() => props.onRetry?.()} />
              </Show>
            </Notice>
          ) : (
            <PageSkeleton shape="table" label={words.listLoading} />
          )
        }
      >
        <Show
          when={props.rows.length > 0}
          fallback={
            <EmptyState
              mark="rules-sort"
              title={words.listEmptyTitle}
              action={
                props.newHref ? (
                  <UiLink {...buttonAttrs({ variant: "primary", size: "md" })} href={props.newHref}>
                    {words.newRule}
                  </UiLink>
                ) : undefined
              }
            >
              {words.listEmptyBody}
            </EmptyState>
          }
        >
          <p class="rt-sr-only" role="status" aria-live="polite">
            {props.saving ? words.savingOrder : announcement()}
          </p>
          <div class="rt-table-scroll" ref={scrollEdges}>
            <table class="rt-table rt-rules-table">
              <caption class="rt-sr-only">{words.listLabel}</caption>
              <thead>
                <tr>
                  <th scope="col">{words.columnOrder}</th>
                  <th scope="col">{words.columnRule}</th>
                  <th scope="col">{words.columnWhen}</th>
                  <th scope="col">{words.columnThen}</th>
                  <th scope="col" class="amount">
                    {words.columnUsed}
                  </th>
                  <th scope="col">{words.columnSwitch}</th>
                </tr>
              </thead>
              <tbody>
                <For each={ids()}>
                  {(id, position) => (
                    <Show when={byId().get(id)}>
                      {(row) => (
                        <tr
                          data-enabled={row().enabled ? "true" : "false"}
                          onKeyDown={(event) => {
                            if (!event.altKey || event.ctrlKey || event.metaKey) return;
                            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                            event.preventDefault();
                            move(id, event.key === "ArrowUp" ? "up" : "down");
                          }}
                        >
                          <td class="rt-rules-order">
                            <span class="rt-rules-position">{position() + 1}</span>
                            <span class="rt-rules-move">
                              <Button
                                id={moveId(id, "up")}
                                iconOnly
                                variant="quiet"
                                size="sm"
                                label={words.moveUp(row().name)}
                                icon={<ArrowUp />}
                                disabled={position() === 0}
                                aria-disabled={props.saving ? true : undefined}
                                onClick={() => move(id, "up")}
                              />
                              <Button
                                id={moveId(id, "down")}
                                iconOnly
                                variant="quiet"
                                size="sm"
                                label={words.moveDown(row().name)}
                                icon={<ArrowDown />}
                                disabled={position() === ids().length - 1}
                                aria-disabled={props.saving ? true : undefined}
                                onClick={() => move(id, "down")}
                              />
                            </span>
                          </td>
                          <th scope="row" class="rt-rules-name">
                            <UiLink href={row().href}>
                              <bdi>{row().name}</bdi>
                            </UiLink>
                            <small>
                              {author(row().madeBy)}, <DateValue value={row().changedOn} />
                            </small>
                            <Show when={row().note}>
                              <small class="rt-rules-note">
                                <bdi>{row().note}</bdi>
                              </small>
                            </Show>
                            {/* A rule that is off decides nothing, so its problems are said quietly, with
                                no mark that it needs you. The rule's page is where they are fixed. */}
                            <Show when={row().problems.length > 0}>
                              <span class="rt-rules-problems">
                                <Show when={row().enabled}>
                                  <Status tone="review">{words.stateAttention}</Status>
                                </Show>
                                <ul>
                                  <For each={row().problems.slice(0, 2)}>
                                    {(problem) => (
                                      <li>
                                        <bdi>{problem}</bdi>
                                      </li>
                                    )}
                                  </For>
                                  <Show when={row().problems.length > 2}>
                                    <li>
                                      <UiLink href={row().href}>
                                        {words.moreProblems(row().problems.length - 2)}
                                        <span class="rt-sr-only"> {row().name}</span>
                                      </UiLink>
                                    </li>
                                  </Show>
                                </ul>
                              </span>
                            </Show>
                          </th>
                          <td class="rt-rules-when">
                            <bdi>{row().when}</bdi>
                            {/* A phone has no columns: what the rule suggests follows when it applies,
                                after an arrow, on the rule's one grey line. */}
                            <span class="rt-rules-then-inline">
                              <span aria-hidden="true"> → </span>
                              <span class="rt-sr-only">{words.thenSaid}</span>
                              <bdi>{row().does}</bdi>
                            </span>
                            <Show when={row().scopeNote}>
                              <small>
                                <bdi>{words.scopeLine(row().scopeNote ?? "")}</bdi>
                              </small>
                            </Show>
                          </td>
                          <td class="rt-rules-then">
                            <bdi>{row().does}</bdi>
                          </td>
                          <td class="amount rt-rules-used">
                            <Show
                              when={row().usage}
                              fallback={
                                <span
                                  class="rt-rules-unmeasured"
                                  title={
                                    props.usage === "loading"
                                      ? words.usageLoading
                                      : words.usageUnavailable
                                  }
                                >
                                  <span aria-hidden="true">—</span>
                                  <span class="rt-sr-only">
                                    {props.usage === "loading"
                                      ? words.usageLoading
                                      : words.usageUnavailable}
                                  </span>
                                </span>
                              }
                            >
                              {(usage) => (
                                <FactsPopover
                                  text={
                                    <>
                                      {words.usedCount(usage().matched)}
                                      <span class="rt-rules-count-word">
                                        {words.matchesWord(usage().matched)}
                                      </span>
                                    </>
                                  }
                                  label={words.matchesFor(usage().matched, row().name)}
                                  title={words.performanceFor(row().name)}
                                >
                                  <dl class="rt-rules-performance">
                                    <div>
                                      <dt>{words.columnMatched}</dt>
                                      <dd>{formatCount(usage().matched)}</dd>
                                    </div>
                                    <div>
                                      <dt>{words.columnDecided}</dt>
                                      <dd>{formatCount(usage().decided)}</dd>
                                    </div>
                                    <div>
                                      <dt>{words.columnOverridden}</dt>
                                      <dd>{formatCount(usage().overridden)}</dd>
                                    </div>
                                    <div>
                                      <dt>{words.lastMatchedLabel}</dt>
                                      <dd>
                                        <Show when={usage().lastMatchedOn} fallback={words.never}>
                                          {(date) => <DateValue value={date()} />}
                                        </Show>
                                      </dd>
                                    </div>
                                  </dl>
                                  <p class="rt-hint">{words.usageLegend(props.days)}</p>
                                </FactsPopover>
                              )}
                            </Show>
                          </td>
                          <td class="rt-rules-state">
                            <SwitchField
                              checked={row().enabled}
                              // The other rows wait while one is saved; the one just used stays enabled so it
                              // keeps focus (a disabled control hands focus back to the page).
                              disabled={
                                props.busyId !== null &&
                                props.busyId !== undefined &&
                                props.busyId !== id
                              }
                              onCheckedChange={(checked) => {
                                if (props.busyId !== null && props.busyId !== undefined) return;
                                props.onToggle(id, checked);
                              }}
                              // The switch alone shows whether the rule is on; its name is the rule's.
                              label={<span class="rt-sr-only">{words.switchName(row().name)}</span>}
                            />
                          </td>
                        </tr>
                      )}
                    </Show>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Show>
    </section>
  );
}
