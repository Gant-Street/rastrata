import { For, Show } from "solid-js";
import { TriangleAlert } from "../icons";
import { isZeroMoney } from "../format";
import { Money } from "../money";
import { accountLabel } from "./labels";
import type { EntryView } from "./types";
import { words } from "./words";
import { scrollEdges } from "../scroll-edges";

/** One side of a line: the amount in the mono figures every screen uses, or nothing for zero, so a line shows
 * only its side. */
function Side(props: { amount: string }) {
  return (
    <Show when={props.amount !== "" && !isZeroMoney(props.amount)}>
      <Money value={props.amount} />
    </Show>
  );
}

/** The entry the balances make, line by line, as the ledger will post it: each account as a debit or a credit,
 * the calculated offset marked as such, and the totals under a double rule. It is the thing the person is asked to
 * approve, so it is shown once, whole, and it is the largest thing in its step. That debits equal credits is said
 * only when they do not: the totals already show it. Everything is an exact string the service produced.
 *
 * `title` names it where the default caption ("Opening entry dated Oct 31, 2026") is not the right one: once
 * posted, the balances it holds. `captionRef` takes the caption, so the screen can move focus to it. */
export function EntryReview(props: {
  entry: EntryView;
  title?: string | undefined;
  captionRef?: ((element: HTMLElement) => void) | undefined;
}) {
  const caption = () => props.title ?? words.entryCaption(props.entry.date);
  /** A heading of amounts says their unit, as every money column does. */
  const inUnit = (heading: string) =>
    props.entry.currency ? `${heading}, ${props.entry.currency}` : heading;
  return (
    <div class="rt-shadow-entry">
      <Show
        when={props.entry.lines.length > 0}
        fallback={<p class="rt-hint">{words.entryEmpty}</p>}
      >
        <section class="rt-table-scroll" tabindex="0" aria-label={caption()} ref={scrollEdges}>
          <table class="rt-table">
            <caption tabindex="-1" ref={(element) => props.captionRef?.(element)}>
              {caption()}
            </caption>
            <thead>
              <tr>
                <th scope="col">{words.account}</th>
                <th scope="col" class="amount">
                  {inUnit(words.debit)}
                </th>
                <th scope="col" class="amount">
                  {inUnit(words.credit)}
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={props.entry.lines}>
                {(line) => (
                  <tr data-offset={line.offset ? "" : undefined}>
                    <th scope="row">
                      <bdi>{accountLabel(line)}</bdi>
                      <Show when={line.offset}>
                        <small>{words.offsetLine}</small>
                      </Show>
                    </th>
                    <td class="amount">
                      <Side amount={line.debit} />
                    </td>
                    <td class="amount">
                      <Side amount={line.credit} />
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{words.total}</th>
                <td class="amount">
                  <Money value={props.entry.debit} />
                </td>
                <td class="amount">
                  <Money value={props.entry.credit} />
                </td>
              </tr>
            </tfoot>
          </table>
        </section>
        <Show when={!props.entry.balanced}>
          <p class="rt-shadow-balanced" role="alert">
            <TriangleAlert aria-hidden="true" /> {words.entryUnbalanced}
          </p>
        </Show>
      </Show>
    </div>
  );
}
