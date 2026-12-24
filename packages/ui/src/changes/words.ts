/** Every word the Activity (Changes) components own, in one place, in direct accounting terms.
 * Data (service summaries, names, dates, amounts) never lives in this file. */
import { formatCount } from "../format";
import type { ChangeKindId, MakerKind, SubjectKind } from "./types";
import type { SinceChoice, WhatGroup } from "./url-state";

const many = (count: number, one: string, other: string): string =>
  `${formatCount(count)} ${count === 1 ? one : other}`;

/** Short event label shown beside each row's description. */
export const kindWords: Readonly<Record<ChangeKindId, string>> = {
  "entry.posted": "Posted",
  "entry.reversed": "Reversed",
  "period.closed": "Period closed",
  "period.reopened": "Period reopened",
  "calendar.extended": "Calendar",
  "account.added": "Account",
  "account.changed": "Account",
  "account.closed": "Account",
  "account.reopened": "Account",
  "account.tagged": "Account",
  "rule.created": "Rule",
  "rule.changed": "Rule",
  "payee.created": "Payee",
  "payee.changed": "Payee",
  "reconciliation.completed": "Reconciled",
  "reconciliation.voided": "Voided",
  "access.granted": "Access",
  "access.revoked": "Access",
  "book.opened": "Books",
  "book.changed": "Books",
};

/** Fallback labels when an actor has no custom name. */
export const makerKindWords: Readonly<Record<MakerKind, string>> = {
  owner: "Owner",
  person: "Member",
  agent: "Agent",
  service: "Rastrata",
  unknown: "System",
};

const ROLES: Readonly<Record<string, string>> = {
  owner: "Owner",
  admin: "Admin",
  accountant: "Accountant",
  member: "Member",
};

/** Link text for non-entry subjects; journal entries open directly from their title into the drawer. */
export const openWords: Readonly<Record<SubjectKind, string | null>> = {
  journal: "Details",
  account: "View",
  rule: "View",
  payee: "View",
  period: "View",
  calendar: "View",
  reconciliation: "View",
  token: "View",
  member: "View",
  book: null,
};

export const sinceWords: Readonly<Record<SinceChoice, string>> = {
  look: "Since last review",
  close: "Since last close",
  week: "Last 7 days",
  month: "Last 30 days",
  year: "This year",
  all: "All time",
};

export const whatWords: Readonly<Record<"" | WhatGroup, string>> = {
  "": "All types",
  entries: "Entries",
  periods: "Periods & calendar",
  accounts: "Accounts",
  rules: "Rules",
  payees: "Payees",
  reconciliations: "Reconciliations",
  access: "Access",
};

