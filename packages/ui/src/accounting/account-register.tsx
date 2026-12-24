// biome-ignore-all lint/a11y/noRedundantRoles: on a narrow screen each row is laid out as a grid, and a table whose elements are not laid out as a table stops being read as one in Safari and older Chromium; the roles are said outright to keep it one
import { For, Show, type JSX } from "solid-js";
import { DateValue } from "../date-value";
import { listAccountLabel, transactionName } from "../entries/display";
import { isZeroMoney } from "../format";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Pager } from "../pager";
import { Check } from "../icons";
import { chartGroupOf, normalBalance } from "../chart/chart-logic";
import { chartWords } from "./chart-words";
import { scrollEdges } from "../scroll-edges";

/** Where a line stands with the account's bank statements, as Reconcile says it: on none yet, ticked on the
 * reconciliation in progress, or on a finished one. */
export type AccountRegisterStatus = "unreconciled" | "cleared" | "reconciled";

export interface AccountRegisterRow {
  readonly journalId: string;
  readonly postingId: string;
  readonly date: string;
  readonly narration: string;
  /** What a person reads for the entry when the books name it in words and its narration does not: a Stripe
   * payout written down by Stripe's id ("Stripe payout, 3 sales", "Stripe payout to Business checking"). */
  readonly name?: string | undefined;
  /** The entry's number in the book ("No. 23" is "23"), when the service says it. */
  readonly postingSequence?: string | undefined;
  readonly debit: string;
  readonly credit: string;
  readonly runningBalance: string;
  /** The other side of the line: the one other account its entry was booked to. Left out for a split. */
  readonly otherAccount?:
    | { readonly id: string; readonly code: string; readonly name: string }
    | undefined;
  /** How many accounts besides this one the entry was booked to: one is `otherAccount`, more is a split. */
  readonly otherAccountCount?: number | undefined;
  /** Where the line stands with the bank statements, for an account that is reconciled (a bank or card account,
   * or any other that holds or owes money). */
  readonly reconcileStatus?: AccountRegisterStatus | undefined;
}

export interface AccountRegisterData {
  readonly account: { readonly name: string };
  readonly currency: string;
  readonly from: string;
  readonly to: string;
  readonly balanceKind: "cumulative" | "fiscalYearToDate";
  readonly openingBalance: string;
  readonly closingBalance: string;
  readonly totalDebit: string;
  readonly totalCredit: string;
  readonly count: number;
  readonly page: number;
  readonly pageSize: number;
  readonly rows: readonly AccountRegisterRow[];
}

export interface AccountRegisterProps {
  data: AccountRegisterData;
  /** Where an entry's page is. */
  entryHref: (journalId: string) => string;
  /** Opens a transaction beside the register (the host's transaction sheet) instead of leading to its page, so the
   * range, the page and the scroll stay. Given the row and the button that was pressed, for focus to go back to. */
  onOpenEntry?:
    | ((journalId: string, line: AccountRegisterRow, trigger: HTMLElement | null) => void)
    | undefined;
  onPage: (page: number) => void;
  /** How the two amounts are named. A bank or card account says what was spent and what was received
   * (money out of the account is a credit to it, money in a debit); every other account says Debit and
   * Credit, the words of its kind. */
  columns?: "money" | "ledger" | undefined;
  /** The account's kind ("asset", "liability", "equity", "income", "expense"). The balances (before, after
   * each line and at the end) are said in its normal sign, as the page's head and the chart of accounts say
   * them: a card's balance owed, a loan, equity and income read as positive figures, not as raw credits. */
  role?: string | undefined;
}

/** A reversal's narration names the entry it reverses by the identifier the ledger gave it (a long id, or
 * "source-" and a fingerprint for an imported line). An identifier says nothing to a reader, and the list
 * has no column of entry numbers to point at, so the register says "Reversal: Entered twice": the entry's
 * own page names the entry it reverses, with a link. */
const REVERSAL = /^Reversal of ([^\s:]+):/;
const readable = (line: AccountRegisterRow): string =>
  transactionName(line.narration.replace(REVERSAL, "Reversal:"), line.name);

/** An account's transactions in a range, with the balance before it, a running balance after each and the
 * balance at the end: Date, Description, Account (the other side of the line, or Split when its entry went to
 * several accounts, which the line's sheet lists), the two amounts (Spent and Received for a bank or card
 * account, Debit and Credit for any other), Balance and, for an account that is reconciled, Reconciled (a check
 * mark on each line on a finished reconciliation). An amount that is nothing on a line is left blank. On a phone
 * each day is a heading over its lines, a line is its description and amount over its account and balance,
 * and the check mark follows the description. Each
 * description leads to its entry, where its number is. The balance of an asset, liability or equity
 * account carries on from the start of the books; an income or expense account starts each fiscal year
 * from zero, which the first row (the balance before the period) shows. Given the account's kind, every
 * balance is in its normal sign: a card that owes 96.15 says 96.15, as its head does. */
