import { For, type JSX, Show } from "solid-js";
import type { HomeKpiItem } from "./home-types";
import { homeWords } from "./home-words";
import { Money } from "./money";

/** Full-width 4-cell KPI ledger strip across the top of Home: Cash on hand, Income/Money in,
 * Expenses/Money out, and Net profit. Sharp 0px paper sheet on the drafting-table desk with 1px
 * internal column rules; each cell stretches its link cleanly across the entire cell. */
export function HomeKpi(props: { items: readonly HomeKpiItem[]; label?: string }): JSX.Element {
  return (
    <Show when={props.items.length > 0}>
      <section class="rt-sheet rt-kpi" aria-label={props.label ?? homeWords.summary.label}>
        <dl class="rt-kpi-grid" style={{ "--rt-kpi-cols": props.items.length }}>
          <For each={props.items}>
            {(item) => (
              <div class="rt-kpi-item" data-tone={item.tone}>
                <dt class="rt-kpi-label">
                  <a class="rt-kpi-link" href={item.href}>
                    {item.label}
                  </a>
                </dt>
                <dd class="rt-kpi-value">
                  <Money value={item.value} />
                </dd>
                <Show when={item.note}>{(note) => <dd class="rt-kpi-note">{note()}</dd>}</Show>
              </div>
            )}
          </For>
        </dl>
      </section>
    </Show>
  );
}
