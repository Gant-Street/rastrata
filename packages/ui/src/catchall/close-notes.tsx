import { For, type JSX, Show } from "solid-js";
import { Button } from "../button";
import { UiLink } from "../kit/link";
import { ToneMarker } from "../kit/tone-marker";
import { Money } from "../money";
import { placeDetail } from "./logic";
import type { CloseNote } from "./types";
import { catchallWords } from "./words";

/** What a month says besides what stands in its way: money collecting in an account for what fits nowhere
 * else, or that the account could not be checked (a failure, with Try again when the host can read the
 * month again). Each note is a row of the card's "Worth a look" list, which says once that none of it stops
 * the close: its heading, its sentence, the payees that took the most as grey lines with their figures at the
 * right, and a link to the transactions. A note is not a step. What a bank wrote, and the names of payees, are
 * text: shown as it is, never read as anything else. Set it inside a list. */
export function CloseNotes(props: {
  notes: readonly CloseNote[];
  /** Read the month again, for a note that could not be checked. */
  onRetry?: (() => void) | undefined;
}): JSX.Element {
  const w = catchallWords.notes;
  return (
    <For each={props.notes}>
      {(note) => (
        <li class="rt-close-worth-row rt-close-note" data-state={note.state}>
          <h4>
            <Show when={note.state === "not_checked"}>
              <ToneMarker tone="problem" />
            </Show>
            <bdi dir="auto">{note.title}</bdi>
          </h4>
          <p>
            <bdi dir="auto">{note.text}</bdi>
          </p>
          <Show when={note.largest.length > 0}>
            <ul class="rt-close-note-places" aria-label={w.largestHeading(note.role ?? "expense")}>
              <For each={note.largest}>
                {(place) => (
                  <li>
                    <span class="rt-close-note-name">
                      <bdi dir="auto">{place.name}</bdi>
                      <Show when={placeDetail(place.kind)}>
                        {(detail) => <small>{detail()}</small>}
                      </Show>
                    </span>
                    <span class="rt-number">
                      <Money value={place.amount} />
                    </span>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <Show when={note.state === "not_checked" && props.onRetry}>
            <p class="rt-close-note-actions">
              <Button
                variant="secondary"
                size="sm"
                label={w.retry}
                onClick={() => props.onRetry?.()}
              />
            </p>
          </Show>
          <Show when={note.href}>
            {(href) => (
              <p>
                <UiLink href={href()} aria-label={w.seeIn(note.accountName)}>
                  {w.see}
                </UiLink>
              </p>
            )}
          </Show>
        </li>
      )}
    </For>
  );
}
