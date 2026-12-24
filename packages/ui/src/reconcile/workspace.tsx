import { createMemo, createSignal, createUniqueId, For, onCleanup, onMount, Show } from "solid-js";
import { Button } from "../button";
import { Notice } from "../notice";
import { TextField } from "../text-field";
import { lineMatches, lineName } from "./format";
import { ReconcileLines } from "./lines";
import type { ReconcileOpenEntry } from "./record-lines";
import { ReconcileSummary } from "./summary";
import type {
  ReconcileAccountInfo,
  ReconcileFigures,
  ReconcileFinish,
  ReconcileLine,
  SaveState,
} from "./types";
import { words } from "./words";
import { formatMoneyAbsolute, isNegativeMoney } from "../format";
import { Money } from "../money";

export type ReconcileWorkspaceProps = {
  account: ReconcileAccountInfo;
  figures: ReconcileFigures;
  /** The lines, each with the `journalId` of its entry when the page opens entries in place. */
  lines: readonly (ReconcileLine & { readonly journalId?: string | undefined })[];
  selected: ReadonlySet<string>;
  /** Exact counts and totals of the selected lines in each column, supplied by the parent. */
  columnTotals: {
    out: { count: number; total: string };
    in: { count: number; total: string };
  };
  state?: "ready" | "loading" | "error";
  saveState: SaveState;
  /** The books changed after the lines were read. */
  stale: boolean;
  /** Advisory notes on the draft, in the app's words (`words.warnings` by their code), shown before finishing. */
  warnings?: readonly string[];
  /** What the page has to say about the last change: it was refused and what is stored was read again. */
  notice?: string | undefined;
  onDismissNotice?: () => void;
  /** Freeze every control, for example while an original request must be resumed. */
  disabled?: boolean;
  finish: ReconcileFinish;
  onToggle: (ids: readonly string[], on: boolean) => void;
  /** Unticks every transaction in both columns. Each column's own header box ticks or unticks what it shows. */
  onClearAll: () => void;
  /** Reads the books again, from the notice that says they changed. In ordinary times the page header has it
   * (`ReconcileWorkspaceActions`). */
  onRefresh: () => void;
  onResume: () => void;
  onDiscard: () => void;
  /** Opens a line's entry beside the reconciliation (the host's transaction sheet), so nobody leaves it
   * mid-tick. Left out, "View entry" leads to the entry's page. */
  onOpenEntry?: ReconcileOpenEntry | undefined;
};

/** What a draft reconciliation's page puts beside its title: change the statement's date or balance, and read
 * the transactions again. Two buttons with no wrapper, so the page header lays them out with its own. While the
 * books are known to have changed, the notice in the workspace offers the refresh instead, so it is said once. */
export function ReconcileWorkspaceActions(props: {
  saveState: SaveState;
  stale: boolean;
  disabled?: boolean | undefined;
  onEditStatement: () => void;
  onRefresh: () => void;
}) {
  const frozen = () => props.disabled === true || props.saveState === "uncertain";
  return (
    <>
      <Button
        variant="secondary"
        label={words.editStatement}
        disabled={frozen()}
        onClick={props.onEditStatement}
      />
      <Show when={!props.stale}>
        <Button
          variant="secondary"
          label={words.refreshShort}
          disabled={frozen() || props.saveState === "saving"}
          onClick={props.onRefresh}
        />
      </Show>
    </>
  );
}

/** The reconcile screen's working area: the figures, a way to find a line, two columns of lines
 * to tick (money out and money in) and the one button that finishes. The parent owns the
 * selection, does the arithmetic and saves; this arranges it so that a person can do the whole
 * job from the keyboard. */
