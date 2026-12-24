import { For, type JSX, Match, Show, Switch } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { Dialog } from "../dialog";
import { formatDate, formatInstant, moneyDifference } from "../format";
import { Details } from "../kit";
import { browserKeeps, UiLink } from "../kit/link";
import { Money } from "../money";
import { Notice } from "../notice";
import { Pager } from "../pager";
import { PageSkeleton } from "../skeleton";
import { listAccountLabel } from "../entries/display";
import { PayeeCategory, type PayeeCategoryControl } from "./category";
import { historySentence, whoWrote } from "./logic";
import type {
  PayeeDetailData,
  PayeeRefView,
  PayeeSubject,
  PayeeTransactionView,
  PayeeVersionView,
} from "./types";
import { words } from "./words";

/** The amount of one transaction as a bank's app says it: money in plain, money out with a minus. */
const signed = (row: PayeeTransactionView): string => moneyDifference(row.received, [row.spent]);

/** One transaction as two lines: what the bank wrote with its amount, then its date and account in grey (and,
 * for a reversal, a word on how it is counted). The row opens the entry: beside the sheet when the page can, or
 * at the entry's own address for a click that asks for a new tab or window. The text is shown as the text it
 * is. */
function Transaction(props: {
  row: PayeeTransactionView;
  href: string;
  onOpen?: ((row: PayeeTransactionView) => void) | undefined;
}): JSX.Element {
  let link: HTMLAnchorElement | undefined;
  return (
    <tr
      data-opens=""
      onClick={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("a, button") || window.getSelection()?.toString()) return;
        link?.click();
      }}
    >
      <th scope="row">
        <UiLink
          ref={(element: HTMLAnchorElement) => {
            link = element;
          }}
          class="rt-payees-text"
          href={props.href}
          aria-label={words.openEntryFor(props.row.date, props.row.text || words.noText)}
          onClick={(event) => {
            if (!props.onOpen || browserKeeps(event)) return;
            event.preventDefault();
            props.onOpen(props.row);
          }}
        >
          {props.row.text === "" ? words.noText : props.row.text}
        </UiLink>
        <small class="rt-payees-txn-meta">
          <span class="rt-payees-date">{formatDate(props.row.date)}</span>
          <span>{props.row.accounts}</span>
        </small>
        <Show when={props.row.reverses}>
          <small>{words.reversal}</small>
        </Show>
      </th>
      <td class="rt-number">
        <Money value={signed(props.row)} />
      </td>
    </tr>
  );
}

/** The changes to a payee, newest first, as a feed: who did what in one sentence, when under it in grey. */
function History(props: {
  history: readonly PayeeVersionView[];
  nameOf: (accountId: string) => string;
}): JSX.Element {
  const newestFirst = () =>
    props.history
      .map((version, index) => ({ version, before: props.history[index - 1] }))
      .reverse();
  return (
    <Details summary={words.sheetHistory}>
      <ol class="rt-entry-history-list rt-payees-history">
        <For each={newestFirst()}>
          {(entry) => (
            <li>
              <span class="rt-entry-history-what">
                {historySentence(
                  entry.version,
                  entry.before,
                  whoWrote(entry.version.principal),
                  props.nameOf,
                )}
              </span>
              <span class="rt-entry-history-when">{formatInstant(entry.version.recordedAt)}</span>
            </li>
          )}
        </For>
      </ol>
    </Details>
  );
}

/** What the sheet is called: a payee by its own name (the one the row gave, or the one read for it when a
 * link opened the sheet before any row did), a group of texts by what it is. */
const titleOf = (subject: PayeeSubject, detail: PayeeDetailData | undefined): string => {
  switch (subject.kind) {
    case "payee":
      return detail?.payee?.name ?? subject.label;
    case "unnamed":
      return words.sheetUnnamedTitle;
    case "ambiguous":
      return words.sheetAmbiguousTitle;
    case "no_payee":
      return subject.why === "by_hand" ? words.sheetByHandTitle : words.sheetNoBankTextTitle;
    case "made_by_books":
      return subject.label;
  }
};

