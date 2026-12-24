import { For, Show } from "solid-js";
import { PageSkeleton } from "../skeleton";
import { Check } from "../icons";
import { EmptyState } from "../kit";
import { UiLink } from "../kit/link";
import { Button, buttonAttrs } from "../button";
import { Notice, Status } from "../notice";
import { Pager } from "../pager";
import type { AccountStatusRow, ReconciliationRow } from "./types";
import { words } from "./words";
import { formatMoney } from "../format";
import { Money } from "../money";
import { DateValue } from "../date-value";
import { scrollEdges } from "../scroll-edges";

type ListState = "ready" | "loading" | "error";

/** Nothing has reached the account: no posting off a statement, no reconciliation, no draft. Its row
 * says so and offers no Reconcile, since there would be nothing to reconcile against. */
const bare = (row: AccountStatusRow): boolean =>
  row.unclearedCount === 0 && row.lastReconciledDate === null && row.draftHref === null;

/** On a phone an account is two rows: its name with its button, and one grey line under the name that says what
 * the two middle columns say on a wider screen, with no label repeated on every row: "Jan 31, 2026  3 to clear,
 * 1,200.00", or "All reconciled". */
function AccountLine(props: { row: AccountStatusRow }) {
  return (
    <span class="rt-recon-account-sub">
      <Show when={!bare(props.row)} fallback={words.nothingYet}>
        <Show when={props.row.lastReconciledDate} fallback={words.neverReconciled}>
          {(date) => <DateValue value={date()} />}
        </Show>
        {"\u2003"}
        <Show when={props.row.unclearedCount > 0} fallback={words.allOnStatements}>
          {words.toClear(props.row.unclearedCount, formatMoney(props.row.unclearedTotal))}
        </Show>
      </Show>
    </span>
  );
}

/** Which accounts to check, first on the page: when each was last reconciled, what is not yet on a
 * statement, and one button that opens the small form for that account. A transaction is "not on a
 * statement" until a completed reconciliation includes it. Nothing here is calculated: every figure comes
 * from the service. A book with no account to check says so, and says what to do. */
