import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import {
  ConsolidatedReportView,
  isUsableRange,
  Loading,
  localToday,
  presetRange,
  useToast,
  type ConsolidatedAccountChoice,
  type ConsolidatedBusinessOption,
  type ConsolidatedEliminationRuleView,
  type ConsolidatedReportDataView,
  type DateRangeValue,
  type FiscalCalendar,
} from "@rastrata/ui";
import { createEffect, createMemo, createSignal, onMount } from "solid-js";
import { BrowserApplicationClient } from "../application-client";
import { saveCsvFile } from "../download";
import { listAvailableBusinesses, readBusinessOperation } from "../local-businesses";
import { safeLocalStorage } from "../storage";

type SourceOutput = ApplicationOutputs["consolidation.source"];
type PeriodListOutput = ApplicationOutputs["periods.list"];

const client = new BrowserApplicationClient(safeLocalStorage());

function csvEscape(cell: string): string {
  const safe = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function buildConsolidatedCsv(
  report: ConsolidatedReportDataView,
  statement: "profitLoss" | "balanceSheet",
): string {
  const header = [
    "Code",
    "Account",
    ...report.entities.map((e) => e.name),
    "Eliminations",
    "Consolidated",
  ];
  const lines: string[] = [header.map(csvEscape).join(",")];
  const pushSection = (section: ConsolidatedReportDataView["profitLoss"]["income"]) => {
    lines.push(csvEscape(section.label));
    for (const row of section.rows) {
      lines.push(
        [
          row.code,
          row.name,
          ...row.byEntity.map((c) => c.amount),
          row.elimination,
          row.consolidated,
        ]
          .map(csvEscape)
          .join(","),
      );
    }
    lines.push(
      [
        "",
        `Total ${section.label.toLowerCase()}`,
        ...section.byEntityTotal.map((c) => c.amount),
        section.eliminationTotal,
        section.consolidatedTotal,
      ]
        .map(csvEscape)
        .join(","),
    );
  };

  if (statement === "profitLoss") {
    pushSection(report.profitLoss.income);
    // Cost of goods sold and the gross profit it leaves, when a business has some in the dates.
    const costOfGoods = report.profitLoss.costOfGoodsSold;
    if (costOfGoods) {
      pushSection(costOfGoods);
      lines.push(
        [
          "",
          "Gross profit",
          ...(report.profitLoss.grossProfitByEntity ?? []).map((c) => c.amount),
          report.profitLoss.grossProfitElimination ?? "0.00",
          report.profitLoss.grossProfitConsolidated ?? "0.00",
        ]
          .map(csvEscape)
          .join(","),
      );
    }
    // The gains, after the gross profit, when the statement sets them apart from income.
    const gains = report.profitLoss.gains;
    if (gains) pushSection(gains);
    pushSection(report.profitLoss.expenses);
    lines.push(
      [
        "",
        "Net income",
        ...report.profitLoss.netIncomeByEntity.map((c) => c.amount),
        report.profitLoss.netIncomeElimination,
        report.profitLoss.netIncomeConsolidated,
      ]
        .map(csvEscape)
        .join(","),
    );
  } else {
    pushSection(report.balanceSheet.assets);
    pushSection(report.balanceSheet.liabilities);
    pushSection(report.balanceSheet.equity);
    lines.push(
      [
        "",
        "Total liabilities and equity",
        ...report.balanceSheet.liabilitiesAndEquityByEntity.map((c) => c.amount),
        report.balanceSheet.liabilitiesAndEquityElimination,
        report.balanceSheet.liabilitiesAndEquityConsolidated,
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

/** Saving the elimination rules failed: the toast says it whole, the drawer says it as a title over Try again. */
const SAVE_FAILED = "Your elimination rules were not saved. Try again.";
const SAVE_FAILED_TITLE = "Your elimination rules were not saved";

export function ConsolidatedPage() {
  const toast = useToast();
  const today = localToday();
  const year = Number(today.slice(0, 4));
  const fallbackCalendar: FiscalCalendar = {
    today,
    years: [{ startsOn: `${year}-01-01`, endsOn: `${year}-12-31` }],
  };

  const [ready, setReady] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  /** Saving the elimination rules failed: said in the drawer, where they are added, until the next try. */
  const [saveError, setSaveError] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [periods, setPeriods] = createSignal<PeriodListOutput | null>(null);
  const [range, setRange] = createSignal<DateRangeValue>({
    preset: "fiscalYearToDate",
    from: `${year}-01-01`,
    to: today,
  });
  const [businesses, setBusinesses] = createSignal<readonly ConsolidatedBusinessOption[]>([]);
  const [selectedIds, setSelectedIds] = createSignal<readonly string[]>([]);
  const [accountsByBusiness, setAccountsByBusiness] = createSignal<
    Readonly<Record<string, readonly ConsolidatedAccountChoice[]>>
  >({});
  const [groupId, setGroupId] = createSignal<string | undefined>(undefined);
  const [groupName, setGroupName] = createSignal("All businesses");
  const [eliminations, setEliminations] = createSignal<readonly ConsolidatedEliminationRuleView[]>(
    [],
  );
  const [report, setReport] = createSignal<ConsolidatedReportDataView | null>(null);

  const calendar = createMemo<FiscalCalendar>(() => {
    const p = periods();
    if (!p || p.calendar.fiscalYears.length === 0) return fallbackCalendar;
    return {
      today,
      years: p.calendar.fiscalYears.map((fy) => ({
        startsOn: fy.startsOn,
        endsOn: fy.endsOn,
      })),
    };
  });

  const loadDirectoryAndGroup = async () => {
    setError(null);
    try {
      const [dir, groupsRes, currentBook, periodRes] = await Promise.all([
        listAvailableBusinesses(),
        client.read("consolidation.groups", {}).catch(() => ({ groups: [] })),
        client.read("book.get", {}).catch(() => null),
        client.read("periods.list", {}).catch(() => null),
      ]);

      if (periodRes) {
        setPeriods(periodRes);
        const cal: FiscalCalendar = {
          today,
          years: periodRes.calendar.fiscalYears.map((fy) => ({
            startsOn: fy.startsOn,
            endsOn: fy.endsOn,
          })),
        };
        const ytd = presetRange("fiscalYearToDate", cal);
        if (ytd) setRange({ preset: "fiscalYearToDate", ...ytd });
      }

      let list: ConsolidatedBusinessOption[] = dir.businesses.map((b) => ({
        id: b.id,
        name: b.name,
      }));
      if (list.length === 0 && currentBook?.setup) {
        list = [{ id: "local", name: currentBook.setup.name }];
      }
      setBusinesses(list);
      setSelectedIds(list.map((b) => b.id));

      const firstGroup = groupsRes.groups[0];
      if (firstGroup) {
        setGroupId(firstGroup.id);
        setGroupName(firstGroup.name);
        setEliminations(
          firstGroup.eliminations.map((e) => ({
            id: e.id,
            description: e.description,
            debitWorkspaceId: e.debitWorkspaceId,
            debitAccountCode: e.debitAccountCode,
            creditWorkspaceId: e.creditWorkspaceId,
            creditAccountCode: e.creditAccountCode,
            amount: e.amount ?? null,
          })),
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load businesses.");
    } finally {
      setReady(true);
    }
  };

  onMount(() => {
    void loadDirectoryAndGroup();
  });

  const compileReport = async (
    ids: readonly string[],
    rangeFrom: string,
    rangeAsOf: string,
    rules: readonly ConsolidatedEliminationRuleView[],
  ) => {
    if (ids.length === 0) {
      setReport(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const bizList = businesses();
      const singleLocal = bizList.length === 1 && bizList[0]?.id === "local";

      const sources: SourceOutput[] = await Promise.all(
        ids.map(async (id) => {
          const biz = bizList.find((b) => b.id === id);
          const name = biz?.name ?? id;
          if (singleLocal) {
            return client.read("consolidation.source", {
              from: rangeFrom,
              asOf: rangeAsOf,
              workspaceId: id,
              name,
            });
          }
          return readBusinessOperation(id, "consolidation.source", {
            from: rangeFrom,
            asOf: rangeAsOf,
            workspaceId: id,
            name,
          });
        }),
      );

      const nextAccounts: Record<string, ConsolidatedAccountChoice[]> = {};
      for (const src of sources) {
        nextAccounts[src.workspaceId] = src.accounts.map((a) => ({
          code: a.code,
          name: a.name,
          role: a.role,
        }));
      }
      setAccountsByBusiness(nextAccounts);

      const compiled = await client.read("consolidation.compile", {
        from: rangeFrom,
        asOf: rangeAsOf,
        groupName: groupName(),
        sources,
        eliminations: rules.map((r) => ({
          id: r.id,
          description: r.description,
          debitWorkspaceId: r.debitWorkspaceId,
          debitAccountCode: r.debitAccountCode,
          creditWorkspaceId: r.creditWorkspaceId,
          creditAccountCode: r.creditAccountCode,
          amount: r.amount,
        })),
      });
      setReport(compiled as unknown as ConsolidatedReportDataView);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not compile consolidated report.");
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  createEffect(() => {
    if (!ready()) return;
    const ids = selectedIds();
    const currentRange = range();
    const rules = eliminations();
    if (!isUsableRange(currentRange, calendar())) return;
    void compileReport(ids, currentRange.from, currentRange.to, rules);
  });

  const handleToggleBusiness = (id: string) => {
    const current = selectedIds();
    if (current.includes(id)) {
      setSelectedIds(current.filter((item) => item !== id));
    } else {
      const ordered = businesses()
        .map((b) => b.id)
        .filter((bid) => bid === id || current.includes(bid));
      setSelectedIds(ordered);
    }
  };

  const handleSelectAllBusinesses = () => {
    setSelectedIds(businesses().map((b) => b.id));
  };

  const handleSaveEliminations = async (nextRules: readonly ConsolidatedEliminationRuleView[]) => {
    setEliminations(nextRules);
    setSaving(true);
    setSaveError(null);
    try {
      const existingId = groupId();
      const saved = await client.write(
        "consolidation.saveGroup",
        {
          ...(existingId ? { id: existingId } : {}),
          name: groupName(),
          members: businesses().map((b) => ({
            workspaceId: b.id,
            name: b.name,
          })),
          eliminations: nextRules.map((r) => ({
            id: r.id,
            description: r.description,
            debitWorkspaceId: r.debitWorkspaceId,
            debitAccountCode: r.debitAccountCode,
            creditWorkspaceId: r.creditWorkspaceId,
            creditAccountCode: r.creditAccountCode,
            amount: r.amount,
          })),
        },
        "consolidation:save-group",
      );
      setGroupId(saved.id);
      toast.show({ message: "Saved intercompany eliminations." });
    } catch {
      // Said in words, in the drawer and in a toast that stays until it is dismissed: a person who looks
      // away must not think the rules were saved.
      setSaveError(SAVE_FAILED_TITLE);
      toast.show({ message: SAVE_FAILED, tone: "problem" });
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = (statement: "profitLoss" | "balanceSheet") => {
    const rep = report();
    if (!rep) return;
    const csv = buildConsolidatedCsv(rep, statement);
    const slug =
      statement === "profitLoss" ? "consolidated-profit-loss" : "consolidated-balance-sheet";
    const fileStamp = rep.asOf;
    saveCsvFile(`${slug}-${fileStamp}.csv`, "text/csv;charset=utf-8", csv);
  };

  return (
    <Loading ready={ready()} shape="statement" label="Loading consolidated statements">
      <ConsolidatedReportView
        businesses={businesses()}
        selectedBusinessIds={selectedIds()}
        accountsByBusiness={accountsByBusiness()}
        eliminations={eliminations()}
        calendar={calendar()}
        range={range()}
        report={report()}
        loading={loading()}
        saving={saving()}
        saveError={saveError()}
        onRetrySave={() => void handleSaveEliminations(eliminations())}
        error={error()}
        onChangeRange={setRange}
        onToggleBusiness={handleToggleBusiness}
        onSelectAllBusinesses={handleSelectAllBusinesses}
        onSaveEliminations={(rules) => void handleSaveEliminations(rules)}
        onExportCsv={handleExportCsv}
      />
    </Loading>
  );
}
