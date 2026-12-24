/** Pure view logic for Activity (Changes): actor display names, filter choices, day grouping, and
 * review eligibility. No clock or DOM access. */
import { formatDate, formatTime, formatWeekdayDate } from "../format";
import type { ChangeListView, ChangeView, MakerCountView, MakerView } from "./types";
import {
  addDays,
  filtersActive,
  isStartDate,
  SINCE_CHOICES,
  WHAT_GROUPS,
  type ChangesScreenState,
} from "./url-state";
import { makerKindWords, roleWords, sinceWords, whatWords, words } from "./words";

/** Whether two actor references name the same actor. */
export function sameMaker(left: MakerView, right: MakerView): boolean {
  if (left.kind !== right.kind) return false;
  if (left.id !== undefined || right.id !== undefined) return left.id === right.id;
  return left.label === right.label;
}

/** Whether the actor is the currently signed-in viewer. */
export const isCaller = (maker: MakerView, caller: MakerView | undefined): boolean =>
  caller !== undefined && sameMaker(maker, caller);

/** Whether an agent's own name already mentions "agent" (so we never show redundant "Agent" badges). */
export const labelMentionsAgent = (label: string): boolean => /\bagent\b/i.test(label);

/** Clean actor attribution for a row: keeps untrusted names in `name` so the UI wraps them in `<bdi>`. */
export function byWords(
  maker: MakerView,
  caller?: MakerView,
): { text: string; name?: string; agentBadge?: boolean } {
  if (isCaller(maker, caller)) return { text: words.by.you };
  switch (maker.kind) {
    case "owner":
      return { text: words.by.owner };
    case "person":
      return { text: roleWords(maker.label) };
    case "service":
      return { text: words.by.service };
    case "agent": {
      const label = maker.label.trim();
      return label === ""
        ? { text: makerKindWords.agent }
        : { text: "", name: label, agentBadge: !labelMentionsAgent(label) };
    }
    case "unknown":
      return { text: words.by.unknown };
  }
}

/** Display name for an actor in sentences, filter dropdowns, and chips (zero "the agent Agent" stutter). */
export function makerName(maker: MakerView, caller?: MakerView): string {
  const base = (() => {
    switch (maker.kind) {
      case "owner":
        return makerKindWords.owner;
      case "person":
        return roleWords(maker.label);
      case "service":
        return makerKindWords.service;
      case "agent": {
        const label = maker.label.trim();
        return label === "" ? makerKindWords.agent : label;
      }
      case "unknown":
        return makerKindWords.unknown;
    }
  })();
  return isCaller(maker, caller) ? `${words.you} (${base})` : base;
}

/** Stable query-string value identifying an actor filter. */
export function whoValue(maker: MakerView): string {
  if (maker.kind === "owner" || maker.kind === "unknown") return maker.kind;
  if (maker.id !== undefined && maker.id !== "") return `${maker.kind}@${maker.id}`;
  return `${maker.kind}:${maker.label}`;
}

export interface Choice {
  readonly value: string;
  readonly label: string;
}

/** Actor filter choices: All actors, kind groups when >1 exists, then each individual actor with count. */
export function whoChoices(
  actors: readonly MakerCountView[],
  caller: MakerView | undefined,
  selected: string,
): readonly Choice[] {
  // "All actors" and a kind of maker carry no figure: a count there reads as a number of people. Each maker
  // has the count of their changes, as on the strip of makers under the filters.
  const choices: Choice[] = [{ value: "", label: words.anyone }];
  for (const [kind, label] of [
    ["person", words.people],
    ["agent", words.agents],
  ] as const) {
    const of = actors.filter((actor) => actor.by.kind === kind);
    if (of.length > 1) choices.push({ value: kind, label });
  }
  for (const actor of actors) {
    const name = makerName(actor.by, caller);
    const suffix =
      actor.by.kind === "agent" &&
      !isCaller(actor.by, caller) &&
      !labelMentionsAgent(actor.by.label)
        ? `, ${words.agentRole.toLowerCase()}`
        : "";
    choices.push({ value: whoValue(actor.by), label: `${name}${suffix} (${actor.count})` });
  }
  if (selected !== "" && !choices.some((choice) => choice.value === selected))
    choices.push({ value: selected, label: `${nameOfValue(selected)} (0)` });
  return choices;
}

