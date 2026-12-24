import { Menu } from "@ark-ui/solid/menu";
import { createMemo, createSignal, For, Index, Show, type JSX } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { Dialog } from "../dialog";
import { formatDate } from "../format";
import { Check, ChevronDown } from "../icons";
import {
  DateRangeField,
  describeDates,
  EmptyState,
  type DateRangeValue,
  type FiscalCalendar,
} from "../kit";
import { Money } from "../money";
import { Notice } from "../notice";
import { PageHeader } from "../page-header";
import { FloatingPortal } from "../portal";
import { scrollEdges } from "../scroll-edges";
import { SelectField } from "../select-field";
import { TextField } from "../text-field";
import { ExportMenu } from "./export-menu";
import { ReportBusy } from "./report-state";
import { ReportTabs } from "./report-tabs";
import { placeDetails } from "./view-model";

export interface ConsolidatedBusinessOption {
  readonly id: string;
  readonly name: string;
}

export interface ConsolidatedEntityAmountView {
  readonly workspaceId: string;
  readonly name: string;
  readonly amount: string;
}

export interface ConsolidatedStatementRowView {
  readonly code: string;
  readonly name: string;
  readonly role: string;
  readonly byEntity: readonly ConsolidatedEntityAmountView[];
  readonly elimination: string;
  readonly consolidated: string;
  /** The name of the row in the same section this one is listed under as a detail line: Stripe's payouts on
   * their way to the bank, under Stripe (the founder's ruling of 2026-12-11). Each row keeps its own figures. */
  readonly detailOf?: string | undefined;
}

export interface ConsolidatedStatementSectionView {
  readonly label: string;
  readonly rows: readonly ConsolidatedStatementRowView[];
  readonly byEntityTotal: readonly ConsolidatedEntityAmountView[];
  readonly eliminationTotal: string;
  readonly consolidatedTotal: string;
}

export interface ConsolidatedAppliedEliminationView {
  readonly id: string;
  readonly description: string;
  readonly statement: "profitLoss" | "balanceSheet";
  readonly debitWorkspaceName: string;
  readonly debitAccountName: string;
  readonly creditWorkspaceName: string;
  readonly creditAccountName: string;
  readonly amount: string;
  readonly autoMatched: boolean;
}

export interface ConsolidatedEliminationRuleView {
  readonly id: string;
  readonly description: string;
  readonly debitWorkspaceId: string;
  readonly debitAccountCode: string;
  readonly creditWorkspaceId: string;
  readonly creditAccountCode: string;
  readonly amount: string | null;
}

export interface ConsolidatedAccountChoice {
  readonly code: string;
  readonly name: string;
  readonly role: string;
}

export interface ConsolidatedReportDataView {
  readonly groupName: string;
  readonly currency: string;
  readonly from: string;
  readonly asOf: string;
  readonly verified: boolean;
  readonly entities: readonly {
    readonly workspaceId: string;
    readonly name: string;
    readonly currency: string;
    readonly ownershipPercent: string;
  }[];
  readonly profitLoss: {
    readonly income: ConsolidatedStatementSectionView;
    /** There when a business's cost of goods sold has an amount in the dates, with the gross profit it
     * leaves (income less cost of goods sold); `expenses` then holds the other expenses. */
    readonly costOfGoodsSold?: ConsolidatedStatementSectionView | undefined;
    readonly grossProfitByEntity?: readonly ConsolidatedEntityAmountView[] | undefined;
    readonly grossProfitElimination?: string | undefined;
    readonly grossProfitConsolidated?: string | undefined;
    /** On a statement with cost of goods sold, the gains, after the gross profit and apart from income. */
    readonly gains?: ConsolidatedStatementSectionView | undefined;
    readonly expenses: ConsolidatedStatementSectionView;
    readonly netIncomeByEntity: readonly ConsolidatedEntityAmountView[];
    readonly netIncomeElimination: string;
    readonly netIncomeConsolidated: string;
  };
  readonly balanceSheet: {
    readonly assets: ConsolidatedStatementSectionView;
    readonly liabilities: ConsolidatedStatementSectionView;
    readonly equity: ConsolidatedStatementSectionView;
    readonly liabilitiesAndEquityByEntity: readonly ConsolidatedEntityAmountView[];
    readonly liabilitiesAndEquityElimination: string;
    readonly liabilitiesAndEquityConsolidated: string;
    readonly balances: boolean;
  };
  readonly appliedEliminations: readonly ConsolidatedAppliedEliminationView[];
  readonly diagnostics: readonly string[];
}

