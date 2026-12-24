import { describe, expect, test } from "bun:test";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import {
  GapsScreen,
  HistoryCompare,
  HistoryReview,
  historyWords,
  OpeningScreen,
  emptyVendorValues,
  TaxAdjustmentsImport,
  TaxExportPanel,
  TaxReadiness,
  TaxSalesView,
  TaxVendorForm,
  TaxVendorsView,
  TaxWorksheetView,
  vendorValues,
  TieoutScreen,
  type TaxAdjustmentPreviewView,
  type TaxCheckView,
  type TaxSalesData,
  type TaxVendorsData,
  type TaxWorksheetData,
  UiProvider,
  XeroScreen,
} from "@rastrata/ui";
import type { ComponentProps, JSX } from "solid-js";
import { openApp } from "./support/app";

const noop = () => undefined;

const salesFixture: TaxSalesData = {
  taxYear: 2026,
  from: "2026-01-01",
  to: "2026-06-30",
  period: "month",
  ledgerPopulationHash: "abc123",
  accounts: [{ accountId: "2500", code: "2500", name: "Sales tax payable", balance: "17.50" }],
  candidates: [],
  opening: "30.00",
  collected: "69.50",
  remitted: "82.00",
  closing: "17.50",
  periods: [
    {
      key: "2026-01",
      from: "2026-01-01",
      to: "2026-01-31",
      opening: "30.00",
      collected: "45.50",
      remitted: "0.00",
      closing: "75.50",
      stripeBooked: "37.50",
      stripeReported: "37.50",
      stripeDifference: "0.00",
      postings: 2,
    },
  ],
  stripe: {
    read: true,
    payouts: 4,
    booked: "71.50",
    reported: "73.50",
    salesTax: "stripe",
    taxNotReported: 2,
    refundsWithoutTaxSplit: 0,
  },
  statement: "Recorded sales tax balances.",
  notes: [],
  warnings: [],
  disclaimer: "For review.",
};

const salesNoAccountFixture: TaxSalesData = {
  ...salesFixture,
  accounts: [],
  candidates: [{ accountId: "2500", code: "2500", name: "Sales tax payable", suggested: true }],
  opening: "0.00",
  collected: "0.00",
  remitted: "0.00",
  closing: "0.00",
  periods: [],
  stripe: {
    ...salesFixture.stripe,
    payouts: 0,
    booked: "0.00",
    reported: "0.00",
    taxNotReported: null,
  },
};

const worksheetFixture: TaxWorksheetData = {
  taxYear: 2026,
  form: {
    id: "scheduleC",
    name: "Schedule C (Form 1040)",
    subject: "Profit or Loss From Business",
    taxYear: 2026,
    status: "final",
    sources: [],
  },
  from: "2026-01-01",
  to: "2026-12-31",
  mealsPercent: 50,
  parts: [],
  unmapped: [
    {
      accountId: "6999",
      code: "6999",
      name: "Other expenses",
      role: "expense",
      taxLine: null,
      amount: "120.00",
      reason: "no_tax_line",
      from: "2026-01-01",
      to: "2026-12-31",
      postings: 1,
    },
  ],
  unmappedIncome: "0.00",
  unmappedExpenses: "120.00",
  reconciliation: {
    rows: [],
    netIncomeBooks: "1000.00",
    netProfit: "880.00",
    ties: false,
  },
  notes: [],
  warnings: [],
  disclaimer: "For review.",
};

const vendorsFixture: TaxVendorsData = {
  taxYear: 2026,
  from: "2026-01-01",
  to: "2026-12-31",
  threshold: { taxYear: 2026, amount: "2000.00", sources: [] },
  accounts: [],
  vendors: [],
  payees: [],
  totals: { payments: 0, counted: "0.00", card: "0.00", other: "0.00" },
  overThreshold: 0,
  needW9: 0,
  undecided: 0,
  notes: [],
  warnings: [],
  disclaimer: "For review.",
};

const previewNewFixture: TaxAdjustmentPreviewView = {
  fileName: "adjustments.csv",
  rows: 5,
  previewHash: "hash123",
  notice: "Drafts are not posted until you review them.",
  entries: [
    {
      entry: "AJE-1",
      firstRow: 1,
      date: "2026-12-31",
      narration: "Depreciation",
      debit: "1200.00",
      credit: "1200.00",
      draft: null,
      lines: [
        { row: 1, account: "6500", accountName: "Depreciation", debit: "1200.00", credit: "0.00" },
        {
          row: 2,
          account: "1600",
          accountName: "Accumulated depreciation",
          debit: "0.00",
          credit: "1200.00",
        },
      ],
      status: "new",
      problems: [],
    },
    {
      entry: "AJE-2",
      firstRow: 3,
      date: "2026-12-31",
      narration: "Prepaid insurance",
      debit: "400.00",
      credit: "400.00",
      draft: null,
      lines: [
        { row: 3, account: "6100", accountName: "Insurance", debit: "400.00", credit: "0.00" },
        { row: 4, account: "1200", accountName: "Prepaid", debit: "0.00", credit: "400.00" },
      ],
      status: "already_imported",
      problems: [],
    },
    {
      entry: "AJE-3",
      firstRow: 5,
      date: "2026-12-31",
      narration: "Bad entry",
      debit: "50.00",
      credit: "0.00",
      draft: null,
      lines: [
        { row: 5, account: "6100", accountName: "Insurance", debit: "50.00", credit: "0.00" },
      ],
      status: "invalid",
      problems: [
        { row: 5, severity: "error", code: "unbalanced", message: "Entry does not balance." },
      ],
    },
  ],
  counts: { entries: 3, lines: 5, new: 1, alreadyImported: 1, conflict: 0, invalid: 1 },
  problems: [],
  canImport: false,
};

