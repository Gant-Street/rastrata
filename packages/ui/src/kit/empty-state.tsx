import { Show, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { LedgerMark, type LedgerMarkName } from "./ledger-marks";

export interface EmptyStateProps {
  /** A few words that name what is missing, in bold: "Nothing imported yet". Optional: the sentence can
   * stand alone. */
  title?: string | undefined;
  /** The one sentence. It says what is true and what happens next, and never claims a success that has
   * not happened: "Nothing imported yet", not "Caught up". */
  children: JSX.Element;
  /** The one action, usually a `Button` or a link made to look like one. Two only where the plan says so
   * (a new book's Inbox offers to import a statement or to connect a bank). */
  action?: JSX.Element | undefined;
  /** Make the title a heading of this level, when the empty state is a section of its own. */
  headingLevel?: 2 | 3 | 4 | undefined;
  /** Announce it politely. Set it where the empty state replaces rows that were there a moment ago (a
   * filter found nothing), so a screen reader hears that the list is now empty. */
  live?: boolean | undefined;
  /** A small isometric drawing above the words, for a place worth marking: a list that is done, books that
   * balance, a year closed, a place ready for its first thing. Decoration only: the words say it all. */
  mark?: LedgerMarkName | undefined;
  /** `accomplished` where the empty state is the person's own work done (every transaction decided, the
   * account balanced to the cent, the year closed): a little more room around it, nothing louder. Only for
   * a success that has happened. */
  tone?: "default" | "accomplished" | undefined;
}

/** What a list, a table or a page says when there is nothing in it: one sentence and one action. A loading
 * list is not empty and a failed read is not empty either: those say so in their own words (a status line,
 * a `Notice` with Try again), and only a list that was read and had nothing in it uses this. Where the
 * emptiness is something the person did (caught up, balanced, closed), a quiet mark and a human sentence
 * may say so; it is never a banner, a colour or a celebration. */
export function EmptyState(props: EmptyStateProps): JSX.Element {
  return (
    <div
      class="rt-empty"
      role={props.live ? "status" : undefined}
      data-tone={props.tone === "accomplished" ? "accomplished" : undefined}
    >
      <Show when={props.mark}>{(name) => <LedgerMark name={name()} class="rt-empty-mark" />}</Show>
      <Show when={props.title}>
        <Dynamic
          component={props.headingLevel ? `h${props.headingLevel}` : "p"}
          class="rt-empty-title"
        >
          {props.title}
        </Dynamic>
      </Show>
      <p class="rt-empty-text">{props.children}</p>
      <Show when={props.action}>
        <div class="rt-empty-action">{props.action}</div>
      </Show>
    </div>
  );
}
