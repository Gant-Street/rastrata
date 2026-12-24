// biome-ignore-all lint/a11y/noRedundantRoles: on a phone each row is laid out as a block, and a table whose elements are not laid out as a table stops being read as one in Safari and older Chromium; the roles are said outright to keep it one
import { createSignal, createUniqueId, For, onMount, Show, type JSX } from "solid-js";
import { PageSkeleton } from "../skeleton";
import { Button, buttonAttrs } from "../button";
import { Dialog } from "../dialog";
import { formatDate } from "../format";
import { useUi } from "../locale";
import { EmptyState } from "../kit/empty-state";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Notice, Status } from "../notice";
import { DateField } from "../date-field";
import type {
  TieoutAccountView,
  TieoutLineView,
  TieoutPeriodView,
  TieoutReportView,
  TieoutScreenProps,
} from "./xero-types";
import { NoBook } from "./no-book";
import { xeroWords as words } from "./xero-words";
import { PageHeader } from "../page-header";
import { scrollEdges } from "../scroll-edges";

const DASH = "—";

/** An amount, or a dash where there is none (a book that has nothing to say about the account). */
function Amount(props: { value: string | null }): JSX.Element {
  return (
    <Show
      when={props.value !== null}
      fallback={
        <>
          <span class="rt-sr-only">{words.noAmount}</span>
          <span aria-hidden="true">{DASH}</span>
        </>
      }
    >
      <Money value={props.value as string} />
    </Show>
  );
}

