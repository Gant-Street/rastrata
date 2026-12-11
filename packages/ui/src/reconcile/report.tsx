import { createUniqueId, For, Show } from "solid-js";
import { Button } from "../button";
import { DateValue } from "../date-value";
import { Money } from "../money";
import { ProblemText } from "../kit/problem-text";
import { Notice } from "../notice";
import type { PlainProblem } from "../problem-words";
import { ExportMenu } from "../reports/export-menu";
import { PageSkeleton } from "../skeleton";
import { ReconcileEntryLink, type ReconcileOpenEntry } from "./record-lines";
import type { ReconcileOutstandingView, ReportFileState } from "./types";
import { words } from "./words";
import { scrollEdges } from "../scroll-edges";

type OutstandingState = "ready" | "loading" | "error";

/** What the statement did not show yet, on a finished reconciliation, and how the books get to it: the
 * statement balance, the transactions not yet on it, and the books' balance on that day. The list is worked
 * out by the application from the finished record and the books as they were when it was finished, and
 * checked there; this only shows it. A person reads three figures and a list, nothing is calculated here,
 * and descriptions are bank memos shown as text. */
export function ReconcileOutstanding(props: {
  view?: ReconcileOutstandingView | undefined;
  state?: OutstandingState;
  /** Why it could not be worked out, in the app's words (`plainProblem`), when it could not. */
  error?: PlainProblem | undefined;
  onRetry?: () => void;
  /** Opens a line's entry beside the record instead of leading to its page. The view's lines carry their
   * `journalId` for it. */
  onOpenEntry?: ReconcileOpenEntry | undefined;
}) {
  const headingId = `${createUniqueId()}-heading`;
  return (
    <section class="rt-recon-outstanding" aria-labelledby={headingId}>
      <header class="rt-recon-column-head">
        <h2 id={headingId}>{words.outstandingTitle}</h2>
        <Show when={props.state !== "loading" && props.state !== "error" && props.view}>
          {(view) => (
            <span class="rt-recon-column-count">
              {words.recordCount(view().lines.length)}
              <Show when={view().lines.length > 0}>
                {words.countAndTotal}
                <Money value={view().total} />
              </Show>
            </span>
          )}
        </Show>
      </header>
      <Show
        when={props.state !== "loading" && props.state !== "error"}
        fallback={
          props.state === "error" ? (
            <Notice title={words.outstandingFailedTitle} tone="error" role="alert">
              <FailureWords problem={props.error} body={words.outstandingFailedBody} />
              <Show when={props.onRetry}>
                <Button
                  variant="secondary"
                  label={words.tryAgain}
                  onClick={() => props.onRetry?.()}
                />
              </Show>
            </Notice>
          ) : (
            <PageSkeleton shape="rows" label={words.outstandingLoading} />
          )
        }
      >
        <Show when={props.view}>
          {(view) => (
            <>
              <dl class="rt-recon-record rt-recon-tie">
                <div>
                  <dt>{words.tieStatement}</dt>
                  <dd class="rt-recon-amount">
                    <Money value={view().statementBalance} />
                  </dd>
                </div>
                <div>
                  <dt>{words.tieNotYet(view().lines.length)}</dt>
                  <dd class="rt-recon-amount">
                    <Money value={view().total} />
                  </dd>
                </div>
                <div>
                  <dt>{words.tieBooks(view().statementDate)}</dt>
                  <dd class="rt-recon-amount">
                    <Money value={view().bookBalance} />
                  </dd>
                </div>
              </dl>
              <p class="rt-hint">{words.outstandingExplain}</p>
              <Show
                when={view().lines.length > 0}
                fallback={
                  <p class="rt-recon-state">{words.outstandingNone(view().statementDate)}</p>
                }
              >
                <div class="rt-table-scroll rt-recon-scroll" ref={scrollEdges}>
                  <table class="rt-table rt-recon-table">
                    <caption class="rt-sr-only">
                      {words.outstandingCaption(view().lines.length)}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">{words.date}</th>
                        <th scope="col">{words.description}</th>
                        <th scope="col" class="amount">
                          {words.amount}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={view().lines}>
                        {(line) => (
                          <tr>
                            <td class="rt-recon-date">
                              <DateValue value={line.date} />
                            </td>
                            <td class="rt-recon-description">
                              <bdi>{line.description}</bdi>{" "}
                              <ReconcileEntryLink line={line} onOpenEntry={props.onOpenEntry} />
                            </td>
                            <td class="amount rt-recon-amount">
                              <Money value={line.amount} />
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              </Show>
            </>
          )}
        </Show>
      </Show>
    </section>
  );
}

/** The page's menu for the report, as Reports and Payees have it: print the record (or save it as a PDF, the
 * paper an accountant files), or save it as a spreadsheet. While the file is being made its item waits, so one
 * choice is one file. */
export function ReconcileReportButton(props: {
  state: ReportFileState;
  onDownload: () => void;
  /** Prints the page; the browser's own print, by default. */
  onPrint?: (() => void) | undefined;
  /** Start with the list open (stories). */
  defaultOpen?: boolean | undefined;
}) {
  return (
    <ExportMenu
      label={words.reportAction}
      defaultOpen={props.defaultOpen}
      actions={[
        {
          id: "print",
          label: words.reportPrint,
          onSelect: () => (props.onPrint ?? (() => window.print()))(),
        },
        {
          id: "csv",
          label: words.reportCsv,
          disabled: props.state === "preparing",
          onSelect: () => props.onDownload(),
        },
      ]}
    />
  );
}

/** What became of the press, said where a person looks and announced politely: the file is being made, the
 * file is saved (said only once the browser has it), or it could not be made, with the reason and the
 * assurance that nothing in the books changed. The live region is always there, so a change in it is
 * announced; the sentence a sighted person reads is not read out twice. */
export function ReconcileReportStatus(props: {
  state: ReportFileState;
  /** The file's name, once it is saved. */
  fileName?: string | undefined;
  /** Why the file could not be made, in the app's words (`plainProblem`). */
  error?: PlainProblem | undefined;
}) {
  const saved = () => (props.state === "saved" && props.fileName ? props.fileName : undefined);
  const announcement = () =>
    props.state === "preparing"
      ? words.reportPreparing
      : saved() !== undefined
        ? words.reportSaved(saved() ?? "")
        : "";
  return (
    <div class="rt-recon-report-status">
      <div class="rt-sr-only" role="status">
        {announcement()}
      </div>
      <Show when={saved()}>
        {(name) => (
          <p class="rt-recon-report-saved" aria-hidden="true">
            {words.reportSaved(name())}
          </p>
        )}
      </Show>
      <Show when={props.state === "failed"}>
        <Notice title={words.reportFailedTitle} tone="error" role="alert">
          <FailureWords problem={props.error} body={words.reportFailedBody} />
        </Notice>
      </Show>
    </div>
  );
}

/** Why something failed, then that nothing in the books changed, each said once: a failure with no words
 * of its own is the body sentence alone, with the service's text in its quiet fold. */
function FailureWords(props: { problem: PlainProblem | undefined; body: string }) {
  return (
    <>
      <ProblemText problem={props.problem ?? { text: props.body }} />
      <Show when={props.problem && props.problem.text !== props.body}>
        <p>{props.body}</p>
      </Show>
    </>
  );
}