const tieoutProps: ComponentProps<typeof TieoutScreen> = {
  state: "ready",
  uncertain: null,
  range: {
    from: "",
    to: "",
    tolerance: "",
    running: false,
    onFrom: noop,
    onTo: noop,
    onTolerance: noop,
    onRun: noop,
  },
  report: {
    currency: "USD",
    basis: "cash",
    cutoverDate: "2026-07-01",
    summary: {
      periods: 1,
      comparable: 2,
      matches: 1,
      differs: 1,
      explained: 0,
      unexplained: 1,
      notComparable: 0,
      linesOnlyInXero: 0,
      linesOnlyInRastrata: 0,
    },
    periods: [
      {
        from: "2026-07-01",
        to: "2026-07-31",
        xeroReconciled: false,
        notReconciled: [{ code: "090", name: "Business checking", through: "2026-07-31" }],
        accounts: [
          {
            accountId: "1000",
            code: "1000",
            name: "Business checking",
            basis: "closing",
            status: "matches",
            reason: null,
            xero: "1000.00",
            rastrata: "1000.00",
            difference: "0.00",
            carried: null,
            residual: null,
            explained: false,
            matched: 4,
            unmatchedCount: 0,
            unmatched: [],
          },
          {
            accountId: "6000",
            code: "6000",
            name: "Software",
            basis: "movement",
            status: "differs",
            reason: null,
            xero: "100.00",
            rastrata: "90.00",
            difference: "10.00",
            carried: null,
            residual: null,
            explained: false,
            matched: 1,
            unmatchedCount: 1,
            unmatched: [],
          },
        ],
        unmapped: [],
      },
    ],
    notes: [],
  },
  record: { pending: false, result: null, onRecord: noop },
  links: { gaps: "/gaps", xero: "/xero" },
};

const gapsProps: ComponentProps<typeof GapsScreen> = {
  state: "ready",
  uncertain: null,
  filter: "all",
  counts: { open: 1, closed: 1 },
  onFilter: noop,
  gaps: [
    {
      id: 1,
      title: "Unmapped bill",
      detail: "Pending check.",
      kind: "other",
      source: "manual",
      status: "open",
      openedAt: "2026-07-10T12:00:00.000Z",
      openedBy: "owner",
      closedAt: null,
      closedBy: null,
      resolution: null,
    },
    {
      id: 2,
      title: "Settled fee",
      detail: "Resolved.",
      kind: "other",
      source: "manual",
      status: "closed",
      openedAt: "2026-07-05T12:00:00.000Z",
      openedBy: "owner",
      closedAt: "2026-07-06T12:00:00.000Z",
      closedBy: "owner",
      resolution: "Posted.",
    },
  ],
  busyId: null,
  actionError: null,
  onClose: noop,
  onReopen: noop,
  add: {
    title: "",
    detail: "",
    kind: "other",
    pending: false,
    done: false,
    onTitle: noop,
    onDetail: noop,
    onKind: noop,
    onSubmit: noop,
  },
};

const noKeep = {
  pending: false,
  canKeep: false,
  unreadable: 0,
  skipUnreadable: false,
  onSkipUnreadable: noop,
  onKeep: noop,
};

