/** The shapes the report views read. They are the fields of the service's report operations that the
 * views use, written structurally so this package does not depend on the application: a service
 * result is passed in as it is, and the web application's type check proves each result still fits
 * (a changed contract fails to compile there, not silently on screen). Money is always a decimal
 * string and is never turned into a number. */

export interface FiscalYearData {
  readonly year: number;
  readonly startsOn: string;
  readonly endsOn: string;
}

export interface ComparisonData {
  readonly kind: "previousPeriod" | "previousYear";
  readonly periodStart: string;
  readonly asOf: string;
  readonly populationHash: string;
}

export interface WarningData {
  readonly code: string;
  readonly message: string;
}

/** What every statement says about the population it was built from. */
export interface ScopeData {
  readonly asOf: string;
  readonly periodStart: string;
  readonly currency: string;
  readonly basis: "cash" | "accrual";
  readonly fiscalYear: FiscalYearData;
  readonly bookRevision: string;
  readonly populationHash: string;
}

export interface StatementRowData {
  readonly accountId: string;
  readonly code: string;
  readonly name: string;
  readonly role: string;
  /** On the profit and loss, "costOfGoodsSold" for an expense account the service shows under Cost of goods
   * sold (its tax line is a cost of goods sold line, and the group has an amount in the dates). Absent, a row
   * sits under its role. */
  readonly group?: string | undefined;
  readonly amount: string;
  readonly comparative?: string | undefined;
  readonly change?: string | undefined;
  /** The share of the period's total income, when the profit and loss was read with shares: text with one
   * decimal ("30.2"). Absent where the period had no income to take a share of. */
  readonly share?: string | undefined;
  /** The same for the comparison period, against that period's own income. */
  readonly comparativeShare?: string | undefined;
  /** On the balance sheet, the account this one is listed under as a detail line: Stripe's payouts on their way
   * to the bank are Stripe's (the founder's ruling of 2026-12-11). The books keep the two apart and each line
   * keeps its own figure; absent, the account is listed as any account is. */
  readonly detailOf?: string | undefined;
}

export interface StatementTotalData {
  readonly key: string;
  readonly label: string;
  readonly amount: string;
  readonly comparative?: string | undefined;
  readonly change?: string | undefined;
  readonly share?: string | undefined;
  readonly comparativeShare?: string | undefined;
}

export interface CoreReportsData extends ScopeData {
  readonly comparison: ComparisonData | null;
  readonly warnings: readonly WarningData[];
  readonly trialBalance: {
    readonly rows: readonly {
      readonly accountId: string;
      readonly code: string;
      readonly name: string;
      readonly role: string;
      readonly signedBalance: string;
      readonly debit: string;
      readonly credit: string;
    }[];
    readonly debit: string;
    readonly credit: string;
    readonly balanced: boolean;
    readonly fiscalYearStart: string;
    readonly retainedEarnings: null | {
      readonly label: string;
      readonly signedBalance: string;
      readonly debit: string;
      readonly credit: string;
    };
  };
  readonly profitAndLoss: {
    readonly rows: readonly StatementRowData[];
    readonly revenue: string;
    readonly expenses: string;
    readonly netIncome: string;
    readonly totals: readonly StatementTotalData[];
  };
  readonly balanceSheet: {
    readonly rows: readonly StatementRowData[];
    readonly assets: string;
    readonly liabilities: string;
    readonly equity: string;
    readonly currentEarnings: string;
    readonly priorEarnings: string;
    readonly contributedEquity: string;
    readonly difference: string;
    readonly balanced: boolean;
    readonly totals: readonly StatementTotalData[];
  };
}

export interface CashFlowLineData {
  readonly key: string;
  readonly group: "netIncome" | "nonCash" | "workingCapital" | "account";
  readonly label: string;
  readonly code: string | null;
  readonly accountId: string | null;
  readonly amount: string;
  readonly comparative?: string | undefined;
  readonly change?: string | undefined;
}

