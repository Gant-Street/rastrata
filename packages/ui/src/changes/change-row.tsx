import { createContext, createUniqueId, Show, useContext } from "solid-js";
import { formatDate } from "../format";
import { ChevronRight } from "../icons";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { byWords, dayOf, timeOf } from "./logic";
import type { ChangeView, MakerView, SubjectView } from "./types";
import { kindWords, openWords, words } from "./words";

/** Opens a journal entry in the slide-over transaction drawer instead of navigating away. */
export type ChangeOpenEntry = (
  journalId: string,
  summary: string,
  trigger: HTMLElement | null,
) => void;

export const ChangeOpenEntryContext = createContext<ChangeOpenEntry | undefined>(undefined);

/** Subtle semantic tone for destructive or reversal events; normal activity stays neutral. */
function kindTone(kind: ChangeView["kind"]): "danger" | "muted" {
  if (
    kind === "entry.reversed" ||
    kind === "reconciliation.voided" ||
    kind === "access.revoked" ||
    kind === "period.reopened" ||
    kind === "account.closed"
  )
    return "danger";
  return "muted";
}

/** One activity row: timestamp on the left; event badge, description, and compact metadata in the
 * center; tabular amount (for entries) or subtle View link (for non-entries) on the right. */
export function ChangeRow(props: {
  change: ChangeView;
  caller?: MakerView | undefined;
  timeZone?: string | undefined;
  hrefFor: (subject: SubjectView) => string | undefined;
  onOpenEntry?: ChangeOpenEntry | undefined;
}) {
  const id = createUniqueId();
  const provided = useContext(ChangeOpenEntryContext);
  const openInPlace = () => {
    const open = props.onOpenEntry ?? provided;
    return props.change.subject.kind === "journal" ? open : undefined;
  };
  const by = () => byWords(props.change.by, props.caller);
  const href = () => props.hrefFor(props.change.subject);
  const open = () => openWords[props.change.subject.kind];
  const entry = () => props.change.entry;
  const accounts = () => entry()?.accounts ?? [];
  const moreAccounts = () => Math.max(0, (entry()?.accountCount ?? 0) - accounts().length);

  // For posted entries, render the clean description directly instead of the verbose
  // "Posted No. 509 on Dec 7, 2026 for 1,379.07: ..." CLI sentence; keep summary for reversals.
  const headline = () => {
    const e = entry();
    if (e && props.change.kind === "entry.posted" && e.description.trim() !== "")
      return e.description;
    return props.change.summary;
  };

  // Show the accounting date beside the entry number when an entry was posted for a different day.
  const differentEntryDate = () => {
    const e = entry();
    if (!e || props.change.kind !== "entry.posted") return null;
    const postedDay = dayOf(props.change.at, props.timeZone);
    return e.date !== postedDay ? formatDate(e.date) : null;
  };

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
        <div class="rt-change-head">
          <span class="rt-change-kind" data-tone={kindTone(props.change.kind)}>
            {kindWords[props.change.kind]}
          </span>
          <Show
            when={entry() !== undefined && openInPlace()}
            fallback={
              <Show
                when={entry() !== undefined && href()}
                fallback={
                  <p class="rt-change-summary" id={`${id}-summary`}>
                    <bdi>{headline()}</bdi>
                  </p>
                }
              >
                {(link) => (
                  <UiLink
                    class="rt-change-summary rt-change-title-link"
                    id={`${id}-summary`}
                    href={link()}
                  >
                    <bdi>{headline()}</bdi>
                  </UiLink>
                )}
              </Show>
            }
          >
            {(openEntry) => (
              <button
                type="button"
                class="rt-register-entry-button rt-change-summary rt-change-title-btn"
                id={`${id}-summary`}
                data-entry-id={props.change.subject.id}
                onClick={(event) =>
                  openEntry()(props.change.subject.id, props.change.summary, event.currentTarget)
                }
              >
                <bdi>{headline()}</bdi>
              </button>
            )}
          </Show>
        </div>

        <ul class="rt-change-meta">
          <Show when={entry()}>
            {(e) => (
              <li class="rt-change-num">
                {words.entryNumber(e().number)}
                <Show when={differentEntryDate()}>
                  {(dated) => <span class="rt-change-dated"> {dated()}</span>}
                </Show>
              </li>
            )}
          </Show>
          <Show when={by().text !== "" || by().name}>
            <li class="rt-change-by">
              <Show when={by().text !== ""}>{by().text}</Show>
              <Show when={by().name}>{(name) => <bdi class="rt-change-name">{name()}</bdi>}</Show>
              <Show when={by().agentBadge}>
                <span class="rt-change-role-tag">{words.agentRole}</span>
              </Show>
            </li>
          </Show>
          <Show when={props.change.how !== ""}>
            <li class="rt-change-how">
              <bdi>{props.change.how}</bdi>
            </li>
          </Show>
          <Show when={accounts().length > 0}>
            <li class="rt-change-accounts">
              <span class="rt-sr-only">{words.accountsLabel}: </span>
              <bdi>{accounts().join(", ")}</bdi>
              <Show when={moreAccounts() > 0}> {words.moreAccounts(moreAccounts())}</Show>
            </li>
          </Show>
        </ul>
      </div>

      <div class="rt-change-end">
        <Show
          when={entry()}
          fallback={
            <Show when={open() !== null && href()}>
              {(link) => (
                <UiLink class="rt-change-link" href={link()} aria-describedby={`${id}-summary`}>
                  {open()}
                  <ChevronRight aria-hidden="true" class="rt-change-chevron rt-dir-icon" />
                </UiLink>
              )}
            </Show>
          }
        >
          {(e) => <Money value={e().amount} class="rt-change-amount" />}
        </Show>
      </div>
    </li>
  );
}
