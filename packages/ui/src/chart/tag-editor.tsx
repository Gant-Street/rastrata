import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { Button } from "../button";
import { DateField } from "../date-field";
import { DateValue } from "../date-value";
import { ErrorSummary } from "../error-summary";
import { formatDateRange, formatMonthShort } from "../format";
import { Notice } from "../notice";
import { SelectField } from "../select-field";
import { PageSkeleton } from "../skeleton";
import { Tabs } from "../tabs";
import {
  formatTaxLineId,
  isBalanceSheetType,
  isRealDate,
  reachedPeriods,
  taxLineOptions,
} from "./chart-logic";
import type {
  AccountView,
  CashFlowClass,
  ChartProblem,
  ClosedPeriod,
  TagChange,
  TagEvent,
  TagResult,
  TaxFormChoice,
} from "./chart-types";
import { type ChartMessageOverrides, mergeChartMessages } from "./messages";

const CLASSES: readonly CashFlowClass[] = [
  "cash",
  "operating",
  "investing",
  "financing",
  "noncash",
];

/** The name of the editor's first tab, beside "History": where the line is changed. No screen calls a tax
 * line or a cash flow section a tag, and the dialog's title already names which one it is. */
const CHANGE_TAB = "Change";

type TagTab = "tags" | "history";

export interface TagEditorProps {
  account: AccountView;
  /** The forms whose lines an income or cost account may use, for the tax year being shown. */
  taxForms: readonly TaxFormChoice[];
  /** The words shown for a tax line id; see AccountsTable. */
  taxLineText: (id: string) => string | undefined;
  /** Today's calendar date (YYYY-MM-DD). */
  today: string;
  closedPeriods: readonly ClosedPeriod[];
  /** Every recorded change to this account's tags, oldest first; null while it loads. */
  history: readonly TagEvent[] | null;
  /** Why tag history failed to load, when the history request failed. */
  historyError?: string | undefined;
  /** Retry loading tag history after a read error. */
  onRetryHistory?: (() => void) | undefined;
  saving?: boolean;
  /** Why the last save was refused or failed. */
  error?: string;
  /** What the service said about the last save. */
  result?: TagResult | null;
  /** The reply to a save was lost: the original request must be resumed before another is made. */
  uncertain?: boolean;
  onSave: (change: TagChange) => void;
  onResume: () => void;
  onClose: () => void;
  messages?: ChartMessageOverrides;
  /** The tab shown first. Default: the tags. */
  initialTab?: "tags" | "history" | undefined;
}

/**
 * Edit the tax line (income/expense) or cash-flow group (balance sheet) of one account, in two tabs: Tags,
 * the tag and the day it applies from, and History, every change recorded. First-time tagging applies from
 * the account's start date so the full year maps cleanly; changing an existing tag applies from today. The
 * day is said in one line under the tag, and Change effective date opens the date there.
 * Internal engine role keys stay strictly in the API and CLI and are preserved untouched.
 */
