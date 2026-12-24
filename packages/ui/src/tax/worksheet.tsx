import { createSignal, createUniqueId, For, type JSX, Show } from "solid-js";
import { CheckField } from "../accounting-controls";
import { formatTaxLineId } from "../chart/chart-logic";
import { formatCount, formatDateRange, formatFiguresInText, formatMoney } from "../format";
import { HelpTip } from "../help-tip";
import { Money } from "../money";
import { Amount } from "../reports/amount";
import { ReportBusy } from "../reports/report-state";
import { accountsNeedingLine, isNegativeAmount, visibleWorksheet, worksheetSummary } from "./logic";
import { TaxLineChooser } from "./tax-lines";
import type {
  TaxLineAccountView,
  TaxLineChoiceView,
  TaxLineOptionView,
  TaxNoteView,
  TaxSourceView,
  TaxUnmappedView,
  TaxWorksheetData,
  TaxWorksheetLineView,
} from "./types";
import { TaxWarnings } from "./warnings";
import { reasonText, words } from "./words";
import { scrollEdges } from "../scroll-edges";

/** Whether any line differs between what is booked and what goes on the form (Schedule C line 24b).
 * Only then does the table carry two columns of figures; otherwise one says it all. */
export const hasAdjustments = (worksheet: TaxWorksheetData): boolean =>
  worksheet.parts.some((part) => part.lines.some((line) => line.booked !== line.amount));

/** Where a rule or a form comes from: each IRS page, with the day it was read. */
export function TaxSourceList(props: { sources: readonly TaxSourceView[] }) {
  return (
    <ul class="rt-tax-sources">
      <For each={props.sources}>
        {(source) => (
          <li>
            <a href={source.url} rel="noopener noreferrer" target="_blank">
              {words.sourceRead(source.title, source.readOn)}
            </a>
          </li>
        )}
      </For>
    </ul>
  );
}

/** The notes a screen does not show: what the tool is and is not is said once, under the page's title,
 * and the longer form of it is in the files a pack carries. */
const NOT_ON_SCREEN: ReadonlySet<string> = new Set(["scope", "not_filing"]);

/** Notes the service wrote about how to read the figures, each with where the rule comes from and the
 * day it was read, and any further sources. Rastrata states no rule that it did not read. They are a
 * small help button beside what they are about: the figures are what the page is for, and what stands
 * behind them is one press away, in a popover, never a fold at the foot. */
export function TaxNotesTip(props: {
  topic: string;
  notes: readonly TaxNoteView[];
  sources?: readonly TaxSourceView[] | undefined;
  /** A sentence said before the notes (the threshold's own note). */
  lead?: string | undefined;
}) {
  const notes = () => props.notes.filter((note) => !NOT_ON_SCREEN.has(note.key));
  const sources = () => props.sources ?? [];
  return (
    <Show when={Boolean(props.lead) || notes().length > 0 || sources().length > 0}>
      <HelpTip topic={props.topic} title={props.topic}>
        <span class="rt-tax-tip">
          <Show when={props.lead}>
            <span class="rt-tax-tip-lead">{props.lead}</span>
          </Show>
          <For each={notes()}>
            {(note) => (
              <span class="rt-tax-tip-note">
                <span>{formatFiguresInText(note.text)}</span>
                <Show when={note.sources && note.sources.length > 0}>
                  <TaxSourceList sources={note.sources ?? []} />
                </Show>
              </span>
            )}
          </For>
          <Show when={sources().length > 0}>
            <TaxSourceList sources={sources()} />
          </Show>
        </span>
      </HelpTip>
    </Show>
  );
}

/** The year at a glance, over the worksheet: gross income, total expenses and the net profit or loss,
 * each the form's own computed line, in the clipped-edge strip Home uses. */
export function TaxWorksheetSummary(props: { worksheet: TaxWorksheetData }) {
  const items = () => {
    const summary = worksheetSummary(props.worksheet);
    const cells: { key: string; label: string; line: TaxWorksheetLineView }[] = [];
    if (summary.income) cells.push({ key: "income", label: words.kpiIncome, line: summary.income });
    if (summary.expenses)
      cells.push({ key: "expenses", label: words.kpiExpenses, line: summary.expenses });
    if (summary.net)
      cells.push({
        key: "net",
        label: isNegativeAmount(summary.net.amount) ? words.kpiNetLoss : words.kpiNetProfit,
        line: summary.net,
      });
    return cells;
  };
  return (
    <Show when={items().length > 0}>
      <section class="rt-kpi rt-tax-kpi" aria-label={words.summaryLabel}>
        <dl class="rt-kpi-grid" style={{ "--rt-kpi-cols": items().length }}>
          <For each={items()}>
            {(item) => (
              <div class="rt-kpi-item" data-kpi={item.key}>
                <dt class="rt-kpi-label">{item.label}</dt>
                <dd class="rt-kpi-value">
                  <Money value={item.line.amount} />
                </dd>
                <dd class="rt-kpi-note">{words.kpiLine(item.line.number)}</dd>
              </div>
            )}
          </For>
        </dl>
      </section>
    </Show>
  );
}

