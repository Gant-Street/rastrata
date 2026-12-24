import type { ToolMetadata } from "./types.ts";

/** MCP tool metadata for the schedules slice (prepaid expenses, depreciation, deferred revenue). */
export const schedulesTools: Readonly<Record<string, ToolMetadata>> = {
  "schedules.list": {
    name: "rastrata_list_schedules",
    title: "List monthly schedules",
    description:
      "List monthly allocation schedules (prepaid expenses, fixed-asset depreciation, and deferred revenue) with remaining balances, recognized totals, and installments due as of a date.",
  },
  "schedules.get": {
    name: "rastrata_get_schedule",
    title: "Inspect a monthly schedule",
    description:
      "Read one allocation schedule with its complete installment table (posted, due, upcoming, or superseded), linked journal entries, and revision history.",
  },
  "schedules.preview": {
    name: "rastrata_preview_schedule",
    title: "Preview a monthly schedule",
    description:
      "Preview exact cumulative penny-balanced monthly, quarterly, or annual installments before creating a schedule. Changes nothing.",
  },
  "schedules.create": {
    name: "rastrata_create_schedule",
    title: "Create a monthly schedule",
    description:
      "Create a verified allocation schedule for a prepaid expense, depreciable asset, or deferred revenue contract. allocationAccountId is always debited each period and contraAccountId is always credited each period: for prepaid or depreciation pass allocationAccountId=expense and contraAccountId=asset (prepaid asset or accumulated depreciation); for deferredRevenue pass allocationAccountId=liability (deferred/unearned revenue) and contraAccountId=income (revenue). Either link an existing posted entry (sourceJournalId) or supply sourceBasis and counterpartyAccountId to record the opening entry and schedule together. A linked entry must have put the amount into the account the schedule draws from (the prepaid account, an asset such as equipment, or the deferred revenue liability); spreading an expense, a transfer or a draw is refused, so recategorize an expense to the prepaid account first. `journal.get` returns `spread` when a line of an entry plainly fits.",
  },
  "schedules.recognize": {
    name: "rastrata_recognize_schedules",
    title: "Post due scheduled entries",
    description:
      "Post one scheduled installment or all due scheduled installments through a date into the ledger. Safe to repeat: installments already posted are never posted twice.",
  },
  "schedules.revise": {
    name: "rastrata_revise_schedule",
    title: "Revise or end a monthly schedule",
    description:
      "Revise a schedule's remaining end date or salvage value (estimateChange), record an impairment, or end it early on disposal or termination without altering closed months.",
  },
};
