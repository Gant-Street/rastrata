// biome-ignore-all lint/a11y/noRedundantRoles: on a phone each vendor and payee is laid out as a card, and a table whose elements are not laid out as a table stops being read as one in Safari and older Chromium; the roles are said outright to keep it one
import { createEffect, createMemo, createSignal, createUniqueId, For, Show } from "solid-js";
import { CheckField } from "../accounting-controls";
import { Button } from "../button";
import { Dialog } from "../dialog";
import { formatCount, formatDate, formatDateRange, formatMoney, isZeroMoney } from "../format";
import { EmptyState, ListSearch, ToneMarker } from "../kit";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Notice, Status } from "../notice";
import { ReportBusy } from "../reports/report-state";
import { scrollEdges } from "../scroll-edges";
import { Segment } from "../segment";
import type {
  TaxPayeeRowView,
  TaxReportableAccountView,
  TaxVendorAttention,
  TaxVendorReporting,
  TaxVendorRowView,
  TaxVendorsData,
  TaxVendorW9,
} from "./types";
import { SAID_BY_THE_CHECKS, TaxWarnings } from "./warnings";
import { TaxNotesTip } from "./worksheet";
import { words } from "./words";

/** What the 1099 list leaves unsaid: what the checks above it say, and that the books are kept on the accrual
 * basis (a fact about every report of such books, said nowhere as a disclaimer since 2026-12-01). */
const VENDORS_OMIT: readonly string[] = [...SAID_BY_THE_CHECKS, "accrual_basis"];

const REPORTING_WORD: Record<TaxVendorReporting, string> = {
  yes: words.reportingYes,
  no: words.reportingNo,
  undecided: words.reportingUndecided,
};
const W9_WORD: Record<TaxVendorW9, string> = {
  not_requested: words.w9NotRequested,
  requested: words.w9Requested,
  received: words.w9Received,
};
const ATTENTION_WORD: Record<TaxVendorAttention, string> = {
  undecided: words.attentionUndecided,
  w9_missing: words.attentionW9,
  method_unconfirmed: words.attentionMethod,
  booked_as_owed: words.attentionOwed,
};

/** An account worth showing first: one a person tracks, one the form's lines suggest, or one that has
 * money in it this year. */
const isPrimaryAccount = (account: TaxReportableAccountView): boolean =>
  account.marked ||
  account.suggested ||
  (account.balance !== undefined && account.balance !== "0.00");

/** The accounts a person tracks as holding payments that may need a 1099, chosen in a dialog: a search
 * box, the suggested and active accounts first, then every other expense account. Each choice is saved
 * as it is made (only tracked accounts are counted); Done closes it. */