export function TagEditor(props: TagEditorProps): JSX.Element {
  const m = createMemo(() => mergeChartMessages(props.messages).tagEditor);
  const balanceSheet = () => isBalanceSheetType(props.account.role);
  const hasPrimaryTag = () =>
    balanceSheet()
      ? Boolean(props.account.tags.cashFlowClass)
      : Boolean(props.account.tags.taxLine);
  const defaultEffectiveOn = () => {
    if (!hasPrimaryTag()) return props.account.openedOn;
    return props.today < props.account.openedOn ? props.account.openedOn : props.today;
  };
  const [effectiveOn, setEffectiveOn] = createSignal(defaultEffectiveOn());
  const [flow, setFlow] = createSignal(props.account.tags.cashFlowClass ?? "");
  const [taxLine, setTaxLine] = createSignal(props.account.tags.taxLine ?? "");
  const [problems, setProblems] = createSignal<ChartProblem[]>([]);
  const [attempt, setAttempt] = createSignal(0);
  /** The date is open for change (the person asked, or it holds a problem). */
  const [dateOpen, setDateOpen] = createSignal(false);
  const [tab, setTab] = createSignal<TagTab>(props.initialTab ?? "tags");

  const options = createMemo(() => taxLineOptions(props.taxForms, props.account.role));
  const known = () => options().some((option) => option.value === props.account.tags.taxLine);
  const flowChoices = () =>
    props.account.role === "asset" ? CLASSES : CLASSES.filter((item) => item !== "cash");
  const reached = createMemo(() =>
    reachedPeriods(props.closedPeriods, effectiveOn()).sort((a, b) =>
      a.startsOn.localeCompare(b.startsOn),
    ),
  );
  const closedSummary = createMemo(() => {
    const list = reached();
    const first = list[0];
    const last = list.at(-1);
    if (!first || !last) return null;
    // Books closed by the quarter have periods of three months; the words count what was closed.
    const unit = first.startsOn.slice(0, 7) === first.endsOn.slice(0, 7) ? "month" : "quarter";
    if (list.length === 1) {
      return {
        title: m().closedSingleTitle(first.label, formatDateRange(first.startsOn, first.endsOn)),
        body: m().closedBody(1, unit),
      };
    }
    return {
      title: m().closedManyTitle(
        list.length,
        formatMonthShort(first.startsOn),
        formatMonthShort(last.endsOn),
        unit,
      ),
      body: m().closedBody(list.length, unit),
    };
  });
  const form = () => props.taxForms[0];
  const visibleHistory = createMemo(() =>
    props.history === null ? null : props.history.filter((event) => event.tag !== "roleKey"),
  );

  /** Open the date on the Tags tab and put the cursor in it. */
  function changeDate(): void {
    setTab("tags");
    setDateOpen(true);
    queueMicrotask(() => document.getElementById("tag-effective-on")?.focus());
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (props.saving || props.uncertain) return;
    const found: ChartProblem[] = [];
    const date = effectiveOn().trim();
    if (!isRealDate(date) || date < "2000-01-01" || date > "2100-12-31")
      found.push({ id: "tag-effective-on", message: m().dateInvalid });
    else if (date < props.account.openedOn)
      found.push({ id: "tag-effective-on", message: m().dateBeforeOpened(props.account.openedOn) });
    setProblems(found);
    if (found.length > 0) {
      // A problem is never hidden: the date opens on its tab before the summary moves focus to it.
      setTab("tags");
      setDateOpen(true);
      setAttempt((value) => value + 1);
      return;
    }
    props.onSave({
      effectiveOn: date,
      tags: balanceSheet()
        ? { cashFlowClass: flow() === "" ? null : (flow() as CashFlowClass) }
        : { taxLine: taxLine() === "" ? null : taxLine() },
    });
  }

  /** What a change did, as the start of a sentence: "Tax line set to Line 8: Advertising", "Cash flow cleared". */
  const eventLabel = (event: TagEvent): string => {
    const name = m().tagNames[event.tag] ?? event.tag;
    if (event.value === null) return m().eventCleared(name);
    const value =
      event.tag === "taxLine"
        ? (props.taxLineText(event.value) ?? formatTaxLineId(event.value))
        : event.tag === "cashFlowClass"
          ? (m().classes[event.value] ?? event.value)
          : event.value;
    return m().eventSet(name, value);
  };

  const tagsPanel = (): JSX.Element => (
    <div class="rt-stack rt-tag-editor-panel">
      <Show
        when={balanceSheet()}
        fallback={
          <SelectField
            label={m().taxLine}
            id="tag-tax-line"
            {...(form() ? {} : { hint: m().noForms })}
            value={taxLine()}
            disabled={props.saving === true}
            items={[
              { value: "", label: m().noTaxLine },
              ...(taxLine() !== "" && !options().some((option) => option.value === taxLine())
                ? [{ value: taxLine(), label: formatTaxLineId(taxLine()) }]
                : []),
              ...options().map((option) => ({
                value: option.value,
                label: option.label,
              })),
            ]}
            onChange={setTaxLine}
          />
        }
      >
        <SelectField
          label={m().cashFlow}
          id="tag-cash-flow"
          value={flow()}
          disabled={props.saving === true}
          items={[
            { value: "", label: m().notSet },
            ...flowChoices().map((item) => ({ value: item, label: m().classes[item] ?? item })),
          ]}
          onChange={setFlow}
        />
      </Show>

      <Show when={!known() && props.account.tags.taxLine && !balanceSheet()}>
        <p class="rt-hint">{m().unknownLine(formatTaxLineId(props.account.tags.taxLine ?? ""))}</p>
      </Show>

      <Show when={closedSummary()}>
        {(info) => (
          <Notice title={info().title} tone="review" role="status">
            <p>{info().body}</p>
          </Notice>
        )}
      </Show>

      <Show
        when={dateOpen()}
        fallback={
          <div class="rt-tag-editor-applies">
            <p class="rt-tag-editor-applies-text">
              {m().effectiveOn} <DateValue value={effectiveOn()} />
            </p>
            <Button
              variant="secondary"
              size="sm"
              label={m().changeEffectiveDate}
              disabled={props.saving === true}
              onClick={changeDate}
            />
          </div>
        }
      >
        <div class="rt-tag-editor-advanced">
          <DateField
            label={m().effectiveOn}
            id="tag-effective-on"
            required
            min={props.account.openedOn}
            max="2100-12-31"
            error={problems().find((item) => item.id === "tag-effective-on")?.message ?? ""}
            value={effectiveOn()}
            disabled={props.saving === true}
            onChange={setEffectiveOn}
          />
          <div class="rt-tag-editor-quick">
            <Button
              variant="secondary"
              size="sm"
              label={m().fromOpening}
              disabled={props.saving === true}
              onClick={() => setEffectiveOn(props.account.openedOn)}
            />
            <Button
              variant="secondary"
              size="sm"
              label={m().fromToday}
              disabled={props.saving === true}
              onClick={() =>
                setEffectiveOn(
                  props.today < props.account.openedOn ? props.account.openedOn : props.today,
                )
              }
            />
          </div>
        </div>
      </Show>
    </div>
  );

  const historyPanel = (): JSX.Element => (
    <div class="rt-tag-history rt-tag-editor-panel">
      <Show
        when={!props.historyError}
        fallback={
          <Notice title={m().historyError} tone="error" role="alert">
            <p>{props.historyError}</p>
            <Show when={props.onRetryHistory}>
              <Button
                variant="secondary"
                size="sm"
                label={m().historyRetry}
                onClick={() => props.onRetryHistory?.()}
              />
            </Show>
          </Notice>
        }
      >
        <Show
          when={visibleHistory() !== null}
          fallback={<PageSkeleton shape="table" label={m().historyLoading} />}
        >
          <Show
            when={(visibleHistory() ?? []).length > 0}
            fallback={<p class="rt-hint">{m().historyEmpty}</p>}
          >
            {/* A feed, oldest first: a sentence for each change with the day it applies from, and when it was
                recorded in grey under it, on a thin line down the side. */}
            <ol class="rt-tag-history-list">
              <For each={visibleHistory() ?? []}>
                {(event) => (
                  <li class="rt-tag-event">
                    <span class="rt-tag-event-label">
                      <bdi>{eventLabel(event)}</bdi> {m().eventFrom}{" "}
                      <DateValue value={event.effectiveOn} />
                    </span>
                    <span class="rt-tag-event-sub">
                      {event.source === "setup"
                        ? m().eventSetup
                        : m().eventRecorded(event.recordedAt)}
                    </span>
                  </li>
                )}
              </For>
            </ol>
          </Show>
        </Show>
      </Show>
    </div>
  );

  // Each panel is drawn once, so what is typed into one stays while the other tab is shown.
  const tagsContent = tagsPanel();
  const historyContent = historyPanel();

  return (
    <form class="rt-tag-editor" onSubmit={submit} noValidate>
      <p class="rt-tag-editor-account">
        <span class="rt-tag-editor-code">
          <bdi>{props.account.code}</bdi>
        </span>
        <span class="rt-tag-editor-name">
          <bdi>{props.account.name}</bdi>
        </span>
      </p>

      <Show when={problems().length > 0}>
        <ErrorSummary errors={problems()} attempt={attempt()} />
      </Show>
      <Show when={props.uncertain}>
        <Notice title={m().uncertainTitle} tone="review" role="status">
          <p>{m().uncertain}</p>
          <Button
            variant="secondary"
            size="sm"
            label={m().resume}
            onClick={() => props.onResume()}
          />
        </Notice>
      </Show>
      <Show when={props.error && !props.uncertain}>
        <Notice title={m().errorTitle} tone="error" role="alert">
          <p>{props.error}</p>
        </Notice>
      </Show>
      <Show when={props.result}>
        {(result) => (
          <Notice title={result().changed ? m().savedTitle : m().unchangedTitle} role="status">
            <p>
              {result().changed
                ? m().saved(result().effectiveOn)
                : m().unchanged(result().effectiveOn)}
            </p>
            <For each={result().warnings}>{(warning) => <p>{warning}</p>}</For>
          </Notice>
        )}
      </Show>

      <Tabs
        label={props.account.name}
        value={tab()}
        onChange={(value) => setTab(value === "history" ? "history" : "tags")}
        items={[
          {
            value: "tags",
            label: CHANGE_TAB,
            content: tagsContent,
          },
          { value: "history", label: m().historyTitle, content: historyContent },
        ]}
      />

      <div class="rt-tag-editor-actions">
        <Button
          type="submit"
          label={m().save}
          pending={props.saving === true}
          pendingLabel={m().saving}
          disabled={props.uncertain === true}
        />
        <Button variant="secondary" label={m().cancel} onClick={() => props.onClose()} />
      </div>
    </form>
  );
}
