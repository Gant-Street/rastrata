import {
  Button,
  calendarProblem,
  Notice,
  type PlainProblem,
  plainCause,
  TaxState,
  taxProblemWords,
  taxWords,
} from "@rastrata/ui";
import { Show } from "solid-js";
import { ApplicationRequestError } from "../../application-client";

export type TaxFailureKind = "noBook" | "calendar" | "failed";

/** What went wrong with a read, as the state the screen shows for it. No book yet and a calendar that does not
 * cover the year are what the books are like, so each has a plain notice with a way forward; they are not
 * errors. Anything else is a failure, said in the screen's words. */
export function describeFailure(error: unknown): { state: TaxFailureKind } {
  if (error instanceof ApplicationRequestError) {
    if (error.code === "book_not_configured") return { state: "noBook" };
    if (error.code === "calendar_not_configured") return { state: "calendar" };
  }
  return { state: "failed" };
}

/** A failure in the Tax screen's words: its own for the codes it knows, the words every screen shares, or
 * `fallback` with the service's own text kept for a quiet Details fold. */
export function taxProblem(error: unknown, fallback: string): PlainProblem {
  return plainCause(error, fallback, taxProblemWords);
}

/** What a failed read or write says, as one string, where a screen has room for nothing more: always the
 * app's own words, never the service's sentence (ruling of 2026-11-28). */
export function failureText(error: unknown, fallback: string): string {
  return taxProblem(error, fallback).text;
}

/** A read that failed: what went wrong and a way to try again. */
export function TaxFailure(props: {
  error: unknown;
  title?: string;
  retry?: () => void;
  /** The year the screen asked for, so a year the books do not cover is named. */
  year?: number | undefined;
  /** For a year the calendar does not cover: go back to the year the service would choose. */
  onChooseYear?: (() => void) | undefined;
}) {
  const failure = () => describeFailure(props.error);
  const title = () => props.title ?? taxWords.failed;
  // A fallback that is the title says nothing new: the service's text alone goes under it, folded.
  const problem = () => taxProblem(props.error, title());
  const calendar = () =>
    props.error instanceof ApplicationRequestError
      ? calendarProblem(props.error, props.year)
      : { text: taxWords.calendarOutside(props.year) };
  return (
    <Show
      when={failure().state === "failed"}
      fallback={
        <TaxState
          state={failure().state === "noBook" ? "noBook" : "calendar"}
          message={calendar().text}
          show={calendar().show}
          onChooseYear={props.onChooseYear}
        />
      }
    >
      <Notice title={title()} tone="error" role="alert">
        <Show when={problem().text !== title()}>
          <p>{problem().text}</p>
        </Show>
        <Show when={props.retry}>
          <Button variant="secondary" label={taxWords.retry} onClick={() => props.retry?.()} />
        </Show>
      </Notice>
    </Show>
  );
}
