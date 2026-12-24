import {
  array,
  date,
  hash,
  id,
  nullable,
  object,
  operation,
  page,
  money,
  ref,
  revision,
  role,
  signedMoney,
  text,
  type Schema,
} from "../../schema-kit.ts";
import type { SliceSchema } from "../types.ts";

const basis = ref("ReportBasis");
const count: Schema = { type: "integer", minimum: 0 };
const boolean: Schema = { type: "boolean" };
/** A share of income: a percentage with exactly one decimal place, written as text like money ("30.2",
 * "-29.4", "100.0"). It is worked out from integers and is never a number a client should parse. */
const sharePercent: Schema = { type: "string", pattern: "^-?(0|[1-9][0-9]*)\\.[0-9]$" };

/** The honest-statements contract: every statement is a pure function of one book revision, a date
 * range, the book's basis and the account tags in force (the cash-flow statement's classes, and the tax
 * lines that put an expense account under the profit and loss's cost of goods sold). Each carries the
 * population hash of the postings it adds up, so a figure can be reproduced and drilled into; the
 * tags revision it was grouped by pins the rest. Money is a decimal string with two places; nothing here
 * is a number a client may parse. */
const definitions: Readonly<Record<string, Schema>> = {
  ReportBasis: { type: "string", enum: ["accrual", "cash"] },
  ReportComparisonKind: { type: "string", enum: ["none", "previousPeriod", "previousYear"] },
  /** What a profit and loss line may also be shown as: nothing more (the default), or its share of the
   * statement's total income. */
  ReportShare: { type: "string", enum: ["none", "income"] },
  ReportsInput: object(
    {
      asOf: date,
      from: date,
      revision,
      basis,
      compare: ref("ReportComparisonKind"),
      share: ref("ReportShare"),
      /** Pins the account tags the profit and loss groups its cost of goods sold by. */
      tagsRevision: revision,
    },
    ["asOf"],
  ),
  ReportWarning: object({ code: text(80), message: text(1000) }),
  FiscalYear: object({
    year: { type: "integer", minimum: 1, maximum: 9999 },
    startsOn: date,
    endsOn: date,
  }),
  ReportComparison: object({
    kind: { type: "string", enum: ["previousPeriod", "previousYear"] },
    periodStart: date,
    asOf: date,
    populationHash: hash,
  }),
  ReportRow: object({
    accountId: id,
    code: id,
    name: text(120),
    role,
    signedBalance: signedMoney,
    debit: signedMoney,
    credit: signedMoney,
  }),
  /** `share` and `comparativeShare` are on the profit and loss only, and only when the request asked for
   * `share: "income"` and the period (or its comparison) has income greater than zero: the line's
   * amount (or comparison) as a percentage of that period's total income, to one decimal, a tie
   * going away from zero.
   *
   * `group` is on the profit and loss only: `costOfGoodsSold` on an expense account shown under Cost of
   * goods sold, because its tax line on the report's end date is a cost of goods sold line and the group
   * has an amount in the period or the comparison period. Absent, a row sits under its role.
   *
   * `detailOf` is on the balance sheet only: the account id of the row this one is listed under, right
   * after it, as a detail line a person reads as part of the same place. Stripe's payouts on the way
   * (role key payouts.in-transit) are listed under the Stripe balance (stripe.balance). It groups lines
   * and nothing else: each row keeps its own amount, and no total changes. */
  StatementRow: object(
    {
      accountId: id,
      code: id,
      name: text(120),
      role,
      group: { type: "string", enum: ["costOfGoodsSold"] },
      detailOf: id,
      amount: signedMoney,
      comparative: signedMoney,
      change: signedMoney,
      share: sharePercent,
      comparativeShare: sharePercent,
    },
    ["accountId", "code", "name", "role", "amount"],
  ),
  StatementTotal: object(
    {
      key: text(40),
      label: text(120),
      amount: signedMoney,
      comparative: signedMoney,
      change: signedMoney,
      share: sharePercent,
      comparativeShare: sharePercent,
    },
    ["key", "label", "amount"],
  ),
  TrialBalanceEarnings: object({
    label: text(120),
    signedBalance: signedMoney,
    debit: signedMoney,
    credit: signedMoney,
  }),
  TrialBalance: object({
    rows: array(ref("ReportRow")),
    debit: signedMoney,
    credit: signedMoney,
    balanced: boolean,
    fiscalYearStart: date,
    retainedEarnings: nullable(ref("TrialBalanceEarnings")),
  }),
  /** `revenue`, `expenses` and `netIncome` are every income and gain, every expense (cost of goods sold
   * included) and their difference. The totals are keyed: `income`, `gain` and `unrealizedGain` when the
   * chart has them, `expense` (every expense account), `revenue` (Total income and gains) and `netIncome`.
   * When cost of goods sold has an amount in the period or the comparison period, the totals read in the
   * statement's order with three more: `costOfGoodsSold`, `grossProfit` (total income less cost of goods
   * sold) and `operatingExpenses` (Total expenses: the expenses after gross profit), and `expense` is
   * labelled Total cost of goods sold and expenses. Net income is the same either way. */
  ProfitLoss: object({
    rows: array(ref("StatementRow")),
    revenue: signedMoney,
    expenses: signedMoney,
    netIncome: signedMoney,
    totals: array(ref("StatementTotal"), 16),
  }),
  BalanceSheet: object({
    rows: array(ref("StatementRow")),
    assets: signedMoney,
    liabilities: signedMoney,
    equity: signedMoney,
    currentEarnings: signedMoney,
    balanced: boolean,
    contributedEquity: signedMoney,
    priorEarnings: signedMoney,
    difference: signedMoney,
    totals: array(ref("StatementTotal"), 16),
  }),
  CoreReports: object(
    {
      compilerVersion: text(80),
      populationHash: hash,
      bookRevision: revision,
      postingSequence: revision,
      asOf: date,
      periodStart: date,
      currency: text(3),
      basis,
      fiscalYear: ref("FiscalYear"),
      trialBalance: ref("TrialBalance"),
      profitAndLoss: ref("ProfitLoss"),
      balanceSheet: ref("BalanceSheet"),
      comparison: nullable(ref("ReportComparison")),
      /** The account tags the profit and loss was grouped by (see StatementRow `group`). */
      tagsRevision: revision,
      warnings: array(ref("ReportWarning"), 16),
    },
    [
      "compilerVersion",
      "populationHash",
      "bookRevision",
      "postingSequence",
      "asOf",
      "periodStart",
      "currency",
      "basis",
      "fiscalYear",
      "trialBalance",
      "profitAndLoss",
      "balanceSheet",
      "comparison",
      "warnings",
    ],
  ),

  CashFlowInput: object(
    {
      asOf: date,
      from: date,
      revision,
      basis,
      compare: ref("ReportComparisonKind"),
      tagsRevision: revision,
    },
    ["asOf"],
  ),
  CashFlowLine: object(
    {
      key: text(80),
      group: { type: "string", enum: ["netIncome", "nonCash", "workingCapital", "account"] },
      label: text(200),
      code: nullable(id),
      accountId: nullable(id),
      amount: signedMoney,
      comparative: signedMoney,
      change: signedMoney,
    },
    ["key", "group", "label", "code", "accountId", "amount"],
  ),
  CashFlowSection: object(
    {
      key: { type: "string", enum: ["operating", "investing", "financing", "unclassified"] },
      label: text(120),
      lines: array(ref("CashFlowLine")),
      total: signedMoney,
      comparative: signedMoney,
      change: signedMoney,
    },
    ["key", "label", "lines", "total"],
  ),
  /** `detailOf`, as on a balance sheet row: the account id of the cash account this one is listed under
   * (Stripe's payouts on the way, under the Stripe balance). Each keeps its own figures. */
  CashAccount: object(
    {
      accountId: id,
      code: id,
      name: text(120),
      detailOf: id,
      opening: signedMoney,
      closing: signedMoney,
      change: signedMoney,
    },
    ["accountId", "code", "name", "opening", "closing", "change"],
  ),
  CashFlow: object({
    compilerVersion: text(80),
    populationHash: hash,
    ledgerPopulationHash: hash,
    tagMapHash: hash,
    tagsRevision: revision,
    bookRevision: revision,
    postingSequence: revision,
    asOf: date,
    periodStart: date,
    currency: text(3),
    basis,
    fiscalYear: ref("FiscalYear"),
    available: boolean,
    reason: nullable(text(1000)),
    sections: array(ref("CashFlowSection"), 4),
    cashAccounts: array(ref("CashAccount")),
    openingCash: nullable(signedMoney),
    netChange: nullable(signedMoney),
    closingCash: nullable(signedMoney),
    ties: nullable(boolean),
    totals: array(ref("StatementTotal"), 8),
    comparison: nullable(ref("ReportComparison")),
    warnings: array(ref("ReportWarning"), 16),
  }),

  BalanceKind: { type: "string", enum: ["cumulative", "fiscalYearToDate"] },
  GeneralLedgerInput: object({ asOf: date, from: date, revision, basis, page }, ["asOf"]),
  GeneralLedgerAccount: object({
    accountId: id,
    code: id,
    name: text(120),
    role,
    balanceKind: ref("BalanceKind"),
    openingBalance: signedMoney,
    totalDebit: signedMoney,
    totalCredit: signedMoney,
    netChange: signedMoney,
    closingBalance: signedMoney,
    lineCount: count,
  }),
  GeneralLedgerLine: object(
    {
      accountId: id,
      journalId: id,
      postingId: id,
      date,
      narration: text(1000),
      /** What this line is for, when it was given a description of its own; absent, it reads as the
       * entry's `narration`. Not part of the ledger's population or its fingerprint. */
      description: text(1000),
      /** What a person reads for it when its stored words name a Stripe payout by Stripe's id: "Stripe payout,
       * 4 sales", or "Stripe payout to Business checking" for its bank deposit. Present only then; the stored
       * words, with the id, are unchanged. */
      name: text(200),
      /** The entry's number in the book ("No. 23"). */
      postingSequence: revision,
      debit: signedMoney,
      credit: signedMoney,
      runningBalance: signedMoney,
    },
    [
      "accountId",
      "journalId",
      "postingId",
      "date",
      "narration",
      "debit",
      "credit",
      "runningBalance",
    ],
  ),
  GeneralLedger: object({
    compilerVersion: text(80),
    populationHash: hash,
    bookRevision: revision,
    postingSequence: revision,
    asOf: date,
    periodStart: date,
    currency: text(3),
    basis,
    fiscalYear: ref("FiscalYear"),
    accounts: array(ref("GeneralLedgerAccount")),
    count,
    page,
    pageSize: { type: "integer", minimum: 1 },
    lines: array(ref("GeneralLedgerLine"), 100),
  }),

  /** What a ranking of entries ranks: the money the book spent (expense accounts) or took in (income accounts). */
  LargestKind: { type: "string", enum: ["expense", "income"] },
  LargestInput: object(
    {
      asOf: date,
      from: date,
      revision,
      kind: ref("LargestKind"),
      limit: { type: "integer", minimum: 1, maximum: 50 },
    },
    ["asOf"],
  ),
  LargestRow: object({
    rank: { type: "integer", minimum: 1, maximum: 50 },
    journalId: id,
    date,
    narration: text(1000),
    /** The entry's number in the book ("No. 23"). */
    postingSequence: revision,
    /** The account that holds the largest part of the amount, and how many accounts the amount is spread over (more than one for a
     * split entry). */
    accountId: id,
    code: id,
    name: text(120),
    accounts: { type: "integer", minimum: 1 },
    amount: money,
  }),
  Largest: object({
    bookRevision: revision,
    postingSequence: revision,
    asOf: date,
    periodStart: date,
    currency: text(3),
    kind: ref("LargestKind"),
    limit: { type: "integer", minimum: 1, maximum: 50 },
    /** How many entries were ranked: all of that kind in the range, not only the rows returned. */
    count,
    rows: array(ref("LargestRow"), 50),
  }),

  ActivityInput: object(
    {
      accountId: id,
      asOf: date,
      revision,
      /** Omitted: the lines are read as the book stands, and the reply names the population to pass for the
       * next page. */
      populationHash: hash,
      from: date,
      to: date,
      page,
      reportFrom: date,
    },
    ["accountId", "asOf", "from", "to"],
  ),
  ActivityAccount: object({
    id,
    code: id,
    name: text(120),
    role,
    normalSide: { type: "string", enum: ["debit", "credit"] },
  }),
  /** The account on the other side of a line, as the report's chart names it. */
  ActivityOtherAccount: object({ id, code: id, name: text(120) }),
  /** Where a line stands with the account's bank or card statements, as the reconciliations stand now: on none
   * (`unreconciled`), ticked on the account's reconciliation in progress (`cleared`), or on a completed one that was
   * not voided (`reconciled`). */
  ActivityReconcileStatus: { type: "string", enum: ["unreconciled", "cleared", "reconciled"] },
  ActivityRow: object(
    {
      journalId: id,
      postingId: id,
      date,
      narration: text(1000),
      /** What this line is for, when it was given a description of its own; absent, it reads as the
       * entry's `narration`. Not part of the ledger's population or its fingerprint. */
      description: text(1000),
      /** What a person reads for it when its stored words name a Stripe payout by Stripe's id: "Stripe payout,
       * 4 sales", or "Stripe payout to Business checking" for its bank deposit. Present only then; the stored
       * words, with the id, are unchanged. */
      name: text(200),
      /** The entry's number in the book ("No. 23"). */
      postingSequence: revision,
      debit: signedMoney,
      credit: signedMoney,
      runningBalance: signedMoney,
      /** The other side of the line: the one other account its entry was booked to. Left out when the entry was
       * booked to several other accounts (a split; journal.get lists them) or to none. */
      otherAccount: ref("ActivityOtherAccount"),
      /** How many accounts besides this one the entry was booked to: 1 is otherAccount, 2 or more is a split. */
      otherAccountCount: count,
      /** For an asset or liability account that has been or is being reconciled: where the line stands with the
       * account's statements, as the reconciliations stand now, whatever revision or report the lines were read under.
       * Left out on an account never reconciled, where no line is. Never changes a figure. */
      reconcileStatus: ref("ActivityReconcileStatus"),
    },
    ["journalId", "postingId", "date", "narration", "debit", "credit", "runningBalance"],
  ),
  AccountActivity: object({
    account: ref("ActivityAccount"),
    currency: text(3),
    basis,
    asOf: date,
    from: date,
    to: date,
    reportFrom: date,
    revision,
    populationHash: hash,
    balanceKind: ref("BalanceKind"),
    openingBalance: signedMoney,
    closingBalance: signedMoney,
    totalDebit: signedMoney,
    totalCredit: signedMoney,
    netChange: signedMoney,
    count,
    page,
    pageSize: { type: "integer", minimum: 1 },
    rows: array(ref("ActivityRow"), 25),
  }),

  ReportStatement: {
    type: "string",
    enum: ["trial-balance", "profit-loss", "balance-sheet", "cash-flow", "general-ledger"],
  },
  ReportExportInput: object(
    {
      statement: ref("ReportStatement"),
      asOf: date,
      from: date,
      revision,
      basis,
      compare: ref("ReportComparisonKind"),
      tagsRevision: revision,
      /** For the general ledger only: the one account whose lines the file holds (an account register).
       * Without it the file holds every account. */
      accountId: id,
      /** For the profit and loss only: add each line's share of total income (and the comparison's). */
      share: ref("ReportShare"),
    },
    ["statement", "asOf"],
  ),
  ReportExport: object({
    statement: ref("ReportStatement"),
    filename: text(200),
    mediaType: text(80),
    bookRevision: revision,
    populationHash: hash,
    content: { type: "string", maxLength: 16_000_000 },
  }),
  ReportCalendar: object({
    currency: text(3),
    basis,
    bookRevision: revision,
    firstDate: date,
    lastDate: date,
    latestPostingDate: nullable(date),
    fiscalYears: array(ref("FiscalYear")),
  }),

  VarianceCompare: { type: "string", enum: ["previousPeriod", "previousYear"] },
  VarianceStatement: { type: "string", enum: ["profit-loss", "balance-sheet"] },
  VarianceKind: { type: "string", enum: ["increase", "decrease", "new", "dropped", "sign_flip"] },
  VarianceInput: object(
    {
      asOf: date,
      from: date,
      revision,
      basis,
      compare: ref("VarianceCompare"),
      /** Minimum absolute change to flag an account swing or missing recurring payee (default "250.00"). */
      minAmount: money,
      /** Minimum percentage change to flag an account with non-zero prior activity (whole percent, 0 to 1000; default 25). */
      minPercent: { type: "integer", minimum: 0, maximum: 1000 },
    },
    ["asOf"],
  ),
  VarianceThresholds: object({
    minAmount: money,
    minPercent: { type: "integer", minimum: 0, maximum: 1000 },
  }),
  VarianceAccount: object({
    statement: ref("VarianceStatement"),
    accountId: id,
    code: id,
    name: text(120),
    role,
    current: signedMoney,
    prior: signedMoney,
    change: signedMoney,
    /** Change as a percentage of the prior period's magnitude, to one decimal ("35.0", "-40.2"), or null when prior was 0.00. */
    changePercent: nullable(sharePercent),
    kind: ref("VarianceKind"),
    summary: text(400),
  }),
  VarianceMissingPayee: object({
    payeeId: id,
    name: text(120),
    direction: { type: "string", enum: ["spent", "received"] },
    priorAverage: money,
    lastAmount: money,
    lastMonth: { type: "string", pattern: "^\\d{4}-\\d{2}$" },
    monthsPresent: { type: "integer", minimum: 2, maximum: 6 },
    summary: text(400),
  }),
  VarianceUnusualBalance: object({
    accountId: id,
    code: id,
    name: text(120),
    role,
    balance: signedMoney,
    kind: { type: "string", enum: ["unusual_side", "clearing_balance"] },
    summary: text(400),
  }),
  VarianceReport: object({
    compilerVersion: text(80),
    populationHash: hash,
    bookRevision: revision,
    postingSequence: revision,
    asOf: date,
    periodStart: date,
    currency: text(3),
    basis,
    fiscalYear: ref("FiscalYear"),
    comparison: nullable(ref("ReportComparison")),
    thresholds: ref("VarianceThresholds"),
    accountCount: count,
    accounts: array(ref("VarianceAccount"), 100),
    missingPayees: array(ref("VarianceMissingPayee"), 50),
    unusualBalances: array(ref("VarianceUnusualBalance"), 50),
    warnings: array(ref("ReportWarning"), 16),
  }),
};

