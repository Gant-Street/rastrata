import { createUniqueId, For, type JSX, Show } from "solid-js";
import type { ReconcileLine } from "./types";
import { words } from "./words";
import { withoutSign as absolute, lineName } from "./format";
import { Money } from "../money";
import { DateValue } from "../date-value";
import { UiLink } from "../kit/link";
import { scrollEdges } from "../scroll-edges";

/** A line and the entry it belongs to, when the page can open that entry beside the list. */
export type ReconcileEntryLine = ReconcileLine & { readonly journalId?: string | undefined };

/** What the row already holds of its entry, so the sheet draws on its first frame. */
export type ReconcileEntryPreview = {
  readonly date?: string | undefined;
  readonly description?: string | undefined;
  readonly amount?: string | undefined;
};

/** Opens a line's entry beside the reconciliation (the host's transaction sheet), so nobody leaves it mid-tick.
 * Given the entry, what the row says of it, and the button that was pressed, for focus to go back to. */
export type ReconcileOpenEntry = (
  journalId: string,
  preview?: ReconcileEntryPreview,
  trigger?: HTMLElement | null,
) => void;

/** "View entry" on a line: a button that opens the entry in place when the page can, or a link to its page. The
 * workspace sets it under a description that is itself the label of the line's tick box. */
export function ReconcileEntryLink(props: {
  line: ReconcileEntryLine;
  onOpenEntry?: ReconcileOpenEntry | undefined;
}) {
  return (
    <EntryOpener line={props.line} onOpenEntry={props.onOpenEntry}>
      {words.viewEntry} <span class="rt-sr-only">{lineName(props.line)}</span>
    </EntryOpener>
  );
}

/** A line's description on a finished record: the description itself opens the entry (in place when the page can,
 * otherwise its page), as a transaction's name does in a register. A line with nowhere to go is its words. */
export function ReconcileEntryName(props: {
  line: ReconcileEntryLine;
  onOpenEntry?: ReconcileOpenEntry | undefined;
}) {
  const name = () => <bdi>{lineName(props.line)}</bdi>;
  return (
    <Show when={opens(props.line, props.onOpenEntry)} fallback={name()}>
      <EntryOpener line={props.line} onOpenEntry={props.onOpenEntry}>
        {name()}
      </EntryOpener>
    </Show>
  );
}

const opens = (line: ReconcileEntryLine, onOpenEntry: ReconcileOpenEntry | undefined): boolean =>
  Boolean((onOpenEntry && line.journalId) || line.href);

/** What opens a line's entry: a button when the page opens it in place, or a link to its page. */
function EntryOpener(props: {
  line: ReconcileEntryLine;
  onOpenEntry?: ReconcileOpenEntry | undefined;
  children: JSX.Element;
}) {
  return (
    <Show
      when={props.onOpenEntry && props.line.journalId ? props.line.journalId : undefined}
      fallback={
        <Show when={props.line.href}>
          {(href) => (
            <UiLink class="rt-recon-entry-link" href={href()}>
              {props.children}
            </UiLink>
          )}
        </Show>
      }
    >
      {(journalId) => (
        <button
          type="button"
          class="rt-register-entry-button rt-recon-entry-link"
          data-entry-id={journalId()}
          onClick={(event) =>
            props.onOpenEntry?.(
              journalId(),
              {
                date: props.line.date,
                description: lineName(props.line),
                // The amount the entry moves, without the statement's sign.
                amount: props.line.amount.replace(/^-/, ""),
              },
              event.currentTarget,
            )
          }
        >
          {props.children}
        </button>
      )}
    </Show>
  );
}

/** The lines of a completed or voided reconciliation: the same two columns, read-only. Nothing
 * here can be ticked; the record is frozen. */
export function ReconcileRecordLines(props: {
  title: string;
  noun: string;
  lines: readonly ReconcileEntryLine[];
  /** The exact total of these lines, supplied by the parent. */
  total: string;
  /** Opens a line's entry beside the record instead of leading to its page. */
  onOpenEntry?: ReconcileOpenEntry | undefined;
}) {
  const headingId = `${createUniqueId()}-heading`;
  return (
    <section class="rt-recon-column" aria-labelledby={headingId}>
      <header class="rt-recon-column-head">
        <h2 id={headingId}>{props.title}</h2>
        <span class="rt-recon-column-count">
          {words.recordCount(props.lines.length)}
          <Show when={props.lines.length > 0}>
            {words.countAndTotal}
            <Money value={props.total} />
          </Show>
        </span>
      </header>
      <Show
        when={props.lines.length > 0}
        fallback={<p class="rt-recon-state">{words.recordNone(props.noun)}</p>}
      >
        <div class="rt-table-scroll rt-recon-scroll" ref={scrollEdges}>
          <table class="rt-table rt-recon-table rt-recon-rows">
            <caption class="rt-sr-only">
              {words.tableCaption(props.title, props.lines.length)}
            </caption>
            <thead>
              <tr>
                <th scope="col" class="rt-recon-date">
                  {words.date}
                </th>
                <th scope="col" class="rt-recon-description">
                  {words.description}
                </th>
                <th scope="col" class="amount">
                  {words.amount}
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={props.lines}>
                {(line) => (
                  <tr>
                    <td class="rt-recon-date">
                      <DateValue value={line.date} />
                    </td>
                    <td class="rt-recon-description">
                      <ReconcileEntryName line={line} onOpenEntry={props.onOpenEntry} />
                    </td>
                    <td class="amount rt-recon-amount">
                      <Money value={absolute(line.amount)} />
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </section>
  );
}
