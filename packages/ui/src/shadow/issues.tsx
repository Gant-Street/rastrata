import { For, Show } from "solid-js";
import { buttonAttrs } from "../button";
import { UiLink } from "../kit/link";
import { Notice } from "../notice";
import { balanceInputId } from "./labels";
import type { IssueView } from "./types";
import { words } from "./words";

const focusInput = (event: MouseEvent, accountId: string) => {
  event.preventDefault();
  const target = document.getElementById(balanceInputId(accountId));
  target?.focus();
  target?.scrollIntoView({ block: "center" });
};

function Items(props: { issues: readonly IssueView[] }) {
  return (
    <ul class="rt-shadow-issues">
      <For each={props.issues}>
        {(issue) => (
          <li>
            <Show when={issue.row !== undefined}>
              <span class="rt-shadow-row">Row {issue.row}</span>{" "}
            </Show>
            <Show when={issue.accountId} fallback={issue.message}>
              {(accountId) => (
                <a
                  href={`#${balanceInputId(accountId())}`}
                  onClick={(event) => focusInput(event, accountId())}
                >
                  {issue.message}
                </a>
              )}
            </Show>
            <Show when={issue.action}>
              {(action) => (
                <span class="rt-shadow-issue-action">
                  <UiLink
                    {...buttonAttrs({ variant: "secondary", size: "sm" })}
                    href={action().href}
                  >
                    {action().label}
                  </UiLink>
                </span>
              )}
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

/** What a review found that a person acts on: errors stop the entry, and an error that names an account links to
 * its field, so the fix is one keystroke away; warnings ask a person to look, each with a button to what it is
 * about when there is one. A note that only explains is not shown: the entry already says it (the offset is its own
 * line). `only` shows one kind, where a screen puts errors by the balances and warnings by the entry. All text is
 * data from the service or from a file, shown as text. */
export function IssueList(props: {
  issues: readonly IssueView[];
  only?: "error" | "warning" | undefined;
  /** What the boxes are called where nothing is posted (a file being read): the opening entry's titles otherwise.
   * There a note is only good to know, so it is not marked as needing the person. */
  titles?: { readonly errors: string; readonly warnings: string } | undefined;
}) {
  const of = (severity: IssueView["severity"]) =>
    props.only !== undefined && props.only !== severity
      ? []
      : props.issues.filter((issue) => issue.severity === severity);
  return (
    <Show when={of("error").length > 0 || of("warning").length > 0}>
      <div class="rt-shadow-issue-groups">
        <Show when={of("error").length > 0}>
          <Notice title={props.titles?.errors ?? words.errorsTitle} tone="error" role="alert">
            <Items issues={of("error")} />
          </Notice>
        </Show>
        <Show when={of("warning").length > 0}>
          <Notice
            title={props.titles?.warnings ?? words.warningsTitle}
            tone={props.titles ? "info" : "review"}
          >
            <Items issues={of("warning")} />
          </Notice>
        </Show>
      </div>
    </Show>
  );
}
