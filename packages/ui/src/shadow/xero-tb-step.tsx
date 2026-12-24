// biome-ignore-all lint/a11y/noRedundantRoles: on a phone each row is laid out as a block, and a table whose elements are not laid out as a table stops being read as one in Safari and older Chromium; the roles are said outright to keep it one
import { createUniqueId, For, Show, type JSX } from "solid-js";
import { CheckField } from "../accounting-controls";
import { Button } from "../button";
import { Money } from "../money";
import { Notice, Status } from "../notice";
import { IssueList } from "./issues";
import { SelectField } from "../select-field";
import type { DateOrder, TbStepView } from "./xero-types";
import { ColumnsRead, FileChoice, SkipUnreadable } from "./xero-file";
import { xeroWords as words } from "./xero-words";
import { scrollEdges } from "../scroll-edges";

const DASH = "—";

/** The side of the trial balance a row's figure is on: its debit less its credit, read as a person reads the report. */
const sideOf = (net: string): "debit" | "credit" | null =>
  /^-?0+(\.0+)?$/.test(net) ? null : net.startsWith("-") ? "credit" : "debit";

const ORDERS: readonly { value: DateOrder; label: string }[] = [
  { value: "mdy", label: words.tbOrderMdy },
  { value: "dmy", label: words.tbOrderDmy },
];

/** Step two: a Xero trial balance. Read as of its date, each account's balance is shown the way the
 * book reads it, with what was left out and why. It can be kept for the comparison, and, when it is
 * as of the day before the cutover, taken to the opening balances screen. Xero's bank balances are
 * Xero's books, not the statements: the opening balances screen is where each is replaced. */
