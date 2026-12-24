import { For, Show } from "solid-js";
import { Check, Minus, X } from "../icons";
import { checkLine, words } from "./words";
import type { CheckView } from "./types";

/** What was checked and what each check found, one plain line each: a check mark for a check that passed, and a
 * cross and the word Failed for one that did not. A status is never colour alone, and a screen reader hears it
 * after each line. The service's own message is not shown (see `checkLine`). */
export function CheckList(props: { checks: readonly CheckView[]; label?: string }) {
  return (
    <ul class="rt-safe-checks" aria-label={props.label ?? words.checksTitle}>
      <For each={props.checks}>
        {(check) => (
          <li data-status={check.status}>
            <span class="rt-safe-check-mark" aria-hidden="true">
              <Show when={check.status === "passed"}>
                <Check />
              </Show>
              <Show when={check.status === "failed"}>
                <X />
              </Show>
              <Show when={check.status === "skipped"}>
                <Minus />
              </Show>
            </span>
            <span class="rt-safe-check-body">
              <span>
                {checkLine(check)}
                <span class="rt-sr-only">
                  {": "}
                  {check.status === "passed"
                    ? words.checkPassed
                    : check.status === "failed"
                      ? words.checkFailed
                      : words.checkSkipped}
                </span>
              </span>
              {/* A check that passed has its check mark and nothing more; only one that failed or was skipped
                  says so in words. */}
              <Show when={check.status !== "passed"}>
                <span class="rt-safe-check-word" aria-hidden="true">
                  {check.status === "failed" ? words.checkFailed : words.checkSkipped}
                </span>
              </Show>
            </span>
          </li>
        )}
      </For>
    </ul>
  );
}
