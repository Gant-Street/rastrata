import {
  array,
  date,
  id,
  money,
  nullable,
  object,
  operation,
  ref,
  role,
  signedMoney,
  text,
  type Schema,
} from "../../schema-kit.ts";
import type { SliceSchema } from "../types.ts";

const count: Schema = { type: "integer", minimum: 0 };
const ordinal: Schema = { type: "integer", minimum: 1, maximum: 1200 };
const oneOf = (...values: string[]): Schema => ({ type: "string", enum: values });
const nonEmptyText = (maxLength: number): Schema => ({
  ...text(maxLength),
  minLength: 1,
  pattern: "\\S",
});

const definitions: Readonly<Record<string, Schema>> = {
  ScheduleKind: oneOf("prepaid", "depreciation", "deferredRevenue"),
  ScheduleFrequency: oneOf("monthly", "quarterly", "annual"),
  ScheduleMethod: oneOf("straightLine", "decliningBalance"),
  ScheduleStatus: oneOf("active", "completed", "revised", "terminated", "disposed"),
  ScheduleStatusFilter: oneOf("active", "completed", "revised", "all"),
  ScheduleInstallmentStatus: oneOf("posted", "due", "upcoming", "superseded"),
  ScheduleRevisionKind: oneOf("estimateChange", "impairment", "disposal", "termination"),

  ScheduleAccountRef: object({
    id,
    code: id,
    name: text(120),
    role,
  }),

  ScheduleInstallment: object({
    ordinal,
    accountingDate: date,
    amount: money,
    status: ref("ScheduleInstallmentStatus"),
    recognitionId: nullable(id),
    journalId: nullable(id),
  }),

  ScheduleRevisionSummary: object({
    id,
    kind: ref("ScheduleRevisionKind"),
    effectiveOn: date,
    recognizedToDate: money,
    carryingAmount: money,
    revisedResidualValue: money,
    adjustmentAmount: nullable(signedMoney),
    successorScheduleId: nullable(id),
    journalId: nullable(id),
  }),

  ScheduleSummary: object({
    id,
    name: text(120),
    kind: ref("ScheduleKind"),
    status: ref("ScheduleStatus"),
    frequency: ref("ScheduleFrequency"),
    method: ref("ScheduleMethod"),
    currency: text(3),
    startsOn: date,
    endsOn: date,
    sourceBasis: money,
    residualValue: money,
    allocableTotal: money,
    recognizedAmount: money,
    remainingAmount: money,
    installmentAmount: money,
    installmentCount: count,
    recognizedCount: count,
    dueCount: count,
    dueAmount: money,
    nextDueDate: nullable(date),
    allocationAccount: ref("ScheduleAccountRef"),
    contraAccount: ref("ScheduleAccountRef"),
    sourceJournalId: nullable(id),
    sourcePostingId: nullable(id),
    notes: nullable(text(500)),
    successorScheduleId: nullable(id),
    predecessorScheduleId: nullable(id),
  }),

  ScheduleListInput: object(
    {
      status: ref("ScheduleStatusFilter"),
      throughOn: date,
    },
    [],
  ),

  ScheduleListOutput: object({
    asOf: date,
    currency: text(3),
    activeCount: count,
    dueCount: count,
    dueAmount: money,
    totalRemaining: money,
    schedules: array(ref("ScheduleSummary"), 500),
  }),

  ScheduleGetInput: object(
    {
      scheduleId: id,
      throughOn: date,
    },
    ["scheduleId"],
  ),

  ScheduleDetailOutput: object({
    schedule: ref("ScheduleSummary"),
    installments: array(ref("ScheduleInstallment"), 1200),
    revisions: array(ref("ScheduleRevisionSummary"), 50),
  }),

  SchedulePreviewInput: object(
    {
      amount: money,
      residualValue: money,
      startsOn: date,
      endsOn: date,
      frequency: ref("ScheduleFrequency"),
      method: ref("ScheduleMethod"),
      decliningRate: text(20),
    },
    ["amount", "startsOn", "endsOn"],
  ),

  SchedulePreviewRow: object({
    ordinal,
    accountingDate: date,
    amount: money,
    cumulative: money,
    remaining: money,
  }),

  SchedulePreviewOutput: object({
    currency: text(3),
    sourceBasis: money,
    residualValue: money,
    allocableTotal: money,
    count,
    installments: array(ref("SchedulePreviewRow"), 1200),
  }),

  ScheduleCreateInput: object(
    {
      name: nonEmptyText(120),
      kind: ref("ScheduleKind"),
      allocationAccountId: id,
      contraAccountId: id,
      startsOn: date,
      endsOn: date,
      residualValue: money,
      frequency: ref("ScheduleFrequency"),
      method: ref("ScheduleMethod"),
      decliningRate: text(20),
      notes: text(500),
      sourceJournalId: id,
      sourcePostingId: id,
      sourceBasis: money,
      basisAccountId: id,
      counterpartyAccountId: id,
      purchaseDate: date,
    },
    ["name", "kind", "allocationAccountId", "contraAccountId", "startsOn", "endsOn"],
  ),

  ScheduleRecognizeInput: object(
    {
      scheduleId: id,
      ordinal,
      throughOn: date,
    },
    [],
  ),

  ScheduleRecognizedRow: object({
    scheduleId: id,
    scheduleName: text(120),
    ordinal,
    accountingDate: date,
    amount: money,
    recognitionId: id,
    journalId: id,
  }),

  ScheduleSkippedRow: object({
    scheduleId: id,
    scheduleName: text(120),
    ordinal,
    accountingDate: date,
    code: text(80),
    message: text(500),
  }),

  ScheduleRecognizeOutput: object({
    throughOn: date,
    currency: text(3),
    postedCount: count,
    totalAmount: money,
    posted: array(ref("ScheduleRecognizedRow"), 500),
    skipped: array(ref("ScheduleSkippedRow"), 500),
  }),

  ScheduleReviseInput: object(
    {
      scheduleId: id,
      kind: ref("ScheduleRevisionKind"),
      effectiveOn: date,
      revisedEndsOn: date,
      revisedResidualValue: money,
      impairmentAmount: money,
      reason: text(500),
    },
    ["scheduleId", "kind", "effectiveOn"],
  ),

  ScheduleReviseOutput: object({
    schedule: ref("ScheduleDetailOutput"),
    revision: ref("ScheduleRevisionSummary"),
    successor: nullable(ref("ScheduleDetailOutput")),
  }),
};