export interface CashFlowData extends ScopeData {
  /** The hash of the ledger population the statement is built from: what drill-through verifies
   * (`populationHash` also covers the account tags). */
  readonly ledgerPopulationHash: string;
  readonly comparison: ComparisonData | null;
  readonly warnings: readonly WarningData[];
  readonly available: boolean;
  readonly reason: string | null;
  readonly tagsRevision: string;
  readonly sections: readonly {
    readonly key: "operating" | "investing" | "financing" | "unclassified";
    readonly label: string;
    readonly lines: readonly CashFlowLineData[];
    readonly total: string;
    readonly comparative?: string | undefined;
    readonly change?: string | undefined;
  }[];
  readonly cashAccounts: readonly {
    readonly accountId: string;
    readonly code: string;
    readonly name: string;
    readonly opening: string;
    readonly closing: string;
    readonly change: string;
    /** The cash account this one is listed under as a detail line, as on the balance sheet. */
    readonly detailOf?: string | undefined;
  }[];
  readonly openingCash: string | null;
  readonly netChange: string | null;
  readonly closingCash: string | null;
  readonly totals: readonly StatementTotalData[];
}

export interface GeneralLedgerData extends ScopeData {
  readonly accounts: readonly {
    readonly accountId: string;
    readonly code: string;
    readonly name: string;
    /** The account's kind ("liability", "income"): its balances are said in its normal sign. */
    readonly role?: string | undefined;
    readonly balanceKind: "cumulative" | "fiscalYearToDate";
    readonly openingBalance: string;
    readonly totalDebit: string;
    readonly totalCredit: string;
    readonly closingBalance: string;
    readonly lineCount: number;
  }[];
  readonly count: number;
  readonly page: number;
  readonly pageSize: number;
  readonly lines: readonly {
    readonly accountId: string;
    readonly journalId: string;
    readonly postingId: string;
    readonly date: string;
    readonly narration: string;
    /** What this line is for, when it was given a description of its own (the entry's is `narration`). */
    readonly description?: string | undefined;
    /** What the books call the entry when its stored words name a Stripe payout by Stripe's id. */
    readonly name?: string | undefined;
    /** The entry's number in the book ("No. 23"): what a line is called on screen. */
    readonly postingSequence?: string | undefined;
    readonly debit: string;
    readonly credit: string;
    readonly runningBalance: string;
  }[];
}

export interface AccountActivityData {
  readonly account: {
    readonly id: string;
    readonly code: string;
    readonly name: string;
    readonly role: string;
    readonly normalSide: "debit" | "credit";
  };
  readonly currency: string;
  readonly basis: "cash" | "accrual";
  readonly asOf: string;
  readonly from: string;
  readonly to: string;
  readonly reportFrom: string;
  readonly revision: string;
  readonly populationHash: string;
  readonly balanceKind: "cumulative" | "fiscalYearToDate";
  readonly openingBalance: string;
  readonly closingBalance: string;
  readonly totalDebit: string;
  readonly totalCredit: string;
  readonly netChange: string;
  readonly count: number;
  readonly page: number;
  readonly pageSize: number;
  readonly rows: readonly {
    readonly journalId: string;
    readonly postingId: string;
    readonly date: string;
    readonly narration: string;
    /** What the books call the entry when its stored words name a Stripe payout by Stripe's id. */
    readonly name?: string | undefined;
    readonly debit: string;
    readonly credit: string;
    readonly runningBalance: string;
  }[];
}

/** One column of a by-month or by-quarter report: the dates it covers (the range's own at either
 * end, when the range starts or ends inside a period) and the report the service made for exactly
 * those dates. */
export interface MonthColumn<T> {
  /** "2026-03" for a month, or "2026-Q1" for a quarter. */
  readonly month: string;
  /** Optional display heading (e.g. "Q1 2026"); when omitted, `month` is formatted as a short month. */
  readonly label?: string | undefined;
  readonly from: string;
  readonly to: string;
  /** True when the range covers only part of the period. */
  readonly partial: boolean;
  /** True when `to` is the period's last day. */
  readonly endsMonth: boolean;
  readonly data: T;
}

/** A report by month or by quarter: one read for the whole range and one for each period in it, all
 * of them read at the same book revision, so the columns and the total agree to the cent. */
export interface MonthlyReports<T> {
  readonly total: T;
  readonly months: readonly MonthColumn<T>[];
  readonly granularity?: "month" | "quarter" | undefined;
}

/** Where an amount links to. The application owns its addresses; the views only ask. `span` says
 * which dates the activity covers: the report's own range, or the whole fiscal year to the as-of
 * date (what a balance carried forward is made of). `column` picks the current period or the
 * comparison period. */
export interface ReportHrefs {
  account(
    accountId: string,
    span: "range" | "fiscalYear",
    column: "current" | "comparison",
  ): string;
  entry?(journalId: string): string;
  /** Where to tag accounts, when the application has such a screen. */
  tagAccounts?: string | undefined;
}