export interface ConsolidatedReportViewProps {
  readonly businesses: readonly ConsolidatedBusinessOption[];
  readonly selectedBusinessIds: readonly string[];
  readonly accountsByBusiness: Readonly<Record<string, readonly ConsolidatedAccountChoice[]>>;
  readonly eliminations: readonly ConsolidatedEliminationRuleView[];
  readonly calendar: FiscalCalendar;
  readonly range: DateRangeValue;
  readonly report: ConsolidatedReportDataView | null;
  readonly loading?: boolean | undefined;
  readonly saving?: boolean | undefined;
  /** Saving the elimination rules failed: said as a problem where they are added, with Try again. */
  readonly saveError?: string | null | undefined;
  readonly onRetrySave?: (() => void) | undefined;
  readonly error?: string | null | undefined;
  readonly onChangeRange: (range: DateRangeValue) => void;
  readonly onToggleBusiness: (businessId: string) => void;
  readonly onSelectAllBusinesses?: (() => void) | undefined;
  readonly onSaveEliminations: (rules: readonly ConsolidatedEliminationRuleView[]) => void;
  readonly onExportCsv: (statement: "profitLoss" | "balanceSheet") => void;
}

const isZero = (value: string) => value === "0.00" || value === "-0.00";

/** A section's rows in the order they are read: a detail line (Stripe's payouts on the way) right after the row it
 * is listed under, as on a single business's balance sheet. Rows are named uniquely within a section. */
export function placeConsolidatedRows(
  rows: readonly ConsolidatedStatementRowView[],
): { row: ConsolidatedStatementRowView; under?: ConsolidatedStatementRowView | undefined }[] {
  return placeDetails(rows.map((row) => ({ ...row, accountId: row.name }))).map((item) => ({
    row: item.row,
    ...(item.under ? { under: item.under } : {}),
  }));
}

function CellMoney(props: { amount: string; elimination?: boolean }): JSX.Element {
  return (
    <span
      class={
        isZero(props.amount)
          ? "rt-cons-zero"
          : props.elimination
            ? "rt-cons-elim-nonzero"
            : undefined
      }
    >
      <Money value={props.amount} />
    </span>
  );
}

/** Multi-company Consolidated Profit & Loss and Balance Sheet matching Rastrata's native
 * report sheet grammar (`ReportTabs` + `.rt-report-controls` + `DateRangeField` + Ark entity
 * menu + `ExportMenu`) and industry multi-entity reporting conventions (Syft, Rillet, Xero). */
