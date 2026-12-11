import { Tabs } from "@ark-ui/solid/tabs";
import { createEffect, createMemo, For, type JSX, on, Show } from "solid-js";
import { formatCount, isZeroMoney } from "../format";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { revealSelected, scrollEdges } from "../scroll-edges";
import {
  type ChartGroup,
  type ChartGroupId,
  type ChartTabId,
  chartGroupOf,
  normalBalance,
  type OrderedChartRow,
  orderChartRows,
} from "./chart-logic";
import type { AccountView } from "./chart-types";
import { type ChartMessageOverrides, mergeChartMessages } from "./messages";

export interface ChartGroupsProps {
  groups: readonly ChartGroup[];
  /** What a kind adds up to: the sum of its accounts' balances, as the service's decimal text. */
  total: (group: ChartGroup) => string;
  /** Selected account-type tab (`"all"`, a group id, or `"closed"`). Defaults to `"all"`. */
  tab?: ChartTabId | undefined;
  onTabChange?: ((tab: ChartTabId) => void) | undefined;
  /** A search is narrowing the chart: show every match (active and closed) directly under its kind. */
  searching?: boolean | undefined;
  /** Where an account's name leads: the account's own page, where it is renamed, closed and tagged. */
  accountHref: (account: AccountView) => string;
  messages?: ChartMessageOverrides;
}

interface ChartTabOption {
  readonly id: ChartTabId;
  readonly label: string;
  readonly count: number;
}

/**
 * The Chart of accounts, organized by Ark UI type tabs (`All`, `Assets`, `Liabilities`, `Equity`,
 * `Income`, `Expenses`, plus `Closed` only when closed accounts exist — matching Xero and
 * Bigcapital). Every active account is listed directly with `$0.00` figures toned to muted ink and
 * sub-accounts indented cleanly beneath their parent. Search bypasses tabs to show every matching
 * account (active and closed) at once.
 */
