import { fiscalYearViews, periodViews } from "../calendar/periods.ts";
import type { ApplicationService } from "../service.ts";
import { historyStore, type StoredTieOut } from "../slices/history/store.ts";
import { booksBeganOn } from "../slices/shadow/cutover-date.ts";
import { xeroStore } from "../slices/shadow/store.ts";
import { existingJournals } from "./run.ts";

export interface HistoryStatusTieOut {
  readonly asOf: string;
  readonly file: string;
  readonly tied: boolean;
  readonly differing: number;
  readonly unmapped: number;
  readonly checkedAt: string;
}

export interface HistoryStatusYear {
  readonly fiscalYear: number;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly entries: number;
  readonly historyEntries: number;
  readonly closed: boolean;
  readonly openPeriods: number;
  readonly tieOut: HistoryStatusTieOut | null;
}

export interface HistoryStatusResult {
  readonly configured: boolean;
  readonly booksStartOn: string | null;
  readonly historyImported: boolean;
  readonly lastEntryDate: string | null;
  readonly xeroChart: {
    readonly importedAt: string | null;
    readonly accounts: number;
  };
  readonly years: readonly HistoryStatusYear[];
}

function matchTieOut(
  tieOuts: readonly StoredTieOut[],
  startsOn: string,
  endsOn: string,
): HistoryStatusTieOut | null {
  const exact = tieOuts.find((item) => item.asOf === endsOn);
  const chosen =
    exact ??
    [...tieOuts]
      .filter((item) => item.asOf >= startsOn && item.asOf <= endsOn)
      .sort((a, b) => b.asOf.localeCompare(a.asOf))[0];
  if (!chosen) return null;
  return {
    asOf: chosen.asOf,
    file: chosen.file,
    tied: chosen.tied,
    differing: chosen.differing,
    unmapped: chosen.unmapped,
    checkedAt: chosen.checkedAt,
  };
}

/** Where bringing in past books stands, for both the Web UI's "Years brought in" ledger and an agent's
 * migration check. Works before the book is configured. */
export async function historyStatus(service: ApplicationService): Promise<HistoryStatusResult> {
  const setup = service.setupState();
  if (!setup) {
    return {
      configured: false,
      booksStartOn: null,
      historyImported: false,
      lastEntryDate: null,
      xeroChart: { importedAt: null, accounts: 0 },
      years: [],
    };
  }
  const { aggregate } = await service.readAggregate();
  const state = aggregate.state;
  const views = periodViews(state, service.today(), null);
  const fiscalYears = fiscalYearViews(views);
  const journals = existingJournals(state);
  const tieOuts = historyStore(service).listTieOuts();
  let lastEntryDate: string | null = null;
  for (const journal of journals) {
    if (lastEntryDate === null || journal.date > lastEntryDate) lastEntryDate = journal.date;
  }

  let chartImportedAt: string | null = null;
  let chartAccounts = 0;
  try {
    const xero = xeroStore(service);
    chartImportedAt = xero.chartImportedAt();
    chartAccounts = xero.accounts().length;
  } catch {
    // No Xero tables yet.
  }

  const years: HistoryStatusYear[] = [];
  for (const year of fiscalYears) {
    let entries = 0;
    let historyEntries = 0;
    for (const journal of journals) {
      if (journal.date < year.startsOn || journal.date > year.endsOn) continue;
      entries += 1;
      if (journal.sourceId?.startsWith("history-")) historyEntries += 1;
    }
    const tieOut = matchTieOut(tieOuts, year.startsOn, year.endsOn);
    if (entries === 0 && tieOut === null) continue;
    const yearPeriods = views.filter((period) => period.fiscalYear === year.fiscalYear);
    const openPeriods = yearPeriods.filter((period) => period.status !== "closed").length;
    years.push({
      fiscalYear: year.fiscalYear,
      startsOn: year.startsOn,
      endsOn: year.endsOn,
      entries,
      historyEntries,
      closed: yearPeriods.length > 0 && openPeriods === 0,
      openPeriods,
      tieOut,
    });
  }
  years.sort((a, b) => a.fiscalYear - b.fiscalYear);

  return {
    configured: true,
    booksStartOn: booksBeganOn(service),
    historyImported: service.historyImported(),
    lastEntryDate,
    xeroChart: { importedAt: chartImportedAt, accounts: chartAccounts },
    years: years.slice(0, 101),
  };
}
