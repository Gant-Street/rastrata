import { formatCount, formatDate } from "../format";
import type { RuleFieldName } from "./types";

/** Every word the rules components own, in one place, in plain terms: say what happened and what to
 * do next, and never claim an outcome that is not confirmed. Data (rule names, bank memos, account
 * names, amounts) is never in this file. A rule only suggests; nothing here says it booked anything. */
const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);
const grouped = formatCount;

export const words = {
  // The page
  title: "Rules",
  eyebrow: "Automation",
  intro:
    "A rule suggests the same category for the same merchant every time. The first enabled rule that matches a transaction decides what is suggested for it, so put the specific rules above the general ones. A rule only suggests: nothing is recorded until you accept the suggestion.",
  pageLine: "Rules sort repeat transactions for you.",
  newRule: "New rule",
  retry: "Try again",
  resume: "Check status",
  uncertainTitle: "Could not confirm your last change",
  uncertainBody:
    "We could not confirm whether your last change saved. Check its status before making another change; nothing will be applied twice.",

  // The figure. On a book with nothing to measure (nothing waiting in For review, nothing posted in
  // the window) the figure and the facts behind it are not shown at all.
  figureLabel: "Matched by a rule",
  figureBody: (decided: number, considered: number, days: number) =>
    `${grouped(decided)} of ${grouped(considered)} ${plural(considered, "transaction", "transactions")} waiting for review or posted in the last ${days} days ${plural(decided, "is", "are")} decided by a rule.`,
  figureLoading: "Counting the transactions your rules decide…",
  figureFailed: "The transactions could not be measured. Your rules have not been changed.",
  figureRulesLabel: "Rules",
  figureRules: (active: number, enabled: number) =>
    `${active} ${plural(active, "rule", "rules")}, ${enabled} on`,
  figureInboxLabel: "Waiting for review",
  figureHistoryLabel: (days: number) => `Posted in the last ${days} days`,
  figureAttentionLabel: "Need attention",
  figureAttentionNone: "None",
  figureCaveat:
    "A rule that decides a transaction only suggests it. The figure counts what the rules would suggest, not what has been recorded.",

  // The list
  listLabel: "Rules in priority order",
  columnOrder: "Order",
  columnRule: "Name",
  columnWhen: "When",
  columnThen: "Then",
  /** Between when a rule applies and what it suggests, for assistive technology, where a phone puts both on
   * one line with an arrow between them. */
  thenSaid: ", then ",
  columnUsed: "Matches",
  columnSwitch: "On",
  performance: "Performance",
  performanceFor: (name: string) => `Performance of ${name}`,
  usedCount: (count: number) => grouped(count),
  /** The match count in a row: the button that opens the rule's figures. A wide screen shows the figure
   * under its column's heading; a phone, which has no headings, says the word after it. */
  matchesCount: (count: number) => `${grouped(count)} ${plural(count, "match", "matches")}`,
  matchesWord: (count: number) => ` ${plural(count, "match", "matches")}`,
  matchesFor: (count: number, name: string) =>
    `${grouped(count)} ${plural(count, "match", "matches")} for ${name}`,
  decidedLine: (decided: number, considered: number, days: number) =>
    `${grouped(decided)} of ${grouped(considered)} recent ${plural(considered, "transaction is", "transactions are")} decided by a rule (waiting for review or posted in the last ${days} days).`,
  rulesDisclosure: "How the rules are doing",
  madeByLine: (who: string) => `Made by ${who}`,
  switchName: (name: string) => name,
  switchHint: "On or off",
  scopeLine: (scope: string) => `On ${scope}`,
  columnMatched: "Matched",
  columnDecided: "Decided",
  columnOverridden: "Overridden",
  columnMadeBy: "Made by",
  columnState: "State",
  usageLegend: (days: number) =>
    `Matched, decided and overridden count the transactions waiting for review and posted in the last ${days} days. A transaction is overridden when it matches this rule but an earlier rule decides it.`,
  usageLoading: "Measuring…",
  usageUnavailable: "Not measured",
  stateOn: "On",
  stateOff: "Off",
  stateAttention: "Needs attention",
  switchOn: "Switch on",
  switchOff: "Switch off",
  enable: (name: string) => `Switch on ${name}`,
  disable: (name: string) => `Switch off ${name}`,
  moveUp: (name: string) => `Move ${name} up`,
  moveDown: (name: string) => `Move ${name} down`,
  moved: (name: string, position: number, total: number) =>
    `Moved ${name} to position ${position} of ${total}.`,
  savingOrder: "Saving the new order…",
  reorderHint:
    "To change the order, use the move buttons, or press Alt with the up or down arrow on a rule.",
  doesBook: (account: string) => account,
  doesTransfer: (account: string) => `Transfer with ${account}`,
  doesSplit: (parts: number) => `Split across ${parts} accounts`,
  doesExclude: "Excluded",
  doesNothingYet: "Not complete yet",
  scopeAll: "Every account",
  scopeSomeAccounts: (count: number) => `${count} accounts`,
  shadowedBy: (name: string) => `Caught by ${name}`,
  savedNotice: (name: string) => `Saved “${name}”.`,
  untitled: "Untitled rule",
  madeByPerson: "You",
  madeByAgent: (name: string | undefined) => (name ? `Agent: ${name}` : "An agent"),
  /** Who made a rule, in the list's grey line under its name: an agent by its own name. */
  agentName: (name: string | undefined) => name ?? "An agent",
  /** A change Rastrata made to the rule itself (it moved an account condition to where the rule applies). */
  madeByRastrata: "Rastrata",
  changedOn: (date: string) => `Changed ${formatDate(date)}`,
  never: "No transactions yet",
  lastMatchedLabel: "Last matched",
  whenAlways: "Every transaction",
  whenAnd: "and",
  whenOr: "or",
  lastMatched: (date: string) => `Last ${formatDate(date)}`,
  moreProblems: (count: number) => `${count} more ${plural(count, "problem", "problems")}`,
  listEmptyTitle: "No rules yet",
  listEmptyBody:
    "Automate repeat expenses and income. Save a rule while reviewing a transaction, or create one now.",
  listLoading: "Loading rules…",
  listFailedTitle: "The rules didn't load",

  // The editor
  editorNewTitle: "New rule",
  editorEditTitle: "Edit rule",
  nameTitle: "About this rule",
  name: "Name",
  note: "Note (optional)",
  addNote: "Add a note",
  /** Under the conditions on a phone, after what the check found: the way down to it. */
  seeMatches: "See them",
  nameHint: "Filled in from what the rule does. Change it if you like.",
  /** A new rule's name, made from what it does until the person types one: "Github to Software". */
  suggestedName: (text: string, does: string | undefined) => {
    const start = text.trim();
    const lead = `${start.charAt(0).toUpperCase()}${start.slice(1).toLowerCase()}`;
    return does ? `${lead} to ${does}` : lead;
  },
  enabled: "On",
  whenTitle: "When a transaction",
  conditionsHint: "Text is compared without regard to case, accents or punctuation.",
  matchLabel: "Match",
  matchAll: "All of these are true",
  matchAny: "Any of these is true",
  leadWhen: "When",
  leadIf: "If",
  leadAnd: "and",
  leadOr: "or",
  addCondition: "Add a condition",
  addGroup: "Add a group",
  addToGroup: "Add a condition",
  addToGroupNamed: (group: number) => `Add a condition to group ${group}`,
  removeCondition: (name: string) => `Remove ${name.toLowerCase()}`,
  removeGroup: (group: number) => `Remove group ${group}`,
  removeGroupShort: "Remove group",
  conditionLabel: (position: number) => `Condition ${position}`,
  groupConditionLabel: (group: number, position: number) => `Group ${group}, condition ${position}`,
  groupTitle: (position: number) => `Group ${position}`,
  groupModeLabel: (position: number) => `Group ${position} matches when`,
  groupMatchAll: "All of these are true",
  groupMatchAny: "Any of these is true",
  fieldLabel: "Field",
  operatorLabel: "How",
  valueLabel: "Text to look for",
  fieldNames: {
    description: "Description",
    counterparty: "Counterparty",
    reference: "Reference",
    amount: "Amount",
    direction: "Direction",
    account: "Account",
    provider: "Source",
  } as Readonly<Record<RuleFieldName, string>>,
  textOps: {
    contains: "contains",
    "not:contains": "does not contain",
    equals: "is exactly",
    "not:equals": "is not exactly",
    startsWith: "starts with",
    "not:startsWith": "does not start with",
    endsWith: "ends with",
    "not:endsWith": "does not end with",
    wholeWord: "contains the word",
    "not:wholeWord": "does not contain the word",
  } as Readonly<Record<string, string>>,
  amountOps: {
    between: "is between",
    "not:between": "is not between",
    atLeast: "is at least",
    "not:atLeast": "is below",
    atMost: "is at most",
    "not:atMost": "is above",
    exactly: "is exactly",
    "not:exactly": "is not exactly",
  } as Readonly<Record<string, string>>,
  isOps: { is: "is", "not:is": "is not" } as Readonly<Record<string, string>>,
  providers: {
    csv: "CSV file",
    ofx: "OFX file",
    qfx: "QFX file",
    simplefin: "SimpleFIN",
    bank: "Connected account",
    stripe: "Stripe",
    ramp: "Ramp",
  } as Readonly<Record<string, string>>,
  amountLabel: "Amount",
  amountMin: "At least",
  amountMax: "At most",
  amountPlaceholder: "0.00",
  amountMinPlaceholder: "10.00",
  amountMaxPlaceholder: "99.99",
  directionLabel: "Direction",
  directionChoose: "Choose a direction",
  directionIn: "Money comes in",
  directionOut: "Money goes out",
  /** A condition on the account, kept from a rule saved with one: shown as it is, never changed. */
  keptAccount: (op: string, account: string) =>
    `Account ${op === "not:is" ? "is not" : "is"} ${account}`,
  keptAccountHint: "You can remove this condition, but not change it.",
  providerLabel: "The transaction came from",
  providerChoose: "Choose a source",
  scopeTitle: "Applies to",
  scopeSome: "Only some accounts",
  scopeChoose: "Choose the accounts",
  scopeNone: "There are no accounts to choose from.",
  thenTitle: "Then suggest",
  actionLabel: "What to suggest",
  actionKinds: {
    categorize: "Put it in a category",
    split: "Split it across accounts",
    transfer: "Treat it as a transfer between my accounts",
    exclude: "Set it aside, out of the books",
  } as Readonly<Record<string, string>>,
  actionAccount: "Account",
  actionAccountChoose: "Choose an account",
  actionTransferAccount: "The other account",
  actionTransferHint: "Another account you own, like savings or a credit card.",
  actionReason: "Reason",
  actionReasonHint: "Why this is not a business transaction. It is kept with the decision.",
  splitTitle: "The split",
  splitHint: "Fixed amounts come off first. Percentages split what's left.",
  /** What the percentages still leave, said live under the parts while they do not reach 100%. */
  splitLeft: (percent: string) => `${percent}% left`,
  splitOver: (percent: string) => `${percent}% over`,
  splitAdd: "Add a part",
  splitRemove: (position: number) => `Remove part ${position}`,
  splitPart: (position: number) => `Part ${position}`,
  splitAccount: "Account",
  splitKind: "Takes",
  splitPercent: "A percentage of what remains",
  splitAmount: "A fixed amount",
  splitRest: "The rest",
  splitValuePercent: "Percent",
  splitValueAmount: "Amount",
  splitExampleAmount: "Try an amount",
  splitExampleHint: "A positive amount with two decimals, for example 120.00.",
  splitExampleInvalid: "Enter a positive amount with two decimals, for example 120.00.",
  splitPartDefault: (position: number) => `Part ${position}`,
  splitExample: (total: string) => `On a transaction of ${total} the parts are`,
  splitTotal: "Total",
  narration: "Memo (optional)",
  narrationHint: "The text on the entry. It can take a detail from each transaction.",
  addMemo: "Add a memo",
  narrationInsertGroup: "Insert",
  /** The details a memo can take, by their plain names. */
  narrationFieldNames: {
    merchant: "Merchant",
    description: "Bank description",
    counterparty: "Counterparty",
    reference: "Reference",
    date: "Date",
    amount: "Amount",
  } as Readonly<Record<string, string>>,
  narrationFields: [
    "merchant",
    "description",
    "counterparty",
    "reference",
    "date",
    "amount",
  ] as readonly string[],
  narrationExample: "On the first matching transaction this reads:",
  save: "Save rule",
  saving: "Saving…",
  create: "Create rule",
  cancel: "Cancel",
  saved: "Rule saved.",
  summaryTitle: "Fix these before saving",
  failed: "The rule could not be saved.",
  deleteRule: "Delete rule",
  deleteTitle: (name: string) => `Delete ${name}?`,
  deleteBody: "It stops suggesting now. To pause it instead, switch it off.",
  deleteReason: "Note (optional)",
  deleteReasonHint: "It is kept in the rule's history.",
  deleteConfirm: "Delete rule",
  deleting: "Deleting…",
  deleteFailedTitle: "The rule was not deleted",
  deletedTitle: "This rule has been deleted",
  deletedBody:
    "It no longer suggests anything and cannot be edited. Create a new rule if you need it again.",
  conflictTitle: "This rule changed while you were editing",
  conflictBody:
    "Someone else updated this rule. Load the latest version to see what changed; your edits stay here until you do.",
  conflictLoad: "Load latest version",
  fromItemTitle: "Started from a transaction",
  fromItemBody: (description: string) =>
    `This rule was drafted from “${description}”. Check it before saving.`,
  fromItemFailedTitle: "That transaction could not be read",
  fromItemFailed: "The rule starts blank. Nothing has been saved.",
  loadingRule: "Opening the rule…",
  ruleFailedTitle: "This rule could not be opened",
  ruleFailedBody: "It may not exist, or the service could not be reached. Nothing was changed.",
  backToRules: "Back to Rules",

  // The preview
  previewTitle: "What this rule would do",
  previewIdle: "Fill in the rule to see which transactions it matches.",
  /** Only once a save has marked the fields: before that, nothing is marked, and `previewIdle` is said. */
  previewIncomplete: "Fix the fields marked in red to see what it matches.",
  previewLoading: "Checking the rule against your transactions…",
  previewUpdating: "Checking again…",
  previewFailedTitle: "The rule couldn't be checked",
  previewNone: "No transaction in this window matches the rule.",
  /** The one line over the list: what the rule catches, and where those transactions are. */
  previewCatches: (inbox: number, history: number, days: number) => {
    const total = inbox + history;
    if (total === 0) return `Catches nothing in the last ${days} days.`;
    const what = `${grouped(total)} ${plural(total, "transaction", "transactions")}`;
    if (history === 0) return `Catches ${what} waiting for review.`;
    if (inbox === 0) return `Catches ${what} from the last ${days} days.`;
    return `Catches ${what}: ${grouped(inbox)} waiting for review and ${grouped(history)} from the last ${days} days.`;
  },
  /** Said under it only when something is not as the rule would have it. */
  previewWentElsewhere: (count: number) =>
    `${grouped(count)} ${plural(count, "was", "were")} recorded somewhere else before. Check ${plural(count, "it", "them")} below.`,
  previewCaughtEarlier: (count: number) =>
    `${grouped(count)} ${plural(count, "is", "are")} caught first by an earlier rule.`,
  previewCannotApply: (count: number) =>
    `${grouped(count)} cannot be decided by this rule. See why below.`,
  windowLabel: "Look back",
  windowDays: (days: number) => `${days} days`,
  samplesInbox: "Waiting for review",
  samplesHistory: (days: number) => `Posted in the last ${days} days`,
  samplesShown: (shown: number, matched: number) =>
    `Showing ${shown} of ${grouped(matched)} matching ${plural(matched, "transaction", "transactions")}.`,
  samplesTruncated:
    "More transactions are waiting for review than one check reads, so the counts cover the first only.",
  sampleWould: "Would suggest",
  /** What the rule would make of a sample: "Would be Software". */
  sampleWouldBe: (accounts: readonly string[]) => `Would be ${accounts.join(", ")}`,
  sampleCannot: (reason: string) => `Cannot apply: ${reason}`,
  /** A sample the rule matches that has no category to go to yet. */
  sampleMatches: "Matches",
  /** For assistive technology, where a posted sample shows "6200 Hosting → 6100 Software". */
  sampleMoves: (booked: string, would: string) =>
    `Recorded to ${booked}. This rule would put it in ${would}.`,
  sampleBooked: "Recorded to",
  sampleDiffers: "Recorded elsewhere",
  sampleAmount: "Amount",
  outcomeWord: {
    applies: "Decided here",
    shadowed: "Decided earlier",
    unusable: "Cannot apply",
    no_match: "No match",
  } as Readonly<Record<"applies" | "shadowed" | "unusable" | "no_match", string>>,

  // The editor's side: what the rule matches, and one transaction tried against it
  asideTabs: "Check the rule",
  matchesTab: "Live matches",
  tryTab: "Test a transaction",
  /** The way back to the list from the top of the editor: the list's name, as a button. */
  rulesLink: "Rules",

  // Try a transaction
  tryTitle: "Try a transaction",
  tryIntro: "Paste a sample transaction to test this rule without saving.",
  tryDescription: "Description",
  tryCounterparty: "Counterparty (optional)",
  tryAmount: "Amount",
  tryAmountHint: "Negative for money out (for example, -50.00), positive for money in.",
  tryAccount: "On account",
  tryAccountDefault: "The rule's own account",
  tryRun: "Test",
  tryRunning: "Trying…",
  tryApplies: (account: string | undefined) =>
    account ? `This rule applies. It would go to ${account}.` : "This rule applies.",
  tryShadowed: (name: string) => `It matches, but “${name}” decides it first.`,
  tryUnusable: (reason: string | undefined) =>
    reason
      ? `It matches, but the rule cannot be applied: ${reason}`
      : "It matches, but the rule cannot be applied.",
  tryNoMatch: "The rule does not match this transaction.",
  tryHeld: "Conditions that held",
  tryMissed: "Conditions that did not hold",
  tryKinds: {
    categorize: "booking it to an account",
    transfer: "treating it as a transfer",
    exclude: "leaving it out of the books",
  } as Readonly<Record<string, string>>,
  tryWouldDo: (kind: string) => `It would suggest ${kind}.`,
  tryMatchesNoAction: "Matches. Choose a category to see what it would do.",
  tryNarration: "Memo:",
  tryNeedsRule: "Finish the conditions first, then test a transaction.",
  tryNeedsParts: "Choose an account for each part of the split first.",
  tryFailed: "The transaction could not be tried. Nothing has been saved.",
  tryNeedsDescription: "Type a description to try.",
  tryNeedsAmount:
    "Enter an amount with two decimals, negative for money out (for example, -50.00).",

  // Suggested accounts learned from past transactions.
  classifierTitle: "Suggested accounts",
  classifierOff: "Suggestions are off.",
  /** A history too long to learn from on its own: said from the count, with the one button beside it. */
  classifierHeldBack: (count: number) =>
    `You have ${grouped(count)} past ${plural(count, "transaction", "transactions")}. Update suggestions to learn from all of them.`,
  classifierLearnedNothing: "No suggestions learned yet.",
  classifierLearned: (examples: number, accounts: number) =>
    `Learned from ${grouped(examples)} ${plural(examples, "transaction", "transactions")} across ${accounts} ${plural(accounts, "account", "accounts")}.`,
  classifierTrained: (when: string) => `Last updated ${when}.`,
  /** The one button, shown only when the history is too long for it to learn from on its own. */
  classifierTrain: "Update suggestions",
  classifierTraining: "Updating…",
  classifierTrainedDone: "Suggestions updated from your latest transactions.",
  classifierTrainFailed: "Suggestions could not be updated. Nothing has been changed.",
  classifierEnabled: "Learn from past decisions",
  classifierSaved: "Saved.",
  classifierSaveFailed: "Your preference could not be saved. Nothing has been changed.",
  classifierLoading: "Loading suggestions…",
  classifierFailed: "Suggestions could not be read",

  // History
  historyTitle: "History",
  historyEmpty: "No changes recorded.",
  historyCreatedBy: (who: string) => `${who} created the rule.`,
  historyDeletedBy: (who: string) => `${who} deleted the rule.`,
  historyNothingBy: (who: string) => `${who} saved the rule with no changes.`,
  historyChangedBy: (who: string, parts: string) => `${who} changed ${parts}.`,
  /** "the name", "the name and the note", "the name, the note and the order". */
  listed: (parts: readonly string[]) =>
    parts.length <= 1
      ? (parts[0] ?? "")
      : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`,
  changedParts: {
    name: "the name",
    enabled: "whether it is on",
    accountIds: "the accounts it applies to",
    match: "how its conditions combine",
    conditions: "the conditions",
    groups: "the groups",
    action: "the suggestion",
    note: "the note",
    order: "its place in the order",
  } as Readonly<Record<string, string>>,
};

export type RulesWords = typeof words;

/** The words for the notes the service sends with a rule check, a suggested rule, the rules' figure and
 * the suggestions card. The service writes them for programs and agents ("the Inbox", "lines", "the
 * classifier", "train it"), and sends no code with them, so each is recognised here by its sentence and
 * said in the app's words. A note that a screen already says from the response's own fields (the
 * suggestions are off, a history too long to learn from, a check that read only the first transactions
 * waiting for review) gives null and is not said twice. A note not known here is shown as the service wrote
 * it, unless it speaks the API's words, which a person never reads: then it is left out. */
const NOTES: readonly [RegExp, (found: RegExpExecArray, context: NoteContext) => string | null][] =
  [
    // A rule check (rules.test)
    [/^The Inbox could not be read[,;] .*posted history only\.$/, () => notes.reviewUnread],
    [/^The Inbox has more lines than one test reads/, () => null],
    [
      /^Nothing is waiting in the Inbox, so the counts below are posted history only\.$/,
      () => notes.nothingWaiting,
    ],
    [/^The rule's action is not finished/, () => notes.chooseAccount],
    [/^Fix the problems above to see what the rule matches\.$/, () => notes.finishRule],
    [
      /^(\d+) lines? (?:has|have) an unreadable date or amount and (?:was|were) skipped\.$/,
      (found) => notes.unreadable(Number(found[1])),
    ],
    [/^No posted history falls in this window/, (_, context) => notes.noHistory(context.days)],
    // The rules' figure (rules.list)
    [/^The Inbox has more lines than one pass reads/, () => words.samplesTruncated],
    [/^There are no lines in the window yet/, (_, context) => notes.nothingInWindow(context.days)],
    // A rule suggested from a transaction (rules.suggest)
    [
      /^Numbers, dates, reference ids, payment-rail words and locations were left out/,
      () => notes.leftOut,
    ],
    [/^The name is short, so it must match as a whole word/, () => notes.wholeWord],
    [/^The account you named is not in the chart or is closed/, () => notes.accountClosed],
    [
      /^(\d+) of the (\d+) earlier lines like this were booked to (.+), so the rule books to it\. Check that it is right\.$/,
      (found) => notes.chosenFromHistory(Number(found[1]), Number(found[2]), found[3] ?? ""),
    ],
    [
      /^(\d+) of the (\d+) earlier lines like this were booked to (.+?)(?:; the others went elsewhere, most often to (.+))?\.$/,
      (found) =>
        notes.agreedWithHistory(Number(found[1]), Number(found[2]), found[3] ?? "", found[4]),
    ],
    [
      /^(\d+) earlier lines look like this and they were booked to different accounts/,
      (found) => notes.historyDiffers(Number(found[1])),
    ],
    [/^No earlier line looks like this one/, () => notes.nothingLikeIt],
    // The suggestions card (classifier.status)
    [/^The classifier is switched off/, () => null],
    [/^It has \d+ transactions to learn from/, () => null],
    [/^The last training found no posted lines to learn from\.$/, () => notes.learnedNothing],
    [/^It learns from the transactions you post/, () => notes.howItLearns],
    [/^No account has (\d+) earlier transactions yet/, (found) => notes.notReady(Number(found[1]))],
    [/^The books have changed since it last learned/, () => notes.outOfDate],
  ];

/** Words the API uses that a person never reads. */
const API_WORDS = /\b(Inbox|lines?|classifier|train(?:ed|ing)?|revision|chart account)\b/i;

export interface NoteContext {
  /** The days the check looks back over, when the screen knows them. */
  readonly days?: number | undefined;
}

const notes = {
  reviewUnread:
    "Transactions waiting for review could not be read, so this counts posted transactions only.",
  nothingWaiting: "Nothing is waiting for review, so this counts posted transactions only.",
  chooseAccount: "Choose an account to see the full result.",
  finishRule: "Finish the rule to see what it matches.",
  unreadable: (count: number) =>
    `${grouped(count)} ${plural(count, "transaction has", "transactions have")} a date or amount that cannot be read, so ${plural(count, "it was", "they were")} left out.`,
  noHistory: (days: number | undefined) =>
    days === undefined
      ? "Nothing was posted in this time, so there is nothing to compare the rule with."
      : `Nothing was posted in the last ${days} days, so there is nothing to compare the rule with.`,
  nothingInWindow: (days: number | undefined) =>
    days === undefined
      ? "There are no transactions yet, so no rule has anything to match."
      : `There are no transactions from the last ${days} days yet, so no rule has anything to match.`,
  leftOut:
    "Numbers, dates, references and places were left out, so the rule still matches next month.",
  wholeWord: "The name is short, so it matches only as a whole word.",
  accountClosed:
    "The account this transaction was booked to is closed, so choose an account for the rule.",
  chosenFromHistory: (times: number, seen: number, account: string) =>
    `${grouped(times)} of ${grouped(seen)} similar transactions were booked to ${account}, so the rule suggests it. Check that it is right.`,
  agreedWithHistory: (agreed: number, seen: number, account: string, other: string | undefined) =>
    `${grouped(agreed)} of ${grouped(seen)} similar transactions were booked to ${account}.${other ? ` Most of the others went to ${other}.` : ""}`,
  historyDiffers: (seen: number) =>
    `${grouped(seen)} similar transactions were booked to different accounts, so choose the account yourself.`,
  nothingLikeIt: "No earlier transaction looks like this one, so choose the account.",
  learnedNothing: "The last update found no posted transactions to learn from.",
  howItLearns:
    "Suggestions learn from the transactions you post and the choices you make in review.",
  notReady: (count: number) =>
    `Suggestions start once an account has ${grouped(count)} past transactions.`,
  outOfDate:
    "Your books changed since suggestions last learned. They learn again when new transactions arrive for review.",
};

/** One note the service sent, in the app's words; null when it is not to be shown. */
export function ruleNote(note: string, context: NoteContext = {}): string | null {
  const text = note.trim();
  for (const [pattern, say] of NOTES) {
    const found = pattern.exec(text);
    if (found) return say(found, context);
  }
  return text === "" || API_WORDS.test(text) ? null : text;
}

/** The notes the service sent, in the app's words, each said once. */
export function ruleNotes(list: readonly string[], context: NoteContext = {}): string[] {
  const said: string[] = [];
  for (const note of list) {
    const text = ruleNote(note, context);
    if (text !== null && !said.includes(text)) said.push(text);
  }
  return said;
}

/** "90.00" as a person writes a percentage: "90", or "33.5" and "33.33" where there are hundredths. */
export const plainPercent = (value: string): string =>
  value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;

/** A problem the shared checks found in a draft rule, in the app's words where the check's own are written for
 * the service. */
export function ruleProblem(message: string): string {
  const percentages =
    /^The percentages add up to ([\d.]+); they must total 100\.00, or one part must take the rest$/.exec(
      message,
    );
  if (percentages)
    return `The parts add up to ${plainPercent(percentages[1] ?? "")}%. Make them 100%, or let one part take the rest.`;
  return message;
}