export function ChartGroups(props: ChartGroupsProps): JSX.Element {
  const m = createMemo(() => mergeChartMessages(props.messages).accounts);
  const activeGroups = createMemo(() => props.groups.filter((group) => group.active.length > 0));
  const totalActive = createMemo(() =>
    activeGroups().reduce((sum, group) => sum + group.active.length, 0),
  );
  const closedAccounts = createMemo(() => props.groups.flatMap((group) => group.closed));

  const tabs = createMemo((): readonly ChartTabOption[] => {
    const items: ChartTabOption[] = [];
    if (totalActive() > 0) {
      items.push({ id: "all", label: m().tabAll, count: totalActive() });
      for (const group of activeGroups()) {
        items.push({
          id: group.id,
          label: m().groups[group.id] ?? group.id,
          count: group.active.length,
        });
      }
    }
    if (closedAccounts().length > 0) {
      items.push({ id: "closed", label: m().tabClosed, count: closedAccounts().length });
    }
    return items;
  });

  const currentTab = createMemo((): ChartTabId => {
    const requested = props.tab ?? "all";
    const available = tabs();
    if (available.some((item) => item.id === requested)) return requested;
    return available[0]?.id ?? "all";
  });
  // On a phone the row of kinds scrolls sideways: the chosen one is kept in view.
  let tabList: HTMLDivElement | undefined;
  createEffect(on(currentTab, () => requestAnimationFrame(() => revealSelected(tabList))));

  interface VisibleChartGroup {
    readonly id: ChartGroupId;
    readonly rows: readonly OrderedChartRow[];
    readonly total: string;
  }

  const allActiveVisibleGroups = createMemo((): readonly VisibleChartGroup[] =>
    activeGroups().map((group) => ({
      id: group.id,
      rows: group.active,
      total: props.total(group),
    })),
  );

  const visibleGroups = createMemo((): readonly VisibleChartGroup[] => {
    if (props.searching === true) {
      return props.groups.map((group) => ({
        id: group.id,
        rows: orderChartRows(group.accounts),
        total: props.total(group),
      }));
    }
    const active = currentTab();
    if (active === "closed") return [];
    const groups = allActiveVisibleGroups();
    return active === "all" ? groups : groups.filter((group) => group.id === active);
  });

  const renderRows = (
    rows: readonly OrderedChartRow[],
    caption: string,
    groupFor: (account: AccountView) => ChartGroupId,
  ) => (
    <table class="rt-chart-group-table">
      <caption class="rt-sr-only">{caption}</caption>
      <thead class="rt-sr-only">
        <tr>
          <th scope="col">{m().columnAccount}</th>
          <th scope="col">{m().columnBalance}</th>
        </tr>
      </thead>
      <tbody>
        <For each={rows}>
          {(row) => {
            const groupId = () => groupFor(row.account);
            const balance = () => normalBalance(row.account.balance, groupId());
            return (
              <tr data-closed={row.account.closedOn ? "" : undefined}>
                <th
                  scope="row"
                  class="rt-chart-group-account"
                  data-depth={row.depth > 0 ? String(row.depth) : undefined}
                  style={row.depth > 0 ? { "--rt-chart-depth": row.depth } : undefined}
                >
                  <span class="rt-chart-group-account-line">
                    <Show when={row.account.code}>
                      <span class="rt-chart-group-code" aria-hidden="true">
                        {row.account.code}
                      </span>
                    </Show>
                    <UiLink href={props.accountHref(row.account)}>
                      <bdi>{row.account.name}</bdi>
                    </UiLink>
                  </span>
                  <Show when={row.account.closedOn}>
                    <small class="rt-chart-note">
                      {m().closed(row.account.closedOn as string)}
                    </small>
                  </Show>
                </th>
                <td class="amount" data-zero={isZeroMoney(balance()) ? "" : undefined}>
                  <Money value={balance()} />
                </td>
              </tr>
            );
          }}
        </For>
      </tbody>
    </table>
  );

  const renderClosedPanel = () => (
    <section class="rt-chart-group" data-group="closed">
      <div class="rt-chart-group-head">
        <span class="rt-chart-group-name">
          <span aria-hidden="true">
            {m().tabClosed}{" "}
            <span class="rt-chart-group-count">({formatCount(closedAccounts().length)})</span>
          </span>
          <span class="rt-sr-only">
            {m().tabClosed}
            {m().groupCount(closedAccounts().length)}
          </span>
        </span>
      </div>
      {renderRows(
        closedAccounts().map((account) => ({ account, depth: 0 })),
        m().tabClosed,
        (account) => chartGroupOf(account.role),
      )}
    </section>
  );

  const renderGroupList = (groups: readonly VisibleChartGroup[]) => (
    <For each={groups}>
      {(group) => (
        <section class="rt-chart-group" data-group={group.id}>
          <div class="rt-chart-group-head">
            <span class="rt-chart-group-name">
              <span aria-hidden="true">
                {m().groups[group.id]}{" "}
                <span class="rt-chart-group-count">({formatCount(group.rows.length)})</span>
              </span>
              <span class="rt-sr-only">
                {m().groups[group.id]}
                {m().groupCount(group.rows.length)}
              </span>
            </span>
            <span class="rt-chart-group-total">
              <Money value={normalBalance(group.total, group.id)} />
            </span>
          </div>
          {renderRows(group.rows, m().groups[group.id] ?? group.id, () => group.id)}
        </section>
      )}
    </For>
  );

  return (
    <div class="rt-chart-groups">
      <Show
        when={props.searching !== true && tabs().length > 1}
        fallback={renderGroupList(visibleGroups())}
      >
        <Tabs.Root
          class="rt-chart-tabs-root"
          lazyMount
          unmountOnExit
          value={currentTab()}
          onValueChange={(detail) => props.onTabChange?.(detail.value as ChartTabId)}
        >
          <Tabs.List
            class="rt-chart-tabs"
            aria-label={m().tabsLabel}
            ref={(element: HTMLDivElement) => {
              tabList = element;
              scrollEdges(element);
            }}
          >
            <For each={tabs()}>
              {(item) => (
                <Tabs.Trigger class="rt-chart-tab" value={item.id}>
                  <span>{item.label}</span>
                  <span class="rt-chart-tab-count" aria-hidden="true">
                    {formatCount(item.count)}
                  </span>
                  <span class="rt-sr-only">{m().groupCount(item.count)}</span>
                </Tabs.Trigger>
              )}
            </For>
            <Tabs.Indicator class="rt-chart-tab-indicator" />
          </Tabs.List>
          <For each={tabs()}>
            {(item) => (
              <Tabs.Content class="rt-chart-tab-panel" value={item.id}>
                <Show
                  when={item.id === "closed"}
                  fallback={renderGroupList(
                    item.id === "all"
                      ? allActiveVisibleGroups()
                      : allActiveVisibleGroups().filter((group) => group.id === item.id),
                  )}
                >
                  {renderClosedPanel()}
                </Show>
              </Tabs.Content>
            )}
          </For>
        </Tabs.Root>
      </Show>
    </div>
  );
}
