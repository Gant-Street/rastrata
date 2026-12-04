/** Every word the Changes components own, in one place, in plain terms: say what happened and what to
 * do next, and never claim an outcome that is not confirmed. Data (the service's sentences, names,
 * dates, amounts) is never in this file. */
import { formatCount } from "../format";
import type { ChangeKindId, MakerKind, SubjectKind } from "./types";
import type { SinceChoice, WhatGroup } from "./url-state";

const many = (count: number, one: string, other: string): string =>
  `${formatCount(count)} ${count === 1 ? one : other}`;

/** The thing a change is about, as a short label on its row. */
export const kindWords: Readonly<Record<ChangeKindId, string>> = {
  "entry.posted": "Entry",
  "entry.reversed": "Entry",
  "period.closed": "Period",
  "period.reopened": "Period",
  "calendar.extended": "Calendar",
  "account.added": "Account",
  "account.changed": "Account",
  "account.closed": "Account",
  "account.reopened": "Account",
  "account.tagged": "Account",
  "rule.created": "Rule",
  "rule.changed": "Rule",
  "reconciliation.completed": "Reconciliation",
  "reconciliation.voided": "Reconciliation",
  "access.granted": "Access",
  "access.revoked": "Access",
  "book.opened": "Books",
  "book.changed": "Books",
};

/** What happened, for a screen reader to hear beside the sentence (the sentence says it too). */
export const makerKindWords: Readonly<Record<MakerKind, string>> = {
  owner: "the owner",
  person: "a person",
  agent: "an agent",
  service: "Rastrata",
  unknown: "recorded automatically",
};

const ROLES: Readonly<Record<string, string>> = {
  owner: "the owner",
  admin: "an admin",
  accountant: "an accountant",
  member: "a member",
};

/** Where a change's own page is, in words: the link on its row. */
export const openWords: Readonly<Record<SubjectKind, string | null>> = {
  journal: "Open entry",
  account: "Open account",
  rule: "Open rules",
  period: "Open the period",
  calendar: "Open the calendar",
  reconciliation: "Open reconciliation",
  token: "Open agents",
  member: "Open members",
  book: null,
};

export const sinceWords: Readonly<Record<SinceChoice, string>> = {
  look: "Last reviewed",
  close: "Last period close",
  week: "7 days ago",
  month: "30 days ago",
  year: "Start of this year",
  all: "Start of the books",
};

export const whatWords: Readonly<Record<"" | WhatGroup, string>> = {
  "": "Everything",
  entries: "Entries",
  periods: "Periods and the calendar",
  accounts: "Accounts",
  rules: "Rules",
  reconciliations: "Reconciliations",
  access: "Who has access",
};

export const words = {
  title: "Activity",
  description: "What changed in your books, who made it and when.",
  help: [
    "Every entry posted or reversed, every period closed or reopened, and every change to an account, a rule, a reconciliation or who has access is listed here, newest first. A change in this list has already happened: you cannot undo it from here, and nothing here asks you to approve it.",
    "Nothing in your books is ever edited or deleted. A mistake is corrected with an entry that reverses it, and the reversal is in this list too.",
    "When you have read the list, mark it as looked at. The next time you open it, only what happened after that is shown.",
  ],

  // The choices above the list
  filtersLabel: "Choose which changes to show",
  since: "Since",
  who: "Who",
  what: "What",
  search: "Search",
  anyone: "Anyone",
  people: "People",
  agents: "Agents",
  clear: "Clear the choices",

  // The summary
  changesShown: (shown: number, all: number): string =>
    shown === all
      ? many(all, "change", "changes")
      : `${formatCount(shown)} of ${many(all, "change", "changes")}`,
  sinceSentence: (since: string): string => `Since ${since}`,
  untilSentence: (until: string): string => `up to ${until}`,
  readAgain: "Refresh",
  refreshing: "Refreshing…",
  showWhatIsNew: "Show what is new",
  changesNoun: (count: number): string => (count === 1 ? "change" : "changes"),
  makersLabel: "Who made them",
  /** The changes no person, agent or Rastrata is named on (the book recorded them itself), counted so the
   * makers add up to the total. */
  makerSystem: "System",
  you: "you",

  // The rows
  dayToday: "Today",
  dayYesterday: "Yesterday",
  by: {
    you: "By you",
    owner: "By the owner",
    service: "By Rastrata",
    agent: "By the agent",
    unknown: "",
  },
  moreAccounts: (more: number): string => `and ${formatCount(more)} more`,
  accountsLabel: "Accounts",

  // Marking activity as reviewed
  lookButton: "Mark as reviewed",
  lookSaving: "Saving…",
  lastLook: (when: string, who: string): string => `Last reviewed ${when}, by ${who}.`,
  lookSaved: (time: string): string =>
    `Saved. Marked as reviewed through ${time}. Only newer changes appear here.`,
  lookUncertain: {
    title: "Could not confirm whether this saved",
    body: "Check its status before making another change; nothing will be recorded twice.",
    action: "Check status",
  },
  lookStale: {
    title: "Newer changes have already been reviewed",
    body: "While this page was open, newer changes were marked as reviewed. Refresh to see the latest activity.",
    action: "Refresh",
  },
  lookIncomplete: {
    title: "Cannot mark as reviewed",
    body: "Part of this list could not be read, so something may be missing. Someone who can read all of it, such as the owner, can mark it as reviewed.",
  },
  lookDenied: {
    title: "Only someone who can close the books can mark activity as reviewed",
    body: "Ask the owner to mark these changes as reviewed.",
  },
  lookFailed: {
    title: "Could not save",
    body: "Nothing was recorded. Try again in a moment.",
    action: "Try again",
  },
  whyNot: {
    filtered:
      "You are looking at some of the changes. Clear your filters to mark all of them as reviewed.",
    window:
      "This list starts after unreviewed changes, so it cannot be marked as reviewed. Show everything since your last review first.",
    partial:
      "Part of this list could not be read, so it cannot be marked as reviewed yet. Someone who can read all of it, such as the owner, can.",
    withheld:
      "Part of this list is shown only to the owner, so it cannot be marked as reviewed here. The owner can.",
  },

  // When there is nothing to show
  emptyAfterLook: {
    title: "All activity reviewed",
    body: "No new changes since you last checked. Future updates will appear here.",
    action: "Show all changes",
  },
  emptyFiltered: {
    title: "No change matches these choices",
    body: "Try other words, or clear the choices.",
  },
  emptyWindow: {
    title: "Nothing has changed in this time",
    body: "Choose an earlier start to see more.",
    action: "Show all changes",
  },
  pastEnd: {
    title: "This page is past the end",
    body: "There are fewer changes than that.",
    action: "Go to the first page",
  },
  emptyBook: {
    title: "No activity recorded yet",
    body: "Entries, accounts, rules and who has access appear here as they are made.",
  },

  // Loading and failing
  loading: "Reading the changes…",
  failedTitle: "The changes could not be read",
  failedBody: "Nothing in your books has changed.",
  retry: "Try again",

  // What the list could not read
  unreadTitle: "A part of this list could not be read",
  unreadBody: "This list is not everything. These could not be read:",
} as const;

/** The name of a role, for "by an accountant": a role the book does not know is shown as it is. */
export const roleWords = (role: string): string => ROLES[role.toLowerCase()] ?? `a ${role}`;
