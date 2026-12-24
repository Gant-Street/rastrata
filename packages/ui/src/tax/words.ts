import { formatTaxLineId } from "../chart/chart-logic";
import { formatDate } from "../format";
/** The words the tax components use, in one place. Rastrata books and reports: nothing here gives tax
 * advice, files a return or says what anyone owes. A component never writes its own sentence about the
 * law; it shows the service's own text (which carries its sources) or one of these. A page says the least
 * that lets a person act: what a tool is, in one sentence under its title, and the rest is in Help. */

export const words = {
  title: "Taxes",
  /** The one sentence under each tool's title: what the tool is. */
  describe: {
    worksheet: "Your books arranged by the lines of your return, for whoever prepares it.",
    vendors: "Who was paid how much from the accounts that hold contractor payments.",
    sales: "What your books recorded as sales tax, by period.",
    export: "One zip with what your accountant asks for at year end.",
  },

  // The year and shared tax navigation
  yearLabel: "Tax year",
  tabsLabel: "Tax pages",
  tabWorksheet: "Worksheet",
  tabVendors: "1099 vendors",
  tabSales: "Sales tax",
  tabExport: "For your accountant",
  /** Each tool is a page of its own under Reports, named as the list of reports names it. */
  pageWorksheet: "Tax worksheet",
  pageVendors: "1099 vendors",
  pageSales: "Sales tax",
  pageExport: "For your accountant",
  /** The one menu of downloads in the row of choices. */
  exportMenu: "Export",
  backToReports: "Reports",
  loading: "Reading the books",
  failed: "This could not be read.",
  retry: "Try again",
  noBook: "No book is connected.",
  noBookTitle: "Set up your business first",
  noBookBody: "Add your business, and its tax figures show up here.",
  noBookLink: "Go to Home",
  /** A year the books do not cover is a fact about the books, said in one sentence with one way forward. */
  calendarStarts: (year: number) => `Your books start in ${year}.`,
  calendarStartsOn: (day: string) => `Your books start on ${day}.`,
  calendarNothingYet: (year: number) => `Nothing is recorded in ${year} yet.`,
  calendarOutside: (year: number | undefined) =>
    year === undefined ? "Your books do not cover this year." : `Your books do not cover ${year}.`,
  calendarShow: (year: number) => `Show ${year}`,
  /** When the year to show cannot be named: the service chooses the latest year the books cover. */
  calendarChoose: "Show the latest year",
  chooseAnotherYear: "Choose another year",
  yearUnsupported: "Rastrata cannot prepare taxes for this year yet. Choose another year.",
  checksStale:
    "The checks could not be read again, so what is listed is from the last time they were read.",

  // The checks. A check is one of three kinds, and the kind says what it asks of the person: orange when
  // acting would change the figures on the page, grey for good practice, and a plain note for a fact about
  // the figures that nobody can act on.
  checksRegion: "Checks on these figures",
  checksLoading: "Checking the books",
  checksFailed: "The checks could not be read.",
  checksNotCurrent: "Not current",
  notesLabel: "About these figures",
  /** Said only when every check is done. */
  readyFor: (year: number) => `Ready for ${year}`,
  /** Nothing needs the person, and some checks are still open: how many are done, in ink. */
  checksDone: (done: number, total: number, year: number) =>
    `${year} so far: ${done} of ${total} ${total === 1 ? "check" : "checks"} done`,
  itemsToReview: (count: number) =>
    count === 1 ? "1 thing needs you" : `${count} things need you`,
  checklist: "Checklist",
  checklistCount: (done: number, total: number) => `Checklist: ${done} of ${total} done`,
  checklistTitle: "Before you file",
  checkDone: "Done",
  checkNotYet: "Not yet",
  checkUnknown: "Could not be checked",
  // What each check is called, in the words the rest of the app uses.
  checkTitles: {
    periods: "Months closed",
    inbox: "Transactions waiting for review",
    reconcile: "Accounts reconciled",
    unmapped: "Accounts with no tax line",
    vendors: "1099 vendors",
    sales: "Sales tax",
    draft: "The form is an early release",
    books_start: "The books start part-way through the year",
    year_not_ended: "The year is not over",
  } as Readonly<Record<string, string>>,
  // What the check about the transactions waiting for review says, from its count.
  inboxWaiting: (count: number, year: number) =>
    count === 1
      ? `1 transaction dated in ${year} is waiting for review, so it is not in these figures.`
      : `${count} transactions dated in ${year} are waiting for review, so they are not in these figures.`,
  inboxClear: (year: number) => `Nothing dated in ${year} is waiting for review.`,
  inboxUnknown: (year: number) =>
    `The transactions waiting for review could not be read, so it is not known whether any dated in ${year} are still waiting.`,
  // What each link names: the thing it fixes, never "fix it".
  fixClose: "Close the books",
  fixReview: (count: number | undefined) =>
    count === undefined
      ? "Review the transactions"
      : count === 1
        ? "Review 1 transaction"
        : `Review ${count} transactions`,
  fixReconcile: (count: number | undefined) =>
    count === undefined || count === 1 ? "Reconcile the account" : `Reconcile ${count} accounts`,
  fixTaxLines: (_count: number | undefined) => "Choose tax lines",
  fixMarkVendorAccounts: "Mark the accounts that hold contractor payments",
  fixVendors: "Decide on the 1099 vendors",
  fixTagSalesTax: "Tag the sales tax account",
  fixSalesTax: "Look at the sales tax figures",
  fixOther: (title: string) => `Open ${title.toLowerCase()}`,

  // The worksheet
  noWorksheetTitle: (form: string) => `There is no worksheet for ${form}`,
  noWorksheetLink: "Get the CPA packet",
  worksheetTitle: (form: string, year: number) => `${form}, ${year}`,
  formLabel: "Form",
  formScheduleC: "Schedule C (sole proprietor)",
  form1120S: "Form 1120-S (S corporation)",
  form1065: "Form 1065 (partnership)",
  mealsLabel: "Business meals taken",
  mealsHint:
    "The IRS instructions give 50% in most cases and 80% under the Department of Transportation's hours-of-service limits.",
  meals50: "50% (most cases)",
  meals80: "80% (hours-of-service limits)",
  columnLine: "Line",
  columnBooked: "As booked",
  columnForm: "On the form",
  columnAmount: "Amount",
  tableScroll: (caption: string) => `${caption}. Scrolls sideways on a narrow screen.`,
  accountsCount: (count: number) => (count === 1 ? "1 account" : `${count} accounts`),
  accountsShow: (label: string) => `Show the accounts behind ${label}`,
  accountsHide: (label: string) => `Hide the accounts behind ${label}`,
  accountActivity: (code: string, name: string) => `activity for ${code} ${name}`,
  notTracked: "Not tracked",
  netLine: "Net",
  /** The three figures over the worksheet. */
  summaryLabel: "The year at a glance",
  kpiIncome: "Gross income",
  kpiExpenses: "Total expenses",
  kpiNetProfit: "Net profit",
  kpiNetLoss: "Net loss",
  kpiLine: (number: string) => `Line ${number}`,
  showEmpty: (count: number) => `Show empty form lines (${count})`,
  draftCaption: "Early-release draft",
  formSources: "Form sources",
  notesTip: "Notes and sources",
  mealsTaken: (percent: number, removed: string) =>
    `${percent}% taken. ${removed} of the booked cost is left off the form; the books keep the full cost.`,
  unmappedTitle: "Accounts on another form",
  unmappedColumnAccount: "Account",
  unmappedColumnAmount: "Amount",
  unmappedColumnLine: "Line",
  /** Accounts with activity and no line from this form, while they wait for one. */
  needsLineTitle: (count: number) =>
    count === 1 ? "1 account needs a tax line" : `${count} accounts need a tax line`,
  needsLineLead: "Their amounts show on the worksheet once each has a tax line.",
  needsLineColumn: "Tax line",
  lineFor: (code: string, name: string) => `Tax line for ${code} ${name}`,
  choosePlaceholder: "Choose a tax line",
  saveLines: (count: number) =>
    count === 0 ? "Save tax lines" : count === 1 ? "Save 1 tax line" : `Save ${count} tax lines`,
  savingLines: "Saving…",
  saveLinesFailed: "The tax lines could not be saved. Nothing was changed.",
  saveLinesUncertain: "We could not confirm whether the tax lines saved.",
  saveLinesAgain: "Save again to check. Nothing is saved twice.",
  chooseTaxLines: "Choose tax lines",
  savedLines: (count: number) => (count === 1 ? "Saved 1 tax line." : `Saved ${count} tax lines.`),
  reasonNoLine: "It has no tax line.",
  reasonOtherForm: (line: string) =>
    `It is assigned to ${formatTaxLineId(line)}, a line on another form.`,
  reasonNotThisYear: (line: string) =>
    `${formatTaxLineId(line)} is not a line on this year's form.`,
  reasonRole: (line: string) => `${formatTaxLineId(line)} does not take this kind of account.`,
  reconciliationTitle: "Ties to the profit and loss",
  reconciliationNet: "Net income per the profit and loss, same dates",
  sourceRead: (title: string, on: string | undefined) =>
    on ? `${title}, read on ${formatDate(on)}` : title,
  exportWorksheet: "Worksheet (CSV)",
  exportAccounts: "Accounts (CSV)",
  exportPostings: "Postings (CSV)",
  exporting: "Preparing the file…",
  exported: (name: string) => `Saved ${name}.`,
  exportFailed: "The file could not be made.",

  // Export for the CPA
  packBuilt: (files: string) =>
    `${files} ${files === "1" ? "file" : "files"}, all from one version of your books.`,
  packFileColumn: "File",
  packWhatColumn: "What it is",
  packSizeColumn: "Size",
  packFinalTitle: "How final it is",
  packStale: "The books have changed since this was built. Download it again.",
  packSaved: (name: string) => `Saved ${name}.`,
  packFailed: "The pack could not be built.",
  cpaPacketDownload: "Download the zip",
  cpaPacketBuilding: "Building the zip…",
  cpaPacketFailed: "The zip could not be built.",
  otherExports: "Other exports",
  exportYearEnd: "Year-end summary only (zip)",
  exportAccountant: "Workpapers only (zip)",
  exportTemplate: "Adjusting entries template (CSV)",
  exportFilesTitle: (name: string) => `In ${name}`,

  // 1099 vendors
  vendorsTitle: "1099 vendors",
  summaryVendors: "1099 summary",
  thresholdCell: "Reporting threshold",
  thresholdTip: "Where the threshold comes from",
  trackedCell: "Tracked accounts",
  trackedNone: "None selected",
  chooseAccounts: "Choose accounts",
  attentionCell: "Needs attention",
  attentionVendors: (count: number) => (count === 1 ? "1 vendor" : `${count} vendors`),
  allSet: "All set",
  nothingToReview: "No vendor needs you",
  pickerTitle: "Accounts that hold contractor payments",
  pickerSearch: "Search accounts",
  pickerPlaceholder: "Search by name or code",
  pickerNone: "No account matches.",
  pickerDone: "Done",
  pickerSuggested: "Suggested and in use",
  pickerOther: "Other accounts",
  accountsNone: "This book has no expense accounts yet.",
  accountsMarkError: "The accounts could not be changed. Nothing was changed.",
  vendorsList: "Vendors",
  workspaceLabel: "Vendors and payees",
  vendorsTab: (count: number) => `Vendors (${count})`,
  payeesTab: (count: number) => `Unassigned payees (${count})`,
  vendorsEmptyTitle: "No 1099 vendors yet",
  vendorsEmpty: "Choose the accounts that hold contractor payments, or add a vendor.",
  vendorColumn: "Vendor",
  vendorReporting: "1099",
  vendorW9: "W-9",
  vendorCounted: "Counted",
  vendorCard: "By card or app",
  vendorOther: "Other",
  vendorAttention: "Needs",
  vendorAdd: "Add a vendor",
  vendorEdit: (name: string) => `Edit ${name}`,
  /** A vendor is a payee: Money by payee shows every transaction it was paid, under the same name. */
  vendorPayeeLink: "Money by payee",
  vendorPayeeLinkFor: (name: string) => `See ${name} in Money by payee`,
  reportingYes: "Needs a 1099",
  reportingNo: "No 1099",
  reportingUndecided: "Not decided",
  w9NotRequested: "Not requested",
  w9Requested: "Requested",
  w9Received: "Received",
  attentionUndecided: "Decide whether it needs a 1099",
  attentionW9: "No W-9 on file",
  attentionMethod: "Payment method not confirmed",
  attentionOwed: "Bills not counted",
  /** The W-9 in the grey line under a vendor's name on a phone. */
  w9Line: (state: "not_requested" | "requested" | "received", on: string | undefined) =>
    state === "received"
      ? on
        ? `W-9 received ${on}`
        : "W-9 received"
      : state === "requested"
        ? "W-9 requested"
        : "W-9 not requested",
  atOrOver: "At or over the threshold",
  underThreshold: "Under the threshold",
  payeeColumn: "Payee",
  payeePayments: "Payments",
  payeeDates: "Dates",
  payeeAmbiguous: "Matches more than one vendor, so it is given to none",
  payeeMakeVendor: (payee: string) => `Add a vendor: ${payee}`,
  /** A payee's payments and dates, in the grey line under its name on a phone. */
  payeeLine: (count: number, shown: string, dates: string) =>
    `${shown} ${count === 1 ? "payment" : "payments"}, ${dates}`,
  /** What the marked accounts paid, said once under the list; an amount that is nothing is not said. */
  totalsLine: (counted: string, card: string | null, other: string | null) =>
    [
      `Counted ${counted}.`,
      card ? `Card and app payments of ${card} are reported by the processor.` : "",
      other ? `Other payments of ${other} are left out.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  exportVendors: "Vendor list (CSV)",
  exportPayments: "Payments (CSV)",

  // The vendor form
  formVendorNew: "Add a vendor",
  formVendorEdit: "Edit a vendor",
  formName: "Name",
  formPayees: "Bank names",
  formPayeesHint: "One per line, as it shows on your statement.",
  formReporting: "Does it need a 1099?",
  formReason: "Why not",
  formW9: "W-9",
  formW9On: "W-9 date",
  formClassification: "Tax classification on the W-9",
  formClassificationNone: "Not recorded",
  formPaidBy: "How it is paid",
  formNotes: "Notes",
  formNotesHint: "",
  formTabsLabel: "Vendor details",
  formTabDetails: "Details",
  formTabFiling: "Filing",
  formLegalName: "Legal name",
  formLegalNameHint: "Legal name on the W-9, if different from the display name.",
  formEmail: "Email",
  formEmailBad: "Enter a valid email address, or leave it blank.",
  formTinStatus: "TIN status",
  formTinStatusHint: "Status only. Never enter a taxpayer identification number.",
  tinNotCollected: "Not collected",
  tinOnFile: "On file (off-platform)",
  tinVerified: "Verified",
  formAddressLine1: "Street address",
  formAddressLine2: "Suite or unit",
  formAddressCity: "City",
  formAddressState: "State",
  formAddressPostal: "ZIP code",
  formSave: "Save",
  formSaving: "Saving…",
  formCancel: "Cancel",
  formHistory: "History",
  /** One sentence for each saved version of a vendor, in its History tab. */
  historyAdded: (name: string) => `${name} was added.`,
  historyChanged: (name: string) => `${name} was changed.`,
  historyParts: {
    name: "The name",
    payees: "The bank names",
    reporting: "The 1099 choice",
    w9: "The W-9",
    filing: "The filing details",
    notes: "The note",
  } as const,
  /** What changed in a version: "The W-9 was changed.", "The 1099 choice and the W-9 were changed." */
  historyWhat: (parts: readonly string[], plural: boolean) => {
    const [first, ...rest] = parts;
    const lower = rest.map((part) => part.charAt(0).toLowerCase() + part.slice(1));
    const list =
      lower.length === 0
        ? (first ?? "")
        : `${[first, ...lower.slice(0, -1)].join(", ")} and ${lower[lower.length - 1]}`;
    return `${list} ${plural || parts.length > 1 ? "were" : "was"} changed.`;
  },
  formSaved: (name: string) => `Saved ${name}.`,
  formUncertain: "We could not confirm whether this vendor saved. Save again to check.",
  formFailed: "The vendor could not be saved. Nothing was changed.",
  formNameRequired: "Give the vendor a name.",
  formPayeeShort: "Each bank name needs at least three characters.",
  formReasonRequired: "Say why it does not need a 1099.",
  formW9OnBad: "Enter a valid date, or leave it empty.",
  formDialogClose: "Close",
  reasonCorporation: "A corporation (but not for legal services or medical payments)",
  reasonEmployee: "An employee",
  reasonPersonal: "Personal, not for the business",
  reasonMerchandise: "Merchandise, freight, storage or similar",
  reasonExempt: "A tax-exempt organization or government",
  reasonCard: "Paid by card or payment app",
  reasonOther: "Other",
  classificationIndividual: "Individual or sole proprietor",
  classificationC: "C corporation",
  classificationS: "S corporation",
  classificationPartnership: "Partnership",
  classificationTrust: "Trust or estate",
  classificationLlcC: "LLC taxed as a C corporation",
  classificationLlcS: "LLC taxed as an S corporation",
  classificationLlcP: "LLC taxed as a partnership",
  classificationOther: "Other",
  paidByUnknown: "Not confirmed",
  paidByBank: "Bank transfer, check or cash",
  paidByCard: "Card or payment app",

  // Sales tax
  salesTitle: "Sales tax",
  salesPeriodLabel: "Periods",
  periodMonth: "Months",
  periodQuarter: "Quarters",
  periodYear: "Year",
  salesColumnPeriod: "Period",
  salesColumnOpening: "Opening",
  salesColumnCollected: "Collected",
  salesColumnRemitted: "Paid or returned",
  salesColumnClosing: "Closing",
  salesColumnStripeBooked: "From Stripe payouts",
  salesColumnStripeReported: "Stripe reported",
  salesColumnDifference: "Difference",
  salesTotalRow: "Whole range",
  salesNoAccountTitle: "No sales tax account yet",
  salesNoAccount:
    "If you collect sales tax, add or connect a sales tax liability account to track it here.",
  salesCandidates: "Could be your sales tax account",
  chooseSalesAccount: "Choose your sales tax account",
  salesCandidateSuggested: "Its name says sales tax",
  /** The way to the entries behind a period where Stripe and the account differ. */
  salesOpenPeriod: (period: string) => `Open ${period} in the account`,
  salesStripeSummary: (payouts: number) =>
    payouts === 1
      ? "1 Stripe payout booked in the range."
      : `${payouts} Stripe payouts booked in the range.`,
  salesStripeNotRead:
    "The transactions waiting for review could not be read, so Stripe's figures are not compared.",
  salesStripeTaxNotReported: (count: number) =>
    count === 1
      ? "Stripe gave no tax figure for 1 charge, as of today."
      : `Stripe gave no tax figure for ${count} charges, as of today.`,
  salesActivity: (code: string, name: string) => `activity for ${code} ${name}`,
  exportSales: "Summary (CSV)",
  exportSalesPostings: "Postings (CSV)",
  salesAccounts: "The account",

  // The accountant's adjusting entries coming back
  accountantBringTitle: "Import adjusting entries",
  fileLabel: "Adjusting entries file (CSV)",
  fileHint:
    "One row for each line of an entry, with account codes from your chart of accounts. The sample file shows the columns and how to write each date.",
  /** The empty file with its columns, beside the button that chooses one. */
  fileSample: "Download a sample file",
  fileChoose: "Choose a file",
  fileCheck: "Check the file",
  fileChecking: "Checking the file…",
  fileTooLarge: "This file is too large to import. Split it into several files.",
  fileUnreadable: "The file could not be read.",
  previewTitle: "What importing would do",
  previewCounts: (entries: number, lines: number) =>
    `${entries === 1 ? "1 entry" : `${entries} entries`}, ${lines === 1 ? "1 line" : `${lines} lines`}.`,
  previewNew: (count: number) => `${count} new`,
  previewAlready: (count: number) => `${count} already imported`,
  previewConflict: (count: number) => `${count} in conflict`,
  previewInvalid: (count: number) => `${count} with a problem`,
  previewNothingNew:
    "Everything in this file was imported before, so there is nothing new to import.",
  previewBlocked: "Fix these rows to import. We import all the entries or none.",
  statusNew: "New",
  statusAlready: "Already imported",
  statusConflict: "In conflict",
  statusInvalid: "Has a problem",
  entryColumn: "Entry",
  entryDate: "Date",
  entryNarration: "Description",
  entryStatus: "Status",
  lineAccount: "Account",
  lineDebit: "Debit",
  lineCredit: "Credit",
  problemWhere: (
    row: number | null | undefined,
    entry: string | null | undefined,
    column: string | null | undefined,
  ) =>
    [row != null ? `Row ${row}` : "", entry ? `entry ${entry}` : "", column ?? ""]
      .filter(Boolean)
      .join(", ") || "The file",
  problemError: "Problem",
  problemWarning: "Warning",
  importButton: (count: number) =>
    count === 1 ? "Import 1 entry as a draft" : `Import ${count} entries as drafts`,
  importing: "Importing…",
  imported: (count: number) => (count === 1 ? "1 draft was saved." : `${count} drafts were saved.`),
  importedNext: "Read each draft, then post it or discard it. Nothing has been posted.",
  openJournal: "Open Transactions",
  importStale: "The file or the book changed since it was checked. Check the file again.",
  importFailed: "The entries could not be imported. Nothing was changed.",
  importUncertain:
    "We could not confirm whether the import finished. Check its status before starting another.",
  importUncertainTitle: "An import was interrupted",
  importUncertainBody:
    "We could not confirm whether the drafts were saved. Check its status before starting another import; nothing will be imported twice.",
  importResume: "Check status",
  draftLink: (entry: string) => `Draft for ${entry}`,
} as const;

export const reasonText = (
  reason: "no_tax_line" | "other_form" | "not_on_this_year" | "role_not_accepted",
  taxLine: string | null,
): string => {
  const line = taxLine ?? "a tax line";
  switch (reason) {
    case "no_tax_line":
      return words.reasonNoLine;
    case "other_form":
      return words.reasonOtherForm(line);
    case "not_on_this_year":
      return words.reasonNotThisYear(line);
    default:
      return words.reasonRole(line);
  }
};
