import { For, type JSX, Show } from "solid-js";
import type { HomeKpiItem } from "./home-types";
import { homeWords } from "./home-words";
import { UiLink } from "./kit/link";
import { Money } from "./money";

/** Full-width 4-cell KPI ledger strip across the top of Home: Cash on hand, Income/Money in,
 * Expenses/Money out, and Net profit. Sharp 0px paper sheet on the drafting-table desk with 1px
 * internal column rules; each cell stretches its link cleanly across the entire cell. When
 * `loading` is true, holds the same 4-column footprint so nothing below shifts as figures arrive. */
export function HomeKpi(props: {
  items: readonly HomeKpiItem[];
  currency?: string | undefined;
  label?: string | undefined;
  loading?: boolean | undefined;
  slots?: number | undefined;
}): JSX.Element {
  const placeholderSlots = () => Array.from({ length: props.slots ?? 4 }, (_, index) => index);
  return (
    <Show when={props.loading || props.items.length > 0}>
      <section
        class="rt-sheet rt-kpi"
        aria-label={props.label ?? homeWords.summary.label}
        aria-busy={props.loading ? true : undefined}
      >
        <Show
          when={!props.loading}
          fallback={
            <div
              class="rt-kpi-grid"
              style={{ "--rt-kpi-cols": props.slots ?? 4 }}
              aria-hidden="true"
            >
              <For each={placeholderSlots()}>
                {() => (
                  <div class="rt-kpi-item rt-kpi-item-loading">
                    <span class="rt-kpi-label">
                      <span class="rt-skeleton rt-kpi-skel-label" />
                    </span>
                    <span class="rt-kpi-value">
                      <span class="rt-skeleton rt-kpi-skel-value" />
                    </span>
                    <span class="rt-kpi-note">
                      <span class="rt-skeleton rt-kpi-skel-note" />
                    </span>
                  </div>
                )}
              </For>
            </div>
          }
        >
          <dl class="rt-kpi-grid" style={{ "--rt-kpi-cols": props.items.length }}>
            <For each={props.items}>
              {(item) => (
                <div class="rt-kpi-item" data-tone={item.tone}>
                  <dt class="rt-kpi-label">
                    <UiLink class="rt-kpi-link" href={item.href}>
                      {item.label}
                    </UiLink>
                  </dt>
                  <dd class="rt-kpi-value">
                    <Money value={item.value} />
                    <Show when={props.currency}>
                      {(code) => <span class="rt-kpi-currency">{code()}</span>}
                    </Show>
                  </dd>
                  <Show when={item.note}>{(note) => <dd class="rt-kpi-note">{note()}</dd>}</Show>
                </div>
              )}
            </For>
          </dl>
        </Show>
      </section>
    </Show>
  );
}
