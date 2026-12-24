import { createUniqueId, For, Show } from "solid-js";
import type { RuleRevisionRow } from "./types";
import { words } from "./words";

/** Who made a change, as the start of its sentence: "You", the agent by its name, or "Rastrata". */
const who = (by: RuleRevisionRow["by"]) =>
  by.kind === "agent"
    ? words.agentName(by.name)
    : by.kind === "service"
      ? words.madeByRastrata
      : words.madeByPerson;

/** One revision in one spoken sentence: "Claude changed the conditions and the suggestion." */
function said(revision: RuleRevisionRow): string {
  const subject = who(revision.by);
  if (revision.changed.includes("created")) return words.historyCreatedBy(subject);
  if (revision.changed.includes("deleted")) return words.historyDeletedBy(subject);
  const parts = revision.changed.map((part) => words.changedParts[part] ?? part);
  return parts.length === 0
    ? words.historyNothingBy(subject)
    : words.historyChangedBy(subject, words.listed(parts));
}

/** Who changed a rule, when, and which parts, newest first, as an activity feed: a sentence for each change,
 * the note left with it under it, and the time in grey, on a line of markers. Earlier revisions are never
 * edited or removed: this is the record a reviewer reads to see whether a person or an agent made a change. */
export function RuleHistory(props: { revisions: readonly RuleRevisionRow[] }) {
  const headingId = createUniqueId();
  return (
    <section class="rt-rules-history" aria-labelledby={headingId}>
      <h2 id={headingId}>{words.historyTitle}</h2>
      <Show
        when={props.revisions.length > 0}
        fallback={<p class="rt-hint">{words.historyEmpty}</p>}
      >
        <ol class="rt-rules-history-feed">
          <For each={props.revisions}>
            {(revision) => (
              <li>
                <span class="rt-rules-history-what">{said(revision)}</span>
                <Show when={revision.note}>
                  {(note) => (
                    <span class="rt-rules-history-note">
                      <bdi>{note()}</bdi>
                    </span>
                  )}
                </Show>
                <span class="rt-rules-history-when">{revision.at}</span>
              </li>
            )}
          </For>
        </ol>
      </Show>
    </section>
  );
}
