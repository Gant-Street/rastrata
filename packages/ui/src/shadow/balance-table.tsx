// biome-ignore-all lint/a11y/noRedundantRoles: on a phone each row is laid out as a block, and a table whose elements are not laid out as a table stops being read as one in Safari and older Chromium; the roles are said outright to keep it one
import { createSignal, Index, Show } from "solid-js";
import { ChevronDown, ChevronRight, TriangleAlert } from "../icons";
import { ListSearch } from "../kit/list-search";
import { Money } from "../money";
import { accountLabel, balanceInputId, sideAmount } from "./labels";
import type { BalanceRow, BalanceSection, OffsetView, TotalsView } from "./types";
import { words } from "./words";
import { scrollEdges } from "../scroll-edges";

/** The table where each account's opening balance is typed. Controlled: the parent keeps what was
 * typed and works out, in exact cents, what each amount means as a debit or a credit, the totals
 * and the offset; this lays them out and moves between fields from the keyboard.
 *
 * Rows are keyed by position (`Index`), not by object: the parent builds new row objects on every
 * keystroke, and a keyed list would rebuild the field being typed in and drop the focus.
 *
 * From any amount: Down or Enter moves to the next account's amount, Up to the previous one.
 * An amount that cannot be read says why under its field and in the review; it never counts.
 *
 * Every figure is set in the mono face every screen uses for money. That the two sides agree is said only when
 * they do not: the offset makes them agree, and the totals already show it. */
/** From how many accounts the table offers a box to find one. */
const SEARCH_FROM = 15;

/** The side a balance lands on when it is not the side its account usually has: a credit for an asset or an
 * expense (an overdrawn bank account), a debit for a liability, equity or income. Nothing when it is usual. */
function unusualSide(row: BalanceRow): "debit" | "credit" | undefined {
  const debitNormal = row.role === "asset" || row.role === "expense";
  if (debitNormal && sideAmount(row.credit) !== "") return "credit";
  if (!debitNormal && sideAmount(row.debit) !== "") return "debit";
  return undefined;
}