export function TaxAccountPicker(props: {
  open: boolean;
  accounts: readonly TaxReportableAccountView[];
  pendingId?: string | null | undefined;
  error?: string | undefined;
  onMark: (accountId: string, marked: boolean) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = createSignal("");
  createEffect(() => {
    if (!props.open) setQuery("");
  });
  const matches = createMemo(() => {
    const text = query().trim().toLowerCase();
    return text === ""
      ? props.accounts
      : props.accounts.filter(
          (account) =>
            account.name.toLowerCase().includes(text) || account.code.toLowerCase().includes(text),
        );
  });
  const groups = createMemo(() => {
    const primary = matches().filter(isPrimaryAccount);
    const other = matches().filter((account) => !isPrimaryAccount(account));
    return [
      { key: "primary", label: words.pickerSuggested, accounts: primary },
      { key: "other", label: words.pickerOther, accounts: other },
    ].filter((group) => group.accounts.length > 0);
  });
  return (
    <Dialog
      open={props.open}
      class="rt-tax-pickerdialog"
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      title={words.pickerTitle}
      closeLabel={words.formDialogClose}
      footer={<Button variant="primary" label={words.pickerDone} onClick={props.onClose} />}
    >
      <Show when={props.error}>
        <Notice title={props.error ?? ""} tone="error" role="alert" />
      </Show>
      <Show
        when={props.accounts.length > 0}
        fallback={<EmptyState>{words.accountsNone}</EmptyState>}
      >
        <ListSearch
          label={words.pickerSearch}
          placeholder={words.pickerPlaceholder}
          value={query()}
          onInput={setQuery}
        />
        <Show
          when={groups().length > 0}
          fallback={<EmptyState live>{words.pickerNone}</EmptyState>}
        >
          <div class="rt-tax-picker">
            <For each={groups()}>
              {(group) => (
                <section class="rt-tax-pickergroup" aria-label={group.label}>
                  <h3>{group.label}</h3>
                  <ul class="rt-tax-accountchoices">
                    <For each={group.accounts}>
                      {(account) => (
                        <li>
                          <CheckField
                            label={account.name}
                            checked={account.marked}
                            disabled={props.pendingId === account.accountId}
                            onChange={(marked) => props.onMark(account.accountId, marked)}
                          />
                          <span class="rt-tax-accountcode">{account.code}</span>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              )}
            </For>
          </div>
        </Show>
      </Show>
    </Dialog>
  );
}

/** A vendor in the list. On a phone it is two lines and what it needs: the name with what counts, then in grey
 * whether it needs a 1099 and its W-9, then one short line for each thing it needs. The whole row opens the
 * vendor; what the processor reports and what is left out are said once, in the totals under the list. */
function VendorRow(props: {
  row: TaxVendorRowView;
  onEdit: (vendorId: string) => void;
  payeeHref?: ((vendorId: string) => string) | undefined;
}) {
  const vendor = () => props.row.vendor;
  // An undecided vendor's 1099 is asked about on its own line, so the grey line does not say it too.
  const phoneLine = (): readonly string[] =>
    [
      vendor().reporting === "undecided" ? undefined : REPORTING_WORD[vendor().reporting],
      words.w9Line(vendor().w9, vendor().w9On ? formatDate(vendor().w9On as string) : undefined),
    ].filter((part): part is string => Boolean(part));
  return (
    <tr role="row" data-attention={props.row.attention.length > 0 ? "" : undefined}>
      <th scope="row" role="rowheader">
        <button
          type="button"
          class="rt-tax-linkbutton"
          onClick={() => props.onEdit(vendor().id)}
          aria-label={words.vendorEdit(vendor().name)}
        >
          {vendor().name}
        </button>
        <Show when={vendor().payeeKeys.length > 0}>
          {" "}
          <small>{vendor().payeeKeys.join("; ")}</small>
        </Show>
        <Show when={props.row.meetsThreshold}>
          {" "}
          <small>{words.atOrOver}</small>
        </Show>
        <Show when={props.payeeHref}>
          {(href) => (
            <>
              {" "}
              <small>
                <UiLink
                  class="rt-tax-payeelink"
                  href={href()(vendor().id)}
                  aria-label={words.vendorPayeeLinkFor(vendor().name)}
                >
                  {words.vendorPayeeLink}
                </UiLink>
              </small>
            </>
          )}
        </Show>
        <span class="rt-tax-phoneline">
          <For each={phoneLine()}>
            {(part, index) => (
              <>
                <Show when={index() > 0}>, </Show>
                <span class="rt-tax-nowrap">{part}</span>
              </>
            )}
          </For>
        </span>
      </th>
      <td role="cell" data-heading={words.vendorReporting}>
        {REPORTING_WORD[vendor().reporting]}
      </td>
      <td role="cell" data-heading={words.vendorW9}>
        {W9_WORD[vendor().w9]}
        <Show when={vendor().w9On}>
          {(date) => (
            <>
              {" "}
              <small>{formatDate(date())}</small>
            </>
          )}
        </Show>
      </td>
      <td role="cell" class="rt-number" data-cell="counted">
        <Money value={props.row.counted} />
      </td>
      <td role="cell" class="rt-number" data-heading={words.vendorCard}>
        <Money value={props.row.card} />
      </td>
      <td role="cell" class="rt-number" data-heading={words.vendorOther}>
        <Money value={props.row.other} />
      </td>
      <td
        role="cell"
        data-cell="needs"
        data-empty={props.row.attention.length === 0 ? "" : undefined}
      >
        <Show when={props.row.attention.length > 0} fallback={<span class="rt-hint">—</span>}>
          <ul class="rt-tax-attention">
            <For each={props.row.attention}>
              {(code) => (
                <li>
                  <Status tone="review">{ATTENTION_WORD[code]}</Status>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </td>
    </tr>
  );
}

/** A payee that is not a vendor yet. On a phone it is two lines, the payee with what counts and then its payments
 * and dates in grey, and the whole row adds it as a vendor. */
function PayeeRow(props: { row: TaxPayeeRowView; onMake: (payee: string) => void }) {
  return (
    <tr role="row">
      <th scope="row" role="rowheader">
        <span class="rt-tax-payee">{props.row.payee}</span>
        <Show when={props.row.ambiguous}>
          {" "}
          <small>{words.payeeAmbiguous}</small>
        </Show>
        <span class="rt-tax-phoneline">
          {words.payeeLine(
            props.row.payments,
            formatCount(props.row.payments),
            formatDateRange(props.row.firstOn, props.row.lastOn),
          )}
        </span>
      </th>
      <td role="cell" class="rt-number" data-heading={words.payeePayments}>
        {formatCount(props.row.payments)}
      </td>
      <td role="cell" data-heading={words.payeeDates}>
        {formatDateRange(props.row.firstOn, props.row.lastOn)}
      </td>
      <td role="cell" class="rt-number" data-cell="counted">
        <Money value={props.row.counted} />
      </td>
      <td role="cell" class="rt-number" data-heading={words.vendorCard}>
        <Money value={props.row.card} />
      </td>
      <td role="cell" class="rt-number" data-heading={words.vendorOther}>
        <Money value={props.row.other} />
      </td>
      <td role="cell" data-cell="add">
        <Button
          variant="quiet"
          size="sm"
          label={words.vendorAdd}
          aria-label={words.payeeMakeVendor(props.row.payee)}
          onClick={() => props.onMake(props.row.payee)}
        />
      </td>
    </tr>
  );
}

/** The 1099 vendor list for a year. Three cells say where things stand: the reporting threshold (where
 * it comes from is one help button away), the accounts tracked as holding contractor payments (chosen
 * in a dialog), and how many vendors need something. Under them, the vendors with what each was paid
 * (what counts, what the processor reports, what the rules leave out) and what each needs, and, when
 * there are any, the payees that are not vendors yet, one segment over. A list, not a form: nothing is
 * filed and no taxpayer identification number is ever asked for. */
export function TaxVendorsView(props: {
  data: TaxVendorsData;
  busy?: boolean | undefined;
  pendingAccountId?: string | null | undefined;
  accountsError?: string | undefined;
  onMarkAccount: (accountId: string, marked: boolean) => void;
  onAddVendor: () => void;
  onEditVendor: (vendorId: string) => void;
  onMakeVendor: (payee: string) => void;
  /** Where a vendor is in Money by payee, for the link under its name. A vendor is a payee with the same id. */
  payeeHref?: ((vendorId: string) => string) | undefined;
  /** Start with the account picker open (stories and tests). */
  pickerOpen?: boolean | undefined;
  /** Start on the payees (stories and tests). */
  view?: "vendors" | "payees" | undefined;
}) {
  const listId = createUniqueId();
  const [picking, setPicking] = createSignal(props.pickerOpen ?? false);
  const [view, setView] = createSignal<"vendors" | "payees">(props.view ?? "vendors");
  const tracked = () => props.data.accounts.filter((account) => account.marked).length;
  const needing = () => props.data.vendors.filter((row) => row.attention.length > 0).length;
  const hasPayees = () => props.data.payees.length > 0;
  const showing = () => (hasPayees() ? view() : "vendors");
  return (
    <ReportBusy busy={props.busy ?? false}>
      <div class="rt-tax-vendors">
        <TaxWarnings warnings={props.data.warnings} omit={VENDORS_OMIT} />
        <section class="rt-kpi rt-tax-kpi rt-tax-vendorsummary" aria-label={words.summaryVendors}>
          <dl class="rt-kpi-grid" style={{ "--rt-kpi-cols": 3 }}>
            <div class="rt-kpi-item" data-kpi="threshold">
              <dt class="rt-kpi-label">
                {words.thresholdCell}
                <TaxNotesTip
                  topic={words.thresholdTip}
                  lead={props.data.threshold.note}
                  notes={props.data.notes.filter((note) => note.key !== "threshold")}
                  sources={props.data.threshold.sources}
                />
              </dt>
              <dd class="rt-kpi-value">
                <Money value={props.data.threshold.amount} />
              </dd>
            </div>
            <div class="rt-kpi-item" data-kpi="tracked">
              <dt class="rt-kpi-label">{words.trackedCell}</dt>
              <dd class="rt-kpi-value" data-text="">
                {tracked() === 0 ? words.trackedNone : words.accountsCount(tracked())}
              </dd>
              <dd class="rt-kpi-note">
                <Button
                  variant={tracked() === 0 ? "primary" : "secondary"}
                  size="sm"
                  label={words.chooseAccounts}
                  onClick={() => setPicking(true)}
                />
              </dd>
            </div>
            <div
              class="rt-kpi-item"
              data-kpi="attention"
              data-tone={needing() > 0 ? "attention" : undefined}
            >
              <dt class="rt-kpi-label">{words.attentionCell}</dt>
              <dd class="rt-kpi-value" data-text="">
                <Show
                  when={needing() > 0}
                  fallback={props.data.vendors.length > 0 ? words.allSet : words.nothingToReview}
                >
                  <ToneMarker tone="attention" />
                  {words.attentionVendors(needing())}
                </Show>
              </dd>
            </div>
          </dl>
        </section>

        <section class="rt-tax-vendorlist" aria-labelledby={listId}>
          <div class="rt-tax-sectionhead">
            <h2 id={listId} class={hasPayees() ? "rt-sr-only" : undefined}>
              {words.vendorsList}
            </h2>
            <Show when={hasPayees()}>
              <Segment
                label={words.workspaceLabel}
                value={view()}
                options={[
                  { value: "vendors", label: words.vendorsTab(props.data.vendors.length) },
                  { value: "payees", label: words.payeesTab(props.data.payees.length) },
                ]}
                onChange={setView}
              />
            </Show>
            <Button
              variant="secondary"
              size="sm"
              label={words.vendorAdd}
              onClick={props.onAddVendor}
            />
          </div>
          <Show when={showing() === "vendors"}>
            <Show
              when={props.data.vendors.length > 0}
              fallback={
                <EmptyState mark="tax-folder" title={words.vendorsEmptyTitle} headingLevel={3}>
                  {words.vendorsEmpty}
                </EmptyState>
              }
            >
              <section
                class="rt-table-scroll"
                tabindex={0}
                aria-label={words.tableScroll(words.vendorsList)}
                ref={scrollEdges}
              >
                <table class="rt-table rt-tax-vendortable" role="table">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th scope="col" role="columnheader">
                        {words.vendorColumn}
                      </th>
                      <th scope="col" role="columnheader">
                        {words.vendorReporting}
                      </th>
                      <th scope="col" role="columnheader">
                        {words.vendorW9}
                      </th>
                      <th scope="col" role="columnheader" class="rt-number">
                        {words.vendorCounted}
                      </th>
                      <th scope="col" role="columnheader" class="rt-number">
                        {words.vendorCard}
                      </th>
                      <th scope="col" role="columnheader" class="rt-number">
                        {words.vendorOther}
                      </th>
                      <th scope="col" role="columnheader">
                        {words.vendorAttention}
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    <For each={props.data.vendors}>
                      {(row) => (
                        <VendorRow
                          row={row}
                          onEdit={props.onEditVendor}
                          payeeHref={props.payeeHref}
                        />
                      )}
                    </For>
                  </tbody>
                </table>
              </section>
            </Show>
          </Show>
          <Show when={showing() === "payees"}>
            <section
              class="rt-table-scroll"
              tabindex={0}
              aria-label={words.tableScroll(words.payeesTab(props.data.payees.length))}
              ref={scrollEdges}
            >
              <table class="rt-table rt-tax-payeetable" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col" role="columnheader">
                      {words.payeeColumn}
                    </th>
                    <th scope="col" role="columnheader" class="rt-number">
                      {words.payeePayments}
                    </th>
                    <th scope="col" role="columnheader">
                      {words.payeeDates}
                    </th>
                    <th scope="col" role="columnheader" class="rt-number">
                      {words.vendorCounted}
                    </th>
                    <th scope="col" role="columnheader" class="rt-number">
                      {words.vendorCard}
                    </th>
                    <th scope="col" role="columnheader" class="rt-number">
                      {words.vendorOther}
                    </th>
                    <th scope="col" role="columnheader">
                      <span class="rt-sr-only">{words.vendorAdd}</span>
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <For each={props.data.payees}>
                    {(row) => <PayeeRow row={row} onMake={props.onMakeVendor} />}
                  </For>
                </tbody>
              </table>
            </section>
          </Show>
        </section>

        <Show when={tracked() > 0}>
          <p class="rt-tax-totals" data-facts="">
            {words.totalsLine(
              formatMoney(props.data.totals.counted),
              isZeroMoney(props.data.totals.card) ? null : formatMoney(props.data.totals.card),
              isZeroMoney(props.data.totals.other) ? null : formatMoney(props.data.totals.other),
            )}
          </p>
        </Show>
      </div>
      <TaxAccountPicker
        open={picking()}
        accounts={props.data.accounts}
        pendingId={props.pendingAccountId}
        error={props.accountsError}
        onMark={props.onMarkAccount}
        onClose={() => setPicking(false)}
      />
    </ReportBusy>
  );
}
