// Components for the ingest lane: the Transactions page's view of what waits for review. Presentational:
// the web route owns the data and the work.
export { InboxWorkspace } from "./workspace";
export { InboxList, categoryText, type RowAction } from "./list";
export {
  acceptable,
  categorizable,
  categoryOf,
  effectOf,
  fromRuleOrMatch,
  hasCategoryField,
  nameOfAccount,
  suggestedCategory,
  type Category,
  type CategoryKind,
} from "./category";
export { InboxDetail, type CategorizeChoice, type InboxLinks } from "./detail";
export { looksLikeStripePayout, type StripeNudge } from "./stripe-payout";
export { EntryFacts, entryName, MatchedEntry, MatchFinder } from "./match";
export {
  AccountSelect,
  CoveredChip,
  foldedCount,
  InboxFilterPanel,
  InboxSearch,
  narrowed,
  sourceKeyOf,
} from "./filters";
export {
  TransactionViews,
  transactionViews,
  type TransactionView,
  type TransactionViewHrefs,
  type ViewLinkExtras,
} from "./views";
export { SplitEditor, checkSplit, type SplitCheck, type SplitPart } from "./split-editor";
export {
  AcceptBar,
  InboxNote,
  InboxProgressBar,
  InboxSelectionBar,
  InboxUncertain,
  type BulkAbilities,
} from "./bulk";
export {
  CategorizeDialog,
  PostDialog,
  ReasonDialog,
  SourceDialog,
  SourceNameView,
} from "./dialogs";
export {
  firstDayFor,
  likelyFirst,
  likelyKind,
  likelyKindOf,
  likelyPlace,
  sourceName,
  type NewAccountRequest,
  type SourceName,
} from "./new-account";
export { InboxEmpty } from "./states";
export {
  BankTileBand,
  type BankTileBandProps,
  type BankTileData,
  type BankTileLinks,
} from "./bank-tiles";
export { AccountMark, StripeMark } from "./account-mark";
export { AccountVisibilityMenu, type AccountVisibilityMenuProps } from "./account-visibility";
export {
  accountMarkOf,
  BANK_KIND_ORDER,
  bankTileKey,
  groupBankTilesByType,
  hiddenBankTileCount,
  sortBankTilesByType,
  visibleBankTiles,
  wideTileColumns,
  type AccountMarkGlyph,
  type AccountMarkVariant,
  type BankKindGroupId,
  type BankTileGroup,
} from "./bank-order";
export { BankRows, bankReconcileId, type BankRowsProps } from "./bank-rows";
export { tileWords } from "./tile-words";
export type { AccountChoiceItem } from "./bank-tile-types";
export { parseAmount as parseInboxAmount } from "./cents";
export { words as inboxWords } from "./words";
export {
  failureGroups,
  failureSummary,
  postRefusal,
  type FailedRowFacts,
  type FailureGroup,
  type FailureSummary,
  type InboxFailure,
} from "./failures";
export { emptyFilters as emptyInboxFilters } from "./types";
export type {
  AcceptMode,
  AccountOption as InboxAccountOption,
  InboxActionNote,
  InboxActions,
  InboxCountsView,
  InboxDetailView,
  InboxEntryView,
  InboxFilterState,
  InboxItemView,
  InboxLegView,
  InboxLineView,
  InboxMatchQuery,
  InboxPendingView,
  InboxProgress,
  InboxProposalView,
  InboxProvenanceView,
  InboxSourceView,
  InboxSplitInput,
  InboxStatus,
  InboxSuggestionView,
  InboxTab,
  InboxTarget,
} from "./types";
