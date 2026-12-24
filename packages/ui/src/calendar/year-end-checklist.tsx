import { createMemo, For, Show } from "solid-js";
import { formatFiguresInText } from "../format";
import { ToneMarker } from "../kit/tone-marker";
import { UiLink } from "../kit/link";
import { Amount } from "../reports/amount";
import type { ChecklistItem } from "./types";
import { words } from "./words";

/** A button on a line of the checklist: where the thing it checks is dealt with. */
export interface ChecklistAction {
  readonly label: string;
  readonly href: string;
  /** Its name for assistive technology, when the label alone does not say which ("Reconcile Checking"). */
  readonly name?: string | undefined;
}

const needsLook = (item: ChecklistItem) =>
  item.state === "attention" || item.state === "unavailable";

const stateWord = (item: ChecklistItem): string =>
  item.state === "ready"
    ? words.ready
    : item.state === "attention"
      ? words.attention
      : item.state === "unavailable"
        ? words.unavailable
        : words.checking;

/** What the books and the rest of Rastrata can say about a year before it is closed, as a list a person reads
 * down: what needs attention first, then what is still being checked, then what passed. Each line is its title
 * with a narrow mark beside it (a tick for a check that passed, an orange cell for one that needs attention,
 * nothing while it is checked) and a grey line of detail under it; its state is said in words to a screen
 * reader, and a line that could not be read is never shown as fine. A line that needs attention has its one
 * button at the right: what the host says is left on that line, or where the thing is fixed. None of it blocks
 * the close by itself: the person decides. */
export function YearEndChecklist(props: {
  items: readonly ChecklistItem[];
  /** What is left before the year can close, by the id of the checklist line it belongs to. */
  actions?: ReadonlyMap<string, ChecklistAction> | undefined;
}) {
  const ordered = createMemo(() => [
    ...props.items.filter(needsLook),
    ...props.items.filter((item) => item.state === "loading"),
    ...props.items.filter((item) => item.state === "ready"),
  ]);
  const action = (item: ChecklistItem): ChecklistAction | undefined =>
    props.actions?.get(item.id) ??
    (needsLook(item) && item.href
      ? { label: item.hrefLabel ?? item.href, href: item.href }
      : undefined);
  return (
    <ul class="rt-cal-checklist" aria-label={words.checklist}>
      <For each={ordered()}>
        {(item) => (
          <li data-state={item.state}>
            <span class="rt-cal-check-mark">
              <Show when={item.state === "ready"}>
                <ToneMarker tone="calm" passed announce={false} />
              </Show>
              <Show when={needsLook(item)}>
                <ToneMarker tone="attention" announce={false} />
              </Show>
            </span>
            <div class="rt-cal-check-body">
              <p class="rt-cal-check-label">
                <span class="rt-sr-only">{stateWord(item)}: </span>
                {item.label}
              </p>
              <p class="rt-cal-check-detail">
                {item.state === "loading" && item.detail === ""
                  ? words.checking
                  : formatFiguresInText(
                      item.state === "unavailable"
                        ? `${item.detail} ${words.unavailableNote}`
                        : item.detail,
                    )}
              </p>
            </div>
            <Show when={action(item)}>
              {(go) => (
                <UiLink
                  class="rt-button"
                  data-variant="secondary"
                  data-size="sm"
                  href={go().href}
                  aria-label={go().name}
                >
                  {go().label}
                </UiLink>
              )}
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

/** The year's figures at its last day, as the books produced them. */
export function YearStatements(props: {
  statements: {
    readonly currency: string;
    readonly basis: "cash" | "accrual";
    readonly asOf: string;
    readonly revenue: string;
    readonly expenses: string;
    readonly netIncome: string;
    readonly assets: string;
    readonly liabilities: string;
    readonly equity: string;
    readonly priorEarnings: string;
    readonly reportHref: string;
  };
}) {
  const rows = () =>
    [
      [words.income, props.statements.revenue],
      [words.expenses, props.statements.expenses],
      [words.netIncome, props.statements.netIncome],
      [words.assets, props.statements.assets],
      [words.liabilities, props.statements.liabilities],
      [words.equity, props.statements.equity],
      [words.priorEarnings, props.statements.priorEarnings],
    ] as const;
  return (
    <section class="rt-cal-statements" aria-labelledby="rt-cal-statements-title">
      <h3 id="rt-cal-statements-title">{words.statements}</h3>
      <p class="rt-cal-note">
        {words.statementsLead(
          props.statements.basis,
          props.statements.asOf,
          props.statements.currency,
        )}
      </p>
      <dl class="rt-cal-figures">
        <For each={rows()}>
          {([label, amount]) => (
            <div>
              <dt>{label}</dt>
              <dd>
                <Amount value={amount} />
              </dd>
            </div>
          )}
        </For>
      </dl>
      <p>
        <UiLink href={props.statements.reportHref}>{words.reviewStatements}</UiLink>
      </p>
    </section>
  );
}
