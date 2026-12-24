import { Index, type JSX, Show } from "solid-js";

export interface BookFact {
  readonly label: string;
  readonly value: JSX.Element;
  /** The one thing a person does about this fact, at the end of its row: a button ("Change") or a link
   * drawn as one ("Close the books"). */
  readonly action?: JSX.Element;
  /** What has to be said about this fact just now, under its row: a change that was made, or one whose
   * reply was lost. */
  readonly note?: JSX.Element;
}

/** What is true of the book, as rows of a name and a value under one heavy rule. A row is read, not typed
 * in: a fact a person can change carries its button at the end of the row and the change happens in a
 * dialog. With a `title` the block says what it is, and with a `hint` why its facts stand as they do. */
export function BookFacts(props: {
  label: string;
  title?: string;
  hint?: string;
  facts: readonly BookFact[];
}): JSX.Element {
  return (
    <section class="rt-settings-block" aria-label={props.label}>
      <Show when={props.title || props.hint}>
        <div class="rt-settings-head rt-settings-head--stacked">
          <Show when={props.title}>{(title) => <h2 class="rt-settings-label">{title()}</h2>}</Show>
          <Show when={props.hint}>{(hint) => <p class="rt-settings-sub">{hint()}</p>}</Show>
        </div>
      </Show>
      <dl class="rt-facts">
        {/* A row is drawn once and follows its fact, so a value that changes (the month, after it is changed)
            does not draw the row again and its button keeps the focus. */}
        <Index each={props.facts}>
          {(fact) => (
            <div class="rt-fact" data-action={fact().action ? "" : undefined}>
              <dt>{fact().label}</dt>
              <dd>{fact().value}</dd>
              <Show when={fact().action}>
                <dd class="rt-fact-action">{fact().action}</dd>
              </Show>
              <Show when={fact().note}>
                <dd class="rt-fact-note">{fact().note}</dd>
              </Show>
            </div>
          )}
        </Index>
      </dl>
    </section>
  );
}
