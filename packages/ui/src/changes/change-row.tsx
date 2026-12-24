import { createContext, createUniqueId, type JSX, Show, useContext } from "solid-js";
import { formatDate } from "../format";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { dayOf, timeOf } from "./logic";
import { MakerSubject } from "./maker-name";
import type { ChangeView, MakerView, SubjectView } from "./types";
import { openWords, words } from "./words";

/** Opens a journal entry in the slide-over transaction drawer instead of navigating away. */
export type ChangeOpenEntry = (
  journalId: string,
  summary: string,
  trigger: HTMLElement | null,
) => void;

export const ChangeOpenEntryContext = createContext<ChangeOpenEntry | undefined>(undefined);

/** A change that undoes or takes something away: its marker on the feed is red. The sentence says what it was. */
function undoes(kind: ChangeView["kind"]): boolean {
  return (
    kind === "entry.reversed" ||
    kind === "reconciliation.voided" ||
    kind === "access.revoked" ||
    kind === "period.reopened" ||
    kind === "account.closed"
  );
}

/** The service writes every summary starting with what was done ("Set the category of payee…", "Posted No. 24…"),
 * so the maker can be put in front of it: "You set the category of payee…". A summary that starts otherwise ("The
 * book changed…") is shown as written, and the maker is said in the grey line under it. */
const STARTS_WITH_A_VERB = /^(?:[A-Z][a-z]+ed|Set|Brought|Made|Sent|Put|Undid|Split)\s/;

/** One change in the feed: a sentence that says who did what, the amount at its end for an entry, and when it was
 * done (with the entry's number, how it was decided and the accounts it touched) in grey under it. The sentence
 * opens what it is about. Every text from outside (a description, an agent's or a rule's name) stays in a `<bdi>`. */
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
  const href = () => props.hrefFor(props.change.subject);
  const canOpen = () =>
    props.change.entry !== undefined || openWords[props.change.subject.kind] !== null;
  const entry = () => props.change.entry;
  const accounts = () => entry()?.accounts ?? [];
  const moreAccounts = () => Math.max(0, (entry()?.accountCount ?? 0) - accounts().length);

  /** A posted entry is named by its own description ("weekly-run posted ADOBE CREATIVE CLOUD") rather than the
   * service's longer sentence, whose number, date and amount the row shows already. */
  const postedDescription = () => {
    const e = entry();
    return e && props.change.kind === "entry.posted" && e.description.trim() !== ""
      ? e.description
      : undefined;
  };
  const withMaker = () =>
    postedDescription() !== undefined || STARTS_WITH_A_VERB.test(props.change.summary);
  /** The service's sentence after the maker: its first letter small, and its closing full stop left off, as the
   * other sentences of the feed have none. An entry's sentence ends in its description, which is kept as it is. */
  const rest = () => {
    const summary = props.change.summary;
    const lowered = withMaker() ? `${summary.charAt(0).toLowerCase()}${summary.slice(1)}` : summary;
    return props.change.subject.kind === "journal" ? lowered : lowered.replace(/\.$/, "");
  };

  const sentence = (): JSX.Element => (
    <Show when={withMaker()} fallback={<bdi>{rest()}</bdi>}>
      <MakerSubject maker={props.change.by} caller={props.caller} />{" "}
      <Show when={postedDescription()} fallback={<bdi>{rest()}</bdi>}>
        {(description) => (
          <>
            {words.posted} <bdi>{description()}</bdi>
          </>
        )}
      </Show>
    </Show>
  );

  // The day the entry is for, when it was posted on another day.
  const differentEntryDate = () => {
    const e = entry();
    if (!e || props.change.kind !== "entry.posted") return null;
    return e.date !== dayOf(props.change.at, props.timeZone) ? formatDate(e.date) : null;
  };

  return (
    <li
      class="rt-change"
      data-kind={props.change.kind}
      data-maker={props.change.by.kind}
      data-change-id={props.change.id}
      data-entry={entry() !== undefined ? "" : undefined}
      data-tone={undoes(props.change.kind) ? "undo" : undefined}
    >
      <Show
        when={entry() !== undefined && openInPlace()}
        fallback={
          <Show
            when={canOpen() && href()}
            fallback={
              <p class="rt-change-what" id={`${id}-what`}>
                {sentence()}
              </p>
            }
          >
            {(link) => (
              <UiLink class="rt-change-what rt-change-link" id={`${id}-what`} href={link()}>
                {sentence()}
              </UiLink>
            )}
          </Show>
        }
      >
        {(openEntry) => (
          <button
            type="button"
            class="rt-register-entry-button rt-change-what rt-change-button"
            id={`${id}-what`}
            data-entry-id={props.change.subject.id}
            onClick={(event) =>
              openEntry()(props.change.subject.id, props.change.summary, event.currentTarget)
            }
          >
            {sentence()}
          </button>
        )}
      </Show>

      <Show when={entry()}>{(e) => <Money value={e().amount} class="rt-change-amount" />}</Show>

      <p class="rt-change-when">
        <time datetime={props.change.at} title={props.change.at}>
          {timeOf(props.change.at, props.timeZone)}
        </time>
        <Show when={entry()}>
          {(e) => (
            <>
              <span class="rt-change-num">
                {words.entryNumber(e().number)}
                <Show when={differentEntryDate()}>{(dated) => words.dated(dated())}</Show>
              </span>
            </>
          )}
        </Show>
        <Show when={!withMaker()}>
          <span class="rt-change-by">
            {words.byMaker}{" "}
            <MakerSubject maker={props.change.by} caller={props.caller} inSentence />
          </span>
        </Show>
        <Show when={props.change.how !== ""}>
          <bdi class="rt-change-how">{props.change.how}</bdi>
        </Show>
        <Show when={accounts().length > 0}>
          <span class="rt-change-accounts">
            <span class="rt-sr-only">{words.accountsLabel}: </span>
            <bdi>{accounts().join(", ")}</bdi>
            <Show when={moreAccounts() > 0}> {words.moreAccounts(moreAccounts())}</Show>
          </span>
        </Show>
      </p>
    </li>
  );
}
