import { RadioGroup } from "@ark-ui/solid/radio-group";
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
  type JSX,
} from "solid-js";
import { Button } from "../button";
import { DateValue } from "../date-value";
import { formatMoneyAbsolute, shiftDate } from "../format";
import { ListSearch } from "../kit/list-search";
import { UiLink } from "../kit/link";
import { SelectField } from "../select-field";
import { nameOfAccount } from "./category";
import type { AccountOption, InboxEntryView, InboxMatchQuery } from "./types";
import { words } from "./words";

/** What a person knows an entry by: who was paid or who paid, else what it says, else its number. */
export function entryName(entry: InboxEntryView): string {
  const payee = entry.payee?.trim() ?? "";
  if (payee !== "") return payee;
  const said = entry.description.trim();
  if (said !== "") return said;
  return entry.number ? words.entryNumber(entry.number) : "";
}

/** An entry in two lines: who and how much, then its date, its number, its reference and what it was
 * booked to. The parts of the second line are set apart by space, never by a mark, and wrap as whole
 * parts on a narrow screen. Markup only: the caller decides whether it is a link or a choice. */
export function EntryFacts(props: {
  entry: InboxEntryView;
  accounts: readonly AccountOption[];
}): JSX.Element {
  const booked = () =>
    [...new Set(props.entry.accountIds)].map((id) => nameOfAccount(props.accounts, id));
  return (
    <span class="rt-inbox-entry-body">
      <span class="rt-inbox-entry-top">
        <span class="rt-inbox-entry-name">
          <bdi>{entryName(props.entry)}</bdi>
        </span>
        <span class="rt-inbox-entry-amount">{formatMoneyAbsolute(props.entry.amount)}</span>
      </span>
      <span class="rt-inbox-entry-facts">
        <span>
          <DateValue value={props.entry.date} />
        </span>
        <Show when={props.entry.number}>
          {(number) => <span>{words.entryNumber(number())}</span>}
        </Show>
        <Show when={props.entry.reference?.trim()}>
          {(reference) => (
            <span>
              <bdi>{reference()}</bdi>
            </span>
          )}
        </Show>
        <Show when={booked().length > 0}>
          <span>
            <bdi>{booked().join(", ")}</bdi>
          </span>
        </Show>
      </span>
    </span>
  );
}

/** The entry already in the books that a transaction is, under a short heading: a row that is itself the
 * link to the entry, so it can be checked before it is accepted and opened after. */
export function MatchedEntry(props: {
  heading: string;
  entry: InboxEntryView;
  accounts: readonly AccountOption[];
  href: string;
}): JSX.Element {
  const headingId = createUniqueId();
  return (
    <section class="rt-inbox-record rt-inbox-match" aria-labelledby={headingId}>
      <h3 id={headingId} class="rt-inbox-label">
        {props.heading}
      </h3>
      <UiLink
        class="rt-inbox-entry"
        href={props.href}
        title={words.openEntry(entryName(props.entry))}
      >
        <EntryFacts entry={props.entry} accounts={props.accounts} />
      </UiLink>
    </section>
  );
}

type MatchWindow = keyof typeof words.matchWindows;

/** How far either side of the transaction's date each choice of dates looks. */
const WINDOW_DAYS: Record<MatchWindow, number | null> = { near: 14, season: 60, any: null };
/** How long typing rests before the search is sent. */
const TYPING_REST = 250;

type Found =
  | { readonly state: "loading" }
  | { readonly state: "error" }
  | { readonly state: "ready"; readonly entries: readonly InboxEntryView[] };

/** Find, by hand, the entry already in the books that a bank transaction is. It lists the entries on the
 * transaction's account for exactly its amount that no other transaction is linked to (the only ones a
 * link can be made to), the closest first, and the first is chosen: Match links the transaction to the
 * chosen entry and books nothing. A search narrows them by payee, description or reference, and the
 * dates widen from two weeks either side to any date. */
