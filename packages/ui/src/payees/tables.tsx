import { createUniqueId, For, type JSX, Match, Show, Switch } from "solid-js";
import { Button } from "../button";
import { isZeroMoney, moneyDifference } from "../format";
import { Money } from "../money";
import { Status } from "../notice";
import type {
  PayeeAmbiguousView,
  PayeeMadeView,
  PayeeRowView,
  PayeeSubject,
  PayeeTallyView,
  PayeeUnnamedView,
} from "./types";
import { words } from "./words";
import { scrollEdges } from "../scroll-edges";

/** An amount, or nothing where the row has none of it, as a register leaves the other side blank: most payees
 * have money on one side only, and a column of 0.00 or of dashes hides the figures that matter. A screen
 * reader still hears the amount. */
export function Figure(props: { value: string }): JSX.Element {
  return (
    <Show when={!isZeroMoney(props.value)} fallback={<span class="rt-sr-only">{props.value}</span>}>
      <Money value={props.value} />
    </Show>
  );
}

/** A table that scrolls inside its own region when it is wider than the screen, so the page never does. */
function Scroll(props: { label: string; children: JSX.Element }): JSX.Element {
  return (
    <section
      class="rt-table-scroll"
      tabindex={0}
      aria-label={words.tableScroll(props.label)}
      ref={scrollEdges}
    >
      {props.children}
    </section>
  );
}

/** One part of the report: a heading, what it holds in a sentence, and its table. */
export function Part(props: {
  title: string;
  intro?: string | undefined;
  /** Names the heading for a script that moves focus to it. */
  marker?: string | undefined;
  children: JSX.Element;
}): JSX.Element {
  const id = createUniqueId();
  return (
    <section class="rt-payees-part" aria-labelledby={id}>
      <h3 id={id} tabindex="-1" data-payees-part={props.marker}>
        {props.title}
      </h3>
      <Show when={props.intro}>
        <p class="rt-hint">{props.intro}</p>
      </Show>
      {props.children}
    </section>
  );
}

/** The column widths every table of the report shares, so Received, Spent and the last column line up from
 * one part to the next. */
function Columns(): JSX.Element {
  return (
    <colgroup>
      <col />
      <col class="rt-payees-col" />
      <col class="rt-payees-col" />
      <col class="rt-payees-col" />
    </colgroup>
  );
}

/** The heading of a table: what its rows are, the two sides of the money, and the last column: the net for
 * the payees, a button for a row that has one (a phone has no such column), or nothing. */
function Head(props: { first: string; last: "net" | "action" | "none" }): JSX.Element {
  return (
    <thead>
      <tr>
        <th scope="col">{props.first}</th>
        <th scope="col" class="rt-number">
          {words.columnReceived}
        </th>
        <th scope="col" class="rt-number">
          {words.columnSpent}
        </th>
        <Switch>
          <Match when={props.last === "net"}>
            <th scope="col" class="rt-number">
              {words.columnNet}
            </th>
          </Match>
          <Match when={props.last === "action"}>
            <th scope="col" class="rt-payees-wide">
              <span class="rt-sr-only">{words.columnAction}</span>
            </th>
          </Match>
          <Match when={props.last === "none"}>
            <td class="rt-payees-wide" aria-hidden="true" />
          </Match>
        </Switch>
      </tr>
    </thead>
  );
}

/** On a phone a row is two lines: what it is with its amount, money out with a minus, then a grey line under
 * it. The amount is for the eye only; the Received and Spent cells, out of sight, are still read aloud. */
function Signed(props: { value: string }): JSX.Element {
  return (
    <td class="rt-number rt-payees-signed" aria-hidden="true">
      <Money value={props.value} />
    </td>
  );
}

/** A row opens what it is made of: its first cell is a button for the keyboard and a screen reader, and a
 * click anywhere else on the row does the same, except on another button or link of its own. */
function opensOnClick(open: () => void) {
  return (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, select, textarea")) return;
    if (window.getSelection()?.toString()) return;
    open();
  };
}

