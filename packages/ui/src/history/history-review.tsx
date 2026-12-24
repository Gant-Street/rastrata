import { createMemo, createSignal, For, type JSX, Show } from "solid-js";
import { Button } from "../button";
import { formatCount, formatDate, formatFiguresInText, formatMoney } from "../format";
import { Notice } from "../notice";
import { Progress } from "../progress";
import { Segment } from "../segment";
import { SelectField } from "../select-field";
import { HISTORY_ROLES, type HistoryPreviewView, type HistoryStage } from "./types";
import { historyWords as w } from "./words";
import { scrollEdges } from "../scroll-edges";

/** How many of a file's problems are listed; the rest are counted. */
const SHOWN_PROBLEMS = 8;

type AccountView = "needs" | "auto";

/** Review before importing past entries: a compact 4-figure summary strip with the primary Import /
 * Cancel action bar immediately reachable at the top, and one table of the file's accounts under a
 * segment: the accounts needing a choice (pinned first, with orange status cells) or the ones matched
 * automatically. */
export function HistoryReview(props: {
  preview: HistoryPreviewView;
  /** The book's accounts, to choose for an account of the file. */
  options: readonly { readonly value: string; readonly label: string }[];
  /** What was chosen for an account of the file, by the account as the file writes it: the code of one of
   * the book's accounts, or "+" and a kind to add it as. */
  choices: Readonly<Record<string, string>>;
  onChoose: (label: string, value: string) => void;
  /** How the dates are written, when the file does not say; absent when it does. */
  dateOrder?:
    | { readonly value: "mdy" | "dmy"; readonly onChange: (value: "mdy" | "dmy") => void }
    | undefined;
  stage: HistoryStage;
  progress: { readonly done: number; readonly total: number } | null;
  /** Why an import stopped, when it did. */
  stopped?: string | undefined;
  onImport: () => void;
  onCancel?: (() => void) | undefined;
  /** The currency the books keep, named in the figure columns' headings. */
  currency?: string | undefined;
}): JSX.Element {
  const busy = () => props.stage === "importing";
  const preview = () => props.preview;
  const choicesFor = (unchosen: boolean) => [
    ...(unchosen ? [{ value: "", label: w.notInBook }] : []),
    ...HISTORY_ROLES.map((role) => ({ value: `+${role}`, label: w.addAs[role] })),
    ...props.options,
  ];
  const rowValue = (row: HistoryPreviewView["accounts"][number]) =>
    props.choices[row.label] ?? (row.add !== null ? `+${row.add}` : (row.account ?? ""));

  // Pin accounts still missing a choice first so the eye lands immediately on what blocks Import.
  const needsLook = createMemo(() => {
    const items = preview().accounts.filter(
      (row) => row.account === null || row.add !== null || props.choices[row.label] !== undefined,
    );
    return [...items].sort((a, b) => {
      const aMissing = rowValue(a) === "" ? 0 : 1;
      const bMissing = rowValue(b) === "" ? 0 : 1;
      return aMissing - bMissing;
    });
  });
  const autoMatched = createMemo(() =>
    preview().accounts.filter(
      (row) => row.account !== null && row.add === null && props.choices[row.label] === undefined,
    ),
  );
  const singleYear = createMemo(() => (preview().years.length === 1 ? preview().years[0] : null));
  // One table of the file's accounts, and a segment above it that shows the ones needing a choice or the
  // ones matched automatically. With only one kind there is nothing to switch.
  const [chosenView, setChosenView] = createSignal<AccountView>("needs");
  const view = (): AccountView =>
    needsLook().length === 0 ? "auto" : autoMatched().length === 0 ? "needs" : chosenView();

  const accountRows = (rows: () => HistoryPreviewView["accounts"], showStatus: boolean) => (
    <section
      class="rt-table-scroll rt-history-accounts"
      tabindex="0"
      aria-label={w.accounts}
      ref={scrollEdges}
    >
      <table class="rt-table">
        <thead>
          <tr>
            <th scope="col">{w.fileAccount}</th>
            <th scope="col" class="rt-number rt-history-uses">
              {w.uses}
            </th>
            <th scope="col">{w.postedTo}</th>
          </tr>
        </thead>
        <tbody>
          <For each={rows()}>
            {(row) => {
              const value = () => rowValue(row);
              const missing = () => value() === "";
              const suggested = () =>
                showStatus &&
                !missing() &&
                !value().startsWith("+") &&
                props.choices[row.label] !== undefined;
              return (
                <tr>
                  <th scope="row" class={missing() ? "rt-history-row-missing" : undefined}>
                    <Show
                      when={showStatus && missing()}
                      fallback={
                        <>
                          {row.label}
                          <Show when={suggested()}>
                            <span class="rt-history-suggested">{w.suggestedMatch}</span>
                          </Show>
                        </>
                      }
                    >
                      <span class="rt-history-cell">
                        <span class="rt-cell" data-tone="attention" aria-hidden="true" />
                        {row.label}
                      </span>
                    </Show>
                    {/* On a phone the count is said in grey under the name, in place of its column. */}
                    <span class="rt-history-uses-sub">
                      {w.linesInFile(row.lines, formatCount(row.lines))}
                    </span>
                  </th>
                  <td class="rt-number rt-history-uses">{formatCount(row.lines)}</td>
                  <td>
                    <SelectField
                      class={
                        missing() ? "rt-row-select rt-history-select--missing" : "rt-row-select"
                      }
                      label={`${w.postedTo} ${row.label}`}
                      hideLabel
                      value={value()}
                      items={choicesFor(missing())}
                      disabled={busy()}
                      onChange={(choice) => props.onChoose(row.label, choice)}
                    />
                  </td>
                </tr>
              );
            }}
          </For>
        </tbody>
      </table>
    </section>
  );

  return (
    <div class="rt-stack rt-history">
      <Show
        when={singleYear()}
        fallback={
          <Show when={preview().firstDate !== null && preview().lastDate !== null}>
            <p class="rt-history-summary">
              {w.summary(
                formatCount(preview().entries),
                formatDate(preview().firstDate as string),
                formatDate(preview().lastDate as string),
              )}{" "}
              <Show when={preview().alreadyImported > 0}>
                {w.alreadyIn(formatCount(preview().alreadyImported))}
              </Show>
            </p>
          </Show>
        }
      >
        {(year) => (
          <>
            <dl class="rt-history-meta">
              <div class="rt-history-meta-item">
                <dt>{w.metaYear}</dt>
                <dd>{year().fiscalYear}</dd>
              </div>
              <div class="rt-history-meta-item">
                <dt>{w.metaEntries}</dt>
                <dd>{formatCount(preview().entries)}</dd>
              </div>
              <Show when={preview().firstDate !== null && preview().lastDate !== null}>
                <div class="rt-history-meta-item">
                  <dt>{w.metaRange}</dt>
                  <dd>
                    {`${formatDate(preview().firstDate as string)} – ${formatDate(preview().lastDate as string)}`}
                  </dd>
                </div>
              </Show>
              <div class="rt-history-meta-item">
                <dt>{w.metaDebits}</dt>
                <dd>{formatMoney(year().total)}</dd>
              </div>
            </dl>
            <Show when={preview().alreadyImported > 0}>
              <p class="rt-hint">{w.alreadyIn(formatCount(preview().alreadyImported))}</p>
            </Show>
          </>
        )}
      </Show>

      <Show when={props.stopped}>
        <Notice title={props.stopped as string} tone="problem" role="alert" />
      </Show>
      <Show when={busy() && props.progress}>
        {(progress) => (
          <Progress
            label={w.importing(formatCount(progress().done), formatCount(progress().total))}
            value={
              progress().total === 0 ? null : Math.round((progress().done / progress().total) * 100)
            }
          />
        )}
      </Show>
      <Show
        when={preview().remaining > 0}
        fallback={
          <div class="rt-history-actions">
            <Show when={preview().ready}>
              <p class="rt-hint">{w.nothingToDo}</p>
            </Show>
            <Show when={props.onCancel}>
              {(cancel) => (
                <Button
                  variant="secondary"
                  label={w.cancel}
                  disabled={busy()}
                  onClick={() => cancel()()}
                />
              )}
            </Show>
          </div>
        }
      >
        <div class="rt-history-actions">
          <div class="rt-history-actions-group">
            <Button
              variant="primary"
              label={
                preview().alreadyImported > 0
                  ? w.importAgain(formatCount(preview().remaining))
                  : w.import(formatCount(preview().remaining))
              }
              disabled={!preview().ready || busy()}
              onClick={props.onImport}
            />
            <Show when={props.onCancel}>
              {(cancel) => (
                <Button
                  variant="secondary"
                  label={w.cancel}
                  disabled={busy()}
                  onClick={() => cancel()()}
                />
              )}
            </Show>
            {/* What is left, beside the button it holds back, in the same count as the accounts' heading. */}
            <Show when={!preview().ready && preview().unmapped > 0 && preview().problemCount === 0}>
              <p class="rt-hint">
                {w.stillToChoose(preview().unmapped, formatCount(preview().unmapped))}
              </p>
            </Show>
          </div>
        </div>
      </Show>

      <Show when={props.dateOrder}>
        {(order) => (
          <div class="rt-history-order">
            <SelectField
              label={w.dateOrder}
              hint={w.dateOrderHint}
              value={order().value}
              items={[
                { value: "mdy", label: w.dateOrders.mdy },
                { value: "dmy", label: w.dateOrders.dmy },
              ]}
              disabled={busy()}
              onChange={(value) => order().onChange(value === "dmy" ? "dmy" : "mdy")}
            />
          </div>
        )}
      </Show>

      <Show when={preview().problemCount > 0}>
        <section
          class="rt-history-block rt-history-block--attention"
          aria-labelledby="rt-history-problems"
        >
          <h2 id="rt-history-problems">{w.problems}</h2>
          <ul>
            <For each={preview().problems.slice(0, SHOWN_PROBLEMS)}>
              {(item) => <li>{w.problem(item.row, formatFiguresInText(item.message))}</li>}
            </For>
          </ul>
          <Show when={preview().problemCount > SHOWN_PROBLEMS}>
            <p class="rt-hint">{w.moreProblems(preview().problemCount - SHOWN_PROBLEMS)}</p>
          </Show>
          <p class="rt-hint">{w.fixFile}</p>
        </section>
      </Show>

      <Show when={preview().conflicts.length > 0}>
        <section
          class="rt-history-block rt-history-block--attention"
          aria-labelledby="rt-history-conflicts"
        >
          <h2 id="rt-history-conflicts">{w.conflicts}</h2>
          {/* The block is already in the attention tone: each reason is a line in it, not a box in a box. */}
          <ul class="rt-history-conflicts">
            <For each={preview().conflicts}>{(text) => <li>{formatFiguresInText(text)}</li>}</For>
          </ul>
        </section>
      </Show>

      <Show when={preview().accounts.length > 0}>
        <section
          class={
            preview().unmapped > 0
              ? "rt-history-block rt-history-block--attention"
              : "rt-history-block"
          }
          aria-labelledby="rt-history-accounts"
        >
          <h2 id="rt-history-accounts">
            {needsLook().length > 0
              ? w.attentionHeading(preview().unmapped, formatCount(preview().unmapped))
              : w.matchedFold(autoMatched().length, formatCount(autoMatched().length))}
          </h2>
          <Show when={needsLook().length > 0 && preview().unmapped === 0}>
            <p class="rt-hint">{w.accountsReadyHint}</p>
          </Show>
          <Show when={needsLook().length > 0 && autoMatched().length > 0}>
            <div class="rt-history-view">
              <Segment
                label={w.accounts}
                value={view()}
                options={[
                  { value: "needs", label: w.toCheck(formatCount(needsLook().length)) },
                  {
                    value: "auto",
                    label: w.matchedAutomatically(formatCount(autoMatched().length)),
                  },
                ]}
                onChange={setChosenView}
              />
            </div>
          </Show>
          <Show when={view() === "needs"} fallback={accountRows(autoMatched, false)}>
            {accountRows(needsLook, true)}
          </Show>
        </section>
      </Show>
      <Show when={preview().years.length > 1}>
        <section class="rt-history-block" aria-labelledby="rt-history-years">
          <h2 id="rt-history-years">{w.years}</h2>
          <section class="rt-table-scroll" tabindex="0" aria-label={w.years} ref={scrollEdges}>
            <table class="rt-table">
              <thead>
                <tr>
                  <th scope="col">{w.year}</th>
                  <th scope="col" class="rt-number">
                    {w.entries}
                  </th>
                  <th scope="col" class="rt-number">
                    {w.debits(props.currency ?? "USD")}
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={preview().years}>
                  {(year) => (
                    <tr>
                      <th scope="row" class="rt-history-year">
                        {year.fiscalYear}
                      </th>
                      <td class="rt-number">{formatCount(year.entries)}</td>
                      <td class="rt-number">{formatMoney(year.total)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </section>
        </section>
      </Show>
    </div>
  );
}