export function MatchFinder(props: {
  /** The transaction's date and amount, as the line has them, and its account's name. */
  date: string;
  amount: string;
  accountName: string;
  accounts: readonly AccountOption[];
  search: (query: InboxMatchQuery) => Promise<readonly InboxEntryView[]>;
  busy?: boolean;
  onMatch: (journalId: string) => void;
  onCancel: () => void;
}): JSX.Element {
  const headingId = createUniqueId();
  const [text, setText] = createSignal("");
  const [typed, setTyped] = createSignal("");
  const [dates, setDates] = createSignal<MatchWindow>("near");
  const [found, setFound] = createSignal<Found>({ state: "loading" });
  const [chosen, setChosen] = createSignal("");
  const [attempt, setAttempt] = createSignal(0);
  let input: HTMLInputElement | undefined;
  let rest: ReturnType<typeof setTimeout> | undefined;
  let heading: HTMLHeadingElement | undefined;
  onCleanup(() => clearTimeout(rest));
  // The keyboard goes to the search, where typing narrows the list. On a touch screen that would open the
  // keyboard over the entries, so there it goes to the heading. After the draw: a sheet is placed first.
  onMount(() =>
    setTimeout(() => {
      const fine = globalThis.matchMedia?.("(pointer: fine)").matches ?? true;
      const target = fine ? input : heading;
      if (target?.isConnected) target.focus();
    }, 0),
  );

  const amount = () => formatMoneyAbsolute(props.amount);
  const query = createMemo((): InboxMatchQuery => {
    const days = WINDOW_DAYS[dates()];
    return days === null
      ? { text: typed() }
      : { text: typed(), from: shiftDate(props.date, -days), to: shiftDate(props.date, days) };
  });

  // Each search answers for the query it was asked: one that comes back after a newer one was sent is
  // dropped, so the list never shows what was asked a moment ago.
  let asked = 0;
  createEffect(
    on([query, attempt], ([current]) => {
      asked += 1;
      const mine = asked;
      setFound({ state: "loading" });
      props.search(current).then(
        (entries) => {
          if (mine === asked) setFound({ state: "ready", entries });
        },
        () => {
          if (mine === asked) setFound({ state: "error" });
        },
      );
    }),
  );

  const entries = () => {
    const current = found();
    return current.state === "ready" ? current.entries : [];
  };
  // The closest is chosen until another is: a default before a question.
  createEffect(
    on(entries, (list) => {
      if (!list.some((entry) => entry.journalId === chosen())) setChosen(list[0]?.journalId ?? "");
    }),
  );

  const none = () => {
    if (typed().trim() !== "") return words.matchNoneFor(typed().trim());
    if (dates() === "near") return words.matchNoneNear(amount());
    if (dates() === "season") return words.matchNoneSeason(amount());
    return words.matchNone(amount());
  };

  return (
    <section
      class="rt-inbox-decision rt-inbox-finder"
      aria-labelledby={headingId}
      // Escape leaves the search (and not the pane): what the pane showed before is back.
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || props.busy) return;
        event.preventDefault();
        props.onCancel();
      }}
    >
      <div class="rt-inbox-finder-head">
        <h3
          id={headingId}
          class="rt-inbox-field-label"
          tabindex="-1"
          ref={(element) => {
            heading = element;
          }}
        >
          {words.findMatch}
        </h3>
        <p class="rt-inbox-muted">{words.findMatchFor(amount(), props.accountName)}</p>
      </div>
      <div class="rt-inbox-finder-search">
        <ListSearch
          label={words.searchEntries}
          placeholder={words.searchEntriesPlaceholder}
          hint={words.searchEntriesHint}
          value={text()}
          inputRef={(element) => {
            input = element;
          }}
          onInput={(value) => {
            setText(value);
            clearTimeout(rest);
            rest = setTimeout(() => setTyped(value), TYPING_REST);
          }}
        />
        <SelectField
          class="rt-inbox-finder-dates"
          label={words.matchDates}
          hideLabel
          items={(Object.keys(words.matchWindows) as MatchWindow[]).map((key) => ({
            value: key,
            label: words.matchWindows[key],
          }))}
          value={dates()}
          onChange={(value) => setDates(value as MatchWindow)}
        />
      </div>

      <div class="rt-inbox-finder-results" aria-live="polite">
        <Switch>
          <Match when={found().state === "loading"}>
            <p class="rt-inbox-muted">{words.matchLoading}</p>
          </Match>
          <Match when={found().state === "error"}>
            <div role="alert" class="rt-inbox-finder-note">
              <p>{words.matchFailed}</p>
              <Button
                variant="secondary"
                size="sm"
                label={words.retry}
                onClick={() => setAttempt(attempt() + 1)}
              />
            </div>
          </Match>
          <Match when={entries().length === 0}>
            <div class="rt-inbox-finder-note">
              <p>{none()}</p>
              <Show when={dates() !== "any"}>
                <Button
                  variant="secondary"
                  size="sm"
                  label={words.searchAllDates}
                  onClick={() => setDates("any")}
                />
              </Show>
            </div>
          </Match>
          <Match when={entries().length > 0}>
            <RadioGroup.Root
              class="rt-inbox-candidates"
              value={chosen()}
              onValueChange={(detail) => {
                if (detail.value !== null) setChosen(detail.value);
              }}
            >
              <RadioGroup.Label class="rt-sr-only">{words.matchList}</RadioGroup.Label>
              <For each={entries()}>
                {(entry) => (
                  <RadioGroup.Item class="rt-choice rt-inbox-candidate" value={entry.journalId}>
                    <RadioGroup.ItemControl />
                    <RadioGroup.ItemText>
                      <EntryFacts entry={entry} accounts={props.accounts} />
                    </RadioGroup.ItemText>
                    <RadioGroup.ItemHiddenInput />
                  </RadioGroup.Item>
                )}
              </For>
            </RadioGroup.Root>
          </Match>
        </Switch>
      </div>

      <div class="rt-inbox-detail-actions" role="toolbar" aria-label={words.detailBar}>
        <div class="rt-inbox-detail-actions-main">
          <Button
            label={words.matchConfirm}
            variant="primary"
            size="sm"
            pending={props.busy ?? false}
            pendingLabel={words.matchPending}
            disabled={(props.busy ?? false) || chosen() === ""}
            onClick={() => {
              if (chosen() !== "") props.onMatch(chosen());
            }}
          />
          <Button
            label={words.cancel}
            variant="secondary"
            size="sm"
            disabled={props.busy ?? false}
            onClick={props.onCancel}
          />
        </div>
      </div>
    </section>
  );
}
