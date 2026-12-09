import { createEffect, createMemo, createSignal, For, on, Show, type JSX } from "solid-js";
import { Button } from "../button";
import { DateField } from "../date-field";
import { Dialog } from "../dialog";
import { formatDate, localToday } from "../format";
import { AccountPicker, type AccountOption } from "../kit/account-picker";
import { EmptyState } from "../kit/empty-state";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Notice } from "../notice";
import { PageHeader } from "../page-header";
import { Segment } from "../segment";
import { SelectField } from "../select-field";
import { Tabs } from "../tabs";
import { TextField } from "../text-field";
import {
  SCHEDULE_FREQUENCY_LABELS,
  SCHEDULE_KIND_LABELS,
  SCHEDULE_STATUS_LABELS,
  type ScheduleCreateFormValues,
  type ScheduleDetailView,
  type ScheduleFrequencyView,
  type ScheduleKindView,
  type SchedulePreviewView,
  type ScheduleReviseFormValues,
  type ScheduleRevisionKindView,
  type ScheduleSummaryView,
} from "./types";

export interface SchedulesViewProps {
  readonly currency: string;
  readonly asOf: string;
  readonly activeCount: number;
  readonly dueCount: number;
  readonly dueAmount: string;
  readonly totalRemaining: string;
  readonly schedules: readonly ScheduleSummaryView[];
  readonly busy?: boolean | undefined;
  readonly mayPost?: boolean | undefined;
  readonly onNew: () => void;
  readonly onSelect: (scheduleId: string) => void;
  readonly onPostDue: () => void;
}