export function ReconcileWorkspace(props: ReconcileWorkspaceProps) {
  const uid = createUniqueId();
  const findId = `${uid}-find`;
  const hintId = `${uid}-finish-hint`;
  const [query, setQuery] = createSignal("");
  const [appliedQuery, setAppliedQuery] = createSignal("");
  const [announcement, setAnnouncement] = createSignal("");
  let root: HTMLDivElement | undefined;
  let findTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(findTimer));

  const updateQuery = (next: string, immediate = false) => {
    setQuery(next);
    clearTimeout(findTimer);
    if (immediate || props.lines.length <= 200 || next === "") {
      setAppliedQuery(next);
    } else {
      findTimer = setTimeout(() => setAppliedQuery(next), 80);
    }
  };

  const outAll = createMemo(() => props.lines.filter((line) => isNegativeMoney(line.amount)));
  const inAll = createMemo(() => props.lines.filter((line) => !isNegativeMoney(line.amount)));
  const outShown = createMemo(() => outAll().filter((line) => lineMatches(line, appliedQuery())));
  const inShown = createMemo(() => inAll().filter((line) => lineMatches(line, appliedQuery())));
  const kind = () => props.account.kind;
  const frozen = () => props.disabled === true || props.saveState === "uncertain";

  const onFindKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && query()) {
      event.preventDefault();
      updateQuery("", true);
      return;
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (appliedQuery() !== query()) updateQuery(query(), true);
    const shown = [...outShown(), ...inShown()];
    if (shown.length === 0) {
      setAnnouncement(words.findNone);
      return;
    }
    if (shown.length === 1 && !frozen()) {
      const line = shown[0] as ReconcileLine;
      const on = !props.selected.has(line.id);
      props.onToggle([line.id], on);
      const what = `${formatMoneyAbsolute(line.amount)} ${lineName(line)}`;
      setAnnouncement((on ? words.findTicked : words.findUnticked)(what));
      updateQuery("", true);
      return;
    }
    root?.querySelector<HTMLInputElement>('tbody input[data-index="0"]')?.focus();
  };

  // "/" finds a line, the way it finds an entry in the journal register.
  onMount(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable='true'], dialog, [role='dialog']",
        )
      )
        return;
      event.preventDefault();
      document.getElementById(findId)?.focus();
    };
    document.addEventListener("keydown", onKey);
    onCleanup(() => document.removeEventListener("keydown", onKey));
  });

  const status = () => {
    if (props.saveState === "saving") return words.saving;
    if (props.saveState === "failed") return words.failed;
    if (props.saveState === "saved") return words.saved;
    return "";
  };

  return (
    <div class="rt-recon-workspace" ref={root}>
      <Show when={props.notice}>
        <Notice title={words.noticeTitle} tone="review" role="alert">
          <p>{props.notice}</p>
          <Show when={props.onDismissNotice}>
            <Button
              variant="secondary"
              label={words.dismiss}
              onClick={() => props.onDismissNotice?.()}
            />
          </Show>
        </Notice>
      </Show>
      <ReconcileSummary
        figures={props.figures}
        waiting={props.stale ? "stale" : props.saveState === "saving" ? "saving" : undefined}
      />
      <Show when={props.stale}>
        <Notice title={words.staleTitle} tone="review">
          <p>{words.staleBody}</p>
          <Button
            variant="secondary"
            label={words.refresh}
            disabled={props.saveState === "saving"}
            onClick={props.onRefresh}
          />
        </Notice>
      </Show>
      <Show when={props.saveState === "uncertain"}>
        <Notice title={words.uncertainTitle} tone="review" role="status">
          <p>{words.uncertainBody}</p>
          <Button label={words.resume} onClick={props.onResume} />
        </Notice>
      </Show>
      <Show when={(props.warnings ?? []).length > 0}>
        <Notice title={words.warningsTitle} tone="review">
          <ul>
            <For each={props.warnings}>{(warning) => <li>{warning}</li>}</For>
          </ul>
        </Notice>
      </Show>
      <div class="rt-recon-toolbar">
        <TextField
          id={findId}
          label={words.find}
          type="search"
          autocomplete="off"
          placeholder={words.findPlaceholder}
          hint={words.findHint}
          value={query()}
          disabled={props.state === "loading" || props.state === "error"}
          onInput={(event) => updateQuery(event.currentTarget.value)}
          onKeyDown={onFindKey}
        />
      </div>
      <div class="rt-recon-listbar">
        <p class="rt-recon-save" role="status" data-state={props.saveState}>
          {status()}
          <Show when={query().trim() !== ""}>
            {" "}
            {words.findCount(outShown().length + inShown().length, props.lines.length)}
          </Show>
        </p>
        <Button
          variant="quiet"
          size="sm"
          label={words.deselectEvery}
          disabled={frozen() || props.figures.selectedCount === 0}
          onClick={props.onClearAll}
        />
      </div>
      <div class="rt-recon-columns">
        <ReconcileLines
          title={words.moneyOut[kind()]}
          noun={words.noun.out[kind()]}
          lines={outShown()}
          totalCount={outAll().length}
          selected={props.selected}
          selectedCount={props.columnTotals.out.count}
          selectedTotal={props.columnTotals.out.total}
          disabled={frozen()}
          {...(props.state ? { state: props.state } : {})}
          onToggle={props.onToggle}
          onOpenEntry={props.onOpenEntry}
        />
        <ReconcileLines
          title={words.moneyIn[kind()]}
          noun={words.noun.in[kind()]}
          lines={inShown()}
          totalCount={inAll().length}
          selected={props.selected}
          selectedCount={props.columnTotals.in.count}
          selectedTotal={props.columnTotals.in.total}
          disabled={frozen()}
          {...(props.state ? { state: props.state } : {})}
          onToggle={props.onToggle}
          onOpenEntry={props.onOpenEntry}
        />
      </div>
      {/* On a phone the figures above scroll away: the difference and Finish stay at the foot of the screen
          while the transactions scroll. The row below holds Finish on a wider screen. */}
      <div
        class="rt-recon-phonebar"
        data-balanced={props.figures.difference === "0.00" ? "" : undefined}
      >
        <p class="rt-recon-phonebar-figure">
          <span class="rt-recon-label">{words.differenceShort}</span>
          <Money value={props.figures.difference} />
        </p>
        <Button
          label={words.finish}
          disabled={props.finish.disabled}
          aria-describedby={hintId}
          onClick={props.finish.onFinish}
        />
      </div>
      <div class="rt-recon-actions">
        <Button
          class="rt-recon-finish"
          label={words.finish}
          disabled={props.finish.disabled}
          aria-describedby={hintId}
          onClick={props.finish.onFinish}
        />
        <p id={hintId} class="rt-hint">
          {props.finish.hint}
        </p>
        <Button
          class="rt-recon-discard"
          variant="quiet"
          label={words.discard}
          disabled={props.saveState === "saving"}
          onClick={props.onDiscard}
        />
      </div>
      <p class="rt-sr-only" role="status" aria-live="polite">
        {announcement()}
      </p>
    </div>
  );
}
