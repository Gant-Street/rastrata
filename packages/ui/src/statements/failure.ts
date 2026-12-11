import { isServiceProblem, plainProblem, problemWords } from "../problem-words";
import { words } from "./words";

/** Why a preview could not be had, as the page says it. `title` is the one sentence; `text` the reason
 * under it, for a file that could not be read; `raw` the service's own text when no words fit its code;
 * `again` that asking again may work (Rastrata could not be reached, or something unknown went wrong),
 * so a Try again button is offered. */
export interface ImportFailure {
  readonly title: string;
  readonly text?: string;
  readonly raw?: string;
  readonly again: boolean;
}

/** The service could not be had: nothing is wrong with the file, so only asking again helps. */
const unreachable = new Set([
  "service_unavailable",
  "request_aborted",
  "request_timeout",
  "internal_error",
  "rate_limited",
]);

/** What is wrong with the file itself: the page says the file could not be read, and why. */
const fileProblems = new Set(["upload_not_found", "media_type_unsupported", "request_too_large"]);

/** What a failed preview says. The file is blamed only when the file is at fault. */
export function previewFailure(cause: unknown): ImportFailure {
  if (!isServiceProblem(cause) || unreachable.has(cause.code)) {
    const said = isServiceProblem(cause) ? plainProblem(cause).text : problemWords.unknown;
    return { title: said, again: true };
  }
  const said = plainProblem(cause, { words: words.previewProblems });
  if (fileProblems.has(cause.code))
    return { title: words.previewFailed, text: said.text, again: false };
  if (said.raw !== undefined) return { title: said.text, raw: said.raw, again: true };
  return { title: said.text, again: false };
}
