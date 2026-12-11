import { For, type JSX, Show } from "solid-js";
import { PageSkeleton } from "../skeleton";
import { Button, buttonAttrs } from "../button";
import { EmptyState } from "../kit";
import { UiLink } from "../kit/link";
import { useUi } from "../locale";
import { Notice } from "../notice";
import { formatDate, formatFiguresInText } from "../format";
import { calendarFacts } from "../tax/problems";

/** A report that is not on screen yet, or cannot be: compiling, failed, outside the calendar, older
 * than the book, or of uncertain age. Each says what is true and what to do, and none shows a figure
 * it does not have, so a stale number is never mistaken for the current one. A book that does not
 * exist yet is not a failure: it is the empty state, with the one place to go. */
export function ReportState(props: {
  state: "loading" | "failed" | "calendar" | "stale" | "uncertain" | "noBook";
  /** What is being compiled, for the loading line: "profit and loss". */
  what?: string | undefined;
  /** The service's own words, when it said why. */
  detail?: string | undefined;
  onRetry?: (() => void) | undefined;
}) {
  const ui = useUi();
  const t = () => ui.messages.reports.states;
  /** Dates the books do not cover: the days they do, read from the service's sentence, and what to do. The
   * service's own sentence is not shown (it speaks of extending a calendar, which a person never does). */
  const calendarText = () => {
    const facts = calendarFacts({ code: "calendar_not_configured", message: props.detail ?? "" });
    const day = (text: string) => (/^\d{4}-\d{2}-\d{2}$/.test(text) ? formatDate(text) : text);
    return facts.first !== undefined && facts.last !== undefined
      ? t().calendarBody(day(facts.first), day(facts.last))
      : t().calendarChoose;
  };
  return (
    <Show
      when={props.state !== "loading"}
      fallback={<PageSkeleton shape="statement" label={t().loading(props.what ?? "")} />}
    >
      <Show
        when={props.state !== "noBook"}
        fallback={
          <EmptyState
            title={t().noBookTitle}
            live
            action={
              <UiLink {...buttonAttrs({ variant: "secondary" })} href="/">
                {t().noBookAction}
              </UiLink>
            }
          >
            {props.detail ?? t().noBookBody}
          </EmptyState>
        }
      >
        <Notice
          title={
            props.state === "failed"
              ? t().failedTitle
              : props.state === "calendar"
                ? t().calendarTitle
                : props.state === "stale"
                  ? t().staleTitle
                  : t().uncertainTitle
          }
          // Books that changed after a report was read are a fact to know, not a failure: an ink notice.
          tone={
            props.state === "calendar" ? "attention" : props.state === "stale" ? "info" : "problem"
          }
          role={props.state === "failed" || props.state === "uncertain" ? "alert" : "status"}
        >
          <Show
            when={
              props.state === "stale"
                ? ""
                : props.state === "calendar"
                  ? calendarText()
                  : (props.detail ?? (props.state === "failed" ? t().failedBody : ""))
            }
          >
            {(body) => <p>{body()}</p>}
          </Show>
          <Show when={props.onRetry}>
            <Button
              variant="secondary"
              label={props.state === "stale" ? t().reread : t().retry}
              onClick={props.onRetry as () => void}
            />
          </Show>
        </Notice>
      </Show>
    </Show>
  );
}

/** Figures that are being read again. They stay exactly where they are, so the controls around them,
 * the scroll position and the focus a person had do not move, and they are marked busy until the new
 * figures arrive. A quick read shows nothing at all; a slow one runs the accent colour along the
 * statement's heavy top rule, so a figure on its way out is not mistaken for the new one. */
export function ReportBusy(props: { busy: boolean; children: JSX.Element }) {
  return (
    <div class="rt-report-busy" aria-busy={props.busy}>
      {props.children}
    </div>
  );
}

/** The warnings that ask a person to act, because acting would change the figures on the page: an
 * account with no cash-flow tag has its change shown under "Not classified", and tagging it moves the
 * figure. Every other warning states a fact (there is nothing to compare with) and is a plain note. */
const ATTENTION = new Set(["unclassified_accounts"]);

/** Warnings the report's row of choices says, so the statement does not say them twice. */
const SAID_IN_THE_CONTROLS: ReadonlySet<string> = new Set(["comparison_unavailable"]);

/** Warnings the service attached to a report (an account that needs a tag, a comparison that is not
 * possible), each as a plain sentence under the heading it belongs to. Orange is for the ones that
 * would change the figures if acted on; the rest are notes. */
export function ReportWarnings(props: {
  warnings: readonly { code: string; message: string }[];
  /** A place to fix the problem, when there is one ("Tag accounts"). */
  action?: JSX.Element;
}) {
  const ui = useUi();
  const titles = () => ui.messages.reports.warningTitles;
  // That a comparison reaches before the books' first day is said once, under the row of choices where the
  // comparison is chosen, and not again over the statement.
  const shown = () => props.warnings.filter((warning) => !SAID_IN_THE_CONTROLS.has(warning.code));
  return (
    <Show when={shown().length > 0}>
      <div class="rt-report-warnings">
        <For each={shown()}>
          {(warning) => (
            <Notice
              title={titles()[warning.code] ?? titles().fallback ?? ""}
              tone={ATTENTION.has(warning.code) ? "attention" : "info"}
              role="status"
            >
              <p>{formatFiguresInText(warning.message)}</p>
              <Show when={props.action && warning.code === "unclassified_accounts"}>
                {props.action}
              </Show>
            </Notice>
          )}
        </For>
      </div>
    </Show>
  );
}
