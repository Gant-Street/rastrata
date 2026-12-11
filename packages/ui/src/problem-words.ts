/**
 * What a person is told when the service refuses or fails: one sentence that says what happened and what
 * to do next, in the app's words. The service's own message is written for programs and agents (it names
 * operations, periods by their ids, revisions); a screen never shows it as it is.
 *
 * A failure comes with a code (`ApplicationRequestError.code`, or a result's `code`) and the service's
 * notes (`details`). `plainProblem` turns them into words: an area's own words for a code first, then the
 * words every screen shares below. A code nobody has words for falls back to one plain sentence, and the
 * service's text is kept beside it (`raw`) for a quiet Details fold, so nothing is lost for support.
 */

/** A failure as the service reported it. `ApplicationRequestError` is one. */
export interface ServiceProblem {
  readonly code: string;
  readonly message: string;
  readonly details?: readonly { readonly path: string; readonly message: string }[];
}

/** What a person reads about a failure. `raw` is the service's own text, there only when no words of the
 * app's own fit its code. */
export interface PlainProblem {
  readonly text: string;
  readonly raw?: string;
}

/** Words for one code: a sentence, or a function that reads the service's notes and gives a sentence (or
 * nothing, when the notes do not fit, so the shared words or the fallback speak instead). */
export type ProblemWording = string | ((problem: ServiceProblem) => string | undefined);

export const problemWords = {
  unreachable: "Rastrata could not be reached. Check your connection and try again.",
  slow: "Rastrata took too long to answer. Try again.",
  broken: "Something went wrong on our side. Try again in a moment.",
  busy: "Rastrata is busy right now. Try again in a moment.",
  changed: "Something changed while you were working. Reload and try again.",
  unconfirmed:
    "We could not confirm whether your last change saved. Check its status before making another change.",
  waiting: "Check the status of your previous change before making another.",
  signedOut: "Your session ended. Sign in to continue.",
  notAllowed: "You do not have permission to do this. Ask the owner of these books.",
  noBook: "Set up your books first.",
  closedMonth: "That month is closed. Reopen it, or pick a date in an open month.",
  outsideCalendar: "That date is outside the years your books cover. Check the date.",
  /** Said when nothing more fitting is known. */
  unknown: "That did not go through. Try again.",
  /** The quiet fold that keeps the service's own text for support. */
  details: "Details",
} as const;

/** The words every screen shares, by code. An area adds or replaces codes with its own (`words`). */
const shared: Readonly<Record<string, ProblemWording>> = {
  service_unavailable: problemWords.unreachable,
  request_aborted: problemWords.unreachable,
  request_timeout: problemWords.slow,
  internal_error: problemWords.broken,
  rate_limited: problemWords.busy,
  operation_unresolved: problemWords.unconfirmed,
  request_pending: problemWords.waiting,
  authentication_required: problemWords.signedOut,
  permission_denied: problemWords.notAllowed,
  stale_book_revision: problemWords.changed,
  read_conflict: problemWords.changed,
  draft_version_conflict: problemWords.changed,
  book_configuration_conflict: problemWords.changed,
  book_not_configured: problemWords.noBook,
  fiscal_period_admission: problemWords.closedMonth,
  calendar_not_configured: problemWords.outsideCalendar,
};

const say = (wording: ProblemWording | undefined, problem: ServiceProblem): string | undefined =>
  typeof wording === "function" ? wording(problem) : wording;

/** The words for a failure. `words` are the area's own, by code; `fallback` is what is said for a code
 * nobody has words for (the service's text then goes in `raw`). */
export function plainProblem(
  problem: ServiceProblem,
  options: {
    readonly fallback?: string | undefined;
    readonly words?: Readonly<Record<string, ProblemWording>> | undefined;
  } = {},
): PlainProblem {
  const said = say(options.words?.[problem.code], problem) ?? say(shared[problem.code], problem);
  if (said !== undefined) return { text: said };
  const raw = problem.message.trim();
  return { text: options.fallback ?? problemWords.unknown, ...(raw === "" ? {} : { raw }) };
}

/** Whether a value is shaped like a service failure, so a screen can read one without knowing the client. */
export function isServiceProblem(value: unknown): value is ServiceProblem {
  return (
    value instanceof Error &&
    typeof (value as { code?: unknown }).code === "string" &&
    typeof value.message === "string"
  );
}

/** The words for anything a call threw: a service failure is read by its code; anything else (a program's
 * own error) is said with the fallback alone, because its message was written for whoever wrote the code. */
export function plainCause(
  cause: unknown,
  fallback?: string,
  words?: Readonly<Record<string, ProblemWording>>,
): PlainProblem {
  if (isServiceProblem(cause)) return plainProblem(cause, { fallback, words });
  return { text: fallback ?? problemWords.unknown };
}
