/**
 * Why an action could not do some transactions, said the way a person says it: grouped by reason, each
 * reason one sentence with its count, what is wrong and what to do ("2 are dated in March 2026, which is
 * closed. Reopen March or change their dates."). The service's reasons are written for programs and
 * agents (a period's id, "the ledger refused this entry"), so they are read by their code and, where a
 * code covers several causes, by the cause the service names; they are never shown as they are. A reason
 * the app has no words for is counted as "another reason", and the service's text is kept for a quiet
 * Details fold, so nothing is lost for support. A bare code is never shown.
 */
import { readTypedDate } from "../date-typed";
import { formatCurrencyName, formatMonth, monthName, storedDate } from "../format";
import type { PlainProblem } from "../problem-words";
import { words } from "./words";

/** One transaction an action could not do, as the service reported it. */
export interface InboxFailure {
  readonly itemId: string;
  readonly code?: string | undefined;
  readonly message?: string | undefined;
  readonly details?: readonly { readonly path: string; readonly message: string }[] | undefined;
}

/** What the page knows of a transaction from its row: its date and currency. */
export interface FailedRowFacts {
  readonly date?: string | undefined;
  readonly currency?: string | undefined;
}

/** One reason, with the transactions it is about. `raw` holds the service's own words, only for a reason
 * the app had no words for. */
export interface FailureGroup {
  readonly text: string;
  readonly ids: readonly string[];
  readonly raw?: readonly string[];
}

/** What a note says about the transactions an action could not do. */
export interface FailureSummary {
  /** At most `limit` reasons, the largest first, and "And 2 more reasons." when more were cut. */
  readonly lines: readonly string[];
  /** The service's own words for the reasons the app had no words for, among those shown. */
  readonly raw: readonly string[];
  /** Every transaction that could not be done, once each, so the list can show just them. */
  readonly ids: readonly string[];
}

type Kind =
  | "closed"
  | "pastEnd"
  | "beforeStart"
  | "outsideYears"
  | "currency"
  | "unmapped"
  | "zero"
  | "duplicate"
  | "linked"
  | "stale"
  | "noSuggestion"
  | "account"
  | "sameAccount"
  | "splits"
  | "draftGone"
  | "changedAlready"
  | "alreadyPosted"
  | "busy"
  | "changedMeanwhile"
  | "uncertain"
  | "refusedBefore"
  | "providerEvent"
  | "pair"
  | "gone"
  | "other";

const BY_CODE: Readonly<Record<string, Kind>> = {
  fiscal_period_admission: "closed",
  foreign_currency: "currency",
  source_unmapped: "unmapped",
  zero_amount: "zero",
  match_exists: "duplicate",
  already_matched: "linked",
  proposal_stale: "stale",
  no_proposal: "noSuggestion",
  account_unavailable: "account",
  same_account: "sameAccount",
  split_mismatch: "splits",
  split_invalid: "splits",
  draft_missing: "draftGone",
  wrong_status: "changedAlready",
  already_posted: "alreadyPosted",
  source_already_posted: "alreadyPosted",
  posting_conflict: "busy",
  read_conflict: "changedMeanwhile",
  source_claim_conflict: "changedMeanwhile",
  draft_version_conflict: "changedMeanwhile",
  stale_book_revision: "changedMeanwhile",
  posting_uncertain: "uncertain",
  not_a_bank_line: "providerEvent",
  pair_unavailable: "pair",
  item_not_found: "gone",
};

/** The cause a refusal names, for the codes that cover several (a posting the books refused, a date
 * outside the calendar, one refused before). Accounts are tried before months: an account "closed on" a
 * day is not a closed month. */