export function AccountRegister(props: AccountRegisterProps): JSX.Element {
  const w = chartWords.register;
  const name = () => props.data.account.name;
  const blank = (amount: string, nothing: boolean) =>
    nothing && isZeroMoney(amount) ? null : <Money value={amount} />;
  const money = () => props.columns === "money";
  // Spent is the credit and Received the debit: the amounts keep their order, and the columns swap.
  const first = (line: { debit: string; credit: string }) => (money() ? line.credit : line.debit);
  const second = (line: { debit: string; credit: string }) => (money() ? line.debit : line.credit);
  const firstName = () => (money() ? w.columnSpent : w.columnDebit);
  const secondName = () => (money() ? w.columnReceived : w.columnCredit);
  /** A balance in the account's normal sign (the ledger's figure is debit minus credit). */
  const balance = (value: string) =>
    props.role ? normalBalance(value, chartGroupOf(props.role)) : value;
  /** On a phone, the debit-and-credit column that lowers the account's balance, which there takes a minus. */
  const lowers = () => {
    if (money() || !props.role) return undefined;
    const group = chartGroupOf(props.role);
    return group === "liability" || group === "equity" || group === "income" ? "first" : "second";
  };
  // The two columns are drawn when the service says them: every line of a newer service carries the other side,
  // and every line of an account that is reconciled carries its status.
  const accounts = () => props.data.rows.some((line) => line.otherAccountCount !== undefined);
  const statuses = () => props.data.rows.some((line) => line.reconcileStatus !== undefined);
  const columnCount = () => 5 + (accounts() ? 1 : 0) + (statuses() ? 1 : 0);
  /** The other side of a line: its one other account, Split for several, blank for none. */
  const other = (line: AccountRegisterRow) => {
    if (line.otherAccount) return listAccountLabel(line.otherAccount.name, line.otherAccount.code);
    return (line.otherAccountCount ?? 0) > 1 ? w.split : "";
  };
  /** A check mark on a line that is on a finished reconciliation. A line ticked on one still in progress is
   * blank until it is finished, as is a line on none. */
  const status = (line: AccountRegisterRow) =>
    line.reconcileStatus === "reconciled" ? (
      <span class="rt-account-register-check">
        <Check aria-hidden="true" />
        <span class="rt-sr-only">{w.reconciled}</span>
      </span>
    ) : null;
  /** A line's description. On a phone a reconciled line's check mark follows it (the column is out of sight),
   * kept on the line of its last word so it never wraps alone. */
  const described = (line: AccountRegisterRow) => {
    const text = readable(line);
    if (line.reconcileStatus !== "reconciled") return <bdi>{text}</bdi>;
    const cut = text.lastIndexOf(" ") + 1;
    return (
      <bdi>
        {text.slice(0, cut)}
        <span class="rt-account-register-last">
          {text.slice(cut)}
          <span
            class="rt-account-register-check rt-account-register-check-inline"
            aria-hidden="true"
          >
            <Check />
          </span>
        </span>
      </bdi>
    );
  };
  /** Whether a line is the first of its day on the page (after the balance before the period, which is the
   * first of its own): on a phone each day is said once, as a heading over its first line. */
  const firstOfDay = (index: number) => {
    const rows = props.data.rows;
    const before =
      index > 0 ? rows[index - 1]?.date : props.data.page === 1 ? props.data.from : undefined;
    return rows[index]?.date !== before;
  };
  return (
    <div class="rt-account-register rt-sheet">
      <section class="rt-table-scroll" tabindex="0" aria-label={w.scroll(name())} ref={scrollEdges}>
        <table
          class="rt-table rt-account-register-table"
          role="table"
          data-money={money() ? "" : undefined}
          data-lowers={lowers()}
          data-accounts={accounts() ? "" : undefined}
          data-statuses={statuses() ? "" : undefined}
        >
          <caption class="rt-sr-only">{w.caption(name())}</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                {w.columnDate}
              </th>
              <th scope="col" role="columnheader">
                {w.columnDescription}
              </th>
              <Show when={accounts()}>
                <th scope="col" role="columnheader">
                  {w.columnAccount}
                </th>
              </Show>
              <th scope="col" role="columnheader" class="rt-number">
                {firstName()}
              </th>
              <th scope="col" role="columnheader" class="rt-number">
                {secondName()}
              </th>
              <th scope="col" role="columnheader" class="rt-number">
                {w.columnBalance}
              </th>
              <Show when={statuses()}>
                <th scope="col" role="columnheader" class="rt-account-register-status">
                  {w.reconciled}
                </th>
              </Show>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <Show when={props.data.page === 1}>
              <tr role="row" class="rt-account-register-opening" data-day="">
                <td role="cell" data-cell="date">
                  <DateValue value={props.data.from} />
                </td>
                <th scope="row" role="rowheader" data-cell="description">
                  {w.opening}
                </th>
                <Show when={accounts()}>
                  <td role="cell" data-cell="account" />
                </Show>
                <td role="cell" class="rt-number" data-cell="first" />
                <td role="cell" class="rt-number" data-cell="second" />
                <td role="cell" class="rt-number" data-cell="balance" data-label={w.columnBalance}>
                  <Money value={balance(props.data.openingBalance)} />
                </td>
                <Show when={statuses()}>
                  <td role="cell" class="rt-account-register-status" data-cell="status" />
                </Show>
              </tr>
            </Show>
            <For each={props.data.rows}>
              {(line, index) => (
                <tr role="row" data-day={firstOfDay(index()) ? "" : undefined}>
                  <td role="cell" data-cell="date">
                    <DateValue value={line.date} />
                  </td>
                  <th
                    scope="row"
                    role="rowheader"
                    class="rt-account-register-description"
                    data-cell="description"
                  >
                    <Show
                      when={props.onOpenEntry}
                      fallback={
                        <UiLink href={props.entryHref(line.journalId)}>{described(line)}</UiLink>
                      }
                    >
                      {(open) => (
                        <button
                          type="button"
                          class="rt-register-entry-button"
                          data-entry-id={line.journalId}
                          onClick={(event) => open()(line.journalId, line, event.currentTarget)}
                        >
                          {described(line)}
                        </button>
                      )}
                    </Show>
                  </th>
                  <Show when={accounts()}>
                    <td role="cell" class="rt-account-register-account" data-cell="account">
                      <bdi>{other(line)}</bdi>
                    </td>
                  </Show>
                  <td role="cell" class="rt-number" data-cell="first" data-label={firstName()}>
                    {blank(first(line), true)}
                  </td>
                  <td role="cell" class="rt-number" data-cell="second" data-label={secondName()}>
                    {blank(second(line), true)}
                  </td>
                  <td
                    role="cell"
                    class="rt-number"
                    data-cell="balance"
                    data-label={w.columnBalance}
                  >
                    <Money value={balance(line.runningBalance)} />
                  </td>
                  <Show when={statuses()}>
                    <td role="cell" class="rt-account-register-status" data-cell="status">
                      {status(line)}
                    </td>
                  </Show>
                </tr>
              )}
            </For>
            <Show when={props.data.rows.length === 0 && props.data.page === 1}>
              <tr role="row">
                <td role="cell" colspan={columnCount()} class="rt-account-register-none">
                  {w.empty}
                </td>
              </tr>
            </Show>
          </tbody>
          <tfoot role="rowgroup">
            <tr role="row">
              <th
                scope="row"
                role="rowheader"
                colspan={columnCount() - (statuses() ? 4 : 3)}
                data-cell="description"
              >
                {w.totals}
              </th>
              <td role="cell" class="rt-number" data-cell="first" data-label={firstName()}>
                <Money value={money() ? props.data.totalCredit : props.data.totalDebit} />
              </td>
              <td role="cell" class="rt-number" data-cell="second" data-label={secondName()}>
                <Money value={money() ? props.data.totalDebit : props.data.totalCredit} />
              </td>
              <td role="cell" class="rt-number" data-cell="balance" data-label={w.columnBalance}>
                <Money value={balance(props.data.closingBalance)} />
              </td>
              <Show when={statuses()}>
                <td role="cell" class="rt-account-register-status" data-cell="status" />
              </Show>
            </tr>
          </tfoot>
        </table>
      </section>
      <Show when={props.data.count > props.data.pageSize}>
        <p class="rt-hint">
          {w.showing(
            (props.data.page - 1) * props.data.pageSize + 1,
            Math.min(props.data.count, props.data.page * props.data.pageSize),
            props.data.count,
          )}
        </p>
        <Pager
          count={props.data.count}
          pageSize={props.data.pageSize}
          page={props.data.page}
          onPageChange={props.onPage}
        />
      </Show>
    </div>
  );
}