export const reportsSchema: SliceSchema = {
  name: "reports",
  definitions,
  operations: [
    operation(
      "reports.get",
      "Compile the trial balance, profit and loss and balance sheet under one population: profit and loss for any from..asOf range (default the fiscal year to date), the trial balance and balance sheet as of asOf, earnings of earlier fiscal years rolled forward by computation, optional prior-period or prior-year columns. When an expense account whose tax line on asOf is a cost of goods sold line (Schedule C lines 36 to 39, Form 1125-A lines 2 to 5) has an amount in the period, the profit and loss reads Income, Cost of goods sold, Gross profit, gains, Expenses, Net income: those rows carry group costOfGoodsSold and the totals add costOfGoodsSold, grossProfit and operatingExpenses, while expense stays the total of every expense account and net income does not change; tagsRevision pins the tax lines it was grouped by. Set share to income to add, to each profit and loss line and total, its share of the statement's total income as a percentage with one decimal (share, and comparativeShare for a comparison column, each against its own period's income), worked out from integers and rounded half away from zero; when total income is zero or less no share is returned and a warning says why. Fails with basis_unavailable for a basis the book does not keep and calendar_not_configured for a date outside its fiscal calendar.",
      "read",
      "ReportsInput",
      false,
      "CoreReports",
    ),
    operation(
      "reports.cashFlow",
      "Compile the indirect cash-flow statement for a range, tied exactly to the opening and closing balances of the accounts tagged cash. Each balance-sheet account's change goes to the section its cash-flow tag names; an untagged account with a change appears as Unclassified with a warning, and the statement never guesses. With no account tagged cash the statement is reported as unavailable, with the reason. tagsRevision pins the tags as they were recorded so a report reproduces.",
      "read",
      "CashFlowInput",
      false,
      "CashFlow",
    ),
    operation(
      "reports.generalLedger",
      "Page every account's postings for a range in account order with opening, running and closing balances, under the same population as reports.get.",
      "read",
      "GeneralLedgerInput",
      false,
      "GeneralLedger",
    ),
    operation(
      "reports.largest",
      "Rank the entries of a range by the money they spent (kind expense, the default) or took in (kind income): the largest first, with the date, the narration, the entry's number, the account that holds most of the amount and how many accounts it is spread over. An entry counts once, for the sum of its postings on accounts of that kind, so a split purchase is one expense; an entry that nets to nothing or to a refund is left out, and so is an entry that was reversed or replaced by asOf, with the reversal that took it back. Transfers and payments between balance-sheet accounts are not expenses and are never ranked. from defaults to the start of the fiscal year containing asOf, limit to 10 (at most 50), and count says how many entries were ranked in all. Ties go to the earlier entry. Use it for the largest single expense or sale; use payees.totals for who was paid or paid the most.",
      "read",
      "LargestInput",
      false,
      "Largest",
    ),
    operation(
      "reports.export",
      "Render one statement (trial-balance, profit-loss, balance-sheet, cash-flow or general-ledger) as CSV text headed by its book revision, range, basis and population hash. Text cells that a spreadsheet could run as a formula are neutralised with a leading quote. For the profit-loss, share set to income adds a column for each line's share of total income (and one for the comparison's), and a row shown under cost of goods sold has the Type costOfGoodsSold. For a person or an accountant; read the JSON statements to analyse figures.",
      "read",
      "ReportExportInput",
      false,
      "ReportExport",
    ),
    operation(
      "reports.calendar",
      "Read what the book can report on: its basis and currency, the first and last dates of its fiscal calendar, its fiscal years and the latest posting date.",
      "read",
      "Empty",
      false,
      "ReportCalendar",
    ),
    operation(
      "reports.variance",
      "Check period-over-period variances before closing: material profit-and-loss and balance-sheet account swings against the prior period (or prior year), named recurring payees that appeared in the previous two months and have 0.00 in the current month, and unusual or open clearing balances. from defaults to the start of the fiscal period containing asOf, compare to previousPeriod, minAmount to 250.00 and minPercent to 25. Percentages are computed in integers to one decimal and rounded half away from zero. Read only; never blocks a close or changes the books.",
      "read",
      "VarianceInput",
      false,
      "VarianceReport",
    ),
    operation(
      "activity.get",
      "Read one account's dated lines in a range with running balances under the exact asOf, revision, populationHash (and reportFrom when the report had a custom start) of a report. Opening and closing are cumulative for balance-sheet accounts and fiscal-year-to-date for income and expense accounts. Without populationHash the lines are read as the book stands and the reply names the population, to pass for the next page. Each line names the other side of its entry (otherAccount, or otherAccountCount of 2 or more for a split) and, for an asset or liability account that has a reconciliation, its reconcileStatus (unreconciled, cleared or reconciled) as the reconciliations stand now; neither changes a figure or the population.",
      "read",
      "ActivityInput",
      false,
      "AccountActivity",
    ),
  ],
};