export function BalanceTable(props: {
  /** The books' currency, said in the amount headings ("Debit, USD"). */
  currency?: string | undefined;
  sections: readonly BalanceSection[];
  offset: OffsetView | null;
  /** The sum of the typed balances on each side, before the offset. */
  entered: TotalsView;
  /** What the entry comes to with the offset: the two sides agree. */
  totals: TotalsView;
  disabled?: boolean | undefined;
  onInput: (accountId: string, value: string) => void;
  onBlur: (accountId: string) => void;
  onToggle: (sectionId: string) => void;
}) {
  let table: HTMLTableElement | undefined;
  /** A heading of amounts says their unit, as every money column does. */
  const inUnit = (heading: string) => (props.currency ? `${heading}, ${props.currency}` : heading);
  const move = (event: KeyboardEvent, direction: 1 | -1) => {
    const inputs = Array.from(
      table?.querySelectorAll<HTMLInputElement>("input[data-balance-input]:not(:disabled)") ?? [],
    );
    const next = inputs[inputs.indexOf(event.currentTarget as HTMLInputElement) + direction];
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.select();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "Enter") move(event, 1);
    else if (event.key === "ArrowUp") move(event, -1);
  };
  // Both sides are exact decimal strings of the same form, so equal text is equal money.
  const agree = () => props.totals.debit === props.totals.credit;
  // A long chart gets a box to find an account by its name or number. A row with an amount or a problem stays
  // in the list whatever is typed, so nothing entered is ever out of sight.
  const [query, setQuery] = createSignal("");
  const rowCount = () => props.sections.reduce((sum, section) => sum + section.rows.length, 0);
  const searchable = () => rowCount() > SEARCH_FROM;
  const shows = (row: BalanceRow) => {
    const typed = query().trim().toLowerCase();
    if (typed === "" || row.value.trim() !== "" || row.error) return true;
    return row.name.toLowerCase().includes(typed) || row.code.toLowerCase().includes(typed);
  };
  const noneFound = () =>
    query().trim() !== "" &&
    props.sections.every((section) => section.collapsed || !section.rows.some(shows));
  return (
    <>
      <Show when={searchable()}>
        <ListSearch
          label={words.findAccount}
          placeholder={words.findAccountPlaceholder}
          value={query()}
          onInput={setQuery}
        />
        <Show when={noneFound()}>
          <p class="rt-hint" role="status">
            {words.noAccountFound}
          </p>
        </Show>
      </Show>
      <section
        class="rt-table-scroll"
        tabindex="0"
        aria-label={words.balancesCaption}
        ref={scrollEdges}
      >
        {/* On a phone each account is a block (shadow.css): its name and its field across the width, with the side
          the balance lands on under it only when that side is unusual for the account; the totals are a debits line
          and a credits line. The roles are said outright because the table is then not laid out as one. */}
        <table class="rt-table rt-shadow-balances rt-shadow-stack" ref={table} role="table">
          <caption class="rt-sr-only">{words.balancesCaption}</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                {words.account}
              </th>
              <th scope="col" role="columnheader" class="amount">
                {inUnit(words.balance)}
              </th>
              <th scope="col" role="columnheader" class="amount">
                {inUnit(words.debit)}
              </th>
              <th scope="col" role="columnheader" class="amount">
                {inUnit(words.credit)}
              </th>
            </tr>
          </thead>
          <Index each={props.sections}>
            {(section) => (
              <tbody role="rowgroup">
                <tr role="row" class="rt-shadow-group">
                  <th scope="colgroup" colspan="4" data-full="">
                    <Show when={section().collapsible} fallback={section().title}>
                      <button
                        type="button"
                        class="rt-shadow-disclosure"
                        aria-expanded={!section().collapsed}
                        onClick={() => props.onToggle(section().id)}
                      >
                        <Show
                          when={section().collapsed}
                          fallback={<ChevronDown aria-hidden="true" />}
                        >
                          <ChevronRight aria-hidden="true" />
                        </Show>
                        {section().title}
                      </button>
                    </Show>
                    <Show when={section().hint && !section().collapsed}>
                      <small>{section().hint}</small>
                    </Show>
                  </th>
                </tr>
                <Show when={!section().collapsed}>
                  <Index each={section().rows}>
                    {(row) => (
                      <tr role="row" hidden={!shows(row())}>
                        <th scope="row" role="rowheader">
                          <bdi>{accountLabel(row())}</bdi>
                        </th>
                        <td role="cell" class="amount" data-full="">
                          <input
                            id={balanceInputId(row().id)}
                            class="rt-input rt-shadow-amount"
                            type="text"
                            inputmode="decimal"
                            autocomplete="off"
                            spellcheck={false}
                            data-balance-input=""
                            value={row().value}
                            disabled={props.disabled === true}
                            aria-label={words.balanceFor(accountLabel(row()))}
                            aria-invalid={row().error ? true : undefined}
                            aria-describedby={
                              [
                                row().error ? `${balanceInputId(row().id)}-error` : "",
                                unusualSide(row()) ? `${balanceInputId(row().id)}-side` : "",
                              ]
                                .filter(Boolean)
                                .join(" ") || undefined
                            }
                            onInput={(event) => props.onInput(row().id, event.currentTarget.value)}
                            onBlur={() => props.onBlur(row().id)}
                            onKeyDown={onKey}
                          />
                          <Show when={row().error}>
                            <small id={`${balanceInputId(row().id)}-error`} class="rt-error">
                              {row().error}
                            </small>
                          </Show>
                          {/* On a phone, where the Debit and Credit columns are not shown, a balance on the side its
                              account does not usually have (an overdrawn bank account) says so under its field. */}
                          <Show when={unusualSide(row())}>
                            {(side) => (
                              <small
                                id={`${balanceInputId(row().id)}-side`}
                                class="rt-shadow-side-note"
                              >
                                {words.unusualSide(side())}
                              </small>
                            )}
                          </Show>
                        </td>
                        <td
                          role="cell"
                          class="amount"
                          data-label={words.debit}
                          data-empty={sideAmount(row().debit) === "" ? "" : undefined}
                        >
                          <Show when={sideAmount(row().debit) !== ""}>
                            <Money value={row().debit} />
                          </Show>
                        </td>
                        <td
                          role="cell"
                          class="amount"
                          data-label={words.credit}
                          data-empty={sideAmount(row().credit) === "" ? "" : undefined}
                        >
                          <Show when={sideAmount(row().credit) !== ""}>
                            <Money value={row().credit} />
                          </Show>
                        </td>
                      </tr>
                    )}
                  </Index>
                </Show>
              </tbody>
            )}
          </Index>
          <tfoot role="rowgroup">
            <tr role="row" class="rt-shadow-entered">
              <th scope="row" role="rowheader" colspan="2" data-full="">
                {words.entered}
              </th>
              <td role="cell" class="amount" data-label={words.debits}>
                <Money value={props.entered.debit} />
              </td>
              <td role="cell" class="amount" data-label={words.credits}>
                <Money value={props.entered.credit} />
              </td>
            </tr>
            <tr role="row" class="rt-shadow-offset">
              <th scope="row" role="rowheader" colspan="2" data-full="">
                <Show when={props.offset} fallback={words.offsetMissing}>
                  {(offset) => (
                    <>
                      <bdi>{accountLabel(offset())}</bdi>
                      <small>{words.offsetNote}</small>
                    </>
                  )}
                </Show>
              </th>
              <td
                role="cell"
                class="amount"
                data-label={words.debit}
                data-empty={props.offset?.side === "debit" ? undefined : ""}
              >
                <Show when={props.offset?.side === "debit"}>
                  <Money value={props.offset?.amount ?? ""} />
                </Show>
              </td>
              <td
                role="cell"
                class="amount"
                data-label={words.credit}
                data-empty={props.offset?.side === "credit" ? undefined : ""}
              >
                <Show when={props.offset?.side === "credit"}>
                  <Money value={props.offset?.amount ?? ""} />
                </Show>
              </td>
            </tr>
            <tr role="row" class="rt-shadow-total">
              <th scope="row" role="rowheader" colspan="2" data-full="">
                {words.total}
              </th>
              <td role="cell" class="amount" data-label={words.debits}>
                <Money value={props.totals.debit} />
              </td>
              <td role="cell" class="amount" data-label={words.credits}>
                <Money value={props.totals.credit} />
              </td>
            </tr>
          </tfoot>
        </table>
        {/* With no equity account chosen yet the offset row already says where the difference will go. */}
        <Show when={!agree() && props.offset !== null}>
          <p class="rt-shadow-balanced" data-facts>
            <TriangleAlert aria-hidden="true" /> {words.entryUnbalanced}
          </p>
        </Show>
      </section>
    </>
  );
}