function causeIn(text: string): Kind | null {
  if (
    /does not accept postings|\bopen(?:s|ed) on\b|\bclosed on\b|not in the chart|does not exist in the chart/i.test(
      text,
    )
  )
    return "account";
  if (/\bis closed\b|closed period/i.test(text)) return "closed";
  if (/past the last fiscal year/i.test(text)) return "pastEnd";
  if (/\bbefore the (?:first day of the )?book's fiscal calendar/i.test(text)) return "beforeStart";
  if (/stale book revision/i.test(text)) return "changedMeanwhile";
  return null;
}

function kindOf(failure: InboxFailure): Kind {
  const code = failure.code ?? "";
  const text = failure.message ?? "";
  if (code === "calendar_not_configured") return causeIn(text) ?? "outsideYears";
  if (code === "posting_rejected" || code === "posting_invalid") return causeIn(text) ?? "other";
  if (code === "refused_earlier") return causeIn(text) ?? "refusedBefore";
  return BY_CODE[code] ?? "other";
}

/** The first date the service's text names, as "2026-03-03": it writes "2026-03-03" or "Mar 3, 2026". */
function dateIn(text: string): string | undefined {
  const iso = /\b\d{4}-\d{2}-\d{2}\b/.exec(text)?.[0];
  const short = /\b[A-Z][a-z]{2} \d{1,2}, \d{4}\b/.exec(text)?.[0];
  const typed = iso ?? short;
  if (typed === undefined) return undefined;
  const day = readTypedDate(typed, { year: 2000, month: 1, day: 1 });
  return day ? storedDate(day) : undefined;
}

/** The date a failure is about: the row's own, else the one the service's notes or text name. */
function dateOf(failure: InboxFailure, row: FailedRowFacts | undefined): string | undefined {
  if (row?.date) return row.date;
  for (const detail of failure.details ?? []) {
    const found = dateIn(detail.message);
    if (found) return found;
  }
  return dateIn(failure.message ?? "");
}

function currencyOf(failure: InboxFailure, row: FailedRowFacts | undefined): string | undefined {
  if (row?.currency) return row.currency;
  return /\bis in ([A-Z]{3})\b/.exec(failure.message ?? "")?.[1];
}

/** "February and March 2026", or "December 2025 and January 2026". */
function monthList(months: readonly string[]): string {
  const years = new Set(months.map((month) => month.slice(0, 4)));
  const names =
    years.size === 1
      ? months.map((month, index) =>
          index === months.length - 1 ? formatMonth(month) : monthName(Number(month.slice(5, 7))),
        )
      : months.map((month) => formatMonth(month));
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const sortedUnique = (values: readonly (string | undefined)[]): string[] | null =>
  values.some((value) => value === undefined) ? null : [...new Set(values as string[])].sort();

function sentence(kind: Kind, members: readonly Member[]): string {
  const count = members.length;
  const f = words.failures;
  switch (kind) {
    case "closed": {
      const months = sortedUnique(members.map((member) => member.date?.slice(0, 7)));
      if (months === null) return f.closedSomewhere(count);
      const [only] = months;
      if (months.length === 1 && only !== undefined)
        return f.closedMonth(count, formatMonth(only), monthName(Number(only.slice(5, 7))));
      return months.length <= 3
        ? f.closedMonths(count, monthList(months))
        : f.closedSomewhere(count);
    }
    case "pastEnd":
    case "beforeStart": {
      const days = sortedUnique(members.map((member) => member.date));
      const day = days?.length === 1 ? days[0] : undefined;
      return kind === "pastEnd" ? f.pastEnd(count, day) : f.beforeStart(count, day);
    }
    case "currency": {
      const code = members[0]?.currency;
      return f.currency(count, code === undefined ? undefined : formatCurrencyName(code));
    }
    case "other":
      return f.other(count);
    default:
      return f[kind](count);
  }
}

interface Member {
  readonly id: string;
  readonly date?: string | undefined;
  readonly currency?: string | undefined;
  readonly raw?: string | undefined;
}

/** The reasons, the largest first. A currency is a reason of its own for each currency. */
export function failureGroups(
  failures: readonly InboxFailure[],
  rowOf: (itemId: string) => FailedRowFacts | undefined = () => undefined,
): FailureGroup[] {
  const groups = new Map<string, { kind: Kind; members: Member[] }>();
  for (const failure of failures) {
    const kind = kindOf(failure);
    const row = rowOf(failure.itemId);
    const currency = kind === "currency" ? currencyOf(failure, row) : undefined;
    const key = kind === "currency" ? `currency:${currency ?? ""}` : kind;
    const message = failure.message?.trim();
    const member: Member = {
      id: failure.itemId,
      date: dateOf(failure, row),
      currency,
      ...(kind === "other" && message ? { raw: message } : {}),
    };
    const group = groups.get(key);
    if (group) group.members.push(member);
    else groups.set(key, { kind, members: [member] });
  }
  return [...groups.values()]
    .map(({ kind, members }): FailureGroup => {
      const raw = [...new Set(members.flatMap((member) => (member.raw ? [member.raw] : [])))];
      return {
        text: sentence(kind, members),
        ids: members.map((member) => member.id),
        ...(raw.length > 0 ? { raw } : {}),
      };
    })
    .sort((a, b) => b.ids.length - a.ids.length);
}

/** What a note says: the largest `limit` reasons, a line for the reasons that were cut, the service's
 * words for the ones the app had none for, and every transaction, so the list can show just them. */
export function failureSummary(
  failures: readonly InboxFailure[],
  rowOf?: (itemId: string) => FailedRowFacts | undefined,
  limit = 4,
): FailureSummary {
  const groups = failureGroups(failures, rowOf);
  const shown = groups.slice(0, limit);
  const cut = groups.length - shown.length;
  return {
    lines: [
      ...shown.map((group) => group.text),
      ...(cut > 0 ? [words.failures.moreReasons(cut)] : []),
    ],
    raw: shown.flatMap((group) => group.raw ?? []),
    ids: [...new Set(failures.map((failure) => failure.itemId))],
  };
}

/** What a transaction that could not be posted says on its own row and in its pane: the reason the
 * service kept, in the app's words, with its month named from its date. A reason the app cannot read
 * is said plainly, and its text kept in `raw` for the pane's quiet Details fold. */
export function postRefusal(reason: string, date?: string): PlainProblem {
  const r = words.failures.row;
  switch (causeIn(reason)) {
    case "closed":
      return { text: date ? r.closed(monthName(Number(date.slice(5, 7)))) : r.closedSomewhere };
    case "pastEnd":
      return { text: r.pastEnd };
    case "beforeStart":
      return { text: r.beforeStart };
    case "account":
      return { text: r.account };
    case "changedMeanwhile":
      return { text: r.busy };
  }
  if (/fiscal calendar/i.test(reason)) return { text: r.outsideYears };
  if (/kept changing/i.test(reason)) return { text: r.busy };
  if (/\bdraft\b.*\bdiscarded\b/i.test(reason)) return { text: r.draftGone };
  if (/did not confirm/i.test(reason)) return { text: r.uncertain };
  const raw = reason.trim();
  return { text: r.other, ...(raw === "" ? {} : { raw }) };
}
