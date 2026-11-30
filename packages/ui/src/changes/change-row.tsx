import { createContext, createUniqueId, Show, useContext } from "solid-js";
import { UiLink } from "../kit/link";
import { byWords, timeOf } from "./logic";
import type { ChangeView, MakerView, SubjectView } from "./types";
import { kindWords, openWords, words } from "./words";

/** Opens a journal entry beside the list (the host's transaction sheet) instead of leading to its page. Given the
 * entry, the change's sentence, and the button that was pressed, for focus to go back to. */
export type ChangeOpenEntry = (
  journalId: string,
  summary: string,
  trigger: HTMLElement | null,
) => void;

/** How a row opens an entry in place, provided once by the workspace for every row of the list. */
export const ChangeOpenEntryContext = createContext<ChangeOpenEntry | undefined>(undefined);

/** One change: when, what happened in the service's one sentence, what it is about, who made it and how,
 * and a link to the thing itself. The sentence and everything inside it that came from outside (a bank's
 * description, the name of a rule or an agent) is plain text: it is never read as a command, a link or
 * markup. Who made it is said in words, and "not recorded" is said as it is: it never reads as a person. */
export function ChangeRow(props: {
  change: ChangeView;
  caller?: MakerView | undefined;
  timeZone?: string | undefined;
  hrefFor: (subject: SubjectView) => string | undefined;
  /** Opens a journal entry in place; left out, the one the workspace provides, if any. */
  onOpenEntry?: ChangeOpenEntry | undefined;
}) {
  const id = createUniqueId();
  const provided = useContext(ChangeOpenEntryContext);
  /** A journal entry opens in the sheet when the page has one; anything else is a link to its place. */
  const openInPlace = () => {
    const open = props.onOpenEntry ?? provided;
    return props.change.subject.kind === "journal" ? open : undefined;
  };
  const by = () => byWords(props.change.by, props.caller);
  const href = () => props.hrefFor(props.change.subject);
  const open = () => openWords[props.change.subject.kind];
  const accounts = () => props.change.entry?.accounts ?? [];
  const moreAccounts = () =>
    Math.max(0, (props.change.entry?.accountCount ?? 0) - accounts().length);
  return (
    <li
      class="rt-change"
      data-kind={props.change.kind}
      data-maker={props.change.by.kind}
      data-change-id={props.change.id}
    >
      <time class="rt-change-time" datetime={props.change.at} title={props.change.at}>
        {timeOf(props.change.at, props.timeZone)}
      </time>
      <div class="rt-change-main">
        <p class="rt-change-summary" id={`${id}-summary`}>
          <bdi>{props.change.summary}</bdi>
        </p>
        <ul class="rt-change-meta">
          <li class="rt-change-kind">{kindWords[props.change.kind]}</li>
          <Show when={by().text !== ""}>
            <li class="rt-change-by">
              {by().text}
              <Show when={by().name}>
                {(name) => (
                  <>
                    {" "}
                    <bdi class="rt-change-name">{name()}</bdi>
                  </>
                )}
              </Show>
            </li>
          </Show>
          <Show when={props.change.how !== ""}>
            <li class="rt-change-how">
              <bdi>{props.change.how}</bdi>
            </li>
          </Show>
        </ul>
        <Show when={accounts().length > 0}>
          <p class="rt-change-meta rt-change-accounts">
            <span class="rt-sr-only">{words.accountsLabel}: </span>
            <bdi>{accounts().join(", ")}</bdi>
            <Show when={moreAccounts() > 0}> {words.moreAccounts(moreAccounts())}</Show>
          </p>
        </Show>
      </div>
      <Show
        when={open() !== null ? openInPlace() : undefined}
        fallback={
          <Show when={open() !== null && href()}>
            {(link) => (
              <UiLink class="rt-change-link" href={link()} aria-describedby={`${id}-summary`}>
                {open()}
              </UiLink>
            )}
          </Show>
        }
      >
        {(openEntry) => (
          <button
            type="button"
            class="rt-register-entry-button rt-change-link"
            data-entry-id={props.change.subject.id}
            aria-describedby={`${id}-summary`}
            onClick={(event) =>
              openEntry()(props.change.subject.id, props.change.summary, event.currentTarget)
            }
          >
            {open()}
          </button>
        )}
      </Show>
    </li>
  );
}