export function TrialBalanceStep(props: { step: TbStepView }): JSX.Element {
  const uid = createUniqueId();
  const step = () => props.step;
  // How dates read is asked only when the file's date could be read the other way too: none could be read, or
  // its day is 12 or less and is not its month. A date on the 13th or later has one reading, and the default
  // stands until a file is read.
  const askOrder = () => {
    const preview = step().preview;
    if (!preview) return false;
    if (!preview.asOf) return true;
    const [, month, day] = preview.asOf.split("-").map(Number);
    return day !== undefined && day <= 12 && day !== month;
  };
  return (
    <section class="rt-shadow-step" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{words.tbTitle}</h2>
      <p class="rt-hint">{words.tbIntro}</p>
      <FileChoice step={step()} label={words.tbKind} />
      <div class="rt-xero-options">
        <Show when={askOrder()}>
          <SelectField
            label={words.tbOrder}
            hint={words.tbOrderHint}
            value={step().dateOrder}
            items={ORDERS}
            onChange={(value) => step().onDateOrder(value as DateOrder)}
          />
        </Show>
        <CheckField
          label={words.tbIncludePl}
          hint={words.tbIncludePlHint}
          checked={step().includeProfitLoss}
          onChange={(checked) => step().onIncludeProfitLoss(checked)}
        />
      </div>
      <Show when={step().preview}>
        {(preview) => (
          <>
            <p>
              <Show when={preview().asOf}>{(date) => <>{words.tbAsOf(date())} </>}</Show>
              {preview().balanced ? words.tbBalanced : ""}
            </p>
            <Show when={!preview().balanced}>
              <Notice title={words.tbNotBalanced} tone="error" role="alert" />
            </Show>
            <Show when={preview().cutoverNote}>
              <Notice
                title={preview().cutoverNote ?? ""}
                tone={preview().asOfIsDayBefore ? "info" : "review"}
              />
            </Show>
            <ColumnsRead columns={preview().columns} />
            <IssueList issues={preview().issues} titles={words.fileIssues} />
            <section
              class="rt-table-scroll"
              tabindex="0"
              aria-label={words.tbCaption}
              ref={scrollEdges}
            >
              {/* On a phone each account is a block (shadow.css): its name with what it is used as beside it,
                  then each figure as a label and a value. The roles are said outright because the table is
                  then not laid out as one. */}
              <table class="rt-table rt-xero-table rt-shadow-stack" role="table">
                <caption class="rt-sr-only">{words.tbCaption}</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col" role="columnheader">
                      {words.colTbAccount}
                    </th>
                    <th scope="col" role="columnheader" class="rt-number">
                      {words.colTbDebit}
                    </th>
                    <th scope="col" role="columnheader" class="rt-number">
                      {words.colTbCredit}
                    </th>
                    <th scope="col" role="columnheader">
                      {words.colTbStatus}
                    </th>
                    <th scope="col" role="columnheader">
                      {words.colTbMapsTo}
                    </th>
                    <th scope="col" role="columnheader" class="rt-number">
                      {words.colTbBalance}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <For each={preview().rows}>
                    {(row) => (
                      <tr role="row" data-status={row.status}>
                        <th scope="row" role="rowheader">
                          <bdi>
                            {row.xeroCode ? `${row.xeroCode} ` : ""}
                            {row.name}
                          </bdi>
                        </th>
                        <td role="cell" class="rt-number" data-label={words.colTbDebit}>
                          <Show when={sideOf(row.net) === "debit"} fallback={DASH}>
                            <Money value={row.net} />
                          </Show>
                        </td>
                        <td role="cell" class="rt-number" data-label={words.colTbCredit}>
                          <Show when={sideOf(row.net) === "credit"} fallback={DASH}>
                            <Money value={row.net.slice(1)} />
                          </Show>
                        </td>
                        <td role="cell">
                          <Status tone={row.status === "unmapped" ? "review" : "neutral"}>
                            {words.status[row.status]}
                          </Status>
                        </td>
                        <td role="cell" data-label={words.colTbMapsTo}>
                          <bdi>{row.mapsTo ?? "—"}</bdi>
                        </td>
                        <td role="cell" class="rt-number" data-label={words.colTbBalance}>
                          <Show when={row.balance !== null} fallback={"—"}>
                            <Money value={row.balance as string} />
                          </Show>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </section>
            <Show
              when={
                preview().leftOut.profitLoss +
                  preview().leftOut.unmapped +
                  preview().leftOut.skipped >
                  0 || preview().leftOut.retainedEarnings !== "0.00"
              }
            >
              <div class="rt-xero-leftout">
                <h3>{words.leftOutHeading}</h3>
                <ul class="rt-shadow-notes-list">
                  <Show when={preview().leftOut.profitLoss > 0}>
                    <li>{words.leftOutProfitLoss(preview().leftOut.profitLoss)}</li>
                  </Show>
                  <Show when={preview().leftOut.unmapped > 0}>
                    <li>{words.leftOutUnmapped(preview().leftOut.unmapped)}</li>
                  </Show>
                  <Show when={preview().leftOut.skipped > 0}>
                    <li>{words.leftOutSkipped(preview().leftOut.skipped)}</li>
                  </Show>
                  <Show when={preview().leftOut.retainedEarnings !== "0.00"}>
                    <li>
                      {words.leftOutRetained} <Money value={preview().leftOut.retainedEarnings} />
                    </li>
                  </Show>
                </ul>
                <p class="rt-hint">{words.leftOutNote}</p>
              </div>
            </Show>
            <SkipUnreadable keep={step().keep} />
            <Show when={step().keep.error}>
              <Notice title={words.requestFailed} tone="error" role="alert">
                {step().keep.error}
              </Notice>
            </Show>
            {/* A trial balance as of the day before the start date is for the opening balances: that is its main
                button, and keeping it for the comparison only is the second. */}
            <div class="rt-shadow-actions">
              <Show
                when={step().canUseAsOpening}
                fallback={
                  <>
                    <Button
                      label={words.keepForComparison}
                      pendingLabel={words.keepingFile}
                      pending={step().keep.pending}
                      disabled={!step().keep.canKeep}
                      onClick={() => step().keep.onKeep()}
                    />
                    <Button
                      variant="secondary"
                      label={words.useAsOpening}
                      disabled
                      onClick={() => step().onUseAsOpening()}
                    />
                  </>
                }
              >
                <Button label={words.useAsOpening} onClick={() => step().onUseAsOpening()} />
                <Button
                  variant="secondary"
                  label={words.keepForComparisonOnly}
                  pendingLabel={words.keepingFile}
                  pending={step().keep.pending}
                  disabled={!step().keep.canKeep}
                  onClick={() => step().keep.onKeep()}
                />
              </Show>
            </div>
            <p class="rt-hint">{words.useAsOpeningHint}</p>
            <Show when={step().keep.message}>
              <p role="status" class="rt-xero-status">
                {step().keep.message}
              </p>
            </Show>
          </>
        )}
      </Show>
    </section>
  );
}