function LinesTable(props: { account: TieoutAccountView; period: string }): JSX.Element {
  const label = () => words.lineCaption(`${props.account.code}, ${props.period}`);
  return (
    <section class="rt-table-scroll" tabindex="0" aria-label={label()} ref={scrollEdges}>
      <table class="rt-table rt-xero-table">
        <caption class="rt-sr-only">{label()}</caption>
        <thead>
          <tr>
            <th scope="col">{words.colSide}</th>
            <th scope="col">{words.colDate}</th>
            <th scope="col">{words.colDescription}</th>
            <th scope="col">{words.colReference}</th>
            <th scope="col" class="rt-number">
              {words.colDebit}
            </th>
            <th scope="col" class="rt-number">
              {words.colCredit}
            </th>
          </tr>
        </thead>
        <tbody>
          <For each={props.account.unmatched}>
            {(line: TieoutLineView) => (
              <tr data-side={line.side}>
                <td>{words.side[line.side]}</td>
                <td>{formatDate(line.date)}</td>
                <td>
                  <bdi>{line.description}</bdi>
                  <Show when={line.source}>
                    <small>
                      <bdi>{line.source}</bdi>
                    </small>
                  </Show>
                </td>
                <td>
                  <bdi>{line.reference}</bdi>
                </td>
                <td class="rt-number">
                  <Show when={line.debit !== "0.00"} fallback={DASH}>
                    <Money value={line.debit} />
                  </Show>
                </td>
                <td class="rt-number">
                  <Show when={line.credit !== "0.00"} fallback={DASH}>
                    <Money value={line.credit} />
                  </Show>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </section>
  );
}

/** What one differing account's lines say, in the sheet at the side: what the books already disagreed about
 * when the period began, how many lines match, and the lines found in one book and not the other. */
function Explanation(props: { account: TieoutAccountView; period: string }): JSX.Element {
  const account = () => props.account;
  const shown = () => account().unmatched.length;
  return (
    <div class="rt-xero-explanation">
      <Show when={account().carried !== null && account().carried !== "0.00"}>
        <p>
          {words.carriedLabel} <Money value={account().carried as string} />.
        </p>
      </Show>
      <p>{words.matchedLabel(account().matched)}</p>
      <Show when={shown() > 0}>
        <h3>{words.unmatchedHeading}</h3>
        <LinesTable account={account()} period={props.period} />
        <Show when={(account().unmatchedCount ?? 0) > shown()}>
          <p class="rt-hint">{words.unmatchedMore(shown(), account().unmatchedCount ?? 0)}</p>
        </Show>
      </Show>
      <p>
        <Show
          when={account().explained}
          fallback={
            <>
              {words.explainedNo}: <Money value={account().residual ?? "0.00"} />
            </>
          }
        >
          {words.explainedYes}.
        </Show>
      </p>
    </div>
  );
}

function Period(props: { period: TieoutPeriodView; xeroHref: string }): JSX.Element {
  const uid = createUniqueId();
  const heading = () => words.periodHeading(props.period.from, props.period.to);
  const differing = () =>
    props.period.accounts.filter(
      (account) =>
        account.status === "differs" && (account.unmatched.length > 0 || account.matched > 0),
    );
  // A differing account's name opens its transactions in a sheet at the side; closing it returns to the row.
  const ui = useUi();
  const [open, setOpen] = createSignal<TieoutAccountView | null>(null);
  let opener: HTMLButtonElement | undefined;
  return (
    <section class="rt-shadow-block" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{heading()}</h2>
      <p class="rt-hint">
        {props.period.xeroReconciled ? words.xeroReconciledYes : words.xeroReconciledNo}
      </p>
      <Show when={!props.period.xeroReconciled && props.period.notReconciled.length > 0}>
        <ul class="rt-shadow-notes-list">
          <For each={props.period.notReconciled}>
            {(bank) => (
              <li>
                <bdi>
                  {bank.code} {bank.name}
                </bdi>
                : {words.throughWord(bank.through)}
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={props.period.accounts.length > 0}>
        <Show when={props.period.accounts.some((account) => account.basis === "closing")}>
          <p class="rt-hint">{words.comparedOnce}</p>
        </Show>
        <section
          class="rt-table-scroll"
          tabindex="0"
          aria-label={words.accountsCaption(heading())}
          ref={scrollEdges}
        >
          {/* On a phone each account is two rows that pair up (xero.css): its name with the difference at the
              right, then both books' figures in grey; the result is said only where they differ or cannot be
              compared. The roles are said outright because the table is then not laid out as one. */}
          <table class="rt-table rt-xero-table rt-shadow-stack rt-xero-compared" role="table">
            <caption class="rt-sr-only">{words.accountsCaption(heading())}</caption>
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">
                  {words.colAccount}
                </th>
                <th scope="col" role="columnheader">
                  {words.colResult}
                </th>
                <th scope="col" role="columnheader" class="rt-number">
                  {words.colXero}
                </th>
                <th scope="col" role="columnheader" class="rt-number">
                  {words.colRastrata}
                </th>
                <th scope="col" role="columnheader" class="rt-number">
                  {words.colDifference}
                </th>
                <th scope="col" role="columnheader" class="rt-number">
                  {words.colUnexplained}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <For each={props.period.accounts}>
                {(account) => (
                  <tr role="row" data-status={account.status}>
                    <th scope="row" role="rowheader">
                      <Show
                        when={differing().includes(account)}
                        fallback={
                          <bdi>
                            {account.code} {account.name}
                          </bdi>
                        }
                      >
                        <button
                          type="button"
                          class="rt-xero-row-button"
                          aria-haspopup="dialog"
                          onClick={(event) => {
                            opener = event.currentTarget;
                            setOpen(account);
                          }}
                        >
                          <bdi>
                            {account.code} {account.name}
                          </bdi>
                        </button>
                      </Show>
                      {/* Every account is compared by its balance at the end, as the line over the table says;
                          one compared by its movement says so under its name. */}
                      <Show when={account.basis === "movement"}>
                        <small class="rt-xero-basis">{words.comparedAs.movement}</small>
                      </Show>
                      {/* On a phone both books' figures are one grey line under the name, and the difference is
                          the figure at the right. */}
                      <Show when={account.xero !== null || account.rastrata !== null}>
                        <span class="rt-xero-sides">
                          <span>
                            {words.colXero} <Amount value={account.xero} />
                          </span>
                          <span>
                            {words.colRastrata} <Amount value={account.rastrata} />
                          </span>
                        </span>
                      </Show>
                    </th>
                    <td role="cell" class="rt-xero-result">
                      <Show
                        when={account.status === "differs"}
                        fallback={
                          <span class="rt-xero-result-plain">{words.result[account.status]}</span>
                        }
                      >
                        <Status tone={!account.explained ? "error" : "review"}>
                          {words.result[account.status]}
                        </Status>
                      </Show>
                      <Show when={account.status === "not_comparable" && account.reason}>
                        {" "}
                        <small>
                          <bdi>{account.reason}</bdi>
                        </small>
                      </Show>
                      <Show when={account.status === "differs"}>
                        {" "}
                        <small>
                          {account.explained ? words.explainedYes : words.explainedNo}
                          {/* On a phone, where Not explained has no column, its figure follows the word. */}
                          <Show when={!account.explained}>
                            <span class="rt-xero-residual">
                              : <Amount value={account.residual} />
                            </span>
                          </Show>
                        </small>
                      </Show>
                    </td>
                    <td role="cell" class="rt-number rt-xero-figure-cell rt-xero-side">
                      <Amount value={account.xero} />
                    </td>
                    <td role="cell" class="rt-number rt-xero-figure-cell rt-xero-side">
                      <Amount value={account.rastrata} />
                    </td>
                    <td role="cell" class="rt-number rt-xero-figure-cell rt-xero-difference">
                      <Amount value={account.difference} />
                    </td>
                    <td
                      role="cell"
                      class="rt-number rt-xero-unexplained"
                      data-label={words.colUnexplained}
                    >
                      <Amount value={account.status === "differs" ? account.residual : null} />
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </section>
        <Dialog
          open={open() !== null}
          onOpenChange={(isOpen) => {
            if (!isOpen) setOpen(null);
          }}
          placement="end"
          title={<bdi>{open() ? words.detailsFor(`${open()?.code} ${open()?.name}`) : ""}</bdi>}
          description={heading()}
          closeLabel={ui.messages.dialog.close}
          finalFocusEl={() => opener ?? null}
        >
          <Show when={open()}>
            {(account) => <Explanation account={account()} period={heading()} />}
          </Show>
        </Dialog>
      </Show>
      <Show when={props.period.unmapped.length > 0}>
        <div class="rt-xero-unmapped">
          <h3>{words.unmappedHeading}</h3>
          <ul class="rt-shadow-notes-list">
            <For each={props.period.unmapped}>
              {(row) => (
                <li>
                  <bdi>{words.unmappedLine(row.name, row.code)}</bdi> <Money value={row.net} />{" "}
                  {words.unmappedTail}
                </li>
              )}
            </For>
          </ul>
          <div class="rt-shadow-actions">
            <UiLink {...buttonAttrs({ variant: "secondary" })} href={props.xeroHref}>
              {words.matchAccounts}
            </UiLink>
          </div>
        </div>
      </Show>
    </section>
  );
}

function Summary(props: { report: TieoutReportView; xeroHref: string }): JSX.Element {
  const uid = createUniqueId();
  const summary = () => props.report.summary;
  return (
    <section class="rt-shadow-block" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{words.summaryHeading}</h2>
      <Show
        when={summary().comparable > 0}
        fallback={
          <Notice title={words.nothingComparable} tone="info">
            <ul>
              <For each={words.comparableNeeds}>{(need) => <li>{need}</li>}</For>
            </ul>
            <UiLink {...buttonAttrs({ variant: "primary" })} href={props.xeroHref}>
              {words.tieNoXeroAction}
            </UiLink>
          </Notice>
        }
      >
        <p class="rt-xero-figure">
          {summary().differs === 0 ? words.allMatch : words.needLook(summary().differs)}
        </p>
        <ul class="rt-xero-facts">
          <li>{words.comparisons(summary().matches, summary().comparable)}</li>
          <Show when={summary().differs > 0}>
            <li>
              {words.differences(summary().differs, summary().explained, summary().unexplained)}
            </li>
          </Show>
          <Show when={summary().notComparable > 0}>
            <li>{words.notComparableCount(summary().notComparable)}</li>
          </Show>
          <Show when={summary().linesOnlyInXero > 0}>
            <li>{words.onlyInXero(summary().linesOnlyInXero)}</li>
          </Show>
          <Show when={summary().linesOnlyInRastrata > 0}>
            <li>{words.onlyInRastrata(summary().linesOnlyInRastrata)}</li>
          </Show>
        </ul>
      </Show>
      <p class="rt-hint">
        <Show when={props.report.cutoverDate}>{(date) => <>{words.cutoverWas(date())} </>}</Show>
        {words.basisNote(props.report.basis, props.report.currency)}
      </p>
      <Show when={props.report.notes.length > 0}>
        <ul class="rt-shadow-notes-list">
          <For each={props.report.notes}>
            {(note) => (
              <li>
                <bdi>{note}</bdi>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}

/** The comparison with Xero: Rastrata's books against what Xero says, account by account and month by
 * month, only where Xero was itself reconciled. Every difference says whether the lines explain it to
 * the cent. A controlled view: the application runs the comparison and records what it found. */
export function TieoutScreen(props: TieoutScreenProps): JSX.Element {
  const uid = createUniqueId();
  let heading: HTMLHeadingElement | undefined;
  onMount(() => {
    if (props.focusTitle) heading?.focus();
  });
  const held = () => props.uncertain !== null;
  // The months open only when asked for, or when the person chose some already.
  const [rangeOpen, setRangeOpen] = createSignal(
    props.range.from !== "" || props.range.to !== "" || props.range.toleranceError !== undefined,
  );
  return (
    <section class="rt-shadow-screen" aria-labelledby={`${uid}-title`}>
      <PageHeader
        titleId={`${uid}-title`}
        titleRef={(element) => {
          heading = element;
        }}
        title={words.tieTitle}
        description={words.tieIntro}
        actions={
          <Show when={!props.noBook && props.noXero}>
            <UiLink {...buttonAttrs({ variant: "primary" })} href={props.links.xero}>
              {words.tieNoXeroAction}
            </UiLink>
          </Show>
        }
      />

      <Show when={props.noBook}>
        <NoBook />
      </Show>
      <Show when={!props.noBook && props.noXero}>
        <EmptyState title={words.tieNoXeroTitle}>{words.tieNoXero}</EmptyState>
      </Show>
      <Show when={!props.noBook && !props.noXero && props.state === "loading"}>
        <PageSkeleton shape="table" label={words.loading} />
      </Show>
      <Show when={!props.noBook && !props.noXero && props.state === "error"}>
        <Notice title={words.tieLoadFailed} tone="error" role="alert">
          <Show when={props.onRetry}>
            <Button variant="secondary" label={words.retry} onClick={() => props.onRetry?.()} />
          </Show>
        </Notice>
      </Show>

      <Show when={!props.noBook && !props.noXero && props.state === "ready"}>
        <Show when={props.error && !props.uncertain}>
          <Notice title={words.requestFailed} tone="error" role="alert">
            {props.error}
          </Notice>
        </Show>
        <Show when={props.uncertain}>
          {(uncertain) => (
            <Notice title={words.uncertainTitle} tone="review" role="alert">
              <p>{words.uncertainBody}</p>
              <Button
                label={words.resume}
                pendingLabel={words.resuming}
                pending={uncertain().resuming}
                onClick={() => props.onResume?.()}
              />
            </Notice>
          )}
        </Show>

        {/* The comparison has run over every month when the page opens: the months are said, and changed only on
            request. How many days apart two transactions may be stays the engine's and the command line's. */}
        <div class="rt-xero-range-line">
          <p>
            {props.range.from || props.range.to
              ? words.rangeSome(props.range.from, props.range.to)
              : words.rangeAll}
          </p>
          <Show when={!rangeOpen()}>
            <Button
              variant="quiet"
              size="sm"
              label={words.changeMonths}
              onClick={() => setRangeOpen(true)}
            />
          </Show>
        </div>
        <Show when={rangeOpen()}>
          <form
            class="rt-shadow-step rt-xero-range"
            aria-label={words.rangeLegend}
            onSubmit={(event) => {
              event.preventDefault();
              if (!props.range.running) props.range.onRun();
            }}
            noValidate
          >
            <div class="rt-xero-range-fields">
              <DateField
                label={words.rangeFrom}
                value={props.range.from}
                onChange={(value) => props.range.onFrom(value)}
              />
              <DateField
                label={words.rangeTo}
                value={props.range.to}
                onChange={(value) => props.range.onTo(value)}
              />
            </div>
            <div class="rt-shadow-actions">
              <Button
                type="submit"
                variant="secondary"
                label={words.compare}
                pendingLabel={words.comparing}
                pending={props.range.running}
              />
            </div>
          </form>
        </Show>

        <Show when={props.report}>
          {(report) => (
            <>
              <Summary report={report()} xeroHref={props.links.xero} />
              <For each={report().periods}>
                {(period) => <Period period={period} xeroHref={props.links.xero} />}
              </For>
              {/* With nothing compared there is nothing to add: the block is shown when there is. */}
              <Show
                when={
                  report().summary.comparable > 0 ||
                  report().periods.some((period) => period.unmapped.length > 0)
                }
              >
                <section class="rt-shadow-block" aria-labelledby={`${uid}-record`}>
                  <h2 id={`${uid}-record`}>{words.recordHeading}</h2>
                  <p class="rt-hint">{words.recordIntro}</p>
                  <Show when={props.record.error && !props.uncertain}>
                    <Notice title={words.requestFailed} tone="error" role="alert">
                      {props.record.error}
                    </Notice>
                  </Show>
                  <div class="rt-shadow-actions">
                    <Button
                      label={words.record}
                      pendingLabel={words.recording}
                      pending={props.record.pending}
                      disabled={held()}
                      onClick={() => props.record.onRecord()}
                    />
                    <UiLink {...buttonAttrs({ variant: "secondary" })} href={props.links.gaps}>
                      {words.openGaps}
                    </UiLink>
                  </div>
                  <Show when={props.record.result}>
                    {(result) => (
                      <p role="status" class="rt-xero-status">
                        {words.recorded(result().added, result().existing)}
                      </p>
                    )}
                  </Show>
                </section>
              </Show>
            </>
          )}
        </Show>
        <Show when={(props.report?.summary.comparable ?? 0) > 0}>
          <div class="rt-shadow-actions">
            <UiLink {...buttonAttrs({ variant: "secondary" })} href={props.links.xero}>
              {words.openXero}
            </UiLink>
          </div>
        </Show>
      </Show>
    </section>
  );
}
