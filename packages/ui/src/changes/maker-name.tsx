import { Show } from "solid-js";
import { byWords, isCaller } from "./logic";
import type { MakerView } from "./types";
import { words } from "./words";

/** A maker as an Activity row names them: "You", "Owner", a member's role, "Rastrata", or an agent's own name with
 * the Agent tag when the name does not say it is one. An entry's history draws a maker with this, so the two never
 * name one maker two ways. An agent's name is text somebody chose, so it is kept in a `<bdi>`. */
export function MakerName(props: { maker: MakerView; caller?: MakerView | undefined }) {
  const by = () => byWords(props.maker, props.caller);
  return (
    <>
      <Show when={by().text !== ""}>{by().text}</Show>
      <Show when={by().name}>{(name) => <bdi class="rt-change-name">{name()}</bdi>}</Show>
      <Show when={by().agentBadge}>
        <span class="rt-change-role-tag">{words.agentRole}</span>
      </Show>
    </>
  );
}

/** A maker as the subject of a sentence in the Activity feed: "You", "The owner", "The accountant", "Rastrata", or
 * an agent's own name, with no tag (the strip of makers above the list says which are agents). `inSentence` is the
 * same maker in the middle of a sentence ("by the owner"). */
export function MakerSubject(props: {
  maker: MakerView;
  caller?: MakerView | undefined;
  inSentence?: boolean | undefined;
}) {
  const by = () => byWords(props.maker, props.caller);
  const plain = (): string => {
    const w = words.subject;
    if (isCaller(props.maker, props.caller)) return w.you;
    switch (props.maker.kind) {
      case "owner":
        return w.owner;
      case "person":
        return by().text === words.subject.memberRole ? w.member : w.role(by().text);
      case "service":
        return w.service;
      case "agent":
        return w.agent;
      case "unknown":
        return w.unknown;
    }
  };
  const said = (): string => {
    const text = plain();
    // "Rastrata" keeps its capital in the middle of a sentence; the others are common words.
    return props.inSentence && props.maker.kind !== "service" ? text.toLowerCase() : text;
  };
  return (
    <Show when={!isCaller(props.maker, props.caller) ? by().name : undefined} fallback={said()}>
      {(name) => <bdi class="rt-change-name">{name()}</bdi>}
    </Show>
  );
}