/** What a row of the report is made of: the transactions behind it, a page at a time, each with its date,
 * what the bank wrote, the account and the money, and a way to the entry itself. For a payee it also
 * shows the words that find it and what was recorded, and leads to changing it; for a text nobody has
 * named it leads to naming a payee from it. A side sheet, so the report stays in view behind it. */
export function PayeeSheet(props: {
  subject: PayeeSubject;
  /** What was read for it; none until the first read arrives. */
  detail: PayeeDetailData | undefined;
  /** A read is under way (the first, or another page). */
  loading?: boolean | undefined;
  /** Why the last read failed, in words. */
  failure?: string | undefined;
  onRetry: () => void;
  onPage: (page: number) => void;
  /** Where an entry is. */
  entryHref: (journalId: string) => string;
  /** Open an entry in-place in the transaction drawer instead of navigating away. */
  onOpenEntry?: ((row: PayeeTransactionView) => void) | undefined;
  /** Change the name or words of a payee, by its id (the payee itself, or one of those that tie). */
  onChange?: ((payeeId: string) => void) | undefined;
  /** Set a payee's category where it is, with the chart to choose from. Left out, the category is not
   * offered. */
  category?: PayeeCategoryControl | undefined;
  /** Name a payee out of this text. */
  onName?: (() => void) | undefined;
  /** Where the 1099 vendors are, for a payee that is one. */
  taxHref?: string | undefined;
  /** Where a schedule is, for the entries it made. */
  scheduleHref?: ((scheduleId: string) => string) | undefined;
  onClose: () => void;
  returnFocus?: (() => HTMLElement | null) | undefined;
}): JSX.Element {
  const title = () => titleOf(props.subject, props.detail);
  /** An account by the name the chart gives it, for the history; one the chart no longer has is said so. */
  const nameOf = (accountId: string): string => {
    const found = props.category?.accounts.find((account) => account.value === accountId);
    return found ? listAccountLabel(found.label, found.code) : words.categoryGone;
  };
  const tied = (): readonly PayeeRefView[] =>
    props.subject.kind === "ambiguous" ? props.subject.payees : [];
  const readFailure = () => (
    <Notice title={words.sheetFailed} tone="error" role="alert">
      <p>{props.failure}</p>
      <Button variant="secondary" label={words.retry} onClick={props.onRetry} />
    </Notice>
  );
  const schedule = () =>
    props.subject.kind === "made_by_books" &&
    props.subject.scheduleId !== null &&
    props.scheduleHref
      ? props.scheduleHref(props.subject.scheduleId)
      : undefined;
  /** What can be done from the sheet, in its bar along the bottom: name a payee from the text, change the payee
   * (or one of those that tie), open the 1099 vendors or the schedule. */
  const footer = (): JSX.Element => {
    const record = props.detail?.payee;
    const buttons: JSX.Element[] = [];
    if (record?.hasTaxDetails && props.taxHref)
      buttons.push(
        <UiLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href={props.taxHref}>
          {words.sheetTaxLink}
        </UiLink>,
      );
    if (record && props.onChange)
      buttons.push(
        <Button
          variant="secondary"
          size="sm"
          label={words.sheetChange}
          onClick={() => props.onChange?.(record.id)}
        />,
      );
    if (props.subject.kind === "unnamed" && props.onName)
      buttons.push(
        <Button
          variant="secondary"
          size="sm"
          label={words.nameThis}
          onClick={() => props.onName?.()}
        />,
      );
    if (props.onChange)
      for (const entry of tied())
        buttons.push(
          <Button
            variant="secondary"
            size="sm"
            label={words.changePayee(entry.name)}
            onClick={() => props.onChange?.(entry.id)}
          />,
        );
    const href = schedule();
    if (href)
      buttons.push(
        <UiLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href={href}>
          {words.openSchedule}
        </UiLink>,
      );
    return buttons.length > 0 ? buttons : undefined;
  };
  return (
    <Dialog
      open
      placement="end"
      title={<span class="rt-payees-title">{title()}</span>}
      closeLabel={words.sheetClose}
      class="rt-payees-sheet rt-payees-sheet-wide"
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      {...(props.returnFocus ? { finalFocusEl: props.returnFocus } : {})}
      {...(props.detail
        ? {
            description: `${words.sheetTotals(props.detail.count)}, ${words.sheetDates(props.detail.from, props.detail.to)}`,
          }
        : {})}
      footer={footer()}
    >
      <div class="rt-payees-sheetbody" aria-busy={props.loading ?? false}>
        <Show when={props.subject.kind === "unnamed" || props.subject.kind === "ambiguous"}>
          <p class="rt-payees-from">
            <span class="rt-payees-from-label">{words.columnWrote}</span>
            <span class="rt-payees-text">{props.subject.label || words.noText}</span>
            <Show when={props.subject.kind === "unnamed" && !props.subject.check}>
              <span class="rt-hint">{words.sheetUnnamedNote}</span>
            </Show>
          </p>
        </Show>
        <Show when={props.detail?.payee}>
          {(record) => (
            <section class="rt-payees-record" aria-label={words.sheetWords}>
              <h3>{words.sheetWords}</h3>
              <Show
                when={record().words.length > 0}
                fallback={<p class="rt-hint">{words.sheetNoWords}</p>}
              >
                <ul class="rt-payees-words">
                  <For each={record().words}>{(entry) => <li>{entry}</li>}</For>
                </ul>
              </Show>
              <Show when={record().note}>
                <p>
                  <strong>{words.sheetNote}</strong>{" "}
                  <span class="rt-payees-text">{record().note}</span>
                </p>
              </Show>
              <Show when={record().retired}>
                <p class="rt-hint">{words.retired}</p>
              </Show>
              <Show when={props.category}>
                {(control) => (
                  <PayeeCategory value={record().categoryAccountId ?? null} control={control()} />
                )}
              </Show>
              <Show when={record().hasTaxDetails}>
                <p class="rt-hint">{words.sheetTax}</p>
              </Show>
            </section>
          )}
        </Show>

        <Switch>
          <Match when={props.detail === undefined && props.failure !== undefined}>
            {readFailure()}
          </Match>
          <Match when={props.detail === undefined}>
            <PageSkeleton shape="table" label={words.sheetLoading} />
          </Match>
          <Match when={props.detail}>
            {(detail) => (
              <>
                <Show when={props.failure !== undefined}>{readFailure()}</Show>
                <Show
                  when={detail().transactions.length > 0}
                  fallback={<p class="rt-hint">{words.sheetNone}</p>}
                >
                  <table class="rt-table rt-payees-table rt-payees-transactions">
                    <caption class="rt-sr-only">{title()}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{words.columnDescription}</th>
                        <th scope="col" class="rt-number">
                          {words.columnAmount}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={detail().transactions}>
                        {(row) => (
                          <Transaction
                            row={row}
                            href={props.entryHref(row.journalId)}
                            onOpen={props.onOpenEntry}
                          />
                        )}
                      </For>
                    </tbody>
                  </table>
                </Show>
                <Show when={detail().count > detail().pageSize}>
                  <div class="rt-payees-pager">
                    <Pager
                      count={detail().count}
                      page={detail().page}
                      pageSize={detail().pageSize}
                      onPageChange={props.onPage}
                    />
                    <span class="rt-hint">
                      {words.transactionsShown(detail().transactions.length, detail().count)}
                    </span>
                  </div>
                </Show>
                <Show when={detail().history.length > 1}>
                  <History history={detail().history} nameOf={nameOf} />
                </Show>
              </>
            )}
          </Match>
        </Switch>
      </div>
    </Dialog>
  );
}
