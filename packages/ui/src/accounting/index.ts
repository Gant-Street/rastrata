// Components for the accounting lane (Transactions, the entry, the Chart of accounts and its register,
// Close the books). The register and the inspector are in ../journal-register.tsx and
// ../entry-inspector.tsx, where the core UI already exports them.
export {
  dateFault,
  ReverseDialog,
  type ReverseDialogProps,
  type ReverseStage,
} from "./reverse-dialog";
export { registerActionsId, RowMenu } from "./row-menu";
export { accountingWords } from "./words";
export { EntryBar, type EntryBarProps } from "./entry-bar";
export { JournalLines, type JournalLinesProps } from "./journal-lines";
export { EntrySource, type EntrySourceProps } from "./entry-source";
export {
  ATTACHMENT_KIND_LABELS,
  ATTACHMENT_KIND_OPTIONS,
  EVIDENCE_ACCEPT,
  EntryNotes,
  TAX_TAG_LABELS,
  TAX_TAG_OPTIONS,
  type EntryAttachmentItem,
  type EntryAttachmentKind,
  type EntryNotesPatch,
  type EntryNotesProps,
  type EntryNotesValue,
  type EntryPayeeOption,
  type EntryTaxTag,
  type StagedAttachment,
  type UploadedEvidenceReceipt,
} from "./entry-notes";
export {
  EntryFormNotes,
  entryFormNotesWords,
  type EntryFormAttachment,
  type EntryFormNotesProps,
} from "./entry-form-notes";
export {
  formatEvidenceDisplay,
  formatReceiptOcrJson,
  isOpaqueProviderReference,
  parseConnectorMemo,
  triggerBlobDownload,
  type EvidenceDisplay,
  type EvidenceDisplayContext,
  type EvidenceFileData,
  type LoadEvidence,
  type ParsedConnectorMemo,
} from "./evidence-display";
export {
  EvidenceViewerDialog,
  type EvidenceViewerDialogProps,
  type EvidenceViewerTarget,
} from "./evidence-viewer";
export {
  EntryHistory,
  entryHistoryWords,
  EntryMadeBy,
  historySaysMore,
  madeByKnown,
  type EntryHistoryEventView,
  type EntryHistoryKind,
  type EntryMakersView,
} from "./entry-history";
export {
  TransactionDetailDrawer,
  transactionDrawerWords,
  type TransactionDrawerAction,
  type TransactionDrawerCorrection,
  type TransactionDrawerEntry,
  type TransactionDrawerLine,
  type TransactionDrawerLink,
  type TransactionDrawerPreview,
  type TransactionDrawerProps,
} from "./transaction-drawer";
export { entryWords } from "./entry-words";
export {
  blankEntryLine,
  entryAmountProblem,
  entryIds,
  entryProblems,
  entryTotals,
  normalizedEntryLines,
  normalizeEntryAmount,
  type EntryLine,
  type EntryProblem,
  type EntryTotals,
} from "./entry-logic";
export { closeWords, unitOf, type PeriodUnit } from "./close-words";
export {
  closedMonths,
  closedThrough,
  closeLeft,
  closeLook,
  closeReady,
  closeTargets,
  closeThrough,
  closeVariances,
  monthRange,
  monthsToClose,
  type CloseLine,
  type CloseLinks,
  type CloseVarianceItem,
  type CloseVarianceLinks,
  type CloseVarianceSummary,
  type ClosedThrough,
  type CloseTargets,
  type VarianceReportView,
} from "./close-logic";
export {
  CloseCalendar,
  CloseCard,
  ClosedMonths,
  CloseLead,
  CloseLeftBlock,
  CloseTabs,
  CloseYear,
  type CloseCardProps,
  type CloseDue,
  type CloseTab,
  type ClosedMonth,
} from "./close-books";
export { chartWords } from "./chart-words";
export {
  AccountRegister,
  type AccountRegisterData,
  type AccountRegisterProps,
  type AccountRegisterRow,
  type AccountRegisterStatus,
} from "./account-register";
