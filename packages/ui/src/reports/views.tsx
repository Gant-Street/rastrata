import { createMemo, createUniqueId, type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { chartGroupOf, normalBalance } from "../chart/chart-logic";
import { EmptyState } from "../kit";
import { UiLink } from "../kit/link";
import { useUi } from "../locale";
import { Notice } from "../notice";
import { Pager } from "../pager";
import type {
  CashFlowData,
  CoreReportsData,
  GeneralLedgerData,
  MonthlyReports,
  ReportHrefs,
  ScopeData,
} from "./data";
import { transactionName } from "../entries/display";
import { amountDifference } from "./format";
import { LedgerAccounts, LedgerLines } from "./ledger-table";
import { describeDate, describeRange } from "./period";
import { ReportContext } from "./report-context";
import { ReportWarnings } from "./report-state";
import { StatementTable, type StatementLine } from "./statement-table";
import { TieOut } from "./tie-out";
import {
  balanceSheetLines,
  balanceSheetMonthlyLines,
  cashFlowLines,
  monthsAddUp,
  placeDetails,
  profitLossLines,
  profitLossMonthlyLines,
  trialBalanceLines,
} from "./view-model";

/** What every statement view needs besides its data. */
interface ViewProps {
  hrefs: ReportHrefs;
  bookName?: string | undefined;
  /** Omit the inner statement heading when the page header already shows it. */
  hideTitle?: boolean | undefined;
  /** What can be done with the statement (Export), at the end of its title line. */
  actions?: JSX.Element;
  /** Read the report again, offered where its figures disagree with themselves. */
  onReload?: (() => void) | undefined;
}

/** The way to act on a statement whose figures disagree with themselves: read it again. */
function Reload(props: { onReload?: (() => void) | undefined }) {
  const ui = useUi();
  return (
    <Show when={props.onReload}>
      {(reload) => (
        <p class="rt-report-reload">
          <Button
            variant="secondary"
            size="sm"
            label={ui.messages.reports.states.reload}
            onClick={() => reload()()}
          />
        </p>
      )}
    </Show>
  );
}

interface TableViewProps extends ViewProps {
  /** Show accounts that have no activity too; otherwise they are left out. The choice is in View. */
  showZero: boolean;
}

/** The line above a statement's table: its name, the book, the dates and the basis. */
function Context(props: {
  scope: ScopeData;
  title: string;
  period: string;
  bookName?: string | undefined;
  id: string;
  hideTitle?: boolean | undefined;
  actions?: JSX.Element;
}) {
  return (
    <ReportContext
      title={props.title}
      period={props.period}
      basis={props.scope.basis}
      bookName={props.bookName}
      headingId={props.id}
      hideTitle={props.hideTitle}
      actions={props.actions}
    />
  );
}

function ComparedWith(props: {
  data: CoreReportsData | CashFlowData;
  /** A statement of one day (the balance sheet) is compared with one day, not a range. */
  oneDay?: boolean | undefined;
}) {
  const ui = useUi();
  return (
    <Show when={props.data.comparison}>
      {(comparison) => (
        <p class="rt-hint">
          {ui.messages.reports.views.comparedWith(
            props.oneDay
              ? describeDate(comparison().asOf)
              : describeRange({ from: comparison().periodStart, to: comparison().asOf }),
          )}
        </p>
      )}
    </Show>
  );
}

export function ProfitLossView(props: TableViewProps & { data: CoreReportsData }) {
  const ui = useUi();
  const m = () => ui.messages.reports;
  const id = createUniqueId();
  const result = createMemo(() =>
    profitLossLines(props.data, props.hrefs, m(), { showZero: props.showZero }),
  );
  const period = () => describeRange({ from: props.data.periodStart, to: props.data.asOf });
  return (
    <div class="rt-report">
      <Context
        scope={props.data}
        title={m().statements.profitLoss}
        period={period()}
        bookName={props.bookName}
        id={id}
        hideTitle={props.hideTitle}
        actions={props.actions}
      />
      <ReportWarnings warnings={props.data.warnings} />
      <ComparedWith data={props.data} />
      <StatementTable
        caption={`${m().statements.profitLoss}, ${period()}`}
        captionHidden
        compared={props.data.comparison !== null}
        lines={result().lines}
        columns={result().columns}
        columnHints={result().hints}
      />
      <Show when={result().shares}>
        <p class="rt-hint rt-report-share-note">{m().share.note}</p>
      </Show>
    </div>
  );
}

export function BalanceSheetView(props: TableViewProps & { data: CoreReportsData }) {
  const ui = useUi();
  const m = () => ui.messages.reports;
  const id = createUniqueId();
  const result = createMemo(() =>
    balanceSheetLines(props.data, props.hrefs, m(), { showZero: props.showZero }),
  );
  const period = () => m().views.asOfPeriod(props.data.asOf);
  const sheet = () => props.data.balanceSheet;
  const difference = () => amountDifference(sheet().assets, [sheet().liabilities, sheet().equity]);
  const tie = () => (
    <TieOut
      title={m().views.equation}
      total={{ label: m().groups.asset, amount: sheet().assets }}
      parts={[
        { label: m().groups.liability, amount: sheet().liabilities },
        { label: m().groups.equity, amount: sheet().equity },
      ]}
      difference={difference()}
    />
  );
  return (
    <div class="rt-report">
      <Context
        scope={props.data}
        title={m().statements.balanceSheet}
        period={period()}
        bookName={props.bookName}
        id={id}
        hideTitle={props.hideTitle}
        actions={props.actions}
      />
      <ReportWarnings warnings={props.data.warnings} />
      <Show when={difference() !== "0.00"}>
        {tie()}
        <Reload onReload={props.onReload} />
      </Show>
      <ComparedWith data={props.data} oneDay />
      <StatementTable
        caption={`${m().statements.balanceSheet}, ${period()}`}
        captionHidden
        compared={props.data.comparison !== null}
        lines={result().lines}
        columns={result().columns}
      />
    </div>
  );
}

export function TrialBalanceView(props: TableViewProps & { data: CoreReportsData }) {
  const ui = useUi();
  const m = () => ui.messages.reports;
  const id = createUniqueId();
  const result = createMemo(() =>
    trialBalanceLines(props.data, props.hrefs, m(), { showZero: props.showZero }),
  );
  const period = () => m().views.asOfPeriod(props.data.asOf);
  const trial = () => props.data.trialBalance;
  const difference = () => amountDifference(trial().debit, [trial().credit]);
  const tie = () => (
    <TieOut
      title={m().views.debitsEqualCredits}
      total={{ label: m().columns.debit, amount: trial().debit }}
      parts={[{ label: m().columns.credit, amount: trial().credit }]}
      difference={difference()}
    />
  );
  return (
    <div class="rt-report">
      <Context
        scope={props.data}
        title={m().statements.trialBalance}
        period={period()}
        bookName={props.bookName}
        id={id}
        hideTitle={props.hideTitle}
        actions={props.actions}
      />
      <ReportWarnings warnings={props.data.warnings} />
      <Show when={difference() !== "0.00"}>
        {tie()}
        <Reload onReload={props.onReload} />
      </Show>
      <StatementTable
        caption={`${m().statements.trialBalance}, ${period()}`}
        captionHidden
        lines={result().lines}
        columns={result().columns}
      />
    </div>
  );
}

export function CashFlowView(props: ViewProps & { data: CashFlowData }) {
  const ui = useUi();
  const m = () => ui.messages.reports;
  const id = createUniqueId();
  const period = () => describeRange({ from: props.data.periodStart, to: props.data.asOf });
  const tagAction = (): JSX.Element =>
    props.hrefs.tagAccounts ? (
      <UiLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href={props.hrefs.tagAccounts}>
        {m().cashFlow.tagAccounts}
      </UiLink>
    ) : undefined;
  const result = createMemo(() => cashFlowLines(props.data, props.hrefs, m()));
  // Stripe's payouts on the way are listed under Stripe, as on the balance sheet; each keeps its own figures.
  const accounts = (): StatementLine[] =>
    placeDetails(props.data.cashAccounts).map(({ row: account, under }) => ({
      key: account.accountId,
      kind: "account",
      label: account.name,
      code: account.code,
      ...(under ? { under: under.name } : {}),
      figures: [
        { value: account.opening },
        {
          value: account.closing,
          href: props.hrefs.account(account.accountId, "range", "current"),
        },
        { value: account.change },
      ],
    }));
  const difference = () =>
    amountDifference(props.data.closingCash ?? "0.00", [
      props.data.openingCash ?? "0.00",
      props.data.netChange ?? "0.00",
    ]);
  const tie = () => (
    <TieOut
      title={m().views.cashTie}
      total={{ label: m().cashFlow.endOfPeriod, amount: props.data.closingCash ?? "0.00" }}
      parts={[
        { label: m().cashFlow.startOfPeriod, amount: props.data.openingCash ?? "0.00" },
        { label: m().cashFlow.netChange, amount: props.data.netChange ?? "0.00" },
      ]}
      difference={difference()}
      note={m().views.cashAccountsNote(
        props.data.cashAccounts.map((account) => account.name).join(", "),
      )}
    />
  );
  return (
    <div class="rt-report">
      <Context
        scope={props.data}
        title={m().statements.cashFlow}
        period={period()}
        bookName={props.bookName}
        id={id}
        hideTitle={props.hideTitle}
        actions={props.actions}
      />
      <Show
        when={props.data.available}
        fallback={
          // One block, in the app's words: what is missing and the one way to fix it. The accounts that need
          // a section are said with the statement they are about, never without it.
          <Notice title={m().cashFlow.unavailableTitle} tone="attention" role="status">
            <p>{m().cashFlow.unavailableBody}</p>
            <Show when={props.hrefs.tagAccounts}>
              {(href) => (
                <UiLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href={href()}>
                  {m().cashFlow.markCash}
                </UiLink>
              )}
            </Show>
          </Notice>
        }
      >
        <ReportWarnings warnings={props.data.warnings} action={tagAction()} />
        <Show when={difference() !== "0.00"}>
          {tie()}
          <Reload onReload={props.onReload} />
        </Show>
        <ComparedWith data={props.data} />
        <StatementTable
          caption={`${m().statements.cashFlow}, ${period()}`}
          captionHidden
          compared={props.data.comparison !== null}
          lines={result().lines}
          columns={result().columns}
        />
        <StatementTable
          caption={m().cashFlow.cashAccounts}
          lines={accounts()}
          columns={[m().cashFlow.opening, m().cashFlow.closing, m().cashFlow.change]}
        />
      </Show>
    </div>
  );
}

export function GeneralLedgerView(
  props: ViewProps & {
    data: GeneralLedgerData;
    onPage: (page: number) => void;
    /** Opens a transaction beside the report in place, keeping dates, page and scroll. */
    onOpenEntry?:
      | ((
          journalId: string,
          line: GeneralLedgerData["lines"][number],
          trigger: HTMLElement | null,
        ) => void)
      | undefined;
  },
) {
  const ui = useUi();
  const m = () => ui.messages.reports;
  const id = createUniqueId();
  const period = () => describeRange({ from: props.data.periodStart, to: props.data.asOf });
  const names = createMemo(
    () =>
      new Map(
        props.data.accounts.map((account) => [
          account.accountId,
          `${account.code} ${account.name}`,
        ]),
      ),
  );
  const linesByPosting = createMemo(
    () => new Map(props.data.lines.map((line) => [line.postingId, line])),
  );
  const first = () => (props.data.page - 1) * props.data.pageSize + 1;
  const last = () => Math.min(props.data.count, props.data.page * props.data.pageSize);
  /** Each account's kind, so a balance is said in its normal sign: revenue, a liability and equity read as
   * positive figures, as the profit and loss, the balance sheet and an account's own page say them. A
   * balance is negative only when the account runs against its side. Debits and credits stay as they are. */
  const groups = createMemo(
    () =>
      new Map(
        props.data.accounts.map((account) => [
          account.accountId,
          chartGroupOf(account.role ?? "asset"),
        ]),
      ),
  );
  const normal = (accountId: string, balance: string) =>
    normalBalance(balance, groups().get(accountId) ?? "asset");
  /** Nothing in the range at all: said once for the whole report, not under each of its two tables. */
  const empty = () => props.data.accounts.length === 0 && props.data.count === 0;
  return (
    <div class="rt-report">
      <Context
        scope={props.data}
        title={m().statements.generalLedger}
        period={period()}
        bookName={props.bookName}
        id={id}
        hideTitle={props.hideTitle}
        actions={props.actions}
      />
      <Show when={!empty()} fallback={<EmptyState>{m().ledger.none}</EmptyState>}>
        <Show
          when={props.hideTitle}
          fallback={<h3 class="rt-report-subtitle">{m().ledger.accounts}</h3>}
        >
          <h2 class="rt-report-subtitle">{m().ledger.accounts}</h2>
        </Show>
        <LedgerAccounts
          caption={`${m().ledger.accounts}, ${period()}`}
          captionHidden
          currency={props.data.currency}
          accounts={props.data.accounts.map((account) => ({
            key: account.accountId,
            code: account.code,
            name: account.name,
            opening: normal(account.accountId, account.openingBalance),
            debit: account.totalDebit,
            credit: account.totalCredit,
            closing: normal(account.accountId, account.closingBalance),
            lines: account.lineCount,
            href: props.hrefs.account(account.accountId, "range", "current"),
            balanceKind: account.balanceKind,
          }))}
        />
        <Show
          when={props.hideTitle}
          fallback={<h3 class="rt-report-subtitle">{m().ledger.lines}</h3>}
        >
          <h2 class="rt-report-subtitle">{m().ledger.lines}</h2>
        </Show>
        <Show when={props.data.count > 0}>
          <p class="rt-hint" role="status">
            {m().ledger.position(first(), last(), props.data.count)}
          </p>
        </Show>
        <LedgerLines
          caption={`${m().ledger.lines}, ${period()}`}
          captionHidden
          lines={props.data.lines.map((line) => ({
            key: line.postingId,
            journalId: line.journalId,
            accountKey: line.accountId,
            account: names().get(line.accountId) ?? "Unavailable account",
            date: line.date,
            sequence: line.postingSequence,
            entryHref: props.hrefs.entry?.(line.journalId),
            description: transactionName(line.narration, line.name),
            ...(line.description?.trim() ? { note: line.description.trim() } : {}),
            debit: line.debit,
            credit: line.credit,
            balance: normal(line.accountId, line.runningBalance),
          }))}
          onOpenEntry={
            props.onOpenEntry
              ? (row, trigger) => {
                  const raw = linesByPosting().get(row.key);
                  if (raw) props.onOpenEntry?.(raw.journalId, raw, trigger);
                }
              : undefined
          }
        />
        <Show when={props.data.count > props.data.pageSize}>
          <div class="rt-report-no-print">
            <Pager
              count={props.data.count}
              page={props.data.page}
              pageSize={props.data.pageSize}
              onPageChange={props.onPage}
            />
          </div>
        </Show>
      </Show>
    </div>
  );
}

/** What a by-month view needs: the reads for each month and the total, and where a figure leads (each
 * column's own population, so a click lands on exactly the transactions behind that column). */
interface MonthlyViewProps extends Omit<TableViewProps, "hrefs"> {
  reports: MonthlyReports<CoreReportsData>;
  /** Where the amounts of one read lead. */
  hrefsFor: (data: CoreReportsData) => ReportHrefs;
}

/** The profit and loss with a column for each month and one for the whole range. */
export function ProfitLossMonthlyView(props: MonthlyViewProps) {
  const ui = useUi();
  const m = () => ui.messages.reports;
  const id = createUniqueId();
  const result = createMemo(() =>
    profitLossMonthlyLines(props.reports, props.hrefsFor, m(), { showZero: props.showZero }),
  );
  const total = () => props.reports.total;
  const period = () => describeRange({ from: total().periodStart, to: total().asOf });
  const disagrees = () => monthsAddUp(props.reports) !== null;
  const copy = () => (props.reports.granularity === "quarter" ? m().quarterly : m().monthly);
  return (
    <div class="rt-report">
      <Context
        scope={total()}
        title={m().statements.profitLoss}
        period={period()}
        bookName={props.bookName}
        id={id}
        hideTitle={props.hideTitle}
        actions={props.actions}
      />
      <ReportWarnings warnings={total().warnings} />
      <Show when={disagrees()}>
        <Notice title={copy().doNotAddTitle} tone="problem" role="alert">
          <p>{copy().doNotAdd}</p>
          <Reload onReload={props.onReload} />
        </Notice>
      </Show>
      <StatementTable
        caption={`${m().statements.profitLoss}, ${period()}`}
        captionHidden
        lines={result().lines}
        columns={result().columns}
        wide
      />
    </div>
  );
}

/** The balance sheet with a column for the end of each month. */
export function BalanceSheetMonthlyView(props: MonthlyViewProps) {
  const ui = useUi();
  const m = () => ui.messages.reports;
  const id = createUniqueId();
  const result = createMemo(() =>
    balanceSheetMonthlyLines(props.reports, props.hrefsFor, m(), { showZero: props.showZero }),
  );
  const total = () => props.reports.total;
  const period = () => describeRange({ from: total().periodStart, to: total().asOf });
  const unbalanced = () =>
    props.reports.months.some((column) => !column.data.balanceSheet.balanced);
  const copy = () => (props.reports.granularity === "quarter" ? m().quarterly : m().monthly);
  return (
    <div class="rt-report">
      <Context
        scope={total()}
        title={m().statements.balanceSheet}
        period={period()}
        bookName={props.bookName}
        id={id}
        hideTitle={props.hideTitle}
        actions={props.actions}
      />
      <ReportWarnings warnings={total().warnings} />
      <Show when={unbalanced()}>
        <Notice title={copy().notBalancedTitle} tone="problem" role="alert">
          <p>{m().tie.notBalancedBody}</p>
          <Reload onReload={props.onReload} />
        </Notice>
      </Show>
      <StatementTable
        caption={`${m().statements.balanceSheet}, ${period()}`}
        captionHidden
        lines={result().lines}
        columns={result().columns}
        wide
      />
    </div>
  );
}