export function ReconcileStatusTable(props: {
  rows: readonly AccountStatusRow[];
  state?: ListState;
  /** The rows are being read again: they stay where they are, marked as busy, until the new ones arrive. */
  busy?: boolean;
  /** Where a book with nothing to reconcile goes first. */
  importHref?: string;
  onStart: (accountId: string) => void;
  onRetry?: () => void;
}) {
  return (
    <section
      class="rt-sheet rt-recon-list"
      data-lead
      aria-label={words.statusCaption}
      aria-busy={props.busy ? "true" : undefined}
    >
      <Show
        when={props.state !== "loading" && props.state !== "error"}
        fallback={
          props.state === "error" ? (
            <Notice title={words.unavailableTitle} tone="error" role="alert">
              <p>{words.unavailableBody}</p>
              <Show when={props.onRetry}>
                <Button variant="secondary" label="Try again" onClick={() => props.onRetry?.()} />
              </Show>
            </Notice>
          ) : (
            <PageSkeleton shape="table" label={words.columnLoading} />
          )
        }
      >
        <Show
          when={props.rows.length > 0}
          fallback={
            <EmptyState
              mark="ledger-start"
              title={words.noAccountsTitle}
              action={
                <UiLink
                  {...buttonAttrs({ variant: "secondary", size: "md" })}
                  href={props.importHref ?? "/import"}
                >
                  {words.importStatement}
                </UiLink>
              }
            >
              {words.noAccountsBody}
            </EmptyState>
          }
        >
          <div class="rt-table-scroll" ref={scrollEdges}>
            <table class="rt-table rt-recon-status">
              <caption class="rt-sr-only">{words.statusCaption}</caption>
              <thead>
                <tr>
                  <th scope="col">{words.account2}</th>
                  <th scope="col" class="rt-recon-last">
                    {words.lastReconciled}
                  </th>
                  <th scope="col" class="rt-recon-uncleared">
                    {words.notOnStatement}
                  </th>
                  <th scope="col">
                    <span class="rt-sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={props.rows}>
                  {(row) => (
                    <tr>
                      <th scope="row" class="rt-recon-account">
                        <bdi>{row.account}</bdi>
                        <AccountLine row={row} />
                      </th>
                      <td class="rt-recon-last">
                        <Show when={row.lastReconciledDate} fallback={words.never}>
                          {(date) => (
                            <>
                              <DateValue value={date()} />
                              <Show when={row.lastReconciledBalance}>
                                {(balance) => (
                                  <>
                                    {`, ${words.endingAt} `}
                                    <Money value={balance()} />
                                  </>
                                )}
                              </Show>
                            </>
                          )}
                        </Show>
                      </td>
                      <td class="rt-recon-uncleared">
                        <Show
                          when={row.unclearedCount > 0}
                          fallback={
                            <Show
                              when={!bare(row)}
                              fallback={<span class="rt-hint">{words.nothingYet}</span>}
                            >
                              <span class="rt-recon-done">
                                <Check aria-hidden="true" /> {words.allOnStatements}
                              </span>
                            </Show>
                          }
                        >
                          {words.unclearedSummary(
                            row.unclearedCount,
                            formatMoney(row.unclearedTotal),
                            row.oldestUnclearedDate,
                          )}
                        </Show>
                      </td>
                      <td class="rt-recon-row-action">
                        <Show
                          when={row.draftHref}
                          fallback={
                            <Show when={!bare(row)}>
                              <Button
                                variant="secondary"
                                size="sm"
                                label={words.reconcile}
                                aria-label={`${words.reconcile} ${row.account}`}
                                onClick={() => props.onStart(row.id)}
                              />
                            </Show>
                          }
                        >
                          {(href) => (
                            <UiLink
                              class="rt-button"
                              data-variant="secondary"
                              data-size="sm"
                              href={href()}
                            >
                              {words.continueDraft}
                              <span class="rt-sr-only"> {row.account}</span>
                            </UiLink>
                          )}
                        </Show>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Show>
    </section>
  );
}

const statusWords = {
  draft: words.inProgress,
  completed: words.completed,
  voided: words.voided,
} as const;

/** Every reconciliation, newest first: drafts in progress, completed records and voided ones. A
 * voided record stays in the list with its status; nothing is ever removed. */
export function ReconcileHistory(props: {
  rows: readonly ReconciliationRow[];
  count: number;
  page: number;
  pageSize: number;
  state?: ListState;
  /** The page is being read again: the rows and the pager stay where they are, marked as busy. */
  busy?: boolean;
  onPageChange: (page: number) => void;
  onRetry?: () => void;
  /** The list sits under a heading of its host's (a fold named "Reconciliations"): it draws none of its
   * own, and is named for assistive technology instead. */
  untitled?: boolean | undefined;
}) {
  return (
    <section
      class={props.untitled ? "rt-recon-list" : "rt-sheet rt-recon-list"}
      aria-labelledby={props.untitled ? undefined : "rt-recon-history-heading"}
      aria-label={props.untitled ? words.historyCaption : undefined}
      aria-busy={props.busy ? "true" : undefined}
    >
      <Show when={!props.untitled}>
        <h2 id="rt-recon-history-heading">{words.historyCaption}</h2>
      </Show>
      <Show
        when={props.state !== "loading" && props.state !== "error"}
        fallback={
          props.state === "error" ? (
            <Notice title={words.historyFailed} tone="error" role="alert">
              <Show when={props.onRetry}>
                <Button variant="secondary" label="Try again" onClick={() => props.onRetry?.()} />
              </Show>
            </Notice>
          ) : (
            <PageSkeleton shape="table" label={words.columnLoading} />
          )
        }
      >
        <Show
          when={props.rows.length > 0}
          fallback={
            <EmptyState mark="ledger-start" title={words.noHistoryTitle}>
              {words.noHistory}
            </EmptyState>
          }
        >
          <div class="rt-table-scroll" ref={scrollEdges}>
            <table class="rt-table rt-recon-history">
              <caption class="rt-sr-only">{words.historyCaption}</caption>
              <thead>
                <tr>
                  <th scope="col">{words.statementCol}</th>
                  <th scope="col">{words.account2}</th>
                  <th scope="col" class="amount">
                    {words.statementBalance}
                  </th>
                  <th scope="col" class="amount">
                    {words.linesCol}
                  </th>
                  <th scope="col">{words.statusCol}</th>
                </tr>
              </thead>
              <tbody>
                <For each={props.rows}>
                  {(row) => (
                    <tr>
                      <th scope="row" class="rt-recon-h-statement">
                        <UiLink href={row.href}>
                          <DateValue value={row.statementDate} />
                          <span class="rt-sr-only">
                            {" "}
                            {row.account}, {statusWords[row.status]}
                          </span>
                        </UiLink>
                      </th>
                      <td class="rt-recon-h-account">
                        <bdi>{row.account}</bdi>
                      </td>
                      <td class="amount rt-recon-amount rt-recon-h-balance">
                        <Money value={row.statementBalance} />
                      </td>
                      <td class="amount rt-recon-h-lines">
                        <span class="rt-recon-h-count">{row.lineCount}</span>
                        <span class="rt-recon-h-phrase">
                          {"\u2003"}
                          {words.historyTransactions(row.lineCount)}
                        </span>
                      </td>
                      <td class="rt-recon-h-status">
                        <Show
                          when={row.status !== "completed"}
                          fallback={<span>{words.completed}</span>}
                        >
                          <Status tone={row.status === "draft" ? "review" : "neutral"}>
                            {statusWords[row.status]}
                          </Status>
                        </Show>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
          <Show when={props.count > props.pageSize}>
            <Pager
              count={props.count}
              page={props.page}
              pageSize={props.pageSize}
              onPageChange={props.onPageChange}
            />
          </Show>
        </Show>
      </Show>
    </section>
  );
}
