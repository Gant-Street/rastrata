import { type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { EmptyState } from "../kit";
import { UiLink } from "../kit/link";
import { Notice } from "../notice";
import { words } from "./words";

/** A state the Tax screen can be in that is not a failure: there is no book yet, or the book's calendar does
 * not cover the year. Each says what is true and where to go next, and shows no figure. A person who follows a
 * bookmark on a new install meets the first one, so it is plain and it is not an error: it is the kit's empty
 * state, one sentence and the one place to go. */
export function TaxState(props: {
  state: "noBook" | "calendar";
  /** For a year the books do not cover: what is true, in one sentence ("Your books start in 2026."), from
   * `calendarProblem`. */
  message?: string | undefined;
  /** The year the button shows, when it can be named ("Show 2026"). */
  show?: number | undefined;
  /** What the screen can do about it, when it can: show the year the books cover. */
  onChooseYear?: (() => void) | undefined;
  /** A link, so the application can use its router. */
  renderLink?: ((href: string, children: JSX.Element) => JSX.Element) | undefined;
}) {
  return (
    <Show
      when={props.state === "calendar"}
      fallback={
        <EmptyState
          title={words.noBookTitle}
          live
          action={
            props.renderLink ? (
              props.renderLink("/", words.noBookLink)
            ) : (
              <UiLink {...buttonAttrs({ variant: "secondary" })} href="/">
                {words.noBookLink}
              </UiLink>
            )
          }
        >
          {words.noBookBody}
        </EmptyState>
      }
    >
      <Show
        when={props.onChooseYear}
        fallback={
          <Notice
            title={props.message ?? words.calendarOutside(undefined)}
            tone="attention"
            role="status"
          />
        }
      >
        <Notice
          title={props.message ?? words.calendarOutside(undefined)}
          tone="attention"
          role="status"
        >
          <p class="rt-tax-state-actions">
            <Button
              variant="secondary"
              label={
                props.show !== undefined ? words.calendarShow(props.show) : words.calendarChoose
              }
              onClick={() => props.onChooseYear?.()}
            />
          </p>
        </Notice>
      </Show>
    </Show>
  );
}
