import type { JSX } from "solid-js";
import type { PlainProblem } from "../problem-words";

/** A failure in words: the app's one sentence. The service's own text is never shown, not even folded
 * away (ruling of 2026-11-28); it stays in the error for the logs. Put it in a `Notice`, next to what
 * failed. */
export function ProblemText(props: { problem: PlainProblem; class?: string }): JSX.Element {
  return <p class={props.class}>{props.problem.text}</p>;
}
