import type { ToolMetadata } from "./types.ts";

/** MCP tool metadata for the operations the history slice owns, keyed by operation name. Written for a
 * model: what each tool does, what it cannot do, and what to read first. */
export const historyTools: Readonly<Record<string, ToolMetadata>> = {
  "history.status": {
    name: "rastrata_get_history_status",
    title: "Where bringing in past books stands",
    description:
      "Read where onboarding and full-history migration stand: whether the book is configured, when the books start, whether a Xero chart has been imported, the latest entry date, and each fiscal year with entries (entry count, open/closed status, and the latest recorded trial-balance tie-out). Read-only; works before setup. Start here when onboarding or resuming a migration.",
  },
  "history.preview": {
    name: "rastrata_preview_history",
    title: "Preview bringing in a journal file",
    description:
      "Read an uploaded journal file (CSV or Excel .xlsx workbook, such as Xero's Journal Report or QuickBooks's Journal) and say what importing it would do, changing nothing. Upload it first with the command line (`rastrata history preview FILE` uploads and previews; `--accept-suggestions` pre-fills exact/suggested account matches and new account roles) and pass its SHA-256 as `file`. Returns the entries and lines, the dates by fiscal year, how each account of the file maps to the book's accounts, every problem with its row number, and what the book already holds that the history would meet. An entry with a problem is never guessed at. The file is ready only when `ready` is true: nothing wrong, every account mapped (`{account, to}` posts to an existing book account by code; `{account, add}` adds a new account of that role, requiring configure permission), and no conflicting entries in those dates. History is brought in oldest year first.",
  },
  "history.tieOut": {
    name: "rastrata_tie_out_history",
    title: "Compare the book with the old books' trial balance",
    description:
      "Compare the book's balance of every account at a date with the trial balance the old system gave for that date, changing nothing. Accepts a CSV or Excel (.xlsx) export of the old trial balance (automatically preferring YTD Debit/YTD Credit over single-period Debit/Credit and stripping currency labels like `(USD)`). Upload it with the command line and pass its SHA-256 as `file`. Omit `asOf` to extract the date from the report's title lines (such as `As at 31 December 2025`). Returns each account with the file's balance, the book's and the difference, any unmapped accounts, and `tied`. Prove each imported year to $0.00 before closing it.",
  },
  "history.recordTieOut": {
    name: "rastrata_record_history_tie_out",
    title: "Verify and record a trial balance tie-out",
    description:
      "Run the exact same trial-balance comparison as rastrata_tie_out_history on an uploaded CSV or Excel (.xlsx) trial balance (with optional `asOf` auto-extracted from title lines) and save the verified result on the book so rastrata_get_history_status and Bring in history remember which years tied at $0.00. Does not post or modify any journal entries. Needs draft permission.",
  },
  "history.import": {
    name: "rastrata_import_history",
    title: "Post the next chunk of a journal file",
    description:
      "Post the next chunk (up to `limit` entries, 20 by default and 500 at most; a hosted book refuses a call that would store more than about a megabyte with `entry_too_large`, nothing of it posted, and then the call is made again with a smaller `limit`) of a journal file whose preview said `ready`, dated as they are in the file, each under an identity taken from the file and its entry number, so a call sent again, or the same file imported again, posts nothing twice. The books begin on the first day of the file. Call it again with the same input until `remaining` is 0 and `done` is true; it stops at the first entry the book refuses and `failed` says which, with everything before it posted. Needs post permission (and configure permission when `map` adds accounts). Send the same `map` as the preview; the first call adds any new accounts and never duplicates them. Afterwards verify each year end with `rastrata_record_history_tie_out`, then close each tied year with `rastrata_prepare_year_end`. If the reply is lost, call again with the same operationId.",
    destructive: true,
  },
};
