// biome-ignore-all lint/a11y/noRedundantRoles: on a phone each row is laid out as a block, and a table whose elements are not laid out as a table stops being read as one in Safari and older Chromium; the roles are said outright to keep it one
import { createSignal, createUniqueId, For, Show, type JSX } from "solid-js";
import { Button } from "../button";
import { Dialog } from "../dialog";
import { formatDate } from "../format";
import { useUi } from "../locale";
import { Money } from "../money";
import { Notice, Status } from "../notice";
import { IssueList } from "./issues";
import { SelectField } from "../select-field";
import type { AtBlockView, AtStepView, DateOrder } from "./xero-types";
import { ColumnsRead, FileChoice, SkipUnreadable } from "./xero-file";
import { xeroWords as words } from "./xero-words";
import { scrollEdges } from "../scroll-edges";

const ORDERS: readonly { value: DateOrder; label: string }[] = [
  { value: "mdy", label: words.tbOrderMdy },
  { value: "dmy", label: words.tbOrderDmy },
];

const DASH = "—";

/** One account's first transactions, in the sheet at the side. */
function SampleSheet(props: { block: AtBlockView }): JSX.Element {
  const block = () => props.block;
  return (
    <>
      <p class="rt-hint">
        <Status tone={block().status === "unmapped" ? "review" : "neutral"}>
          {words.status[block().status]}
        </Status>{" "}
        <bdi>{block().mapsTo ?? DASH}</bdi>
      </p>
      <Show when={block().sample.length > 0}>
        <section
          class="rt-table-scroll"
          tabindex="0"
          aria-label={`${words.atSample}: ${block().heading}`}
          ref={scrollEdges}
        >
          <table class="rt-table rt-xero-table">
            <caption class="rt-sr-only">{`${words.atSample}: ${block().heading}`}</caption>
            <thead>
              <tr>
                <th scope="col">{words.colDate}</th>
                <th scope="col">{words.colDescription}</th>
                <th scope="col">{words.colReference}</th>
                <th scope="col" class="rt-number">
                  {words.colDebit}
                </th>
                <th scope="col" class="rt-number">
                  {words.colCredit}
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={block().sample}>
                {(line) => (
                  <tr>
                    <td>{formatDate(line.date)}</td>
                    <td>
                      <bdi>{line.description}</bdi>
                    </td>
                    <td>
                      <bdi>{line.reference}</bdi>
                    </td>
                    <td class="rt-number">
                      <Show when={line.debit !== "0.00"} fallback={DASH}>
                        <Money value={line.debit} />
                      </Show>
                    </td>
                    <td class="rt-number">
                      <Show when={line.credit !== "0.00"} fallback={DASH}>
                        <Money value={line.credit} />
                      </Show>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </section>
      </Show>
    </>
  );
}

/** Every account's block in one table: what it maps to, how many transactions, its debits and credits, and
 * whether they agree with the total row Xero printed. A row's account name opens its first transactions in
 * a sheet at the side, so the table stays one line an account. */
function BlockTable(props: { blocks: readonly AtBlockView[] }): JSX.Element {
  const ui = useUi();
  const [open, setOpen] = createSignal<AtBlockView | null>(null);
  let opener: HTMLButtonElement | undefined;
  return (
    <>
      <section class="rt-table-scroll" tabindex="0" aria-label={words.atTitle} ref={scrollEdges}>
        {/* On a phone each account is a block (shadow.css): its name with whether its total row agrees beside
            it, then what it maps to and each figure as a label and a value. The roles are said outright
            because the table is then not laid out as one. */}
        <table class="rt-table rt-xero-table rt-shadow-stack" role="table">
          <caption class="rt-sr-only">{words.atTitle}</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                {words.colAtAccount}
              </th>
              <th scope="col" role="columnheader">
                {words.colTbMapsTo}
              </th>
              <th scope="col" role="columnheader" class="rt-number">
                {words.colAtLines}
              </th>
              <th scope="col" role="columnheader" class="rt-number">
                {words.colAtDebit}
              </th>
              <th scope="col" role="columnheader" class="rt-number">
                {words.colAtCredit}
              </th>
              <th scope="col" role="columnheader">
                {words.colAtTotals}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <For each={props.blocks}>
              {(block) => (
                <tr role="row">
                  <th scope="row" role="rowheader">
                    <button
                      type="button"
                      class="rt-xero-row-button"
                      aria-haspopup="dialog"
                      onClick={(event) => {
                        opener = event.currentTarget;
                        setOpen(block);
                      }}
                    >
                      <bdi>{block.heading}</bdi>
                    </button>
                  </th>
                  <td role="cell" data-label={words.colTbMapsTo}>
                    <Show
                      when={block.status !== "mapped"}
                      fallback={<bdi>{block.mapsTo ?? DASH}</bdi>}
                    >
                      <Status tone={block.status === "unmapped" ? "review" : "neutral"}>
                        {words.status[block.status]}
                      </Status>
                    </Show>
                  </td>
                  <td role="cell" class="rt-number" data-label={words.colAtLines}>
                    {block.lines}
                  </td>
                  <td role="cell" class="rt-number" data-label={words.colAtDebit}>
                    <Money value={block.debit} />
                  </td>
                  <td role="cell" class="rt-number" data-label={words.colAtCredit}>
                    <Money value={block.credit} />
                  </td>
                  <td role="cell">
                    {block.agrees === null
                      ? words.atTotalsNone
                      : block.agrees
                        ? words.atTotalsAgree
                        : words.atTotalsDiffer}
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </section>
      <Dialog
        open={open() !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setOpen(null);
        }}
        placement="end"
        title={<bdi>{open()?.heading ?? ""}</bdi>}
        description={open() ? words.atLineCount(open()?.lines ?? 0) : undefined}
        closeLabel={ui.messages.dialog.close}
        finalFocusEl={() => opener ?? null}
      >
        <Show when={open()}>{(block) => <SampleSheet block={block()} />}</Show>
      </Dialog>
    </>
  );
}

/** Step three: a month of Xero's account transactions. Every account's block is read and its lines
 * are added up against the total Xero printed, so a lost row shows before anything is kept. */
export function TransactionsStep(props: { step: AtStepView }): JSX.Element {
  const uid = createUniqueId();
  const step = () => props.step;
  return (
    <section class="rt-shadow-step" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{words.atTitle}</h2>
      <p class="rt-hint">{words.atIntro}</p>
      <FileChoice step={step()} label={words.atKind} />
      <div class="rt-xero-options">
        <SelectField
          label={words.tbOrder}
          hint={words.tbOrderHint}
          value={step().dateOrder}
          items={ORDERS}
          onChange={(value) => step().onDateOrder(value as DateOrder)}
        />
      </div>
      <Show when={step().preview}>
        {(preview) => (
          <>
            <p>
              <Show when={preview().periodFrom && preview().periodTo}>
                {words.atPeriod(preview().periodFrom as string, preview().periodTo as string)}{" "}
              </Show>
              {words.atBlocksNote(preview().blocks.length, preview().lineCount)}
            </p>
            <ColumnsRead columns={preview().columns} />
            <IssueList issues={preview().issues} titles={words.fileIssues} />
            <Show when={preview().blocks.length > 0}>
              <BlockTable blocks={preview().blocks} />
            </Show>
            <SkipUnreadable keep={step().keep} />
            <Show when={step().keep.error}>
              <Notice title={words.requestFailed} tone="error" role="alert">
                {step().keep.error}
              </Notice>
            </Show>
            <div class="rt-shadow-actions">
              <Button
                label={words.keepForComparison}
                pendingLabel={words.keepingFile}
                pending={step().keep.pending}
                disabled={!step().keep.canKeep}
                onClick={() => step().keep.onKeep()}
              />
            </div>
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
