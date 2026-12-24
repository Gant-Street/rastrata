import { formatCount, formatDate } from "../format";
/** Every word the statements components say. Plain and specific: no marketing tone, no claim the
 * product cannot back. Text from a bank file is never in here; it is data and is always shown as
 * plain text by the component that shows it. */
export const words = {
  title: "Import statement",
  /** The one sentence of the page, while no file has been chosen. */
  intro: "Download activity from your bank or card issuer. You can drop several months at once.",
  back: "Transactions",

  accountTitle: "Which account is this for?",
  accountLabel: "Account",
  /** The books have no bank or card account yet: the picker's "New account…" makes the first. */
  firstAccountHint: "Your first import makes the account.",
  noAccountsTitle: "No bank or card account yet",
  noAccounts: "The first statement an owner or an administrator imports makes it.",
  accountsFailed: "Your accounts could not be loaded. Try again.",

  fileTitle: "Choose the file",
  dropTitle: "Upload a statement file",
  dropAction: "Click to upload",
  dropRest: "or drag and drop a file",
  dropRestMultiple: "or drag and drop files",
  dropFormats: "CSV, XLSX, OFX, QFX, or QBO (up to 16 MB)",
  dropOr: "or",
  choose: "Choose a file",
  replaceFile: "Replace",
  dropActive: "Drop to upload",
  dropLabel: "Statement file",
  dropOne: "Drop one file at a time.",
  tooLarge: "That file is larger than 16 MB. Download a shorter date range and import it in parts.",
  empty: "That file is empty.",
  notStatement: (kind: string) =>
    `That looks like ${kind}, which cannot be imported. Download the statement as CSV, XLSX, OFX, QFX or QBO from your bank or card issuer instead.`,
  queueStatus: (current: number, total: number, remaining: number) =>
    `Statement ${current} of ${total} (${remaining} more waiting).`,
  nextQueued: (remaining: number) =>
    remaining === 1 ? "Next statement (1 left)" : `Next statement (${remaining} left)`,
  skipQueued: "Skip this file",
  clearQueue: "Clear remaining",
  readOnlyTitle: "Your books are view-only",
  readOnlyBody: "You can still view past imports and export your books.",
  uploading: (name: string) => `Uploading ${name}…`,
  reading: (name: string) => `Reading ${name}…`,
  uploaded: (name: string, size: string) => `${name} (${size})`,
  uploadFailed: "The file could not be uploaded. Try again.",
  needAccountFirst: "Choose the account first.",

  checkTitle: "Check what was found",
  /** Between the file's name and the account it is for. */
  into: "into",
  /** What was found, in one sentence made of the file's own figures. */
  found: (found: {
    fresh: number;
    already: number;
    keptOut: number;
    leftOut: number;
    range: string;
    endsAt: string;
  }) =>
    [
      found.fresh === 0
        ? "Every transaction in this file was already imported."
        : `${found.fresh} new ${found.fresh === 1 ? "transaction" : "transactions"}${found.range ? `, ${found.range}` : ""}.`,
      found.fresh > 0 && found.already > 0 ? `${found.already} already imported.` : "",
      found.keptOut > 0 ? `${found.keptOut} skipped.` : "",
      found.leftOut > 0 ? `${found.leftOut} ${found.leftOut === 1 ? "row" : "rows"} left out.` : "",
      found.endsAt ? `The statement ends at ${found.endsAt}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  /** The button, and the title of the sheet it opens, with how the file was read, its columns and the rarer
   * options. A file with no columns of its own (OFX) has only the options. */
  optionsButton: (csv: boolean) => (csv ? "Columns and options" : "Import options"),
  closeOptions: "Close",
  /** The button along the bottom of the columns and options: every choice is used as it is made. */
  optionsDone: "Done",
  /** The balance check in one line, under what was found, which says where the statement ends: what the books will
   * show with this file's transactions, so the two figures can be read side by side. */
  balanceAgrees: "With these transactions, your books will match the statement.",
  balanceOff: (books: string) => `With these transactions, your books will show ${books}.`,
  /** The service's hint that says again what the lead already says of a file with nothing new. */
  alreadyAllHint: "Every transaction in this file was already imported.",
  readAs: "How the file was read",
  totals: "In this file",
  presetNote: (name: string) => `Read as the ${name} layout.`,
  profileNote: (name: string) => `Read with your saved profile “${name}”.`,
  detectedNote: "The columns were chosen from the file's header.",
  mappingNote: "Read with the columns you chose.",
  ofxNote: (institution: string, version: string) =>
    `Read as an OFX file${institution ? ` from ${institution}` : ""} (OFX ${version}).`,
  noneNote: "Choose which column holds the date, the amount and the description.",
  accountsInFile: "This file holds more than one account. Choose the one to import.",
  fileAccount: "Account in the file",
  refreshing: "Updating the preview…",
  previewFailed: "The file could not be read.",
  /** Why a preview could not be had, by the service's code (statements/failure.ts). A code not here is
   * said with the words every screen shares. */
  previewProblems: {
    upload_not_found: "It is no longer stored. Upload it again.",
    media_type_unsupported:
      "Rastrata reads CSV, OFX, QFX, QBO and Excel files. Upload one of those.",
    request_too_large: "It is too large to read. Split it into smaller files.",
    invalid_mapping: "The columns you chose do not fit together. Check them and try again.",
    unknown_preset: "That bank layout is not known. Choose another one.",
    profile_not_found: "Those saved choices are gone. Choose the columns again.",
    account_not_found: "That account is not in your books. Choose another one.",
    account_not_importable: "A statement goes into a bank or card account. Choose one of those.",
    account_closed: "That account is closed. Choose an open one.",
  } as Record<string, string>,
  previewAgain: "Try again",
  stale: "This preview is out of date. Updating…",

  newLines: "New transactions",
  alreadyImported: "Already imported",
  keptOut: "Skipped",
  rowsLeftOut: "Rows left out",
  moneyIn: "Money in",
  moneyOut: "Money out",
  net: "Net",
  dateRange: "Dates",
  to: "to",
  linesInFile: (count: number) =>
    `${count} ${count === 1 ? "transaction" : "transactions"} in this file`,
  inCount: (count: number) => `${count} ${count === 1 ? "transaction" : "transactions"}`,

  balanceTitle: "Statement balance",
  balanceReported: (date: string) => `Balance on ${formatDate(date)}`,
  balanceBooks: "Your books show",
  balanceWaiting: "Waiting for review",
  balanceKept: "Skipped",
  balanceDifference: "Difference",
  balanceDiffers: "Until your opening balance is entered, a difference of that size is expected.",
  balanceUnmapped:
    "Nothing is compared with your books until the account in the file is matched to one of yours.",
  balanceNone: "This file does not state a balance, so nothing could be compared.",
  balanceCard: "A card that owes money has a negative balance here.",

  /** The heading over each kind of problem, with how many the file has: "2 errors", "1 warning", "5 notes". */
  severityCount: (severity: "error" | "warning" | "info", count: number) => {
    const noun = severity === "error" ? "error" : severity === "warning" ? "warning" : "note";
    return `${count} ${count === 1 ? noun : `${noun}s`}`;
  },
  row: (row: number) => `Row ${row}`,
  showAll: (count: number) => `Show all ${count} problems`,
  showAllNotes: (count: number) => `Show all ${count} notes`,
  showFewer: "Show fewer",
  problemsLabel: "Problems found in the file",
  /** A list of notes only: nothing is wrong, so nothing is called a problem. */
  notesLabel: "Notes on the file",

  hints: "Things to check",

  presetTitle: "Bank or card layout",
  presetAuto: "Work it out from the file",
  presetMine: "The columns you chose",
  presetBanks: "Bank accounts",
  presetCards: "Credit cards",
  presetOption: (name: string, _verified: boolean) => name,
  presetExpects: (summary: string) => `This layout expects: ${summary}.`,
  dateColumn: "Date column",
  dateOrder: "Date order",
  dateOrderAuto: "Work it out from the dates",
  dateOrderMdy: "Month/day/year (03/25/2026)",
  dateOrderDmy: "Day/month/year (25/03/2026)",
  dateOrderYmd: "Year-month-day (2026-03-25)",
  /** The two orders a date like 03/04/2026 can be read in, said with a date from the file. */
  monthFirst: (sample: string, read: string) => `Month first: ${sample} is ${read}`,
  dayFirst: (sample: string, read: string) => `Day first: ${sample} is ${read}`,
  chooseDateOrder: "Choose the date order",
  /** Under Date order, when the dates in the file fit both orders. */
  dateOrderNeeded: "Every date in this file fits both orders. Choose the one your bank uses.",
  /** The service's words for a file whose dates cannot say their own order: the field that fixes it says so. */
  ambiguousDates: "Every date in this file could be month/day/year or day/month/year",
  mixedDates: "The dates in this file are written in more than one order",
  /** The service's hint for a card whose charges are written as positive numbers, which a button fixes. */
  flippedSigns: "Most of these look like charges written as positive numbers.",
  flipSigns: "Flip the signs",
  /** The columns every file needs, then the ones it may have, folded. */
  requiredColumns: "Date, amount and description",
  firstRows: "The first rows, as they are read now",
  colDate: "Date",
  colDescription: "Description",
  colAmount: "Amount",
  amountStyle: "How are the amounts written?",
  amountSigned: "One column, negative for money out",
  amountSplit: "Two columns: money out and money in",
  amountDirection: "Amount, plus a debit/credit column",
  amountColumn: "Amount column",
  debitColumn: "Money out column",
  creditColumn: "Money in column",
  directionColumn: "Debit or credit column",
  outValues: "Values that mean money out",
  inValues: "Values that mean money in",
  outValuesHint: "Separate with commas, for example Debit, DR.",
  inValuesHint: "Separate with commas, for example Credit, CR.",
  flip: "Flip the sign of every amount",
  flipHint: "For a card issuer that shows charges as positive numbers.",
  descriptionColumn: "Description column",
  descriptionExtra: "Second description column (optional)",
  referenceColumn: "Reference or check number column (optional)",
  balanceColumn: "Running balance column (optional)",
  none: "None",
  headerRow: "Header row",
  headerRowHint: "The row number that holds the column names. 0 means the file has none.",
  decimalComma: "Amounts use a decimal comma (1.234,56)",
  delimiter: "Column separator",
  delimiterComma: "Comma",
  delimiterSemicolon: "Semicolon",
  delimiterTab: "Tab",
  delimiterPipe: "Pipe",
  chooseColumn: "Choose a column",
  stillToChoose: (parts: string) => `Still to choose: ${parts}.`,
  /** A column as the choice names it: its place, its header and, in brackets, its first value, "2. Posting Date
   * (02/27/2026)". */
  columnOption: (index: number, header: string, sample: string) =>
    `${index}. ${header || "(no header)"}${sample ? ` (${sample})` : ""}`,
  saveProfile: "Save these choices for this account",
  profileName: "Name for these choices",
  profileSaved: (name: string) => `Saved as “${name}”.`,
  profileFailed: "The choices could not be saved. Try again.",
  profileNeedsName: "Give these choices a name.",

  startOn: "Start date",
  startOnHint: "Transactions dated before this day are kept out.",
  catchUp: "Mark as already recorded",
  catchUpHint: "For months already entered by hand. Transactions will not wait for review.",
  moreOptions: "More options",
  moreOptionsHint: "Other columns, the sign of the amounts, the header row and the separator.",
  startOptions: "Start date and history",
  ignoreIds: "Allow duplicate bank IDs",
  ignoreIdsHint: "Use only if your bank reuses the same ID on different transactions.",
  flipBalance: "Flip the sign of the statement balance",
  flipBalanceHint: "Only for a card issuer that shows what you owe as a positive balance.",

  sample: "Transactions in this file",
  show: "Show",
  showAll_: "All transactions",
  showNew: "New transactions",
  showDuplicate: "Already imported",
  showOverlap: "Already imported, by date and amount",
  showExcluded: "Skipped",
  showProblems: "Transactions to look at",
  columnRow: "Row",
  columnDate: "Date",
  columnDescription: "Description",
  columnAmount: "Amount",
  columnStatus: "Status",
  statusDuplicate: "Already imported",
  statusOverlap: "Already imported",
  statusExcluded: "Skipped",
  statusInvalid: "Refused",
  noLinesFilter: "No transactions match this filter.",
  sampleScroll: "Transactions in this file, scroll horizontally on narrow screens",
  flagFormula: "Looks like a formula",
  flagControl: "Has control characters",
  flagDirection: "Has hidden characters",
  flagMarkup: "Looks like HTML",
  flagLink: "Has a script link",
  flagInstruction: "Reads like an instruction",
  flagLineBreak: "Has a line break",
  /** Under the first rows: how many more the file holds, and the button that lists them. */
  moreLines: (count: number) => `${count} more.`,
  showLines: (count: number) => `Show all ${count}`,

  importButton: (count: number) =>
    count === 0
      ? "Nothing new to import"
      : `Import ${count} ${count === 1 ? "transaction" : "transactions"}`,
  importing: "Importing…",
  skipRows: (count: number) =>
    `Leave out the ${count} ${count === 1 ? "row" : "rows"} that cannot be read and import the rest`,
  startOver: "Choose a different file",
  commitFailed: "The import did not go through. Nothing was imported.",

  resultTitle: (count: number) =>
    count === 0
      ? "Nothing new was imported"
      : `${count} ${count === 1 ? "transaction is" : "transactions are"} waiting for review`,
  openInbox: "Review transactions",
  importAnother: "Import another file",
  uncertainTitle: "Could not confirm your import",
  uncertainBody:
    "We could not confirm whether your import finished. Check its status before starting another.",
  resume: "Check status",
  resultCounts: "What the import did",

  historyTitle: "Recent imports",
  /** One import, in the sentence the feed says of it: "Imported 6 transactions from Chase1234_Activity.csv into
   * Chase Checking. 8 were already there." */
  historyEvent: (event: {
    fresh: number;
    file: string;
    account: string;
    already: number;
    skipped: number;
  }) => {
    const what =
      event.fresh === 0
        ? "Imported no new transactions"
        : `Imported ${event.fresh} ${event.fresh === 1 ? "transaction" : "transactions"}`;
    const was = (count: number) => (count === 1 ? "was" : "were");
    const rest = [
      event.already > 0 ? `${event.already} ${was(event.already)} already there` : "",
      event.skipped > 0 ? `${event.skipped} ${was(event.skipped)} skipped` : "",
    ]
      .filter(Boolean)
      .join(" and ");
    return `${what}${event.file ? ` from ${event.file}` : ""} into ${event.account}.${rest ? ` ${rest}.` : ""}`;
  },
  historyFailed: "The import history could not be loaded.",
  historyAgain: "Try again",
};

/** How many decimal places a figure has, said as a word up to nine: "1.005" has three. */
const PLACES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

/** A quoted figure is shown bare ("1.005"): it can hold nothing but digits and their marks. Any other
 * quoted text keeps its quotes, which the service put there to show it is the file's own. */
const bare = (quoted: string): string => {
  const inner = quoted.slice(1, -1);
  return /^[\d.,'()/$€£¥+\- ]+$/.test(inner) ? inner : quoted;
};

const fixIt = "Fix it in the file, or leave the row out.";

/** What the service says about a row of a statement, said plainly: what is wrong in the row and what to do,
 * once, in whole sentences. The service sends text only (no code), so its known sentences are matched here,
 * in one place; anything else keeps its words, made into whole sentences. "Row" is said once, by the label. */
export function rowProblem(message: string): string {
  const skipped = /^(?:Row|Transaction) skipped: (.+)$/.exec(message);
  if (skipped) {
    const reason = skipped[1] as string;
    const amount = /^the amount (".*") (.+)$/.exec(reason);
    if (amount) {
      const value = bare(amount[1] as string);
      const problem = amount[2] as string;
      if (problem.startsWith("has more than two decimal places")) {
        const places = /[.,](\d+)"$/.exec(amount[1] as string)?.[1]?.length ?? 0;
        return places > 2
          ? `${value} has ${PLACES[places] ?? places} decimal places. ${fixIt}`
          : `${value} has more than two decimal places. ${fixIt}`;
      }
      return `${value} ${problem}. ${fixIt}`;
    }
    const date = /^the date (".*") (is not a date in .+)$/.exec(reason);
    if (date) return `${bare(date[1] as string)} ${date[2]}. ${fixIt}`;
    if (/FITID is longer than/.test(reason))
      return "Its bank ID is longer than OFX allows, so it was left out.";
    return `${sentences(reason)} ${fixIt}`;
  }
  const cut =
    /^The (description|counterparty|reference) is longer than (\d+) characters and was cut/.exec(
      message,
    );
  if (cut) return `The ${cut[1]} was shortened to ${formatCount(Number(cut[2]))} characters.`;
  const flagged =
    /^The (description|counterparty|reference) (starts with a character a spreadsheet treats as a formula|contains control characters|contains text-direction or invisible characters|looks like HTML or script|contains a script or data link|reads like an instruction to an assistant|contains a line break)/.exec(
      message,
    );
  if (flagged) {
    const field = `The ${flagged[1]}`;
    switch (flagged[2]) {
      case "starts with a character a spreadsheet treats as a formula":
        return `${field} starts like a spreadsheet formula. It is kept as plain text.`;
      case "contains control characters":
        return `${field} has hidden control characters. It is kept as plain text.`;
      case "contains text-direction or invisible characters":
        return `${field} has invisible characters that can hide what it says.`;
      case "looks like HTML or script":
      case "contains a script or data link":
        return `${field} looks like web code. It is only shown as plain text.`;
      case "reads like an instruction to an assistant":
        return `${field} reads like an instruction to an AI assistant. Nothing in it is followed.`;
      default:
        return `${field} has a line break.`;
    }
  }
  return sentences(message);
}

/** Text joined with semicolons, made into whole sentences: "a; b" is "A. B." */
function sentences(text: string): string {
  return text
    .split(/;\s+/)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map((part) => {
      const first = part.charAt(0).toUpperCase() + part.slice(1);
      return /[.!?…]$/.test(first) ? first : `${first}.`;
    })
    .join(" ");
}