function AccountRows(props: {
  line: TaxWorksheetLineView;
  id: string;
  activityHref?: ((account: TaxLineAccountView) => string) | undefined;
}) {
  return (
    <ul class="rt-tax-accountlist" id={props.id}>
      <For each={props.line.accounts}>
        {(account) => (
          <li>
            <span class="rt-tax-accountname">
              <span class="rt-code">{account.code}</span> {account.name}
              <small>
                {formatDateRange(account.from, account.to)}, {formatCount(account.postings)}{" "}
                {account.postings === 1 ? "posting" : "postings"}
              </small>
            </span>
            <Amount
              value={account.amount}
              href={props.activityHref?.(account)}
              context={words.accountActivity(account.code, account.name)}
            />
          </li>
        )}
      </For>
    </ul>
  );
}

/** The worksheet as the form prints it: each line in order with its figure, the accounts behind a line one
 * press away, computed lines (gross profit, total expenses) set apart and the net line under a double rule
 * where the form puts it. A line with nothing on it is left out until a person asks for the empty form
 * lines; a line the books cannot know then says so in plain grey. A line that is booked at one amount and
 * goes on the form at another shows both. */
export function TaxWorksheetTable(props: {
  worksheet: TaxWorksheetData;
  activityHref?: ((account: TaxLineAccountView) => string) | undefined;
  busy?: boolean | undefined;
  /** Start with the empty lines shown (stories and tests). */
  showEmpty?: boolean | undefined;
}) {
  const [open, setOpen] = createSignal<ReadonlySet<string>>(new Set());
  const [showEmpty, setShowEmpty] = createSignal(props.showEmpty ?? false);
  const toggle = (key: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const two = () => hasAdjustments(props.worksheet);
  const span = () => (two() ? 3 : 2);
  const shown = () => visibleWorksheet(props.worksheet, showEmpty());
  // How many lines the default view leaves out, whether or not they are shown now.
  const empty = () => visibleWorksheet(props.worksheet, false).hidden;
  const title = () => words.worksheetTitle(props.worksheet.form.name, props.worksheet.taxYear);
  const titleId = createUniqueId();
  const ids = new Map<string, string>();
  const idFor = (key: string) => {
    let id = ids.get(key);
    if (!id) {
      id = createUniqueId();
      ids.set(key, id);
    }
    return id;
  };
  const detail = (line: TaxWorksheetLineView): string | undefined => {
    const parts = [
      line.adjustment
        ? words.mealsTaken(line.adjustment.percent, formatMoney(line.adjustment.removed))
        : undefined,
      line.kind === "untracked" ? undefined : line.note,
    ].filter((part): part is string => !!part);
    return parts.length > 0 ? parts.join(" ") : undefined;
  };
  const figure = (value: string, line: TaxWorksheetLineView): JSX.Element => (
    <td class="rt-number">
      <Show
        when={line.kind !== "untracked"}
        fallback={<span class="rt-tax-untracked">{words.notTracked}</span>}
      >
        <Money value={value} />
      </Show>
    </td>
  );
  const label = (line: TaxWorksheetLineView): JSX.Element => (
    <th scope="row">
      <span class="rt-code">{line.number}</span> {line.label}
      <Show when={line.accounts.length > 0}>
        {" "}
        <button
          type="button"
          class="rt-tax-toggle"
          aria-expanded={open().has(line.key)}
          aria-controls={open().has(line.key) ? idFor(line.key) : undefined}
          onClick={() => toggle(line.key)}
        >
          {words.accountsCount(line.accounts.length)}
          <span class="rt-sr-only">
            {" "}
            {open().has(line.key) ? words.accountsHide(line.label) : words.accountsShow(line.label)}
          </span>
        </button>
      </Show>
      <Show when={detail(line)}>{(text) => <small>{text()}</small>}</Show>
    </th>
  );
  return (
    <section class="rt-tax-worksheet-table" aria-labelledby={titleId}>
      <div class="rt-tax-tablehead">
        <h2 id={titleId}>
          {title()}{" "}
          <span class="rt-tax-tablehead-dates">
            {formatDateRange(props.worksheet.from, props.worksheet.to)}
          </span>
          <Show when={props.worksheet.form.status === "draft"}>
            {" "}
            <span class="rt-tax-tablehead-draft">{words.draftCaption}</span>
          </Show>
        </h2>
        <div class="rt-tax-tablehead-actions">
          <Show when={empty() > 0}>
            <CheckField
              label={words.showEmpty(empty())}
              checked={showEmpty()}
              onChange={setShowEmpty}
            />
          </Show>
          {/* The form's own sources are beside the form's choice; these are the notes on its figures. */}
          <TaxNotesTip topic={words.notesTip} notes={props.worksheet.notes} />
        </div>
      </div>
      <ReportBusy busy={props.busy ?? false}>
        <section
          class="rt-table-scroll"
          tabindex={0}
          aria-label={words.tableScroll(title())}
          ref={scrollEdges}
        >
          <table
            class="rt-table rt-statement rt-tax-worksheet"
            data-columns={span() - 1}
            data-pinned=""
          >
            <caption class="rt-sr-only">
              {title()}: {formatDateRange(props.worksheet.from, props.worksheet.to)}
            </caption>
            <thead>
              <tr>
                <th scope="col">{words.columnLine}</th>
                <Show when={two()}>
                  <th scope="col" class="rt-number">
                    {words.columnBooked}
                  </th>
                </Show>
                <th scope="col" class="rt-number">
                  {two() ? words.columnForm : words.columnAmount}
                </th>
              </tr>
            </thead>
            <For each={shown().parts}>
              {(entry) => (
                <tbody>
                  <tr class="rt-statement-heading">
                    <th scope="rowgroup" colspan={span()}>
                      {entry.part.label}
                    </th>
                  </tr>
                  <For each={entry.lines}>
                    {(line) => (
                      <>
                        <tr
                          class={
                            line.kind === "computed" && !line.net
                              ? "rt-statement-subtotal"
                              : undefined
                          }
                          data-kind={line.net ? "net" : line.kind}
                        >
                          {label(line)}
                          <Show when={two()}>{figure(line.booked, line)}</Show>
                          {figure(line.amount, line)}
                        </tr>
                        <Show when={open().has(line.key)}>
                          <tr class="rt-tax-accountsrow">
                            <td colspan={span()}>
                              <AccountRows
                                line={line}
                                id={idFor(line.key)}
                                activityHref={props.activityHref}
                              />
                            </td>
                          </tr>
                        </Show>
                      </>
                    )}
                  </For>
                </tbody>
              )}
            </For>
          </table>
        </section>
      </ReportBusy>
    </section>
  );
}

/** Accounts whose activity goes on another form (a home office on Form 8829): listed with their amounts and the line
 * they go on, since none of it is on this worksheet. An account that needs a line on this form is not here: it is in
 * the list that asks for one. With nothing to list, the section is not on the page. */
export function TaxUnmapped(props: {
  unmapped: readonly TaxUnmappedView[];
  /** Kept while the application still sends it: an account on another form is there by choice. */
  fixHref?: string | undefined;
  activityHref?: ((account: TaxUnmappedView) => string) | undefined;
  renderLink?: ((href: string, children: JSX.Element) => JSX.Element) | undefined;
}) {
  const titleId = createUniqueId();
  return (
    <Show when={props.unmapped.length > 0}>
      <section class="rt-tax-unmapped" aria-labelledby={titleId}>
        <h2 id={titleId}>{words.unmappedTitle}</h2>
        <section
          class="rt-table-scroll"
          tabindex={0}
          aria-label={words.tableScroll(words.unmappedTitle)}
          ref={scrollEdges}
        >
          <table class="rt-table">
            <thead>
              <tr>
                <th scope="col">{words.unmappedColumnAccount}</th>
                <th scope="col" class="rt-number">
                  {words.unmappedColumnAmount}
                </th>
                <th scope="col">{words.unmappedColumnLine}</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.unmapped}>
                {(account) => (
                  <tr>
                    <th scope="row">
                      <span class="rt-code">{account.code}</span> {account.name}
                      <small>{formatDateRange(account.from, account.to)}</small>
                    </th>
                    <td class="rt-number">
                      <Amount
                        value={account.amount}
                        href={props.activityHref?.(account)}
                        context={words.accountActivity(account.code, account.name)}
                      />
                    </td>
                    <td>
                      {account.taxLine
                        ? formatTaxLineId(account.taxLine)
                        : reasonText(account.reason, account.taxLine)}
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </section>
      </section>
    </Show>
  );
}

/** The worksheet's tie to the profit and loss of the same dates, row by row. A worksheet that did not tie
 * is never shown, so that it ties is not said. */
export function TaxReconciliation(props: { worksheet: TaxWorksheetData }) {
  const titleId = createUniqueId();
  const reconciliation = () => props.worksheet.reconciliation;
  return (
    <section class="rt-tax-reconciliation" aria-labelledby={titleId}>
      <h2 id={titleId}>{words.reconciliationTitle}</h2>
      <table class="rt-table rt-tax-tie">
        <tbody>
          <For each={reconciliation().rows}>
            {(row) => (
              <tr>
                <th scope="row">{row.label}</th>
                <td class="rt-number">
                  <Money value={row.amount} />
                </td>
              </tr>
            )}
          </For>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{words.reconciliationNet}</th>
            <td class="rt-number">
              <Money value={reconciliation().netIncomeBooks} />
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

/** What the worksheet needs to let a person choose tax lines in place: the lines an account of a role may take,
 * and what saving them does. */
export interface TaxLinesChoice {
  readonly options: (role: string) => readonly TaxLineOptionView[];
  readonly onSave: (choices: readonly TaxLineChoiceView[]) => void;
  readonly pending?: boolean | undefined;
  readonly error?: string | undefined;
  /** The reply to the save was lost: whether the lines saved is not known until they are saved again. */
  readonly uncertain?: boolean | undefined;
  /** Said once the lines are saved and the worksheet is read again ("Saved 5 tax lines."). */
  readonly saved?: string | undefined;
}

/** The whole worksheet view: the warnings, the three figures of the year, the table, the accounts on another form,
 * and the tie to the profit and loss. The downloads are in the Export menu of the row of choices; the notes and their
 * sources are a help button beside the table's title.
 *
 * While any account with activity has no line on this form, its totals would be zeros, or part of the year, that only
 * mean "not set up". So the three figures give way to the list that asks for the lines, with the likely one chosen
 * for each, and the form's table and its tie to the profit and loss wait until some account has a line. */
export function TaxWorksheetView(props: {
  worksheet: TaxWorksheetData;
  activityHref?: ((account: TaxLineAccountView) => string) | undefined;
  unmappedActivityHref?: ((account: TaxUnmappedView) => string) | undefined;
  /** Where tax lines are chosen when the worksheet cannot save them itself. */
  fixHref?: string | undefined;
  /** Choose and save tax lines here, on the worksheet. */
  taxLines?: TaxLinesChoice | undefined;
  renderLink?: ((href: string, children: JSX.Element) => JSX.Element) | undefined;
  busy?: boolean | undefined;
  /** Warning codes the page has already said in its checks and notes (the early release, the year not
   * over): each fact is said once. */
  omitWarnings?: readonly string[] | undefined;
  /** Start with the empty lines shown (stories and tests). */
  showEmpty?: boolean | undefined;
}) {
  const needsLine = () => accountsNeedingLine(props.worksheet.unmapped);
  const elsewhere = () =>
    props.worksheet.unmapped.filter((account) => account.reason === "other_form");
  const anyLine = () =>
    props.worksheet.parts.some((part) => part.lines.some((line) => line.accounts.length > 0));
  // The accounts that need a line are said by the list that asks for them, so the warning about them is not.
  const omit = () => [...(props.omitWarnings ?? []), "unmapped_accounts"];
  return (
    <div class="rt-tax-worksheet-view">
      <TaxWarnings warnings={props.worksheet.warnings} omit={omit()} />
      <Show when={props.taxLines?.saved}>
        {(saved) => (
          <p class="rt-hint" role="status">
            {saved()}
          </p>
        )}
      </Show>
      <Show
        when={needsLine().length > 0}
        fallback={<TaxWorksheetSummary worksheet={props.worksheet} />}
      >
        <TaxLineChooser
          accounts={needsLine()}
          options={props.taxLines?.options}
          onSave={props.taxLines?.onSave}
          pending={props.taxLines?.pending}
          error={props.taxLines?.error}
          uncertain={props.taxLines?.uncertain}
          fixHref={props.fixHref}
          renderLink={props.renderLink}
        />
      </Show>
      <Show when={anyLine() || needsLine().length === 0}>
        <TaxWorksheetTable
          worksheet={props.worksheet}
          activityHref={props.activityHref}
          busy={props.busy}
          showEmpty={props.showEmpty}
        />
      </Show>
      <TaxUnmapped
        unmapped={elsewhere()}
        activityHref={props.unmappedActivityHref}
        renderLink={props.renderLink}
      />
      <Show when={anyLine() || needsLine().length === 0}>
        <TaxReconciliation worksheet={props.worksheet} />
      </Show>
    </div>
  );
}
