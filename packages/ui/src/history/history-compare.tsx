import { createSignal, For, type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { DateField } from "../date-field";
import { listAccountLabel } from "../entries/display";
import { formatCount, formatDate, formatFiguresInText } from "../format";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Notice } from "../notice";
import type { ButtonLinkProps } from "../settings/button-link";
import { ImportFileDrop } from "../statements/file-drop";
import type { TieOutView } from "./types";
import { historyWords } from "./words";
import { scrollEdges } from "../scroll-edges";

const w = historyWords.compare;
const ZERO = "0.00";

/** Focused trial balance check for a year: reads As of date and YTD columns automatically when present,
 * highlights discrepancies with one orange top rule and orange cell, and offers inline Close when tied. */
export function HistoryCompare(props: {
  fiscalYear?: number | null | undefined;
  /** Suppress the inner heading/subtitle when the page header already displays them. */
  hideTitle?: boolean | undefined;
  fileName?: string | undefined;
  fileSize?: number | undefined;
  state: "idle" | "reading" | "uploading" | "error";
  uploadError?: string | undefined;
  onFile: (file: File) => void;
  date: string;
  onDate: (date: string) => void;
  /** Why the comparison could not be made, when it could not. */
  problem?: string | undefined;
  busy: boolean;
  /** Whether a file is chosen (date may be auto-detected from the file). */
  ready: boolean;
  onCompare: () => void;
  onReset?: (() => void) | undefined;
  onCloseYear?: ((fiscalYear: number) => void) | undefined;
  closingYear?: number | null | undefined;
  yearClosed?: boolean | undefined;
  onDone?: (() => void) | undefined;
  result: TieOutView | null;
  /** Draws a link the way the application navigates (through its router). */
  link?: (props: ButtonLinkProps) => JSX.Element;
  /** Where an account that differs is opened: its ledger for the compared year, by the code the file gives.
   * Undefined for an account the book cannot open; the name is then plain. */
  accountHref?: ((account: string) => string | undefined) | undefined;
}): JSX.Element {
  const [editingDate, setEditingDate] = createSignal(false);
  const closeAttrs = buttonAttrs({ variant: "primary" });
  const missingDateOnly = () => {
    const r = props.result;
    return (
      r !== null && r.asOf === null && r.problemCount === 1 && r.problems[0]?.code === "no_date"
    );
  };
  const hasDiscrepancy = () => {
    const r = props.result;
    return (
      r !== null && !missingDateOnly() && (!r.tied || r.problemCount > 0 || r.unmapped.length > 0)
    );
  };
  const needsManualDate = () => editingDate() || missingDateOnly();
  const shownDate = () => props.result?.asOf ?? (props.date || null);
  const canCompare = () => props.ready && !props.busy && (!needsManualDate() || props.date !== "");
  const matchedCount = () => {
    const r = props.result;
    if (!r) return 0;
    return r.accounts.filter((row) => row.difference === ZERO).length;
  };
  const targetYear = () => {
    if (props.fiscalYear) return props.fiscalYear;
    const day = shownDate();
    if (day && /^\d{4}-/.test(day)) return Number(day.slice(0, 4));
    return null;
  };

  return (
    <section
      class={
        hasDiscrepancy()
          ? "rt-history-block rt-history-block--attention rt-history-compare"
          : "rt-history-block rt-history-compare"
      }
      aria-labelledby={props.hideTitle ? undefined : "rt-history-compare-title"}
    >
      <Show when={!props.hideTitle || (props.result && !missingDateOnly() && !needsManualDate())}>
        <div class="rt-history-compare-head">
          <Show when={!props.hideTitle} fallback={<div />}>
            <div>
              <h2 id="rt-history-compare-title">
                {props.fiscalYear ? w.yearTitle(props.fiscalYear) : w.title}
              </h2>
              <Show when={props.fileName || shownDate()}>
                <p class="rt-hint">
                  {[
                    props.fileName,
                    shownDate() ? `As of ${formatDate(shownDate() as string)}` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              </Show>
            </div>
          </Show>
          <Show when={props.result && !missingDateOnly() && !needsManualDate()}>
            <div class="rt-history-actions-group">
              <Button
                variant="secondary"
                size="sm"
                label={w.changeDate}
                disabled={props.busy}
                onClick={() => setEditingDate(true)}
              />
              <Show when={props.onReset}>
                {(reset) => (
                  <Button
                    variant="secondary"
                    size="sm"
                    label={w.differentFile}
                    disabled={props.busy}
                    onClick={() => reset()()}
                  />
                )}
              </Show>
            </div>
          </Show>
        </div>
      </Show>

      <div class="rt-stack">
        <Show when={!props.result || props.result.problemCount > 0 || missingDateOnly()}>
          <ImportFileDrop
            state={props.state}
            fileName={props.fileName}
            fileSize={props.fileSize}
            error={props.uploadError}
            disabled={props.busy}
            copy={w.drop}
            onFile={props.onFile}
          />
        </Show>

        <Show when={needsManualDate()}>
          <div class="rt-history-compare-date">
            <DateField
              label={w.date}
              hint={missingDateOnly() ? w.missingDate : undefined}
              value={props.date}
              disabled={props.busy}
              onChange={(value) => props.onDate(value)}
            />
          </div>
        </Show>

        <Show when={props.problem}>
          <Notice title={props.problem as string} tone="problem" role="alert" />
        </Show>

        <Show when={!props.result || needsManualDate()}>
          <div class="rt-history-actions-group">
            <Button
              variant="primary"
              label={props.busy ? w.comparing : w.action}
              disabled={!canCompare()}
              onClick={() => {
                setEditingDate(false);
                props.onCompare();
              }}
            />
            <Show when={!needsManualDate() && props.ready}>
              <Button
                variant="secondary"
                label={w.changeDate}
                disabled={props.busy}
                onClick={() => setEditingDate(true)}
              />
            </Show>
          </div>
        </Show>

        <Show when={props.result && !missingDateOnly() ? props.result : null}>
          {(result) => (
            <div class="rt-stack rt-history-compare-result" role="status">
              <Show
                when={result().problemCount === 0}
                fallback={
                  <div>
                    <h3>{w.problems}</h3>
                    <ul>
                      <For each={result().problems}>
                        {(item) => (
                          <li>{`Row ${item.row}: ${formatFiguresInText(item.message)}`}</li>
                        )}
                      </For>
                    </ul>
                  </div>
                }
              >
                <Show
                  when={result().tied}
                  fallback={
                    <div>
                      <p class="rt-history-compare-summary">
                        <span class="rt-cell" data-tone="attention" aria-hidden="true" />
                        {w.differ(result().differing, formatCount(result().differing))}
                      </p>
                      <Show when={matchedCount() > 0}>
                        <p class="rt-hint">
                          {w.otherMatched(matchedCount(), formatCount(matchedCount()))}
                        </p>
                      </Show>
                    </div>
                  }
                >
                  <Notice title={w.tied(formatDate(result().asOf ?? props.date))} tone="calm">
                    <Show when={result().accounts.length > 0}>
                      <p>
                        {w.compared(
                          result().accounts.length,
                          formatCount(result().accounts.length),
                        )}
                      </p>
                    </Show>
                    <Show
                      when={props.onCloseYear && targetYear() !== null && !props.yearClosed}
                      fallback={
                        <Show when={!props.onReset}>
                          <p class="rt-history-compare-next">
                            {props.link ? (
                              props.link({ ...closeAttrs, href: "/periods", children: w.next })
                            ) : (
                              <UiLink {...closeAttrs} href="/periods">
                                {w.next}
                              </UiLink>
                            )}
                          </p>
                        </Show>
                      }
                    >
                      <div class="rt-history-actions-group rt-history-compare-next">
                        <Button
                          variant="primary"
                          label={
                            props.closingYear === targetYear()
                              ? historyWords.ledger.closingYear(targetYear() as number)
                              : historyWords.ledger.closeYear(targetYear() as number)
                          }
                          disabled={props.closingYear !== null && props.closingYear !== undefined}
                          onClick={() => props.onCloseYear?.(targetYear() as number)}
                        />
                        <Show when={props.onDone}>
                          {(done) => (
                            <Button variant="secondary" label={w.done} onClick={() => done()()} />
                          )}
                        </Show>
                      </div>
                    </Show>
                  </Notice>
                </Show>

                <Show
                  when={!result().tied && result().accounts.some((row) => row.difference !== ZERO)}
                >
                  <section
                    class="rt-table-scroll"
                    tabindex="0"
                    aria-label={w.differTable}
                    ref={scrollEdges}
                  >
                    <table class="rt-table">
                      <thead>
                        <tr>
                          <th scope="col">{w.account}</th>
                          <th scope="col" class="rt-number rt-history-compare-side">
                            {w.oldBooks}
                          </th>
                          <th scope="col" class="rt-number rt-history-compare-side">
                            {w.yourBooks}
                          </th>
                          <th scope="col" class="rt-number">
                            {w.gap}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={result().accounts.filter((row) => row.difference !== ZERO)}>
                          {(row) => (
                            <tr>
                              <th scope="row">
                                {/* The name opens the account's ledger for the year, to find the gap. */}
                                <Show
                                  when={props.accountHref?.(row.account)}
                                  fallback={<bdi>{listAccountLabel(row.name, row.account)}</bdi>}
                                >
                                  {(href) => (
                                    <UiLink href={href()} class="rt-history-account-link">
                                      <bdi>{listAccountLabel(row.name, row.account)}</bdi>
                                    </UiLink>
                                  )}
                                </Show>
                                {/* On a phone both balances are one grey line under the name, in place of
                                    their columns, and the difference is the figure at the right. */}
                                <span class="rt-history-compare-sub">
                                  <span>
                                    {w.oldBooks} <Money value={row.file} />
                                  </span>
                                  <span>
                                    {w.yourBooks} <Money value={row.book} />
                                  </span>
                                </span>
                              </th>
                              <td class="rt-number rt-history-compare-side">
                                <Money value={row.file} />
                              </td>
                              <td class="rt-number rt-history-compare-side">
                                <Money value={row.book} />
                              </td>
                              <td class="rt-number rt-history-cell--attention">
                                <Money value={row.difference} />
                              </td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </section>
                </Show>

                <Show when={result().unmapped.length > 0}>
                  <div>
                    <h3>{w.notInBooks}</h3>
                    <ul>
                      <For each={result().unmapped}>
                        {(label) => <li>{formatFiguresInText(label)}</li>}
                      </For>
                    </ul>
                  </div>
                </Show>
              </Show>
            </div>
          )}
        </Show>
      </div>
    </section>
  );
}