export function ConsolidatedReportView(props: ConsolidatedReportViewProps): JSX.Element {
  const [statement, setStatement] = createSignal<"profitLoss" | "balanceSheet">("profitLoss");
  const [elimOpen, setElimOpen] = createSignal(false);

  // Add-elimination form state
  const [desc, setDesc] = createSignal("");
  const [debitBiz, setDebitBiz] = createSignal("");
  const [debitAcc, setDebitAcc] = createSignal("");
  const [creditBiz, setCreditBiz] = createSignal("");
  const [creditAcc, setCreditAcc] = createSignal("");
  const [fixedAmount, setFixedAmount] = createSignal("");

  const businessItems = createMemo(() =>
    props.businesses.map((b) => ({ value: b.id, label: b.name })),
  );

  const debitAccountItems = createMemo(() =>
    (props.accountsByBusiness[debitBiz()] ?? []).map((a) => ({
      value: a.code,
      label: `${a.name} (${a.code})`,
    })),
  );

  const creditAccountItems = createMemo(() =>
    (props.accountsByBusiness[creditBiz()] ?? []).map((a) => ({
      value: a.code,
      label: `${a.name} (${a.code})`,
    })),
  );

  const selectedBusinessesLabel = createMemo(() => {
    const total = props.businesses.length;
    const count = props.selectedBusinessIds.length;
    if (total === 0) return "Businesses";
    if (count === total) {
      if (total === 1) return props.businesses[0]?.name ?? "1 business";
      return total === 2 ? "Both businesses" : "All businesses";
    }
    if (count === 0) return "No businesses";
    if (count === 1) {
      const only = props.businesses.find((b) => b.id === props.selectedBusinessIds[0]);
      return only?.name ?? "1 business";
    }
    return `${count} of ${total} businesses`;
  });

  const canAddRule = () =>
    desc().trim().length > 0 &&
    debitBiz() !== "" &&
    debitAcc() !== "" &&
    creditBiz() !== "" &&
    creditAcc() !== "" &&
    (debitBiz() !== creditBiz() || debitAcc() !== creditAcc());

  const handleAddRule = (event: SubmitEvent) => {
    event.preventDefault();
    if (!canAddRule()) return;
    const amt = fixedAmount().trim();
    const nextRule: ConsolidatedEliminationRuleView = {
      id: `elim-${Date.now().toString(36)}`,
      description: desc().trim(),
      debitWorkspaceId: debitBiz(),
      debitAccountCode: debitAcc(),
      creditWorkspaceId: creditBiz(),
      creditAccountCode: creditAcc(),
      amount: amt === "" ? null : amt,
    };
    props.onSaveEliminations([...props.eliminations, nextRule]);
    setDesc("");
    setFixedAmount("");
  };

  const handleRemoveRule = (ruleId: string) => {
    props.onSaveEliminations(props.eliminations.filter((r) => r.id !== ruleId));
  };

  const businessNameById = (id: string) => props.businesses.find((b) => b.id === id)?.name ?? id;

  const appliedForStatement = createMemo(() => {
    const rep = props.report;
    if (!rep) return [];
    return rep.appliedEliminations.filter((el) => el.statement === statement());
  });

  const renderSection = (section: ConsolidatedStatementSectionView) => {
    const colSpan = (props.report?.entities.length ?? 0) + 3;
    return (
      <>
        <tr class="rt-statement-heading">
          <th scope="colgroup" colspan={colSpan}>
            <span class="rt-pinned-label">{section.label}</span>
          </th>
        </tr>
        <For each={placeConsolidatedRows(section.rows)}>
          {({ row, under }) => (
            <tr data-detail={under ? "" : undefined}>
              <th scope="row">
                <Show when={row.code}>
                  <span class="rt-code rt-cons-code">{row.code}</span>{" "}
                </Show>
                <span>{row.name}</span>
                <Show when={under}>
                  {(place) => <span class="rt-sr-only">, under {place().name}</span>}
                </Show>
              </th>
              <For each={row.byEntity}>
                {(cell) => (
                  <td class="rt-number">
                    <CellMoney amount={cell.amount} />
                  </td>
                )}
              </For>
              <td class="rt-number">
                <CellMoney amount={row.elimination} elimination />
              </td>
              <td class="rt-number rt-cons-col-total">
                <CellMoney amount={row.consolidated} />
              </td>
            </tr>
          )}
        </For>
        <tr class="rt-statement-subtotal">
          <th scope="row">Total {section.label.toLowerCase()}</th>
          <For each={section.byEntityTotal}>
            {(cell) => (
              <td class="rt-number">
                <Money value={cell.amount} />
              </td>
            )}
          </For>
          <td class="rt-number">
            <CellMoney amount={section.eliminationTotal} elimination />
          </td>
          <td class="rt-number rt-cons-col-total">
            <Money value={section.consolidatedTotal} />
          </td>
        </tr>
      </>
    );
  };

  const renderAppliedEliminations = (currency: string) => (
    <Show when={appliedForStatement().length > 0}>
      <section class="rt-cons-applied" aria-labelledby="cons-applied-title">
        <div class="rt-cons-applied-head">
          <h3 id="cons-applied-title" class="rt-cons-applied-title">
            Intercompany eliminations applied
          </h3>
          <span class="rt-cons-applied-count">
            {appliedForStatement().length} {appliedForStatement().length === 1 ? "pair" : "pairs"}
          </span>
        </div>
        <div class="rt-table-scroll rt-cons-applied-wide" ref={scrollEdges}>
          <table class="rt-table rt-cons-applied-table">
            <thead>
              <tr>
                <th scope="col">Description</th>
                <th scope="col">Debit side</th>
                <th scope="col">Credit side</th>
                <th scope="col" class="rt-number">
                  Eliminated, {currency}
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={appliedForStatement()}>
                {(el) => (
                  <tr>
                    <td>{el.description}</td>
                    <td>
                      <span class="rt-cons-side">{el.debitWorkspaceName}</span>
                      <span class="rt-cons-side-account">{el.debitAccountName}</span>
                    </td>
                    <td>
                      <span class="rt-cons-side">{el.creditWorkspaceName}</span>
                      <span class="rt-cons-side-account">{el.creditAccountName}</span>
                    </td>
                    <td class="rt-number">
                      <Money value={el.amount} />
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
        {/* On a phone each pair is two lines: what it is with the amount, then its two sides in grey. */}
        <ul class="rt-cons-applied-list">
          <For each={appliedForStatement()}>
            {(el) => (
              <li>
                <span class="rt-cons-applied-line">
                  <span class="rt-cons-applied-what">{el.description}</span>
                  <Money value={el.amount} />
                </span>
                <span class="rt-cons-applied-sides">
                  Debit {el.debitWorkspaceName}, {el.debitAccountName}. Credit{" "}
                  {el.creditWorkspaceName}, {el.creditAccountName}.
                </span>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );

  const renderStatementPanel = (activeTab: "profitLoss" | "balanceSheet") => (
    <ReportBusy busy={props.loading === true}>
      <div class="rt-report">
        <Show when={props.error}>
          {(message) => (
            <Notice tone="problem" title="Could not compile report">
              <p>{message()}</p>
            </Notice>
          )}
        </Show>

        <Show
          when={props.selectedBusinessIds.length > 0}
          fallback={
            <EmptyState
              title="No businesses selected"
              action={
                props.onSelectAllBusinesses ? (
                  <Button
                    variant="secondary"
                    label="Select all businesses"
                    onClick={props.onSelectAllBusinesses}
                  />
                ) : undefined
              }
            >
              Choose one or more businesses from the toolbar above to view combined statements.
            </EmptyState>
          }
        >
          <Show when={props.report}>
            {(rep) => {
              const entityNames = () =>
                rep()
                  .entities.map((e) => e.name)
                  .join(", ");
              const periodLabel = () =>
                activeTab === "profitLoss"
                  ? describeDates({ from: rep().from, to: rep().asOf })
                  : `As of ${formatDate(rep().asOf)}`;
              const colCount = () => rep().entities.length + 2;

              return (
                <>
                  <header class="rt-report-context" data-facts>
                    <p class="rt-report-line">
                      <span class="rt-report-book">{entityNames()}</span>
                      <span class="rt-report-when">
                        <span class="rt-report-period">{periodLabel()}</span>
                        <span class="rt-report-basis">Accrual basis</span>
                      </span>
                    </p>
                  </header>

                  <Show when={activeTab === "balanceSheet" && !rep().balanceSheet.balances}>
                    <Notice tone="problem" title="Balance sheet does not tie">
                      <p>
                        Assets do not equal liabilities plus equity. Check your intercompany
                        elimination rules.
                      </p>
                    </Notice>
                  </Show>

                  <div class="rt-table-scroll" tabindex={0} ref={scrollEdges}>
                    <table
                      class="rt-table rt-statement rt-cons-table"
                      data-pinned=""
                      data-wide={colCount() > 3 ? "" : undefined}
                      style={{ "--rt-columns": String(colCount()) }}
                    >
                      <caption data-hidden="">
                        {activeTab === "profitLoss"
                          ? "Consolidated profit and loss"
                          : "Consolidated balance sheet"}
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Account</th>
                          <For each={rep().entities}>
                            {(entity) => (
                              <th scope="col" class="rt-number">
                                {entity.name}
                              </th>
                            )}
                          </For>
                          <th scope="col" class="rt-number">
                            Eliminations
                          </th>
                          <th scope="col" class="rt-number rt-cons-col-total">
                            Consolidated, {rep().currency}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <Show
                          when={activeTab === "profitLoss"}
                          fallback={
                            <>
                              {renderSection(rep().balanceSheet.assets)}
                              {renderSection(rep().balanceSheet.liabilities)}
                              {renderSection(rep().balanceSheet.equity)}
                            </>
                          }
                        >
                          {renderSection(rep().profitLoss.income)}
                          <Show when={rep().profitLoss.costOfGoodsSold}>
                            {(section) => (
                              <>
                                {renderSection(section())}
                                <tr class="rt-statement-subtotal">
                                  <th scope="row">Gross profit</th>
                                  <For each={rep().profitLoss.grossProfitByEntity ?? []}>
                                    {(cell) => (
                                      <td class="rt-number">
                                        <Money value={cell.amount} />
                                      </td>
                                    )}
                                  </For>
                                  <td class="rt-number">
                                    <CellMoney
                                      amount={rep().profitLoss.grossProfitElimination ?? "0.00"}
                                      elimination
                                    />
                                  </td>
                                  <td class="rt-number rt-cons-col-total">
                                    <Money
                                      value={rep().profitLoss.grossProfitConsolidated ?? "0.00"}
                                    />
                                  </td>
                                </tr>
                              </>
                            )}
                          </Show>
                          <Show when={rep().profitLoss.gains}>
                            {(section) => renderSection(section())}
                          </Show>
                          {renderSection(rep().profitLoss.expenses)}
                        </Show>
                      </tbody>
                      <tfoot>
                        <Show
                          when={activeTab === "profitLoss"}
                          fallback={
                            <tr>
                              <th scope="row">Total liabilities and equity</th>
                              <For each={rep().balanceSheet.liabilitiesAndEquityByEntity}>
                                {(cell) => (
                                  <td class="rt-number">
                                    <Money value={cell.amount} />
                                  </td>
                                )}
                              </For>
                              <td class="rt-number">
                                <CellMoney
                                  amount={rep().balanceSheet.liabilitiesAndEquityElimination}
                                  elimination
                                />
                              </td>
                              <td class="rt-number rt-cons-col-total">
                                <Money
                                  value={rep().balanceSheet.liabilitiesAndEquityConsolidated}
                                />
                              </td>
                            </tr>
                          }
                        >
                          <tr>
                            <th scope="row">Net income</th>
                            <For each={rep().profitLoss.netIncomeByEntity}>
                              {(cell) => (
                                <td class="rt-number">
                                  <Money value={cell.amount} />
                                </td>
                              )}
                            </For>
                            <td class="rt-number">
                              <CellMoney
                                amount={rep().profitLoss.netIncomeElimination}
                                elimination
                              />
                            </td>
                            <td class="rt-number rt-cons-col-total">
                              <Money value={rep().profitLoss.netIncomeConsolidated} />
                            </td>
                          </tr>
                        </Show>
                      </tfoot>
                    </table>
                  </div>

                  {renderAppliedEliminations(rep().currency)}
                </>
              );
            }}
          </Show>
        </Show>
      </div>
    </ReportBusy>
  );

  const controls = (
    <fieldset class="rt-report-controls rt-report-no-print">
      <legend class="rt-sr-only">Report options</legend>
      <div class="rt-period">
        <DateRangeField
          layout="row"
          hideCovers
          value={props.range}
          onChange={props.onChangeRange}
          calendar={props.calendar}
        />
      </div>
      <Show when={props.businesses.length > 0}>
        <div class="rt-report-actions">
          <Menu.Root
            closeOnSelect={false}
            positioning={{ strategy: "fixed", placement: "bottom-start", gutter: 6, flip: true }}
          >
            <Menu.Trigger {...buttonAttrs({ variant: "secondary" })} data-compare="">
              {selectedBusinessesLabel()}
              <ChevronDown aria-hidden="true" class="rt-export-chevron" />
            </Menu.Trigger>
            <FloatingPortal>
              <Menu.Positioner>
                <Menu.Content class="rt-popup rt-view-menu">
                  <Index each={props.businesses}>
                    {(biz) => (
                      <Menu.CheckboxItem
                        class="rt-item"
                        value={biz().id}
                        checked={props.selectedBusinessIds.includes(biz().id)}
                        onCheckedChange={() => props.onToggleBusiness(biz().id)}
                      >
                        <Menu.ItemText>{biz().name}</Menu.ItemText>
                        <Menu.ItemIndicator class="rt-view-tick">
                          <Check aria-hidden="true" />
                        </Menu.ItemIndicator>
                      </Menu.CheckboxItem>
                    )}
                  </Index>
                  <Show
                    when={
                      props.onSelectAllBusinesses &&
                      props.selectedBusinessIds.length < props.businesses.length
                    }
                  >
                    <Menu.Separator class="rt-view-sep" />
                    <Menu.Item
                      class="rt-item"
                      value="__select-all"
                      onClick={() => props.onSelectAllBusinesses?.()}
                    >
                      Select all businesses
                    </Menu.Item>
                  </Show>
                </Menu.Content>
              </Menu.Positioner>
            </FloatingPortal>
          </Menu.Root>
        </div>
      </Show>
    </fieldset>
  );

  /** What can be done with the statements, beside the page's title. */
  const actions = (
    <>
      <Button
        variant="secondary"
        label={
          props.eliminations.length > 0
            ? `Eliminations (${props.eliminations.length})`
            : "Eliminations"
        }
        onClick={() => setElimOpen(true)}
      />
      <ExportMenu
        label="Export"
        disabled={!props.report}
        actions={[
          {
            id: "csv",
            label: "Export CSV",
            onSelect: () => props.onExportCsv(statement()),
          },
          {
            id: "print",
            label: "Print or save as PDF",
            onSelect: () => window.print(),
          },
        ]}
      />
    </>
  );

  return (
    <section class="app-reports rt-consolidated" aria-labelledby="consolidated-title">
      <PageHeader titleId="consolidated-title" title="Consolidated statements" actions={actions} />

      <div class="rt-report-page rt-sheet">
        <ReportTabs
          label="Consolidated statements"
          value={statement()}
          onChange={(value) => setStatement(value as "profitLoss" | "balanceSheet")}
          items={[
            { value: "profitLoss", label: "Profit and loss" },
            { value: "balanceSheet", label: "Balance sheet" },
          ]}
          controls={controls}
          panel={(value) => renderStatementPanel(value as "profitLoss" | "balanceSheet")}
        />
      </div>

      <Dialog
        open={elimOpen()}
        onOpenChange={setElimOpen}
        placement="end"
        closeLabel="Close eliminations"
        title="Intercompany eliminations"
        description="Cancel out management fees, loans, or transfers between your own businesses."
      >
        <div class="rt-cons-drawer-body">
          <div class="rt-cons-elim-list">
            <Show
              when={props.eliminations.length > 0}
              fallback={
                <p class="rt-cons-elim-empty">
                  No elimination pairs yet. Add a pair below to cancel out internal transfers.
                </p>
              }
            >
              <For each={props.eliminations}>
                {(rule) => (
                  <div class="rt-cons-elim-card">
                    <div class="rt-cons-elim-card-info">
                      <span class="rt-cons-elim-card-title">{rule.description}</span>
                      <span class="rt-cons-elim-card-detail">
                        Debit {businessNameById(rule.debitWorkspaceId)}, account{" "}
                        {rule.debitAccountCode}.
                      </span>
                      <span class="rt-cons-elim-card-detail">
                        Credit {businessNameById(rule.creditWorkspaceId)}, account{" "}
                        {rule.creditAccountCode}.
                      </span>
                      <span class="rt-cons-elim-card-detail">
                        <Show when={rule.amount} fallback="Auto-matches offsetting balance">
                          {(fixed) => (
                            <>
                              Fixed <Money value={fixed()} />
                            </>
                          )}
                        </Show>
                      </span>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      label="Remove"
                      disabled={props.saving}
                      onClick={() => handleRemoveRule(rule.id)}
                    />
                  </div>
                )}
              </For>
            </Show>
          </div>

          <Show when={props.saveError}>
            {(message) => (
              <Notice tone="problem" title={message()} role="alert">
                <Show when={props.onRetrySave}>
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Try again"
                    disabled={props.saving}
                    onClick={() => props.onRetrySave?.()}
                  />
                </Show>
              </Notice>
            )}
          </Show>

          <form class="rt-cons-form" onSubmit={handleAddRule}>
            <strong>Add elimination pair</strong>
            <TextField
              label="Description"
              value={desc()}
              onInput={(event) => setDesc(event.currentTarget.value)}
              placeholder="Intercompany management fee"
              required
            />
            <div class="rt-cons-form-row">
              <SelectField
                label="Debit business"
                value={debitBiz()}
                onChange={(v) => {
                  setDebitBiz(v);
                  setDebitAcc("");
                }}
                items={businessItems()}
                placeholder="Choose business"
              />
              <SelectField
                label="Debit account"
                value={debitAcc()}
                onChange={setDebitAcc}
                items={debitAccountItems()}
                placeholder="Choose account"
                disabled={!debitBiz()}
              />
            </div>
            <div class="rt-cons-form-row">
              <SelectField
                label="Credit business"
                value={creditBiz()}
                onChange={(v) => {
                  setCreditBiz(v);
                  setCreditAcc("");
                }}
                items={businessItems()}
                placeholder="Choose business"
              />
              <SelectField
                label="Credit account"
                value={creditAcc()}
                onChange={setCreditAcc}
                items={creditAccountItems()}
                placeholder="Choose account"
                disabled={!creditBiz()}
              />
            </div>
            <TextField
              label="Fixed amount (optional)"
              value={fixedAmount()}
              onInput={(event) => setFixedAmount(event.currentTarget.value)}
              placeholder="Leave blank to auto-match"
              hint="Blank automatically eliminates the matching balance between both accounts."
            />
            <div>
              <Button
                variant="primary"
                type="submit"
                label={props.saving ? "Saving…" : "Add elimination"}
                disabled={props.saving || !canAddRule()}
              />
            </div>
          </form>
        </div>
      </Dialog>
    </section>
  );
}