function nameOfValue(value: string): string {
  const match = /^(owner|person|agent|service|unknown)(?:@(.+)|:(.+))?$/.exec(value);
  if (!match) return value;
  const kind = match[1] as MakerView["kind"];
  if (match[3] !== undefined) return makerName({ kind, label: match[3] });
  if (match[2] !== undefined) return `${makerKindWords[kind]} ${match[2].slice(0, 8)}`;
  return kind === "person" ? words.people : makerKindWords[kind];
}

export function sinceChoices(selected: string): readonly Choice[] {
  const choices: Choice[] = SINCE_CHOICES.map((value) => ({ value, label: sinceWords[value] }));
  if (isStartDate(selected)) choices.push({ value: selected, label: formatDate(selected) });
  return choices;
}

export function whatChoices(): readonly Choice[] {
  return [
    { value: "", label: whatWords[""] },
    ...WHAT_GROUPS.map((value) => ({ value, label: whatWords[value] })),
  ];
}

export interface DayGroup {
  readonly day: string;
  readonly heading: string;
  readonly when: string;
  readonly changes: readonly ChangeView[];
}

export const dayOf = (instant: string, timeZone?: string): string =>
  formatDate(instant, { format: "iso", timeZone });

export function groupByDay(
  changes: readonly ChangeView[],
  today: string,
  timeZone?: string,
): readonly DayGroup[] {
  const yesterday = addDays(today, -1);
  const groups: { day: string; changes: ChangeView[] }[] = [];
  for (const change of changes) {
    const day = dayOf(change.at, timeZone);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.changes.push(change);
    else groups.push({ day, changes: [change] });
  }
  return groups.map((group) => ({
    day: group.day,
    heading:
      group.day === today
        ? words.dayToday
        : group.day === yesterday
          ? words.dayYesterday
          : formatWeekdayDate(group.day),
    when: group.day === today || group.day === yesterday ? formatDate(group.day) : "",
    changes: group.changes,
  }));
}

export const timeOf = (instant: string, timeZone?: string): string => {
  const moment = new Date(instant);
  return Number.isNaN(moment.getTime()) ? instant : formatTime(moment, { timeZone });
};

export const changesInWindow = (list: ChangeListView): number =>
  list.sources
    .filter((source) => source.name !== "review")
    .reduce((sum, source) => sum + source.changes, 0);

export const unreadSources = (list: ChangeListView) =>
  list.sources.filter((source) => !source.read);

const atOrBefore = (left: string, right: string): boolean => {
  try {
    return BigInt(left) <= BigInt(right);
  } catch {
    return false;
  }
};

export function reachesLastLook(list: ChangeListView): boolean {
  const review = list.lastReview;
  if (review === null) return list.window.sinceRevision === "0" && list.window.sinceAt === null;
  return (
    atOrBefore(list.window.sinceRevision, review.upToRevision) &&
    (list.window.sinceAt === null || list.window.sinceAt <= review.upToAt)
  );
}

export type MarkVerdict =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: "filtered" | "window" | "partial" | "withheld" | "nothing";
    };

export function markVerdict(list: ChangeListView, state: ChangesScreenState): MarkVerdict {
  if (unreadSources(list).some((source) => source.name !== "review"))
    return { ok: false, reason: "partial" };
  if (list.sources.some((source) => (source.withheld ?? null) !== null))
    return { ok: false, reason: "withheld" };
  if (filtersActive(state) || list.window.until !== null) return { ok: false, reason: "filtered" };
  if (!reachesLastLook(list)) return { ok: false, reason: "window" };
  if (list.count === 0) return { ok: false, reason: "nothing" };
  return { ok: true };
}

export type EmptyKind = "after-look" | "filtered" | "window" | "book";

export function emptyKind(list: ChangeListView, state: ChangesScreenState): EmptyKind {
  if (filtersActive(state)) return "filtered";
  if (state.since === "look" && list.lastReview !== null) return "after-look";
  if (state.since === "all") return "book";
  return "window";
}