/** The named payees, largest first. Each row opens that payee's transactions. */
export function PayeeTable(props: {
  rows: readonly PayeeRowView[];
  onOpen: (subject: PayeeSubject) => void;
}): JSX.Element {
  return (
    <Scroll label={words.payeesTitle}>
      <table class="rt-table rt-payees-table rt-payees-report">
        <caption class="rt-sr-only">{words.payeesTitle}</caption>
        <Columns />
        <Head first={words.columnPayee} last="net" />
        <tbody>
          <For each={props.rows}>
            {(row) => {
              const open = () =>
                props.onOpen({ kind: "payee", payeeId: row.payeeId, label: row.name });
              return (
                <tr data-payee-row={row.payeeId} data-opens="" onClick={opensOnClick(open)}>
                  <th scope="row">
                    <span class="rt-payees-name">
                      <button
                        type="button"
                        class="rt-payees-link"
                        aria-label={words.openPayee(row.name)}
                        onClick={open}
                      >
                        {row.name}
                      </button>
                      <Show when={row.retired}>
                        <Status>{words.retired}</Status>
                      </Show>
                    </span>
                    <small>{words.rowMeta(row.transactions, row.firstOn, row.lastOn)}</small>
                  </th>
                  <td class="rt-number">
                    <Figure value={row.received} />
                  </td>
                  <td class="rt-number">
                    <Figure value={row.spent} />
                  </td>
                  <td class="rt-number rt-payees-net">
                    <Figure value={row.net} />
                  </td>
                  <Signed value={row.net} />
                </tr>
              );
            }}
          </For>
        </tbody>
      </table>
    </Scroll>
  );
}

/** What the bank wrote, shown as the text it is, as the button that opens its transactions. An empty text is
 * said to be empty. */
function Wrote(props: { text: string; onOpen: () => void }): JSX.Element {
  return (
    <button
      type="button"
      class="rt-payees-link rt-payees-text"
      aria-label={words.seeTransactionsFor(props.text)}
      onClick={() => props.onOpen()}
    >
      {props.text === "" ? words.noText : props.text}
    </button>
  );
}

/** Texts that match no payee, grouped (numbers count as one), largest first. Each row opens its transactions,
 * where a payee can be named from it; on a wide screen the row has that button of its own too. */
export function UnnamedTable(props: {
  rows: readonly PayeeUnnamedView[];
  onName: (row: PayeeUnnamedView) => void;
  onOpen: (subject: PayeeSubject) => void;
}): JSX.Element {
  return (
    <Scroll label={words.unnamedTitle}>
      <table class="rt-table rt-payees-table rt-payees-report rt-payees-unnamed">
        <caption class="rt-sr-only">{words.unnamedTitle}</caption>
        <Columns />
        <Head first={words.columnWrote} last="action" />
        <tbody>
          <For each={props.rows}>
            {(row) => {
              const open = () =>
                props.onOpen({
                  kind: "unnamed",
                  key: row.key,
                  label: row.text,
                  suggestedWords: row.suggestedWords,
                  ...(row.check ? { check: true } : {}),
                });
              return (
                <tr data-opens="" onClick={opensOnClick(open)}>
                  <th scope="row">
                    <Wrote text={row.text} onOpen={open} />
                    <small>{words.rowMeta(row.transactions, row.firstOn, row.lastOn)}</small>
                  </th>
                  <td class="rt-number">
                    <Figure value={row.received} />
                  </td>
                  <td class="rt-number">
                    <Figure value={row.spent} />
                  </td>
                  <td class="rt-payees-wide">
                    <Button
                      variant="secondary"
                      size="sm"
                      label={words.nameThis}
                      aria-label={words.nameThisFor(row.text)}
                      onClick={() => props.onName(row)}
                    />
                  </td>
                  <Signed value={moneyDifference(row.received, [row.spent])} />
                </tr>
              );
            }}
          </For>
        </tbody>
      </table>
    </Scroll>
  );
}

/** Texts that match more than one payee equally well, so they are given to none. Each names the payees, and
 * each payee's name leads to changing its words: the way out is to make one set of words longer. The row
 * opens its transactions. */