export const words = {
  title: "Activity",
  description: "Entries, rules, payees, accounts, and access changes in your books.",
  help: [
    "Every posted or reversed entry, period close, account change, rule or payee edit, reconciliation, and access update is listed here, newest first.",
    "Posted entries are immutable. Corrections are recorded as linked reversals and appear here alongside the original entry.",
    "Mark activity as reviewed once you have checked it so future visits highlight only newer changes.",
  ],

  // Filters
  filtersLabel: "Filter activity",
  /** The phone's one button for Range, Actor and Type, and the sheet it opens. */
  filters: "Filters",
  filtersSet: (count: number): string => `Filters (${count})`,
  close: "Close",
  since: "Range",
  who: "Actor",
  what: "Type",
  search: "Search",
  searchPlaceholder: "Search activity…",
  anyone: "All actors",
  people: "People",
  agents: "Agents",
  clear: "Clear filters",

  // Summary strip
  changesShown: (shown: number, all: number): string =>
    shown === all
      ? many(all, "change", "changes")
      : `${formatCount(shown)} of ${many(all, "change", "changes")}`,
  sinceSentence: (since: string): string => `Since ${since}`,
  sinceStart: "Since the books began",
  sinceStartNeverReviewed: "Since the books began. Nothing has been reviewed yet.",
  untilSentence: (until: string): string => `through ${until}`,
  showWhatIsNew: "Show unreviewed",
  changesNoun: (count: number): string => (count === 1 ? "change" : "changes"),
  makersLabel: "Filter by actor",
  makerSystem: "System",
  you: "You",
  youLower: "you",
  agentRole: "Agent",

  // Rows
  dayToday: "Today",
  dayYesterday: "Yesterday",
  by: {
    you: "You",
    owner: "Owner",
    service: "Rastrata",
    agent: "",
    unknown: "System",
  },
  entryNumber: (number: number): string => `#${number}`,
  /** The day an entry is for, after its number, when it was posted on another day: "#23, dated Apr 1, 2026". */
  dated: (date: string): string => `, dated ${date}`,
  moreAccounts: (more: number): string => `+${formatCount(more)} more`,
  accountsLabel: "Accounts",
  /** What a maker did to an entry, after their name: "weekly-run posted ADOBE CREATIVE CLOUD". */
  posted: "posted",
  /** Who made a change whose sentence does not start with what was done, in the grey line under it. */
  byMaker: "by",
  /** Who made a change, at the start of its sentence. */
  subject: {
    you: "You",
    owner: "The owner",
    member: "A member",
    /** The word `roleWords` gives a member with no other role. */
    memberRole: "Member",
    role: (role: string): string => `The ${role.toLowerCase()}`,
    service: "Rastrata",
    agent: "An agent",
    unknown: "The system",
  },

  // Review status
  lookButton: "Mark as reviewed",
  lookSaving: "Saving…",
  lastLook: (when: string, who: string): string => `Last reviewed ${when} by ${who}`,
  lookSaved: (time: string): string => `Marked as reviewed through ${time}.`,
  lookUncertain: {
    title: "Could not confirm whether review was saved",
    body: "Check status before trying again. Reviews are never recorded twice.",
    action: "Check status",
  },
  lookStale: {
    title: "Newer activity was already reviewed",
    body: "Someone marked newer changes as reviewed while this view was open. Refresh to update.",
    action: "Refresh",
  },
  lookIncomplete: {
    title: "Cannot mark as reviewed",
    body: "Part of the activity log could not be loaded. Someone with full access can mark it as reviewed.",
  },
  lookDenied: {
    title: "Only users who can close the books can mark activity as reviewed",
    body: "Ask the owner to mark these changes as reviewed.",
  },
  lookFailed: {
    title: "Could not save review",
    body: "Nothing was recorded. Try again in a moment.",
    action: "Try again",
  },
  whyNot: {
    filtered: "Clear filters to mark all unreviewed activity as reviewed.",
    window: "This range skips older unreviewed changes. Switch to unreviewed activity first.",
    partial: "Part of this list could not be loaded, so it cannot be marked as reviewed yet.",
    withheld:
      "Some access events are visible only to the owner, so this list cannot be marked as reviewed here.",
  },

  // Empty states
  emptyAfterLook: {
    title: "All caught up",
    body: "No new activity since your last review.",
    action: "Show all activity",
  },
  emptyFiltered: {
    title: "No matching activity",
    body: "Try a different search or clear your filters.",
  },
  emptyWindow: {
    title: "No activity in this range",
    body: "Choose an earlier range to see older changes.",
    action: "Show all activity",
  },
  pastEnd: {
    title: "Nothing on this page",
    body: "There are fewer changes than this page number.",
    action: "Go to page 1",
  },
  emptyBook: {
    title: "No activity yet",
    body: "Entries, accounts, rules, payees, and access changes will appear here.",
  },

  // Loading & errors
  loading: "Loading activity…",
  failedTitle: "Could not load activity",
  failedBody: "Your books are unchanged.",
  retry: "Try again",

  // Partial read warning
  unreadTitle: "Some activity sources could not be loaded",
  unreadBody: "This list may be incomplete:",
} as const;

/** Capitalized role name for a workspace member ("Accountant", "Admin"). */
export const roleWords = (role: string): string => {
  const known = ROLES[role.toLowerCase()];
  if (known !== undefined) return known;
  return role === "" ? "Member" : `${role.charAt(0).toUpperCase()}${role.slice(1)}`;
};