const xeroProps: ComponentProps<typeof XeroScreen> = {
  state: "ready",
  uncertain: null,
  status: {
    chartImportedAt: "2026-09-01T10:00:00.000Z",
    counts: { accounts: 2, mapped: 2, skipped: 0, unmapped: 0, unmappedWithBalance: 0 },
    trialBalances: ["2026-07-31"],
    transactions: [{ from: "2026-07-01", to: "2026-07-31", accounts: 2, lines: 10 }],
    reconciled: [{ code: "090", name: "Business checking", through: "2026-07-31" }],
    notes: [],
  },
  chart: {
    fileName: "chart.csv",
    busy: false,
    onFile: noop,
    preview: {
      source: "file",
      counts: { accounts: 1, certain: 1, likely: 0, check: 0 },
      columns: [
        { header: "Code", field: "code" },
        { header: "Name", field: "name" },
      ],
      issues: [],
      rows: [
        {
          code: "090",
          name: "Business checking",
          type: "Bank",
          balance: "1000.00",
          tags: ["bank"],
          confidence: "certain",
          basis: "code",
          problems: [],
          suggestion: null,
          mapsTo: "1000 Business checking",
          value: "1000",
          skip: false,
          candidates: [{ value: "1000", label: "1000 Business checking" }],
        },
      ],
    },
    choices: [{ value: "1000", label: "1000 Business checking" }],
    onChoose: noop,
    acceptLikely: true,
    onAcceptLikely: noop,
    keep: noKeep,
  },
  trialBalance: {
    fileName: "tb.csv",
    busy: false,
    onFile: noop,
    preview: {
      asOf: "2026-07-31",
      balanced: true,
      rows: [],
      issues: [],
      leftOut: { profitLoss: 0, unmapped: 0, skipped: 0, retainedEarnings: "0.00" },
      cutoverNote: null,
      asOfIsDayBefore: false,
      columns: [
        { header: "Account", field: "account" },
        { header: "Debit", field: "debit" },
        { header: "Credit", field: "credit" },
      ],
    },
    dateOrder: "mdy",
    onDateOrder: noop,
    includeProfitLoss: false,
    onIncludeProfitLoss: noop,
    keep: noKeep,
    canUseAsOpening: false,
    onUseAsOpening: noop,
  },
  transactions: {
    fileName: "at.csv",
    busy: false,
    onFile: noop,
    preview: {
      periodFrom: "2026-07-01",
      periodTo: "2026-07-31",
      lineCount: 10,
      blocks: [
        {
          heading: "Business checking",
          xeroCode: "090",
          name: "Business checking",
          status: "mapped",
          mapsTo: "1000 Business checking",
          lines: 10,
          debit: "1000.00",
          credit: "0.00",
          fileDebit: "1000.00",
          fileCredit: "0.00",
          agrees: true,
          sample: [],
        },
      ],
      issues: [],
      columns: [
        { header: "Date", field: "date" },
        { header: "Description", field: "description" },
      ],
    },
    dateOrder: "mdy",
    onDateOrder: noop,
    keep: noKeep,
  },
  reconciled: {
    rows: [{ code: "090", name: "Business checking", through: "2026-07-31" }],
    onThrough: noop,
    save: { pending: false, canSave: false, onSave: noop },
  },
  links: { tieout: "/tie-out", opening: "/opening" },
};

const openingProps: ComponentProps<typeof OpeningScreen> = {
  state: "ready",
  cutover: {
    date: "2026-11-01",
    accounts: [],
    sources: [],
    recorded: { date: "2026-11-01", recordedAt: "2026-11-02T09:15:00.000Z", by: "owner" },
    locked: false,
    onDate: noop,
    onToggle: noop,
  },
  opening: { status: "posted", date: "2026-10-31", entryHref: "/journal/j-1" },
  uncertain: null,
  balances: {
    sections: [],
    entered: { debit: "0.00", credit: "0.00" },
    totals: { debit: "0.00", credit: "0.00" },
    offset: null,
    offsetChoices: [],
    offsetValue: "",
    offsetRequired: false,
    file: { reading: false },
    problems: 0,
    anyEntered: false,
    onInput: noop,
    onBlur: noop,
    onToggleSection: noop,
    onOffset: noop,
    onFile: noop,
    onClear: noop,
  },
  review: { stage: "none", stale: false, entry: null, issues: [], valid: false, onReview: noop },
  post: { pending: false, done: false, onPost: noop },
  nextSteps: [{ id: "import", href: "/import", title: "Import your bank and card statements" }],
};

const wrap = (ui: () => JSX.Element) =>
  render(() => <UiProvider locale="en-US">{ui()}</UiProvider>);