/** Monthly schedules screen: prepaid expenses, fixed-asset depreciation, and deferred revenue. */
export function SchedulesView(props: SchedulesViewProps): JSX.Element {
  const [tab, setTab] = createSignal<"active" | "completed" | "all">("active");

  const filtered = createMemo(() => {
    const mode = tab();
    if (mode === "all") return props.schedules;
    if (mode === "active") return props.schedules.filter((s) => s.status === "active");
    return props.schedules.filter((s) => s.status !== "active");
  });

  const renderTable = () => (
    <Show
      when={filtered().length > 0}
      fallback={
        <EmptyState
          title={tab() === "active" ? "No active schedules" : "No schedules here"}
          action={
            tab() === "active" && props.mayPost !== false ? (
              <Button variant="primary" label="New schedule" onClick={props.onNew} />
            ) : undefined
          }
        >
          {tab() === "active"
            ? "Spread annual expenses, equipment depreciation, or upfront subscriptions evenly across months."
            : "Completed or ended schedules appear here once finished."}
        </EmptyState>
      }
    >
      <div class="rt-schedules-table-wrap">
        <table class="rt-schedules-table">
          <thead>
            <tr>
              <th>Schedule</th>
              <th class="rt-hide-mobile">Type</th>
              <th class="rt-num rt-hide-mobile">Each period, {props.currency}</th>
              <th class="rt-num rt-hide-mobile">Recognized, {props.currency}</th>
              <th class="rt-num">Remaining, {props.currency}</th>
              <th class="rt-num">Next entry</th>
            </tr>
          </thead>
          <tbody>
            <For each={filtered()}>
              {(item) => (
                <tr onClick={() => props.onSelect(item.id)}>
                  <td>
                    <div class="rt-schedule-name-cell">
                      <button
                        type="button"
                        class="rt-schedule-name"
                        onClick={(event) => {
                          event.stopPropagation();
                          props.onSelect(item.id);
                        }}
                      >
                        {item.name}
                      </button>
                      <span class="rt-schedule-sub">
                        {item.recognizedCount} of {item.installmentCount}{" "}
                        {item.installmentCount === 1 ? "entry" : "entries"} posted
                      </span>
                    </div>
                  </td>
                  <td class="rt-hide-mobile">{SCHEDULE_KIND_LABELS[item.kind]}</td>
                  <td class="rt-num rt-hide-mobile">
                    <Money value={item.installmentAmount} />
                  </td>
                  <td class="rt-num rt-hide-mobile">
                    <Money value={item.recognizedAmount} />
                  </td>
                  <td class="rt-num">
                    <Money value={item.remainingAmount} />
                  </td>
                  <td class="rt-num">
                    <Show
                      when={item.status === "active"}
                      fallback={
                        <span class="rt-schedule-muted">{SCHEDULE_STATUS_LABELS[item.status]}</span>
                      }
                    >
                      <Show
                        when={item.dueCount > 0}
                        fallback={
                          <span class="rt-schedule-muted">
                            {item.nextDueDate ? formatDate(item.nextDueDate) : "Done"}
                          </span>
                        }
                      >
                        <span class="rt-schedule-due-tag">
                          <span class="rt-schedule-due-dot" aria-hidden="true" />
                          {item.dueCount} due
                        </span>
                      </Show>
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </Show>
  );

  return (
    <section class="rt-schedules" aria-labelledby="schedules-title">
      <PageHeader
        titleId="schedules-title"
        title="Schedules"
        description="Spread annual expenses, equipment depreciation, and upfront revenue across months."
        actions={
          <Show when={props.mayPost !== false}>
            <Button variant="primary" label="New schedule" onClick={props.onNew} />
          </Show>
        }
      />

      <Show when={props.dueCount > 0}>
        <section class="rt-schedules-due" aria-label="Due scheduled entries">
          <div class="rt-schedules-due-left">
            <span class="rt-schedules-due-cell" aria-hidden="true">
              {props.dueCount}
            </span>
            <p class="rt-schedules-due-text">
              {props.dueCount === 1
                ? "1 scheduled entry is due through "
                : `${props.dueCount} scheduled entries are due through `}
              {formatDate(props.asOf)} (<Money value={props.dueAmount} /> {props.currency}).
            </p>
          </div>
          <Show when={props.mayPost !== false}>
            <Button
              variant="primary"
              size="sm"
              label={props.busy ? "Posting…" : "Post due entries"}
              disabled={props.busy}
              onClick={props.onPostDue}
            />
          </Show>
        </section>
      </Show>

      <section class="rt-schedules-kpi" aria-label="Schedule summary">
        <div class="rt-schedules-kpi-cell">
          <span class="rt-schedules-kpi-label">Active schedules</span>
          <span
            class="rt-schedules-kpi-value"
            data-muted={props.activeCount === 0 ? "true" : undefined}
          >
            {props.activeCount}
          </span>
        </div>
        <div class="rt-schedules-kpi-cell">
          <span class="rt-schedules-kpi-label">Remaining balance, {props.currency}</span>
          <span
            class="rt-schedules-kpi-value"
            data-muted={props.totalRemaining === "0.00" ? "true" : undefined}
          >
            <Money value={props.totalRemaining} />
          </span>
        </div>
        <div class="rt-schedules-kpi-cell">
          <span class="rt-schedules-kpi-label">
            Due through {formatDate(props.asOf)}, {props.currency}
          </span>
          <span
            class="rt-schedules-kpi-value"
            data-attention={props.dueCount > 0 ? "true" : undefined}
            data-muted={props.dueCount === 0 ? "true" : undefined}
          >
            <Money value={props.dueAmount} />
          </span>
        </div>
      </section>

      <div class="rt-schedules-sheet">
        <Tabs
          label="Filter schedules"
          value={tab()}
          onChange={(value) => setTab(value as "active" | "completed" | "all")}
          items={[
            { value: "active", label: "Active", content: renderTable() },
            { value: "completed", label: "Completed & ended", content: renderTable() },
            { value: "all", label: "All", content: renderTable() },
          ]}
        />
      </div>
    </section>
  );
}

export interface ScheduleDetailDrawerProps {
  readonly open: boolean;
  readonly detail: ScheduleDetailView | null;
  readonly busy?: boolean | undefined;
  readonly mayPost?: boolean | undefined;
  readonly error?: string | null | undefined;
  readonly onClose: () => void;
  readonly onPostDue: (scheduleId: string) => void;
  readonly onPostSingle: (scheduleId: string, ordinal: number) => void;
  readonly onRevise: (values: ScheduleReviseFormValues) => void;
  readonly onSelectSchedule?: ((scheduleId: string) => void) | undefined;
}

/** Side sheet showing one schedule's progress, monthly installments, and adjustment controls. */
export function ScheduleDetailDrawer(props: ScheduleDetailDrawerProps): JSX.Element {
  const [reviseMode, setReviseMode] = createSignal<"none" | "estimateChange" | "termination">(
    "none",
  );
  const [effectiveOn, setEffectiveOn] = createSignal("");
  const [revisedEndsOn, setRevisedEndsOn] = createSignal("");
  const [revisedResidual, setRevisedResidual] = createSignal("0.00");
  const [reason, setReason] = createSignal("");

  createEffect(() => {
    const s = props.detail?.schedule;
    if (!s) return;
    setReviseMode("none");
    const nextUnposted = props.detail?.installments.find(
      (i) => i.status === "due" || i.status === "upcoming",
    );
    setEffectiveOn(nextUnposted?.accountingDate ?? s.endsOn);
    setRevisedEndsOn(s.endsOn);
    setRevisedResidual(s.residualValue);
    setReason("");
  });

  const submitRevision = () => {
    const s = props.detail?.schedule;
    const mode = reviseMode();
    if (!s || mode === "none") return;
    props.onRevise({
      scheduleId: s.id,
      kind: mode as ScheduleRevisionKindView,
      effectiveOn: effectiveOn(),
      ...(mode === "estimateChange"
        ? { revisedEndsOn: revisedEndsOn(), revisedResidualValue: revisedResidual() }
        : {}),
      reason: reason().trim() || (mode === "termination" ? "Ended schedule early" : "Revised term"),
    });
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next) props.onClose();
      }}
      placement="end"
      closeLabel="Close schedule"
      title={props.detail?.schedule.name ?? "Schedule"}
    >
      <Show when={props.detail}>
        {(detail) => {
          const s = () => detail().schedule;
          return (
            <div class="rt-schedule-drawer-body">
              <Show when={props.error}>
                {(message) => (
                  <Notice tone="problem" title="Could not update schedule">
                    {message()}
                  </Notice>
                )}
              </Show>

              <div class="rt-schedule-meta-grid">
                <div class="rt-schedule-meta-item">
                  <span class="rt-schedule-meta-label">Type</span>
                  <span class="rt-schedule-meta-value">
                    {SCHEDULE_KIND_LABELS[s().kind]}, {SCHEDULE_FREQUENCY_LABELS[s().frequency]}
                  </span>
                </div>
                <div class="rt-schedule-meta-item">
                  <span class="rt-schedule-meta-label">Term</span>
                  <span class="rt-schedule-meta-value">
                    {formatDate(s().startsOn)} to {formatDate(s().endsOn)}
                  </span>
                </div>
                <div class="rt-schedule-meta-item">
                  <span class="rt-schedule-meta-label">Debit account</span>
                  <span class="rt-schedule-meta-value">{s().allocationAccount.name}</span>
                </div>
                <div class="rt-schedule-meta-item">
                  <span class="rt-schedule-meta-label">Credit account</span>
                  <span class="rt-schedule-meta-value">{s().contraAccount.name}</span>
                </div>
                <div class="rt-schedule-meta-item">
                  <span class="rt-schedule-meta-label">Recognized, {s().currency}</span>
                  <span class="rt-schedule-meta-value">
                    <Money value={s().recognizedAmount} /> of <Money value={s().allocableTotal} />
                  </span>
                </div>
                <div class="rt-schedule-meta-item">
                  <span class="rt-schedule-meta-label">Remaining, {s().currency}</span>
                  <span class="rt-schedule-meta-value">
                    <Money value={s().remainingAmount} />
                  </span>
                </div>
              </div>

              <div class="rt-schedule-actions-bar">
                <Show when={s().status === "active" && props.mayPost !== false}>
                  <Show when={s().dueCount > 0}>
                    <Button
                      variant="primary"
                      size="sm"
                      label={props.busy ? "Posting…" : `Post ${s().dueCount} due`}
                      disabled={props.busy}
                      onClick={() => props.onPostDue(s().id)}
                    />
                  </Show>
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Adjust term"
                    disabled={props.busy}
                    onClick={() =>
                      setReviseMode(reviseMode() === "estimateChange" ? "none" : "estimateChange")
                    }
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    label="End early"
                    disabled={props.busy}
                    onClick={() =>
                      setReviseMode(reviseMode() === "termination" ? "none" : "termination")
                    }
                  />
                </Show>
                <Show when={s().sourceJournalId}>
                  {(jid) => (
                    <UiLink
                      class="rt-button"
                      data-variant="secondary"
                      data-size="sm"
                      href={`/journal/${jid()}`}
                    >
                      Original entry
                    </UiLink>
                  )}
                </Show>
                <Show when={s().successorScheduleId}>
                  {(successorId) => (
                    <Show when={props.onSelectSchedule}>
                      <Button
                        variant="secondary"
                        size="sm"
                        label="Open revised schedule"
                        onClick={() => props.onSelectSchedule?.(successorId())}
                      />
                    </Show>
                  )}
                </Show>
              </div>

              <Show when={reviseMode() !== "none"}>
                <div class="rt-schedule-revise-box">
                  <strong>
                    {reviseMode() === "termination"
                      ? "End this schedule early"
                      : "Adjust remaining schedule"}
                  </strong>
                  <div class="rt-schedule-form-row">
                    <DateField
                      label="Effective date"
                      value={effectiveOn()}
                      onChange={setEffectiveOn}
                    />
                    <Show when={reviseMode() === "estimateChange"}>
                      <DateField
                        label="New end date"
                        value={revisedEndsOn()}
                        onChange={setRevisedEndsOn}
                      />
                    </Show>
                  </div>
                  <Show when={reviseMode() === "estimateChange"}>
                    <TextField
                      label="Revised salvage value"
                      value={revisedResidual()}
                      onInput={(event) => setRevisedResidual(event.currentTarget.value)}
                    />
                  </Show>
                  <TextField
                    label="Reason"
                    value={reason()}
                    onInput={(event) => setReason(event.currentTarget.value)}
                    placeholder={
                      reviseMode() === "termination"
                        ? "Canceled policy or retired equipment"
                        : "Extended useful life"
                    }
                  />
                  <div class="rt-schedule-actions-bar">
                    <Button
                      variant="primary"
                      size="sm"
                      label={props.busy ? "Saving…" : "Apply change"}
                      disabled={props.busy}
                      onClick={submitRevision}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      label="Cancel"
                      onClick={() => setReviseMode("none")}
                    />
                  </div>
                </div>
              </Show>

              <div>
                <table class="rt-schedule-installments">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Date</th>
                      <th class="rt-num">Amount, {s().currency}</th>
                      <th class="rt-num">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={detail().installments}>
                      {(row) => (
                        <tr data-status={row.status}>
                          <td>{row.ordinal}</td>
                          <td>{formatDate(row.accountingDate)}</td>
                          <td class="rt-num">
                            <Money value={row.amount} />
                          </td>
                          <td class="rt-num">
                            <Show when={row.status === "posted" && row.journalId}>
                              {(jid) => <UiLink href={`/journal/${jid()}`}>Posted</UiLink>}
                            </Show>
                            <Show when={row.status === "due"}>
                              <Show
                                when={props.mayPost !== false}
                                fallback={<span class="rt-schedule-status-due">Due</span>}
                              >
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  label="Post"
                                  disabled={props.busy}
                                  onClick={() => props.onPostSingle(s().id, row.ordinal)}
                                />
                              </Show>
                            </Show>
                            <Show when={row.status === "upcoming"}>
                              <span class="rt-schedule-muted">Upcoming</span>
                            </Show>
                            <Show when={row.status === "superseded"}>
                              <span class="rt-schedule-muted">Replaced</span>
                            </Show>
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </div>
          );
        }}
      </Show>
    </Dialog>
  );
}

export interface NewScheduleDrawerProps {
  readonly open: boolean;
  readonly currency: string;
  readonly accounts: readonly AccountOption[];
  readonly initial?: Partial<ScheduleCreateFormValues> | undefined;
  readonly preview: SchedulePreviewView | null;
  readonly busy?: boolean | undefined;
  readonly error?: string | null | undefined;
  readonly onClose: () => void;
  readonly onPreview: (input: {
    amount: string;
    residualValue: string;
    startsOn: string;
    endsOn: string;
    frequency: ScheduleFrequencyView;
  }) => void;
  readonly onSubmit: (values: ScheduleCreateFormValues) => void;
}

/** Side drawer for creating a monthly schedule (prepaid, depreciation, or deferred revenue)
 * with live penny-exact installment preview. */
export function NewScheduleDrawer(props: NewScheduleDrawerProps): JSX.Element {
  const [kind, setKind] = createSignal<ScheduleKindView>("prepaid");
  const [name, setName] = createSignal("");
  const [amount, setAmount] = createSignal("");
  const [residualValue, setResidualValue] = createSignal("0.00");
  const [startsOn, setStartsOn] = createSignal("");
  const [endsOn, setEndsOn] = createSignal("");
  const [purchaseDate, setPurchaseDate] = createSignal("");
  const [frequency, setFrequency] = createSignal<ScheduleFrequencyView>("monthly");
  const [allocationAccountId, setAllocationAccountId] = createSignal("");
  const [contraAccountId, setContraAccountId] = createSignal("");
  const [basisAccountId, setBasisAccountId] = createSignal("");
  const [counterpartyAccountId, setCounterpartyAccountId] = createSignal("");
  const [notes, setNotes] = createSignal("");

  // Smart account suggestions per kind.
  const pickDefaultAccount = (predicate: (a: AccountOption) => boolean) =>
    props.accounts.find((a) => !a.isGroup && !a.disabled && predicate(a))?.value ?? "";
  const isGroupKind = (a: AccountOption, match: RegExp) => match.test(a.group ?? "");

  const applyDefaultsForKind = (nextKind: ScheduleKindView, preserveExisting = false) => {
    setKind(nextKind);
    if (preserveExisting && allocationAccountId() && contraAccountId()) return;
    if (nextKind === "prepaid") {
      setAllocationAccountId(
        pickDefaultAccount((a) => isGroupKind(a, /expense/i) && /insur|soft|rent/i.test(a.label)) ||
          pickDefaultAccount((a) => isGroupKind(a, /expense/i)),
      );
      setContraAccountId(
        pickDefaultAccount((a) => isGroupKind(a, /asset/i) && /prepaid/i.test(a.label)) ||
          pickDefaultAccount((a) => isGroupKind(a, /asset/i) && !/check|bank|cash/i.test(a.label)),
      );
      setBasisAccountId("");
    } else if (nextKind === "depreciation") {
      setAllocationAccountId(
        pickDefaultAccount((a) => isGroupKind(a, /expense/i) && /deprec/i.test(a.label)) ||
          pickDefaultAccount((a) => isGroupKind(a, /expense/i)),
      );
      setContraAccountId(
        pickDefaultAccount((a) => isGroupKind(a, /asset/i) && /accum|deprec/i.test(a.label)) ||
          pickDefaultAccount(
            (a) => isGroupKind(a, /asset/i) && /equip|asset|computer/i.test(a.label),
          ),
      );
      setBasisAccountId(
        pickDefaultAccount(
          (a) => isGroupKind(a, /asset/i) && /equip|computer|furn|asset/i.test(a.label),
        ),
      );
    } else {
      setAllocationAccountId(
        pickDefaultAccount((a) => isGroupKind(a, /liabil/i) && /unearn|defer/i.test(a.label)) ||
          pickDefaultAccount((a) => isGroupKind(a, /liabil/i)),
      );
      setContraAccountId(
        pickDefaultAccount(
          (a) => isGroupKind(a, /income|rev/i) && /sub|saas|rev|sale/i.test(a.label),
        ) || pickDefaultAccount((a) => isGroupKind(a, /income|rev/i)),
      );
      setBasisAccountId("");
    }
    if (!counterpartyAccountId()) {
      setCounterpartyAccountId(
        pickDefaultAccount(
          (a) => isGroupKind(a, /asset|bank/i) && /check|bank|cash/i.test(a.label),
        ) || pickDefaultAccount((a) => isGroupKind(a, /asset|bank/i)),
      );
    }
  };

  createEffect(
    on([() => props.open, () => props.initial], ([open, init]) => {
      if (!open) return;
      const initialKind = init?.kind ?? "prepaid";
      setName(init?.name ?? "");
      setAmount(init?.amount ?? "");
      setResidualValue(init?.residualValue ?? "0.00");
      const y = localToday().slice(0, 4);
      const defaultStart = `${y}-01-01`;
      const defaultEnd = `${y}-12-31`;
      setStartsOn(init?.startsOn ?? defaultStart);
      setEndsOn(init?.endsOn ?? defaultEnd);
      setPurchaseDate(init?.purchaseDate ?? init?.startsOn ?? defaultStart);
      setFrequency(init?.frequency ?? "monthly");
      setNotes(init?.notes ?? "");
      setAllocationAccountId(init?.allocationAccountId ?? "");
      setContraAccountId(init?.contraAccountId ?? "");
      setBasisAccountId(init?.basisAccountId ?? "");
      setCounterpartyAccountId(init?.counterpartyAccountId ?? "");
      applyDefaultsForKind(
        initialKind,
        Boolean(init?.allocationAccountId && init?.contraAccountId),
      );
    }),
  );

  // Trigger pure kernel preview whenever inputs form a valid range & positive amount.
  createEffect(() => {
    if (!props.open) return;
    const amt = amount().trim();
    const start = startsOn();
    const end = endsOn();
    const res = residualValue().trim() || "0.00";
    const freq = frequency();
    if (/^(0|[1-9]\d*)\.\d{2}$/.test(amt) && amt !== "0.00" && start && end && start <= end) {
      props.onPreview({
        amount: amt,
        residualValue: res,
        startsOn: start,
        endsOn: end,
        frequency: freq,
      });
    }
  });

  const linkedToExisting = () => Boolean(props.initial?.sourceJournalId);

  const accountLabels = createMemo(() => {
    if (kind() === "depreciation") {
      return {
        alloc: "Depreciation expense account",
        contra: "Accumulated depreciation account",
        basis: "Fixed asset account",
        counter: "Paid from account",
      };
    }
    if (kind() === "deferredRevenue") {
      return {
        alloc: "Unearned revenue account",
        contra: "Revenue account",
        basis: "Unearned revenue account",
        counter: "Deposited to account",
      };
    }
    return {
      alloc: "Expense account",
      contra: "Prepaid asset account",
      basis: "Prepaid asset account",
      counter: "Paid from account",
    };
  });

  const canSubmit = () =>
    name().trim().length > 0 &&
    allocationAccountId() !== "" &&
    contraAccountId() !== "" &&
    allocationAccountId() !== contraAccountId() &&
    startsOn() !== "" &&
    endsOn() !== "" &&
    startsOn() <= endsOn() &&
    (linkedToExisting() || (amount().trim() !== "" && counterpartyAccountId() !== ""));

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    if (!canSubmit()) return;
    props.onSubmit({
      name: name().trim(),
      kind: kind(),
      allocationAccountId: allocationAccountId(),
      contraAccountId: contraAccountId(),
      basisAccountId: basisAccountId() || undefined,
      counterpartyAccountId: linkedToExisting() ? undefined : counterpartyAccountId(),
      sourceJournalId: props.initial?.sourceJournalId,
      sourcePostingId: props.initial?.sourcePostingId,
      amount: amount().trim(),
      residualValue: residualValue().trim() || "0.00",
      startsOn: startsOn(),
      endsOn: endsOn(),
      purchaseDate: purchaseDate() || startsOn(),
      frequency: frequency(),
      notes: notes().trim(),
    });
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next) props.onClose();
      }}
      placement="end"
      closeLabel="Close"
      closeOnInteractOutside={false}
      title="New schedule"
    >
      <form class="rt-schedule-form" onSubmit={handleSubmit}>
        <Show when={props.error}>
          {(message) => (
            <Notice tone="problem" title="Could not save schedule">
              {message()}
            </Notice>
          )}
        </Show>

        <Show when={linkedToExisting()}>
          <div class="rt-schedule-source-note">
            Linked to an existing posted transaction for <Money value={amount() || "0.00"} />{" "}
            {props.currency}.
          </div>
        </Show>

        <Segment
          label="Type of schedule"
          value={kind()}
          onChange={(next) => applyDefaultsForKind(next)}
          options={[
            { value: "prepaid", label: "Prepaid" },
            { value: "depreciation", label: "Depreciation" },
            { value: "deferredRevenue", label: "Deferred revenue" },
          ]}
        />

        <TextField
          label="Name"
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
          placeholder={
            kind() === "depreciation"
              ? "MacBook Pro 16-inch"
              : kind() === "deferredRevenue"
                ? "Annual subscription plan"
                : "Annual business insurance"
          }
          required
        />

        <div class="rt-schedule-form-row">
          <TextField
            label={`Total amount (${props.currency})`}
            value={amount()}
            onInput={(event) => setAmount(event.currentTarget.value)}
            placeholder="1200.00"
            disabled={linkedToExisting()}
            required
          />
          <SelectField
            label="Frequency"
            value={frequency()}
            onChange={(value) => setFrequency(value as ScheduleFrequencyView)}
            items={[
              { value: "monthly", label: "Monthly" },
              { value: "quarterly", label: "Quarterly" },
              { value: "annual", label: "Annual" },
            ]}
          />
        </div>

        <div class="rt-schedule-form-row">
          <DateField label="Start date" value={startsOn()} onChange={setStartsOn} />
          <DateField label="End date" value={endsOn()} onChange={setEndsOn} />
        </div>

        <Show when={kind() === "depreciation"}>
          <TextField
            label={`Salvage value (${props.currency})`}
            value={residualValue()}
            onInput={(event) => setResidualValue(event.currentTarget.value)}
            placeholder="0.00"
          />
        </Show>

        <AccountPicker
          label={accountLabels().alloc}
          accounts={props.accounts}
          value={allocationAccountId()}
          onChange={setAllocationAccountId}
          required
        />

        <AccountPicker
          label={accountLabels().contra}
          accounts={props.accounts}
          value={contraAccountId()}
          onChange={setContraAccountId}
          required
        />

        <Show when={!linkedToExisting() && kind() === "depreciation"}>
          <AccountPicker
            label={accountLabels().basis}
            accounts={props.accounts}
            value={basisAccountId()}
            onChange={setBasisAccountId}
            required
          />
        </Show>

        <Show when={!linkedToExisting()}>
          <AccountPicker
            label={accountLabels().counter}
            accounts={props.accounts}
            value={counterpartyAccountId()}
            onChange={setCounterpartyAccountId}
            required
          />
        </Show>

        <Show when={props.preview && props.preview.count > 0 ? props.preview : undefined}>
          {(preview) => (
            <div class="rt-schedule-preview-sheet">
              <div class="rt-schedule-preview-head">
                <span>Preview</span>
                <span>
                  {preview().count} {preview().count === 1 ? "entry" : "entries"} totaling{" "}
                  <Money value={preview().allocableTotal} /> {preview().currency}
                </span>
              </div>
              <table class="rt-schedule-installments">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Date</th>
                    <th class="rt-num">Amount</th>
                    <th class="rt-num">Remaining</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={preview().installments.slice(0, 6)}>
                    {(row) => (
                      <tr>
                        <td>{row.ordinal}</td>
                        <td>{formatDate(row.accountingDate)}</td>
                        <td class="rt-num">
                          <Money value={row.amount} />
                        </td>
                        <td class="rt-num">
                          <Money value={row.remaining} />
                        </td>
                      </tr>
                    )}
                  </For>
                  <Show
                    when={
                      preview().installments.length > 6 ? preview().installments.at(-1) : undefined
                    }
                  >
                    {(lastRow) => (
                      <tr>
                        <td colspan="4" class="rt-schedule-muted">
                          Plus {preview().installments.length - 6} more entries through{" "}
                          {formatDate(lastRow().accountingDate)}
                        </td>
                      </tr>
                    )}
                  </Show>
                </tbody>
              </table>
            </div>
          )}
        </Show>

        <div class="rt-schedule-actions-bar">
          <Button
            variant="primary"
            type="submit"
            label={props.busy ? "Saving…" : "Save schedule"}
            disabled={props.busy || !canSubmit()}
          />
          <Button variant="secondary" label="Cancel" onClick={props.onClose} />
        </div>
      </form>
    </Dialog>
  );
}
