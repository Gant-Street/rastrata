import { For, Show } from "solid-js";
import { HelpTip } from "../help-tip";
import { EmptyState } from "../kit";
import { UiLink } from "../kit/link";
import { useUi } from "../locale";
import { Amount } from "./amount";
import { DateValue } from "../date-value";
import { scrollEdges } from "../scroll-edges";

/** One account of the general ledger: its balance before the range, what moved, and its balance after. */
export interface LedgerAccountRow {
  readonly key: string;
  readonly code: string;
  readonly name: string;
  readonly opening: string;
  readonly debit: string;
  readonly credit: string;
  readonly closing: string;
  readonly lines: number;
  /** The activity behind this account in the range. */
  readonly href?: string | undefined;
  /** How the balance is carried: from the start of the book, or from zero each fiscal year. */
  readonly balanceKind: "cumulative" | "fiscalYearToDate";
}

/** The accounts of a general ledger as a table: opening, debits, credits and closing. */
export function LedgerAccounts(props: {
  caption: string;
  accounts: readonly LedgerAccountRow[];
  currency: string;
  /** The caption names the table for assistive technology; hide it when a heading above says it. */
  captionHidden?: boolean | undefined;
}) {
  const ui = useUi();
  const t = () => ui.messages.reports.ledger;
  return (
    <Show when={props.accounts.length > 0} fallback={<EmptyState>{t().none}</EmptyState>}>
      <section
        class="rt-table-scroll"
        tabindex={0}
        aria-label={ui.messages.reports.table.scroll(props.caption)}
        ref={scrollEdges}
      >
        <table class="rt-table rt-ledger" data-pinned="">
          <caption data-hidden={props.captionHidden ? "" : undefined}>{props.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{t().code}</th>
              <th scope="col" class="rt-number">
                {t().opening}
              </th>
              <th scope="col" class="rt-number">
                {t().debit}
              </th>
              <th scope="col" class="rt-number">
                {t().credit}
              </th>
              <th scope="col" class="rt-number">
                {t().closing}
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={props.accounts}>
              {(account) => (
                <tr>
                  <th scope="row">
                    <span class="rt-code">{account.code}</span>{" "}
                    <span class="rt-statement-name">{account.name}</span>
                    <small class="rt-ledger-postings">
                      {t().postings(account.lines)}
                      <Show when={account.balanceKind === "fiscalYearToDate"}>
                        <HelpTip topic={`${account.code} ${account.name}`}>
                          {t().fiscalYearToDate}
                        </HelpTip>
                      </Show>
                    </small>
                  </th>
                  <td class="rt-number">
                    <Amount value={account.opening} />
                  </td>
                  <td class="rt-number">
                    <Amount value={account.debit} />
                  </td>
                  <td class="rt-number">
                    <Amount value={account.credit} />
                  </td>
                  <td class="rt-number">
                    <Amount
                      value={account.closing}
                      href={account.href}
                      context={ui.messages.reports.table.drill(`${account.code} ${account.name}`)}
                    />
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </section>
    </Show>
  );
}

/** One posting of the general ledger. */
export interface LedgerLineRow {
  readonly key: string;
  /** The journal entry this posting belongs to, when opening it in place beside the report. */
  readonly journalId?: string | undefined;
  /** Lines of one account are grouped under its heading; this is that heading. */
  readonly accountKey: string;
  readonly account: string;
  readonly date: string;
  /** The entry's number in the book, said "No. 23". Its identifier is not for the surface. */
  readonly sequence?: string | undefined;
  readonly entryHref?: string | undefined;
  /** The entry's description: what the line links to. */
  readonly description: string;
  /** The line's own description, when it has one, said under the entry's. */
  readonly note?: string | undefined;
  readonly debit: string;
  readonly credit: string;
  readonly balance: string;
}

/** A posting is on one side: the other side is left blank rather than written "0.00", as on paper. A posting of
 * nothing at all still says 0.00, on its debit side. */
const ZERO = /^[-\u2212]?0+(?:\.0+)?$/;
const side = (value: string, other: string, debitSide: boolean) =>
  ZERO.test(value.trim()) && !(debitSide && ZERO.test(other.trim())) ? undefined : value;

/** A page of postings, grouped under their account, each with its running balance. On a phone the date is said
 * under the description and the description stays in view while the figures scroll. */
export function LedgerLines(props: {
  caption: string;
  lines: readonly LedgerLineRow[];
  captionHidden?: boolean | undefined;
  /** Opens a transaction beside the report instead of navigating away, keeping dates, page and scroll. */
  onOpenEntry?: ((line: LedgerLineRow, trigger: HTMLElement | null) => void) | undefined;
}) {
  const ui = useUi();
  const t = () => ui.messages.reports.ledger;
  const groups = () => {
    const result: { key: string; account: string; lines: LedgerLineRow[] }[] = [];
    for (const line of props.lines) {
      const last = result.at(-1);
      if (last && last.key === line.accountKey) last.lines.push(line);
      else result.push({ key: line.accountKey, account: line.account, lines: [line] });
    }
    return result;
  };
  return (
    <Show when={props.lines.length > 0} fallback={<EmptyState>{t().none}</EmptyState>}>
      <section
        class="rt-table-scroll"
        tabindex={0}
        aria-label={ui.messages.reports.table.scroll(props.caption)}
        ref={scrollEdges}
      >
        <table class="rt-table rt-ledger rt-ledger-lines">
          <caption data-hidden={props.captionHidden ? "" : undefined}>{props.caption}</caption>
          <thead>
            <tr>
              <th scope="col" class="rt-ledger-date">
                {t().date}
              </th>
              <th scope="col">{t().description}</th>
              <th scope="col" class="rt-number">
                {t().debit}
              </th>
              <th scope="col" class="rt-number">
                {t().credit}
              </th>
              <th scope="col" class="rt-number">
                {t().balance}
              </th>
            </tr>
          </thead>
          <For each={groups()}>
            {(group) => (
              <tbody>
                <tr class="rt-statement-heading">
                  <th scope="rowgroup" colspan={5}>
                    {group.account}
                  </th>
                </tr>
                <For each={group.lines}>
                  {(line) => (
                    <tr>
                      <td class="rt-ledger-date">
                        <DateValue value={line.date} />
                      </td>
                      <th scope="row">
                        <Show
                          when={props.onOpenEntry && line.journalId}
                          fallback={
                            <Show when={line.entryHref} fallback={line.description}>
                              {(href) => <UiLink href={href()}>{line.description}</UiLink>}
                            </Show>
                          }
                        >
                          <button
                            type="button"
                            class="rt-register-entry-button"
                            data-entry-id={line.journalId}
                            onClick={(event) => props.onOpenEntry?.(line, event.currentTarget)}
                          >
                            <bdi>{line.description}</bdi>
                          </button>
                        </Show>
                        <Show when={line.note}>
                          {(note) => (
                            <span class="rt-line-note">
                              <bdi>{note()}</bdi>
                            </span>
                          )}
                        </Show>
                        <small class="rt-ledger-meta">
                          <span class="rt-ledger-date-inline">
                            <DateValue value={line.date} />
                            {line.sequence ? ", " : ""}
                          </span>
                          <Show when={line.sequence}>
                            {(sequence) => (
                              <span>{ui.messages.register.entryNumber(sequence())}</span>
                            )}
                          </Show>
                        </small>
                      </th>
                      <td class="rt-number">
                        <Show when={side(line.debit, line.credit, true)}>
                          {(value) => <Amount value={value()} />}
                        </Show>
                      </td>
                      <td class="rt-number">
                        <Show when={side(line.credit, line.debit, false)}>
                          {(value) => <Amount value={value()} />}
                        </Show>
                      </td>
                      <td class="rt-number">
                        <Amount value={line.balance} />
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            )}
          </For>
        </table>
      </section>
    </Show>
  );
}