export function AmbiguousTable(props: {
  rows: readonly PayeeAmbiguousView[];
  onChange: (payeeId: string) => void;
  onOpen: (subject: PayeeSubject) => void;
}): JSX.Element {
  return (
    <Scroll label={words.ambiguousTitle}>
      <table class="rt-table rt-payees-table rt-payees-report rt-payees-ambiguous">
        <caption class="rt-sr-only">{words.ambiguousTitle}</caption>
        <Columns />
        <Head first={words.columnWrote} last="none" />
        <tbody>
          <For each={props.rows}>
            {(row) => {
              const open = () =>
                props.onOpen({
                  kind: "ambiguous",
                  key: row.key,
                  label: row.text,
                  payees: row.payees,
                });
              return (
                <tr data-opens="" onClick={opensOnClick(open)}>
                  <th scope="row">
                    <Wrote text={row.text} onOpen={open} />
                    <small>{words.rowMeta(row.transactions, row.firstOn, row.lastOn)}</small>
                    <span class="rt-payees-matched">
                      {words.columnMatchedBy}{" "}
                      <For each={row.payees}>
                        {(payee, index) => (
                          <>
                            <Show when={index() > 0}>
                              <span aria-hidden="true">, </span>
                            </Show>
                            <button
                              type="button"
                              class="rt-payees-link"
                              aria-label={words.changePayee(payee.name)}
                              onClick={() => props.onChange(payee.id)}
                            >
                              {payee.name}
                            </button>
                          </>
                        )}
                      </For>
                    </span>
                  </th>
                  <td class="rt-number">
                    <Figure value={row.received} />
                  </td>
                  <td class="rt-number">
                    <Figure value={row.spent} />
                  </td>
                  <td class="rt-payees-wide" aria-hidden="true" />
                  <Signed value={moneyDifference(row.received, [row.spent])} />
                </tr>
              );
            }}
          </For>
        </tbody>
      </table>
    </Scroll>
  );
}

/** The entries that have no payee to name: what the books made on their own, one row for each schedule that
 * made them and called by its name; what a person typed in themselves; and what a bank sent with no name.
 * None of them is bank text, so none offers to name a payee. Each row opens its transactions. */
export function NoPayeeTable(props: {
  byHand: PayeeTallyView;
  noBankText: PayeeTallyView;
  madeByBooks: readonly PayeeMadeView[];
  onOpen: (subject: PayeeSubject) => void;
}): JSX.Element {
  const rows = (): {
    name: string;
    note: string;
    tally: PayeeTallyView;
    subject: PayeeSubject;
  }[] =>
    [
      ...props.madeByBooks.map((made) => {
        const name = made.scheduleId === null || made.name === "" ? words.madeOther : made.name;
        return {
          name,
          note: words.madeNote(made.kind),
          tally: made,
          subject: { kind: "made_by_books", scheduleId: made.scheduleId, label: name } as const,
        };
      }),
      {
        name: words.byHandName,
        note: words.byHandNote,
        tally: props.byHand,
        subject: { kind: "no_payee", why: "by_hand", label: words.byHandName } as const,
      },
      {
        name: words.noBankTextName,
        note: words.noBankTextNote,
        tally: props.noBankText,
        subject: { kind: "no_payee", why: "no_bank_text", label: words.noBankTextName } as const,
      },
    ].filter((row) => row.tally.transactions > 0);
  return (
    <Scroll label={words.noPayeeTitle}>
      <table class="rt-table rt-payees-table rt-payees-report rt-payees-nopayee">
        <caption class="rt-sr-only">{words.noPayeeTitle}</caption>
        <Columns />
        <Head first={words.columnEntries} last="none" />
        <tbody>
          <For each={rows()}>
            {(row) => {
              const open = () => props.onOpen(row.subject);
              return (
                <tr data-opens="" onClick={opensOnClick(open)}>
                  <th scope="row">
                    <button
                      type="button"
                      class="rt-payees-link rt-payees-text"
                      aria-label={words.seeTransactionsFor(row.name)}
                      onClick={open}
                    >
                      {row.name}
                    </button>
                    <small>{row.note}</small>
                  </th>
                  <td class="rt-number">
                    <Figure value={row.tally.received} />
                  </td>
                  <td class="rt-number">
                    <Figure value={row.tally.spent} />
                  </td>
                  <td class="rt-payees-wide" aria-hidden="true" />
                  <Signed value={moneyDifference(row.tally.received, [row.tally.spent])} />
                </tr>
              );
            }}
          </For>
        </tbody>
      </table>
    </Scroll>
  );
}