export const schedulesSchema: SliceSchema = {
  name: "schedules",
  preparedPermissions: {
    postScheduleSource: "post",
    adoptAllocationPolicy: "post",
    createAllocationSchedule: "post",
    recognizeScheduledAllocation: "post",
    reviseAllocationSchedule: "post",
  },
  definitions,
  operations: [
    operation(
      "schedules.list",
      "List monthly allocation schedules (prepaid expenses, depreciation, deferred revenue) with remaining balances and due counts.",
      "read",
      "ScheduleListInput",
      false,
      "ScheduleListOutput",
    ),
    operation(
      "schedules.get",
      "Inspect one allocation schedule with its full installment table, linked posted entries, and revision history.",
      "read",
      "ScheduleGetInput",
      false,
      "ScheduleDetailOutput",
    ),
    operation(
      "schedules.preview",
      "Preview exact cumulative penny-balanced installments for a schedule before creating it.",
      "read",
      "SchedulePreviewInput",
      false,
      "SchedulePreviewOutput",
    ),
    operation(
      "schedules.create",
      "Create a verified allocation schedule linked to a posted source entry (or record the source entry and schedule together).",
      "post",
      "ScheduleCreateInput",
      true,
      "ScheduleDetailOutput",
    ),
    operation(
      "schedules.recognize",
      "Post one scheduled installment or all due installments through a date into the ledger.",
      "post",
      "ScheduleRecognizeInput",
      true,
      "ScheduleRecognizeOutput",
    ),
    operation(
      "schedules.revise",
      "Revise a schedule's remaining term or salvage value, record an impairment, or end it early on disposal or termination.",
      "post",
      "ScheduleReviseInput",
      true,
      "ScheduleReviseOutput",
    ),
  ],
};
