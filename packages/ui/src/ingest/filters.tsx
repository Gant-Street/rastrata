import { createSignal, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { DateField } from "../date-field";
import { centsToMoney, formatMoney } from "../format";
import { type FiscalCalendar, presetOf, type RangePresetId } from "../kit/date-range";
import { DateRangeField } from "../kit/date-range-field";
import { FilterFoldButton, FilterFoldPanel } from "../kit/filter-fold";
import { UiLink } from "../kit/link";
import { ListSearch } from "../kit/list-search";
import { SelectField } from "../select-field";
import { TextField } from "../text-field";
import type { AccountChoiceItem } from "./bank-tile-types";
import { parseAmount } from "./cents";
import { emptyFilters, type InboxFilterState, type InboxSourceView } from "./types";
import { words } from "./words";

export const sourceKeyOf = (source: { provider: string; accountKey: string }): string =>
  `${source.provider}\u0000${source.accountKey}`;

const EVERY_ACCOUNT = "every-account";
const EVERY = "every";

/** What the fold holds, apart from the order: a change to one of these narrows the list. */
const FOLDED: readonly (keyof InboxFilterState)[] = [
  "from",
  "to",
  "source",
  "direction",
  "minAmount",
  "maxAmount",
  "suggestion",
];

/** The periods For review offers, as All transactions does: every date first. */
const PERIODS: readonly RangePresetId[] = [
  "all",
  "thisMonth",
  "lastMonth",
  "thisQuarter",
  "lastQuarter",
  "fiscalYearToDate",
  "lastFiscalYear",
  "custom",
];

/** One bound of the amount: what is typed is read exactly when the field is left (or Enter), and a bound
 * that is not an amount says so and narrows nothing. */
function AmountBound(props: {
  label: string;
  value: string;
  disabled?: boolean | undefined;
  onChange: (value: string) => void;
}) {
  const [typed, setTyped] = createSignal<string | null>(null);
  const [fault, setFault] = createSignal(false);
  const shown = () => typed() ?? (props.value === "" ? "" : formatMoney(props.value));
  const commit = () => {
    const text = typed();
    if (text === null) return;
    if (text.trim() === "") {
      setFault(false);
      setTyped(null);
      if (props.value !== "") props.onChange("");
      return;
    }
    const cents = parseAmount(text);
    setFault(cents === null);
    if (cents === null) return;
    setTyped(null);
    const value = centsToMoney(cents);
    if (value !== props.value) props.onChange(value);
  };
  return (
    <TextField
      label={props.label}
      inputmode="decimal"
      autocomplete="off"
      placeholder="0.00"
      class="rt-inbox-filter-amount"
      value={shown()}
      disabled={props.disabled ?? false}
      error={fault() ? words.amountFault : undefined}
      onInput={(event) => setTyped(event.currentTarget.value)}
      onChange={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
    />
  );
}

/** Whether anything narrows the list besides the account (a scope, chosen beside the search) and the order. */
export const narrowed = (filters: InboxFilterState): boolean =>
  (Object.keys(emptyFilters) as (keyof InboxFilterState)[]).some(
    (key) => key !== "sort" && key !== "account" && filters[key] !== emptyFilters[key],
  );

/** How many of the folded filters are on, for the number on the Filter button. */
export const foldedCount = (filters: InboxFilterState): number =>
  FOLDED.filter((key) => filters[key] !== emptyFilters[key]).length +
  (filters.sort !== emptyFilters.sort ? 1 : 0);

/** The account the list is narrowed to: one select, "All accounts" first. The page shows it only when
 * more than one account has transactions, because a choice of one is no choice. */
export function AccountSelect(props: {
  accounts: readonly AccountChoiceItem[];
  value: string;
  onChange: (key: string) => void;
  disabled?: boolean;
}) {
  return (
    <div class="rt-inbox-account-select">
      <SelectField
        hideLabel
        label={words.accountsLabel}
        value={props.value === "" ? EVERY_ACCOUNT : props.value}
        disabled={props.disabled ?? false}
        items={[
          { value: EVERY_ACCOUNT, label: words.allAccounts },
          ...props.accounts.map((account) => ({ value: account.key, label: account.label })),
        ]}
        onChange={(value) => props.onChange(value === EVERY_ACCOUNT ? "" : value)}
      />
    </div>
  );
}

/** The search box, with the quiet button at its end that opens the less common filters. Everything is a
 * filter on the server, so a "select all matching" and a bulk action mean exactly what the list shows.
 * It sits inside a `FilterFold`, which owns the button's state. */
export function InboxSearch(props: {
  filters: InboxFilterState;
  disabled?: boolean;
  onChange: (patch: Partial<InboxFilterState>) => void;
  searchRef?: (element: HTMLInputElement) => void;
}) {
  return (
    <search class="rt-inbox-search-row" aria-label={words.filtersLabel}>
      <ListSearch
        label={words.search}
        placeholder={words.searchPlaceholder}
        hint={words.searchHint}
        value={props.filters.text}
        inputRef={props.searchRef}
        disabled={props.disabled}
        onInput={(text) => props.onChange({ text })}
      >
        <FilterFoldButton count={foldedCount(props.filters)} />
      </ListSearch>
    </search>
  );
}

/** What the Filter button opens: the order, the dates, which file or connection a transaction came
 * from, and — when excluded transactions exist — the quiet door to inspect or restore them without
 * putting a growing lifetime count on For review. */
export function InboxFilterPanel(props: {
  filters: InboxFilterState;
  sources: readonly InboxSourceView[];
  /** The book's fiscal calendar and today: the dates are then one field with ready-made periods, as on
   * All transactions. Without it, From and To. */
  calendar?: FiscalCalendar | undefined;
  /** Offer "Has a suggestion" and "Needs a category": what waits for review has either. */
  suggestions?: boolean | undefined;
  disabled?: boolean;
  /** Names the provider account of a source; falls back to the provider's own key. */
  sourceLabel: (source: InboxSourceView) => string;
  onChange: (patch: Partial<InboxFilterState>) => void;
  /** Open the settings of the provider account the list is narrowed to. */
  onSourceSettings?: (source: InboxSourceView) => void;
  /** Where excluded transactions live; offered only while the book has excluded items and another view is open. */
  excludedHref?: string | undefined;
  onShowExcluded?: ((event: MouseEvent) => void) | undefined;
}) {
  const chosenSource = () =>
    props.sources.find((source) => sourceKeyOf(source) === props.filters.source);
  // Custom is kept while its dates are being typed: two empty dates would otherwise read as every date.
  const [custom, setCustom] = createSignal(false);
  const range = (calendar: FiscalCalendar) => {
    const { from, to } = props.filters;
    const preset: RangePresetId = custom()
      ? "custom"
      : from === "" && to === ""
        ? "all"
        : presetOf({ from, to }, calendar);
    return { preset, from, to };
  };
  const hasActions = () =>
    Boolean(
      (props.onSourceSettings && chosenSource()) ||
        foldedCount(props.filters) > 0 ||
        props.excludedHref,
    );
  return (
    <FilterFoldPanel class="rt-inbox-filter-more">
      <SelectField
        label={words.sort}
        value={props.filters.sort}
        disabled={props.disabled ?? false}
        items={(Object.keys(words.sorts) as (keyof typeof words.sorts)[]).map((key) => ({
          value: key,
          label: words.sorts[key],
        }))}
        onChange={(value) => props.onChange({ sort: value as InboxFilterState["sort"] })}
      />
      <Show
        when={props.calendar}
        fallback={
          <>
            <DateField
              label={words.from}
              value={props.filters.from}
              onChange={(value) => props.onChange({ from: value })}
            />
            <DateField
              label={words.to}
              value={props.filters.to}
              onChange={(value) => props.onChange({ to: value })}
            />
          </>
        }
      >
        {(calendar) => (
          <DateRangeField
            compact
            label={words.dates}
            presets={PERIODS}
            value={range(calendar())}
            calendar={calendar()}
            disabled={props.disabled ?? false}
            onChange={(value) => {
              setCustom(value.preset === "custom");
              props.onChange(
                value.preset === "all" ? { from: "", to: "" } : { from: value.from, to: value.to },
              );
            }}
          />
        )}
      </Show>
      <SelectField
        label={words.direction}
        value={props.filters.direction === "" ? EVERY : props.filters.direction}
        disabled={props.disabled ?? false}
        items={(["", "in", "out"] as const).map((key) => ({
          value: key === "" ? EVERY : key,
          label: words.directions[key],
        }))}
        onChange={(value) =>
          props.onChange({
            direction: value === EVERY ? "" : (value as InboxFilterState["direction"]),
          })
        }
      />
      <div class="rt-inbox-filter-amounts">
        <AmountBound
          label={words.amountFrom}
          value={props.filters.minAmount}
          disabled={props.disabled}
          onChange={(minAmount) => props.onChange({ minAmount })}
        />
        <AmountBound
          label={words.amountTo}
          value={props.filters.maxAmount}
          disabled={props.disabled}
          onChange={(maxAmount) => props.onChange({ maxAmount })}
        />
      </div>
      <Show when={props.suggestions}>
        <SelectField
          label={words.suggestionFilter}
          value={props.filters.suggestion === "" ? EVERY : props.filters.suggestion}
          disabled={props.disabled ?? false}
          items={(["", "suggested", "needs"] as const).map((key) => ({
            value: key === "" ? EVERY : key,
            label: words.suggestionFilters[key],
          }))}
          onChange={(value) =>
            props.onChange({
              suggestion: value === EVERY ? "" : (value as InboxFilterState["suggestion"]),
            })
          }
        />
      </Show>
      <SelectField
        label={words.source}
        value={props.filters.source === "" ? EVERY : props.filters.source}
        disabled={props.disabled ?? false}
        items={[
          { value: EVERY, label: words.anySource },
          ...props.sources.map((source) => ({
            value: sourceKeyOf(source),
            label: props.sourceLabel(source),
          })),
        ]}
        onChange={(value) => props.onChange({ source: value === EVERY ? "" : value })}
      />
      <Show when={hasActions()}>
        <div class="rt-inbox-filter-actions">
          <Show when={props.onSourceSettings && chosenSource()}>
            {(source) => (
              <Button
                variant="secondary"
                size="sm"
                label={words.sourceDialogTitle}
                onClick={() => props.onSourceSettings?.(source())}
              />
            )}
          </Show>
          <Show when={foldedCount(props.filters) > 0}>
            <Button
              variant="secondary"
              size="sm"
              label={words.clearFilters}
              disabled={props.disabled ?? false}
              onClick={() => {
                setCustom(false);
                props.onChange({
                  ...emptyFilters,
                  text: props.filters.text,
                  account: props.filters.account,
                  coveredBy: props.filters.coveredBy,
                });
              }}
            />
          </Show>
          <Show when={props.excludedHref}>
            {(href) => (
              <UiLink
                {...buttonAttrs({ variant: "secondary", size: "sm" })}
                href={href()}
                onClick={(event) => props.onShowExcluded?.(event)}
              >
                {words.showExcluded}
              </UiLink>
            )}
          </Show>
        </div>
      </Show>
    </FilterFoldPanel>
  );
}

/** Says that only the transactions one payout books are showing, with the way back to the list. */
export function CoveredChip(props: { coveredBy: string; onClear: () => void }) {
  return (
    <p class="rt-inbox-chip" role="status">
      <span>{words.onlyCovered}</span>
      <Button variant="quiet" size="sm" label={words.clearCovered} onClick={props.onClear} />
    </p>
  );
}
