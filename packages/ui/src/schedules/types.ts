export type ScheduleKindView = "prepaid" | "depreciation" | "deferredRevenue";
export type ScheduleFrequencyView = "monthly" | "quarterly" | "annual";
export type ScheduleMethodView = "straightLine" | "decliningBalance";
export type ScheduleStatusView = "active" | "completed" | "revised" | "terminated" | "disposed";
export type ScheduleInstallmentStatusView = "posted" | "due" | "upcoming" | "superseded";
export type ScheduleRevisionKindView = "estimateChange" | "impairment" | "disposal" | "termination";

export interface ScheduleAccountRefView {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly role: string;
}

export interface ScheduleSummaryView {
  readonly id: string;
  readonly name: string;
  readonly kind: ScheduleKindView;
  readonly status: ScheduleStatusView;
  readonly frequency: ScheduleFrequencyView;
  readonly method: ScheduleMethodView;
  readonly currency: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly sourceBasis: string;
  readonly residualValue: string;
  readonly allocableTotal: string;
  readonly recognizedAmount: string;
  readonly remainingAmount: string;
  readonly installmentAmount: string;
  readonly installmentCount: number;
  readonly recognizedCount: number;
  readonly dueCount: number;
  readonly dueAmount: string;
  readonly nextDueDate: string | null;
  readonly allocationAccount: ScheduleAccountRefView;
  readonly contraAccount: ScheduleAccountRefView;
  readonly sourceJournalId: string | null;
  readonly sourcePostingId: string | null;
  readonly notes: string | null;
  readonly successorScheduleId: string | null;
  readonly predecessorScheduleId: string | null;
}

export interface ScheduleInstallmentView {
  readonly ordinal: number;
  readonly accountingDate: string;
  readonly amount: string;
  readonly status: ScheduleInstallmentStatusView;
  readonly recognitionId: string | null;
  readonly journalId: string | null;
}

export interface ScheduleRevisionView {
  readonly id: string;
  readonly kind: ScheduleRevisionKindView;
  readonly effectiveOn: string;
  readonly recognizedToDate: string;
  readonly carryingAmount: string;
  readonly revisedResidualValue: string;
  readonly adjustmentAmount: string | null;
  readonly successorScheduleId: string | null;
  readonly journalId: string | null;
}

export interface ScheduleDetailView {
  readonly schedule: ScheduleSummaryView;
  readonly installments: readonly ScheduleInstallmentView[];
  readonly revisions: readonly ScheduleRevisionView[];
}

export interface SchedulePreviewRowView {
  readonly ordinal: number;
  readonly accountingDate: string;
  readonly amount: string;
  readonly cumulative: string;
  readonly remaining: string;
}

export interface SchedulePreviewView {
  readonly currency: string;
  readonly sourceBasis: string;
  readonly residualValue: string;
  readonly allocableTotal: string;
  readonly count: number;
  readonly installments: readonly SchedulePreviewRowView[];
}

export interface ScheduleCreateFormValues {
  readonly name: string;
  readonly kind: ScheduleKindView;
  readonly allocationAccountId: string;
  readonly contraAccountId: string;
  readonly basisAccountId?: string | undefined;
  readonly counterpartyAccountId?: string | undefined;
  readonly sourceJournalId?: string | undefined;
  readonly sourcePostingId?: string | undefined;
  readonly amount: string;
  readonly residualValue: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly purchaseDate: string;
  readonly frequency: ScheduleFrequencyView;
  readonly notes: string;
}

export interface ScheduleReviseFormValues {
  readonly scheduleId: string;
  readonly kind: ScheduleRevisionKindView;
  readonly effectiveOn: string;
  readonly revisedEndsOn?: string | undefined;
  readonly revisedResidualValue?: string | undefined;
  readonly reason: string;
}

export const SCHEDULE_KIND_LABELS: Readonly<Record<ScheduleKindView, string>> = {
  prepaid: "Prepaid expense",
  depreciation: "Depreciation",
  deferredRevenue: "Deferred revenue",
};

export const SCHEDULE_FREQUENCY_LABELS: Readonly<Record<ScheduleFrequencyView, string>> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  annual: "Annual",
};

export const SCHEDULE_STATUS_LABELS: Readonly<Record<ScheduleStatusView, string>> = {
  active: "Active",
  completed: "Completed",
  revised: "Revised",
  terminated: "Ended early",
  disposed: "Disposed",
};