describe("Wave 3 & 4 polish: Tax", () => {
  test("TaxReadiness checklist suppresses self-links matching currentHref while keeping links to other tabs", () => {
    const items: readonly TaxCheckView[] = [
      {
        key: "sales",
        status: "attention",
        title: "Sales tax",
        detail: "428 Stripe charges have no tax figure.",
        href: "/tax?tab=sales",
      },
      {
        key: "vendors",
        status: "attention",
        title: "1099 vendors",
        detail: "2 vendors are missing a W-9.",
        href: "/tax?tab=vendors",
      },
    ];
    wrap(() => (
      <TaxReadiness
        year={2026}
        state="ready"
        currentHref="/tax?tab=sales"
        defaultOpen
        checks={items}
      />
    ));

    expect(screen.queryByRole("link", { name: "Look at the sales tax figures" })).toBeNull();
    expect(screen.getByRole("link", { name: "Decide on the 1099 vendors" })).toBeTruthy();
  });

  test("TaxReadiness is one line: an orange count of what changes the figures and a Checklist popover", async () => {
    const checks: readonly TaxCheckView[] = [
      {
        key: "inbox",
        status: "attention",
        title: "Inbox",
        detail: "3 lines are waiting.",
        href: "/inbox",
        count: 3,
      },
      { key: "unmapped", status: "ok", title: "Tax lines", detail: "Every account has a line." },
      {
        key: "periods",
        status: "attention",
        title: "Periods",
        detail: "4 months are open.",
        href: "/periods",
      },
      {
        key: "sales",
        status: "attention",
        title: "Sales tax",
        detail:
          "The sales tax account collected 0.00 and paid or returned 0.00 in this range and holds 0.00 at the end. Look at this: 428 Stripe charges have no tax figure from Stripe.",
        href: "/tax?tab=sales",
      },
      {
        key: "vendors",
        status: "attention",
        title: "1099 vendors",
        detail: "2 vendors are missing a W-9.",
        href: "/tax?tab=vendors",
      },
      { key: "draft", status: "attention", title: "Draft", detail: "The form is a draft." },
    ];
    const { container } = wrap(() => (
      <TaxReadiness
        year={2026}
        state="ready"
        currentHref="/tax"
        quiet={["sales"]}
        omitNotes={["draft"]}
        checks={checks}
      />
    ));

    const strip = container.querySelector(".rt-tax-readiness");
    // Only the transactions waiting change the figures: the months, the vendors and a sales tax account
    // that holds nothing are in the checklist, not counted.
    expect(strip?.textContent).toContain("1 thing needs you");
    expect(strip?.querySelector('[data-tone="attention"]')).toBeTruthy();
    expect(strip?.textContent).not.toContain("428 Stripe charges");
    expect(container.querySelector("details")).toBeNull();

    const trigger = screen.getByRole("button", { name: "Checklist: 1 of 5 done" });
    fireEvent.click(trigger);
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Review 3 transactions" })).toBeTruthy(),
    );
    expect(screen.getByRole("link", { name: "Look at the sales tax figures" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Decide on the 1099 vendors" })).toBeTruthy();
    // The draft is said in the worksheet's caption, not here.
    expect(document.body.textContent).not.toContain("The form is a draft.");
  });

  test("TaxReadiness counts the checks done when nothing changes the figures, and says ready only when all are", () => {
    const { container } = wrap(() => (
      <TaxReadiness
        year={2026}
        state="ready"
        checks={[
          { key: "inbox", status: "ok", title: "Inbox", detail: "Nothing waiting." },
          {
            key: "periods",
            status: "attention",
            title: "Periods",
            detail: "4 months are open.",
            href: "/periods",
          },
        ]}
      />
    ));
    const text = container.querySelector(".rt-tax-readiness")?.textContent;
    expect(text).toContain("2026 so far: 1 of 2 checks done");
    expect(text).not.toContain("Ready for 2026");
    expect(container.querySelector('.rt-tax-readiness [data-tone="attention"]')).toBeNull();
    expect(screen.getByRole("button", { name: "Checklist: 1 of 2 done" })).toBeTruthy();
  });

  test("TaxReadiness says the year is ready when every check is done", () => {
    const { container } = wrap(() => (
      <TaxReadiness
        year={2026}
        state="ready"
        checks={[
          { key: "inbox", status: "ok", title: "Inbox", detail: "Nothing waiting." },
          { key: "periods", status: "ok", title: "Periods", detail: "Every month is closed." },
        ]}
      />
    ));
    expect(container.querySelector(".rt-tax-readiness")?.textContent).toContain("Ready for 2026");
    expect(screen.getByRole("button", { name: "Checklist: 2 of 2 done" })).toBeTruthy();
  });

  test("TaxSalesView strips false review-list claim, deduplicates Stripe warning, and renders button-styled action link", () => {
    const { container } = wrap(() => (
      <TaxSalesView
        data={{
          ...salesFixture,
          stripe: { ...salesFixture.stripe, taxNotReported: 428 },
          warnings: [
            {
              code: "stripe_tax_not_reported",
              message:
                "428 Stripe charges have no tax figure and are flagged in the Inbox. Confirm whether tax was collected.",
            },
          ],
        }}
      />
    ));

    expect(container.textContent).not.toContain("flagged in the Inbox");
    expect(container.textContent).not.toContain("flagged in the review list");
    expect((container.textContent ?? "").match(/428 Stripe charges/g)?.length).toBe(1);
    expect(container.textContent).not.toContain("Stripe gave no tax figure for 428 charges");

    const noAccount = wrap(() => (
      <TaxSalesView data={salesNoAccountFixture} accountsHref="/accounts" />
    ));
    const accountsLink = noAccount.getByRole("link", { name: "Choose your sales tax account" });
    expect(accountsLink.classList.contains("rt-button")).toBe(true);
    // The empty state is the kit's, with the tax folder mark and its own heading.
    expect(noAccount.container.querySelector('.rt-empty [data-mark="tax-folder"]')).toBeTruthy();
    expect(
      noAccount.getByRole("heading", { level: 2, name: "No sales tax account yet" }),
    ).toBeTruthy();
    // The periods are chosen in the row of choices, not by a select inside the view.
    expect(noAccount.container.querySelector("select, [role='combobox']")).toBeNull();
  });

  test("TaxWorksheetView: three figures at a glance, empty form lines hidden until asked, net where the form puts it", async () => {
    const line = (
      key: string,
      number: string,
      label: string,
      kind: "tagged" | "computed" | "untracked",
      amount: string,
      extra: Partial<TaxWorksheetData["parts"][number]["lines"][number]> = {},
    ) => ({ key, number, label, kind, booked: amount, amount, accounts: [], ...extra });
    const account = (code: string, name: string, amount: string) => ({
      accountId: code,
      code,
      name,
      amount,
      from: "2026-01-01",
      to: "2026-12-31",
      postings: 2,
    });
    const data: TaxWorksheetData = {
      ...worksheetFixture,
      unmapped: [],
      parts: [
        {
          key: "income",
          label: "Part I: Income",
          lines: [
            line("l1", "1", "Gross receipts or sales", "tagged", "5000.00", {
              accounts: [account("4000", "Sales", "5000.00")],
            }),
            line("l2", "2", "Returns and allowances", "tagged", "0.00"),
            line("l7", "7", "Gross income", "computed", "5000.00"),
          ],
        },
        {
          key: "expenses",
          label: "Part II: Expenses",
          lines: [
            line("l8", "8", "Advertising", "tagged", "0.00"),
            line("l18", "18", "Office expense", "tagged", "1200.00", {
              accounts: [account("6100", "Office", "1200.00")],
            }),
            line(
              "l28",
              "28",
              "Total expenses before expenses for business use of home",
              "computed",
              "1200.00",
            ),
            line("l31", "31", "Net profit or (loss)", "computed", "3800.00", { net: true }),
          ],
        },
        {
          key: "cogs",
          label: "Part III: Cost of goods sold",
          lines: [
            line("l35", "35", "Inventory at beginning of year", "untracked", "0.00", {
              note: "Inventory is not tracked in the books.",
            }),
            line("l42", "42", "Cost of goods sold", "computed", "0.00"),
          ],
        },
      ],
    };
    const { container } = wrap(() => <TaxWorksheetView worksheet={data} />);

    const kpi = container.querySelector(".rt-tax-kpi");
    expect(kpi?.textContent).toContain("Gross income");
    expect(kpi?.textContent).toContain("Total expenses");
    expect(kpi?.textContent).toContain("Net profit");
    expect(kpi?.textContent).toContain("3,800.00");

    const rows = () =>
      Array.from(container.querySelectorAll(".rt-tax-worksheet tbody th[scope='row']")).map(
        (cell) => cell.textContent ?? "",
      );
    expect(rows().some((row) => row.includes("Advertising"))).toBe(false);
    expect(rows().some((row) => row.includes("Returns and allowances"))).toBe(false);
    expect(container.textContent).not.toContain("Part III");
    expect(container.textContent).not.toContain("Not tracked");
    // The net line sits in Part II, under its double rule, not in a footer after Part III.
    expect(container.querySelector(".rt-tax-worksheet tfoot")).toBeNull();
    expect(container.querySelector("tr[data-kind='net']")?.textContent).toContain("Net profit");
    // No fold of notes at the foot.
    expect(container.querySelector("details")).toBeNull();

    fireEvent.click(screen.getByRole("checkbox", { name: "Show empty form lines (4)" }));
    await waitFor(() => expect(rows().some((row) => row.includes("Advertising"))).toBe(true));
    expect(container.textContent).toContain("Part III");
    const inventory = Array.from(container.querySelectorAll("tr")).find((row) =>
      row.textContent?.includes("Inventory at beginning of year"),
    );
    expect(inventory?.textContent).toContain("Not tracked");
    expect(inventory?.querySelector(".rt-status")).toBeNull();
    expect(inventory?.classList.contains("rt-statement-calculated")).toBe(false);
  });

  test("TaxWorksheetView renders fixHref fallback as a button-styled link", () => {
    wrap(() => <TaxWorksheetView worksheet={worksheetFixture} fixHref="/settings/tax-lines" />);

    const fixLink = screen.getByRole("link", { name: "Choose tax lines" });
    expect(fixLink.classList.contains("rt-button")).toBe(true);
  });

  test("TaxExportPanel has one primary CPA packet button, an Other exports menu, no heading of its own and no empty status", () => {
    let cpa = 0;
    const { container } = wrap(() => (
      <TaxExportPanel
        onDownloadCpa={() => {
          cpa += 1;
        }}
        others={[
          { id: "pack", label: "Year-end summary only (zip)", onSelect: () => undefined },
          {
            id: "accountant",
            label: "Workpapers only (zip)",
            onSelect: () => undefined,
          },
          { id: "template", label: "Adjusting entries template (CSV)", onSelect: () => undefined },
        ]}
      />
    ));

    const primary = screen.getByRole("button", { name: "Download the zip" });
    expect(primary.getAttribute("data-variant")).toBe("primary");
    fireEvent.click(primary);
    expect(cpa).toBe(1);
    expect(screen.getByRole("button", { name: "Other exports" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Build/ })).toBeNull();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(container.querySelector("p[role='status']")).toBeNull();
  });

  test("TaxVendorsView: a three-cell summary, accounts chosen in a searchable dialog, no checkbox wall and no fold", async () => {
    const marked: [string, boolean][] = [];
    const { container } = wrap(() => (
      <TaxVendorsView
        data={{
          ...vendorsFixture,
          accounts: [
            {
              accountId: "6030",
              code: "6030",
              name: "Contract labor",
              marked: true,
              suggested: true,
            },
            {
              accountId: "6080",
              code: "6080",
              name: "Legal and professional services",
              marked: false,
              suggested: true,
            },
            {
              accountId: "6140",
              code: "6140",
              name: "Supplies",
              marked: false,
              suggested: false,
              balance: "0.00",
            },
            {
              accountId: "6150",
              code: "6150",
              name: "Travel",
              marked: false,
              suggested: false,
              balance: "0.00",
            },
          ],
        }}
        onMarkAccount={(accountId, value) => marked.push([accountId, value])}
        onAddVendor={() => undefined}
        onEditVendor={() => undefined}
        onMakeVendor={() => undefined}
      />
    ));

    const summary = container.querySelector(".rt-tax-vendorsummary");
    expect(summary?.textContent).toContain("Reporting threshold");
    expect(summary?.textContent).toContain("2,000.00");
    expect(summary?.textContent).toContain("Tracked accounts");
    expect(summary?.textContent).toContain("1 account");
    expect(summary?.textContent).toContain("Needs attention");
    // No checkbox wall and no fold on the page itself.
    expect(container.querySelector("input[type='checkbox']")).toBeNull();
    expect(container.querySelector("details")).toBeNull();
    expect(screen.queryByText(/other expense accounts/)).toBeNull();
    // Zero vendors: the kit's empty state with the tax folder.
    expect(screen.getByText("No 1099 vendors yet")).toBeTruthy();
    expect(container.querySelector('.rt-empty [data-mark="tax-folder"]')).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Choose accounts" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Accounts that hold contractor payments",
    });
    expect(screen.queryByText("Suggested")).toBeNull();
    expect(dialog.textContent).toContain("Suggested and in use");
    expect(dialog.textContent).toContain("Other accounts");
    expect(screen.getByRole("checkbox", { name: "Contract labor" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Travel" })).toBeTruthy();

    fireEvent.input(screen.getByRole("searchbox", { name: "Search accounts" }), {
      target: { value: "supp" },
    });
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Travel" })).toBeNull());
    fireEvent.click(screen.getByRole("checkbox", { name: "Supplies" }));
    await waitFor(() => expect(marked).toEqual([["6140", true]]));
  });

  test("TaxVendorsView puts unassigned payees one segment over, with Add a vendor beside", async () => {
    const { container } = wrap(() => (
      <TaxVendorsView
        data={{
          ...vendorsFixture,
          payees: [
            {
              payee: "ACME DESIGN",
              payments: 2,
              counted: "2400.00",
              card: "0.00",
              other: "0.00",
              ambiguous: false,
              firstOn: "2026-02-01",
              lastOn: "2026-03-01",
            },
          ],
        }}
        onMarkAccount={() => undefined}
        onAddVendor={() => undefined}
        onEditVendor={() => undefined}
        onMakeVendor={() => undefined}
      />
    ));

    expect(screen.getByRole("radio", { name: "Vendors (0)" })).toBeTruthy();
    const payees = screen.getByRole("radio", { name: "Unassigned payees (1)" });
    expect(container.querySelector(".rt-tax-payeetable")).toBeNull();
    fireEvent.click(payees);
    await waitFor(() => expect(container.querySelector(".rt-tax-payeetable")).toBeTruthy());
    expect(screen.getByRole("button", { name: "Add a vendor: ACME DESIGN" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add a vendor" }).length).toBeGreaterThan(0);
  });

  test("TaxVendorForm is tabbed (Details, Filing, History) with no fold, and an error opens its tab", async () => {
    const vendor = {
      id: "v1",
      version: 2,
      name: "Jane Doe",
      payeeKeys: ["jane doe"],
      reporting: "yes" as const,
      reason: null,
      w9: "received" as const,
      w9On: null,
      classification: null,
      paidBy: "bank" as const,
      notes: "",
      email: "bad",
      recordedAt: "2026-03-01T12:00:00Z",
      principal: "owner",
    };
    let saved = 0;
    const { container } = wrap(() => (
      <TaxVendorForm
        open
        vendor={vendor}
        initial={vendorValues(vendor)}
        history={[{ ...vendor, version: 1, recordedAt: "2026-02-01T12:00:00Z" }]}
        onSave={() => {
          saved += 1;
        }}
        onClose={() => undefined}
      />
    ));

    expect(await screen.findByRole("tab", { name: "Details" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Filing" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "History" })).toBeTruthy();
    expect(document.body.textContent).not.toContain("Filing details (optional)");
    expect(document.querySelector(".rt-tax-vendorsheet details")).toBeNull();
    expect(container).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Filing" }).getAttribute("aria-selected")).toBe(
        "true",
      ),
    );
    expect(saved).toBe(0);
  });

  test("TaxVendorForm for a new vendor has no History tab", async () => {
    wrap(() => (
      <TaxVendorForm
        open
        vendor={null}
        initial={emptyVendorValues("Jane")}
        onSave={() => undefined}
        onClose={() => undefined}
      />
    ));
    expect(await screen.findByRole("tab", { name: "Details" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "History" })).toBeNull();
  });

  test("TaxAdjustmentsImport says the counts in plain words, marks an earlier import in grey and a problem as a red line, with no status tags", () => {
    const { container } = wrap(() => (
      <TaxAdjustmentsImport
        state="checked"
        preview={previewNewFixture}
        imported={null}
        journalHref="/transactions"
        onFile={() => undefined}
        onImport={() => undefined}
      />
    ));

    // No status tag and no Status column: neither New, Already imported nor Has a problem is a pill.
    expect(container.querySelectorAll(".rt-status")).toHaveLength(0);
    expect(container.textContent).not.toContain("Has a problem");
    expect(screen.queryByRole("columnheader", { name: "Status" })).toBeNull();
    // The counts are one plain line.
    const counts = container.querySelector(".rt-tax-previewcounts .rt-tax-statusplain");
    expect(counts?.textContent?.trim()).toBe("1 new, 1 already imported, 1 with a problem");
    // A new entry says nothing more; one imported before says so in grey under its id.
    const entry = (id: string) =>
      Array.from(container.querySelectorAll("tbody.rt-tax-entry")).find((body) =>
        body.querySelector("th strong")?.textContent?.includes(id),
      );
    expect(entry("AJE-1")?.querySelector(".rt-tax-entrynote")).toBeNull();
    expect(entry("AJE-2")?.querySelector(".rt-tax-entrynote")?.textContent?.trim()).toBe(
      "Already imported",
    );
    // The entry with a problem says it once, as a red line under it: where, then what is wrong.
    const problem = entry("AJE-3")?.querySelector(".rt-tax-problem[data-severity='error']");
    expect(problem?.textContent).toContain("Row 5: Entry does not balance.");
    expect(problem?.querySelector(".rt-sr-only")?.textContent).toBe("Problem: ");
    expect(entry("AJE-3")?.querySelector(".rt-tax-entrynote")).toBeNull();
  });

  test("TaxPage renders the 4-tab bar, one readiness line, deduplicates the Stripe notice, and keeps old pack links", async () => {
    const originalFetch = globalThis.fetch;
    const okJson = (data: unknown, init?: RequestInit) => {
      const parsed =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as { bookId?: string; operationId?: string })
          : {};
      return new Response(
        JSON.stringify({
          version: "rastrata-application-v1",
          bookId: parsed.bookId ?? "local-book",
          ...(parsed.operationId !== undefined ? { operationId: parsed.operationId } : {}),
          ok: true,
          data,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/capabilities"))
        return new Response(JSON.stringify({ accounts: false }), {
          headers: { "content-type": "application/json" },
        });
      if (url.endsWith("/v1/book.get"))
        return okJson(
          {
            enabled: true,
            setup: {
              name: "Harbor Studio",
              currency: "USD",
              fiscalYear: 2026,
              periodModel: "monthly",
              basis: "cash",
            },
            permissions: ["configure"],
          },
          init,
        );
      if (url.endsWith("/v1/taxSummary.get"))
        return okJson(
          {
            taxYear: 2026,
            years: [2026],
            from: "2026-01-01",
            to: "2026-12-31",
            bookRevision: "10",
            form: worksheetFixture.form,
            checks: [
              {
                key: "sales",
                status: "attention",
                title: "Sales tax",
                detail:
                  "The sales tax account collected 69.50 and paid or returned 82.00 in this range and holds 17.50 at the end. Look at this: 428 Stripe charges have no tax figure from Stripe.",
                href: "/tax?tab=sales",
              },
            ],
          },
          init,
        );
      if (url.endsWith("/v1/taxSales.get"))
        return okJson(
          {
            ...salesFixture,
            bookRevision: "10",
            stripe: { ...salesFixture.stripe, taxNotReported: 428 },
            warnings: [
              {
                code: "stripe_tax_not_reported",
                message:
                  "428 Stripe charges have no tax figure from Stripe and are flagged in the Inbox. Their whole amount is booked as sales, never guessed.",
              },
            ],
          },
          init,
        );
      if (url.endsWith("/v1/taxVendors.get"))
        return okJson({ ...vendorsFixture, bookRevision: "10" }, init);
      if (url.endsWith("/v1/taxWorksheet.get"))
        return okJson({ ...worksheetFixture, bookRevision: "10" }, init);
      return okJson({}, init);
    }) as typeof fetch;

    try {
      await openApp("/tax?tab=sales");
      await waitFor(() =>
        expect(screen.getByRole("heading", { level: 1, name: "Sales tax" })).toBeTruthy(),
      );
      await waitFor(() =>
        expect(document.body.textContent).toContain("428 Stripe charges have no tax figure"),
      );

      const nav = screen.getByRole("navigation", { name: "Tax pages" });
      const labels = Array.from(nav.querySelectorAll("a")).map((link) => link.textContent?.trim());
      expect(labels).toEqual(["Worksheet", "1099 vendors", "Sales tax", "For your accountant"]);
      expect(screen.getByRole("link", { name: "Sales tax" }).getAttribute("aria-current")).toBe(
        "page",
      );

      expect(screen.queryByRole("heading", { level: 2, name: "Sales tax" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Look at the sales tax figures" })).toBeNull();
      expect(
        (document.body.textContent ?? "").match(/428 Stripe charges have no tax figure/g)?.length,
      ).toBe(1);
      expect(document.body.textContent).not.toContain("Stripe gave no tax figure for 428 charges");
      // The periods are a segmented control in the row of choices, and the downloads are one menu.
      await waitFor(() => expect(screen.getByRole("radio", { name: "Quarters" })).toBeTruthy());
      expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Download the summary/ })).toBeNull();
      // One readiness line: the sales tax check is not counted on its own screen, and the year is not called
      // ready while a check is still open.
      const strip = document.querySelector(".rt-tax-readiness");
      expect(strip?.textContent).toContain("2026 so far: 0 of 1 check done");
      expect(document.querySelectorAll(".rt-tax-readiness").length).toBe(1);
      expect(document.querySelector(".app-tax details")).toBeNull();

      fireEvent.click(screen.getByRole("link", { name: "For your accountant" }));
      await waitFor(() =>
        expect(screen.getByRole("heading", { level: 1, name: "For your accountant" })).toBeTruthy(),
      );
      expect(screen.queryByRole("heading", { level: 2, name: "For your accountant" })).toBeNull();
      expect(screen.getByRole("button", { name: "Download the zip" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Other exports" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Build/ })).toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Wave 3 & 4 polish: History", () => {
  test("descriptionReview omits unrecognized-accounts subtitle when unmapped is 0", () => {
    expect(historyWords.descriptionReview("2025.csv", 0)).toBe("2025.csv");
    expect(historyWords.descriptionReview("2025.csv", 2)).toBe(
      "2025.csv: choose where unrecognized accounts should post.",
    );
  });

  test("HistoryReview places Import action bar before account tables", () => {
    const { container } = wrap(() => (
      <HistoryReview
        preview={{
          entries: 120,
          lines: 240,
          firstDate: "2025-01-01",
          lastDate: "2025-12-31",
          dateOrderAssumed: false,
          years: [{ fiscalYear: 2025, entries: 120, total: "50000.00" }],
          accounts: [
            {
              label: "Business checking",
              lines: 100,
              account: "1000",
              accountName: "Business checking",
              add: null,
              suggestedRole: null,
            },
          ],
          unmapped: 0,
          problems: [],
          problemCount: 0,
          conflicts: [],
          alreadyImported: 0,
          remaining: 120,
          ready: true,
        }}
        options={[{ value: "1000", label: "Business checking" }]}
        choices={{}}
        onChoose={() => undefined}
        stage="review"
        progress={null}
        onImport={() => undefined}
        onCancel={() => undefined}
      />
    ));

    const importButton = screen.getByRole("button", { name: "Import 120 entries" });
    const accountsTable = container.querySelector(".rt-history-accounts");
    expect(accountsTable).toBeTruthy();
    expect(
      Boolean(
        importButton.compareDocumentPosition(accountsTable as Node) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });

  test("HistoryCompare uses American English 'As of' instead of 'As at'", () => {
    const { container } = wrap(() => (
      <HistoryCompare
        fiscalYear={2025}
        state="idle"
        onFile={() => undefined}
        date="2025-12-31"
        onDate={() => undefined}
        busy={false}
        ready
        onCompare={() => undefined}
        result={{
          asOf: "2025-12-31",
          tied: true,
          differing: 0,
          accounts: [],
          unmapped: [],
          problems: [],
          problemCount: 0,
        }}
      />
    ));

    expect(container.textContent).not.toMatch(/\bas at\b/i);
    expect(container.textContent).toContain("Every account agrees with your old books as of");
  });
});

describe("Wave 3 & 4 polish: Shadow & Xero", () => {
  test("TieoutScreen avoids double formatDate, removes Matches badge, uses button links, and omits empty status and range hint", () => {
    const { container } = wrap(() => <TieoutScreen {...tieoutProps} />);

    expect(container.textContent).toContain("Start date: Jul 1, 2026.");
    expect(container.textContent).toContain("reconciled through Jul 31, 2026");
    expect(container.textContent).not.toContain("Leave both empty");
    const statusBadges = Array.from(container.querySelectorAll(".rt-status")).map((el) =>
      el.textContent?.trim(),
    );
    expect(statusBadges.every((text) => text === "Differs")).toBe(true);
    expect(
      Array.from(container.querySelectorAll(".rt-xero-result-plain")).map((el) =>
        el.textContent?.trim(),
      ),
    ).toContain("Matches");
    expect(
      screen.getByRole("link", { name: "Open Things to check" }).classList.contains("rt-button"),
    ).toBe(true);
    expect(
      screen.getByRole("link", { name: "Open the Xero import" }).classList.contains("rt-button"),
    ).toBe(true);
    expect(container.querySelector(".rt-xero-status")).toBeNull();
  });

  test("GapsScreen avoids double formatInstant and omits empty status spacer", () => {
    const { container } = wrap(() => <GapsScreen {...gapsProps} />);

    expect(container.textContent).toContain("Opened by you,");
    expect(container.textContent).toContain("Checked by you,");
    expect(container.querySelector("form.rt-xero-add p[role='status']")).toBeNull();
  });

  test("XeroScreen has zero middots, uses As of, omits Certain badge, uses button Compare link, and omits empty status spacers", () => {
    const { container } = wrap(() => <XeroScreen {...xeroProps} />);

    expect(container.textContent).not.toContain("·");
    expect(container.textContent).not.toMatch(/\bas at\b/i);
    // An answered row says only that it is the person's choice: no badge, and no second word for it.
    expect(
      Array.from(container.querySelectorAll(".rt-xero-how")).map((el) => el.textContent?.trim()),
    ).toContain("Your choice");
    expect(container.querySelectorAll(".rt-xero-confidence")).toHaveLength(0);
    expect(
      Array.from(container.querySelectorAll(".rt-status")).map((el) => el.textContent?.trim()),
    ).not.toContain("Certain");
    expect(
      screen.getByRole("link", { name: "Compare with Xero" }).classList.contains("rt-button"),
    ).toBe(true);
    expect(container.querySelector(".rt-xero-status")).toBeNull();
  });

  test("OpeningScreen renders NextSteps links as button-styled links", () => {
    wrap(() => <OpeningScreen {...openingProps} />);

    const importLink = screen.getByRole("link", { name: "Import your bank and card statements" });
    expect(importLink.classList.contains("rt-button")).toBe(true);
  });
});
