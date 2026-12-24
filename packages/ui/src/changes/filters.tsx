import { createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import { Button } from "../button";
import { Dialog } from "../dialog";
import { SelectField } from "../select-field";
import { TextField } from "../text-field";
import { type Choice, sinceChoices, whatChoices, whoChoices } from "./logic";
import type { MakerCountView, MakerView } from "./types";
import {
  DEFAULT_STATE,
  isSinceChoice,
  isStartDate,
  isWhatGroup,
  type ChangesScreenState,
  SEARCH_MAX,
} from "./url-state";
import { words } from "./words";

/** Select sentinel representing "all" (empty filter). */
const NOTHING = "-";
const asItem = (choice: Choice) => ({
  label: choice.label,
  value: choice.value === "" ? NOTHING : choice.value,
});

export const SEARCH_DELAY_MS = 300;

/** Compact toolbar row at the top of the Activity sheet: Range, Actor, Type, and Search. On a phone the
 * list comes first: Search and one Filters button (with how many are set), which opens Range, Actor and
 * Type in a sheet. */
export function ChangesFilters(props: {
  state: ChangesScreenState;
  actors: readonly MakerCountView[];
  caller?: MakerView | undefined;
  onChange: (patch: Partial<ChangesScreenState>) => void;
}) {
  const [typed, setTyped] = createSignal(props.state.text);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const plain = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, SEARCH_MAX);

  createEffect(() => {
    const text = props.state.text;
    if (plain(untrack(typed)) !== text) setTyped(text);
  });
  onCleanup(() => clearTimeout(timer));

  const send = (value: string) => {
    clearTimeout(timer);
    const text = plain(value);
    if (text !== props.state.text) props.onChange({ text });
  };
  const type = (value: string) => {
    setTyped(value);
    clearTimeout(timer);
    timer = setTimeout(() => send(value), SEARCH_DELAY_MS);
  };

  const since = createMemo(() => sinceChoices(props.state.since).map(asItem));
  const who = createMemo(() => whoChoices(props.actors, props.caller, props.state.who).map(asItem));
  const what = createMemo(() => whatChoices().map(asItem));
  const [sheet, setSheet] = createSignal(false);
  /** How many of Range, Actor and Type differ from where the list starts. */
  const set = () =>
    [
      props.state.since !== DEFAULT_STATE.since,
      props.state.who !== DEFAULT_STATE.who,
      props.state.what !== DEFAULT_STATE.what,
    ].filter(Boolean).length;

  const selects = () => (
    <>
      <SelectField
        label={words.since}
        items={since()}
        value={props.state.since}
        onChange={(value) => {
          if (value !== props.state.since && (isSinceChoice(value) || isStartDate(value)))
            props.onChange({ since: value });
        }}
      />
      <SelectField
        label={words.who}
        items={who()}
        value={props.state.who === "" ? NOTHING : props.state.who}
        onChange={(value) => {
          const next = value === NOTHING ? "" : value;
          if (next !== props.state.who) props.onChange({ who: next });
        }}
      />
      <SelectField
        label={words.what}
        items={what()}
        value={props.state.what === "" ? NOTHING : props.state.what}
        onChange={(value) => {
          const next = value === NOTHING ? "" : value;
          if (next !== props.state.what && (next === "" || isWhatGroup(next)))
            props.onChange({ what: next });
        }}
      />
    </>
  );

  return (
    <form
      class="rt-changes-filters"
      aria-label={words.filtersLabel}
      onSubmit={(event) => {
        event.preventDefault();
        send(typed());
      }}
    >
      <div class="rt-changes-filter-selects">{selects()}</div>
      <TextField
        label={words.search}
        type="search"
        name="q"
        placeholder={words.searchPlaceholder}
        maxLength={SEARCH_MAX}
        autocomplete="off"
        value={typed()}
        onInput={(event) => type(event.currentTarget.value)}
      />
      <div class="rt-changes-filter-toggle">
        <Button
          type="button"
          variant="secondary"
          label={set() > 0 ? words.filtersSet(set()) : words.filters}
          aria-haspopup="dialog"
          onClick={() => setSheet(true)}
        />
        <Dialog
          open={sheet()}
          onOpenChange={setSheet}
          placement="end"
          title={words.filters}
          closeLabel={words.close}
          class="rt-changes-filter-sheet"
        >
          {selects()}
        </Dialog>
      </div>
    </form>
  );
}
