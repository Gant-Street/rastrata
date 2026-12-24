import { createUniqueId, For, type JSX, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { byWords, isCaller, sameMaker } from "../changes/logic";
import type { MakerView } from "../changes/types";
import { DateValue } from "../date-value";
import {
  type EntryHistoryEventView,
  type EntryMakersView,
  historySaysMore,
  known,
  madeByKnown,
} from "./entry-history-logic";
import { ATTACHMENT_KIND_LABELS, type EntryAttachmentKind } from "./entry-notes";

export type {
  EntryHistoryEventView,
  EntryHistoryKind,
  EntryMakersView,
} from "./entry-history-logic";
export { historySaysMore, madeByKnown } from "./entry-history-logic";

export const entryHistoryWords = {
  title: "History",
  postedLead: "Posted on",
  by: "by",
  /** After an agent's name at the end of the line: "by weekly-run, your agent." */
  yourAgent: ", your agent",
  /** After an agent's name at the start of a sentence in the feed: "weekly-run, your agent, posted it". */
  yourAgentThen: ", your agent,",
  approved: "approved it.",
  /** What a maker did, said after their name: "weekly-run posted it". */
  did: {
    created: "created it",
    posted: "posted it",
    reversed: "reversed it",
    noteAdded: "added a note",
    noteChanged: "changed the note",
  },
  attached: (kind: EntryAttachmentKind | undefined): string => {
    const label = ATTACHMENT_KIND_LABELS[kind ?? "other"].toLowerCase();
    return `added ${/^[aeiou]/.test(label) ? "an" : "a"} ${label}`;
  },
  /** Who did it, at the start of a sentence. */
  subject: {
    you: "You",
    owner: "The owner",
    member: "A member",
    role: (role: string): string => `The ${role.toLowerCase()}`,
    service: "Rastrata",
    agent: "An agent",
  },
} as const;

/** Who did something, in words, when it is not an agent's own name: "You", "The owner", "The accountant",
 * "A member", "Rastrata". Built on the names Activity gives (`byWords`), so the two never disagree. */
function plainSubject(maker: MakerView, caller: MakerView | undefined): string {
  const w = entryHistoryWords.subject;
  if (isCaller(maker, caller)) return w.you;
  switch (maker.kind) {
    case "owner":
      return w.owner;
    case "person": {
      const role = byWords(maker, caller).text;
      return role === "Member" ? w.member : w.role(role);
    }
    case "service":
      return w.service;
    default:
      return w.agent;
  }
}

/** An agent's own name, when the maker is an agent other than the reader. */
const agentName = (maker: MakerView, caller: MakerView | undefined): string | undefined =>
  maker.kind === "agent" && !isCaller(maker, caller) ? byWords(maker, caller).name : undefined;

/** Who did something, at the start of a sentence: "You", "The owner", "The accountant", "Rastrata", or an agent's
 * own name, called "your agent" the first time when its name does not say it is one. */
function Subject(props: { maker: MakerView; caller?: MakerView | undefined; first: boolean }) {
  return (
    <Show
      when={agentName(props.maker, props.caller)}
      fallback={plainSubject(props.maker, props.caller)}
    >
      {(name) => (
        <>
          <bdi class="rt-entry-maker">{name()}</bdi>
          <Show when={props.first && byWords(props.maker, props.caller).agentBadge}>
            {entryHistoryWords.yourAgentThen}
          </Show>
        </>
      )}
    </Show>
  );
}

/** A maker at the end of a sentence: "you", "the owner", "the accountant", "Rastrata", or an agent's own name, called
 * "your agent" when its name does not say it is one ("weekly-run, your agent"). The name comes last so that any
 * name reads well, a name with words of its own in it ("Agent on MacBook-Pro") too. */
function SentenceMaker(props: { maker: MakerView; caller?: MakerView | undefined }) {
  const plain = (): string => {
    const text = plainSubject(props.maker, props.caller);
    return text === entryHistoryWords.subject.service
      ? text
      : `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  };
  return (
    <Show when={agentName(props.maker, props.caller)} fallback={plain()}>
      {(name) => (
        <>
          <bdi class="rt-entry-maker">{name()}</bdi>
          <Show when={byWords(props.maker, props.caller).agentBadge}>
            {entryHistoryWords.yourAgent}
          </Show>
        </>
      )}
    </Show>
  );
}

/** The line under an entry's date: on what day it was posted and by whom, and who approved it when someone else did
 * ("Posted on Dec 9, 2026 by Agent on MacBook-Pro. You approved it."). Says nothing when the books did not record who
 * posted it. A page sets it as a paragraph of its own (`block`); the drawer sets it inside the line under its
 * title. */
export function EntryMadeBy(
  props: EntryMakersView & { class?: string | undefined; block?: boolean | undefined },
): JSX.Element {
  return (
    <Show when={madeByKnown(props) ? props.postedBy : undefined}>
      {(maker) => (
        <Dynamic component={props.block ? "p" : "span"} class={props.class ?? "rt-entry-made-by"}>
          {entryHistoryWords.postedLead} <DateValue value={props.postedAt ?? ""} dateOnly />{" "}
          {entryHistoryWords.by} <SentenceMaker maker={maker()} caller={props.caller} />.
          <Show when={known(props.approvedBy) ? props.approvedBy : undefined}>
            {(approver) => (
              <>
                {" "}
                <Subject maker={approver()} caller={props.caller} first />{" "}
                {entryHistoryWords.approved}
              </>
            )}
          </Show>
        </Dynamic>
      )}
    </Show>
  );
}

/** The foot of an entry: everything done to it, oldest first, as a feed. Each is a sentence that says who did what
 * ("weekly-run, your agent, posted it"), with when under it in grey. A maker the books did not record is left out
 * rather than guessed. Shown only when it says more than the line under the date. */
export function EntryHistory(props: {
  events?: readonly EntryHistoryEventView[] | undefined;
  caller?: MakerView | undefined;
  /** Who the line under the date names, so a history that only repeats it is left out. */
  postedBy?: MakerView | undefined;
  approvedBy?: MakerView | undefined;
}): JSX.Element {
  const titleId = createUniqueId();
  const shown = () => (props.events ?? []).filter((event) => known(event.by));
  const did = (event: EntryHistoryEventView, index: number): string => {
    const w = entryHistoryWords;
    switch (event.kind) {
      case "created":
        return w.did.created;
      case "posted":
        return w.did.posted;
      case "reversed":
        return w.did.reversed;
      case "noted":
        return shown()
          .slice(0, index)
          .some((earlier) => earlier.kind === "noted")
          ? w.did.noteChanged
          : w.did.noteAdded;
      case "attached":
        return w.attached(event.attachment);
    }
  };
  /** Whether this is the first event by its maker, where an agent is called "your agent". */
  const firstBy = (index: number): boolean => {
    const maker = shown()[index]?.by;
    return (
      maker !== undefined &&
      !shown()
        .slice(0, index)
        .some((earlier) => sameMaker(earlier.by, maker))
    );
  };
  return (
    <Show
      when={historySaysMore(props.events, {
        postedBy: props.postedBy,
        approvedBy: props.approvedBy,
      })}
    >
      <section class="rt-entry-history" aria-labelledby={titleId}>
        <h2 id={titleId}>{entryHistoryWords.title}</h2>
        <ol class="rt-entry-history-list">
          <For each={shown()}>
            {(event, index) => (
              <li data-kind={event.kind}>
                <span class="rt-entry-history-what">
                  <Subject maker={event.by} caller={props.caller} first={firstBy(index())} />{" "}
                  {did(event, index())}
                </span>
                <DateValue class="rt-entry-history-when" value={event.at} />
              </li>
            )}
          </For>
        </ol>
      </section>
    </Show>
  );
}
