import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import {
  accountOptions as toAccountOptions,
  Loading,
  NewScheduleDrawer,
  Notice,
  plainCause,
  ScheduleDetailDrawer,
  SchedulesView,
  useToast,
  type AccountOption,
  type ScheduleCreateFormValues,
  type ScheduleDetailView,
  type ScheduleFrequencyView,
  type SchedulePreviewView,
  type ScheduleReviseFormValues,
} from "@rastrata/ui";
import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { ApplicationRequestError, BrowserApplicationClient } from "../application-client";
import { createLoader } from "../loader";
import { safeLocalStorage } from "../storage";

type ScheduleList = ApplicationOutputs["schedules.list"];

const client = new BrowserApplicationClient(safeLocalStorage());

function readCreateParams(): Partial<ScheduleCreateFormValues> | undefined {
  const params = new URLSearchParams(window.location.search);
  if (params.get("new") !== "1") return undefined;
  const amount = params.get("amount") ?? undefined;
  const name = params.get("name") ?? undefined;
  const date = params.get("date") ?? undefined;
  const journalId = params.get("journalId") ?? undefined;
  const postingId = params.get("postingId") ?? undefined;
  const kind = (["prepaid", "depreciation", "deferredRevenue"] as const).find(
    (known) => known === params.get("kind"),
  );
  const allocationAccountId = params.get("allocationAccountId") ?? undefined;
  const contraAccountId = params.get("contraAccountId") ?? undefined;
  const startsOn = date ? `${date.slice(0, 7)}-01` : undefined;
  let endsOn: string | undefined;
  if (startsOn) {
    const startYear = Number(startsOn.slice(0, 4));
    const startMonth = Number(startsOn.slice(5, 7));
    const endTotal = startYear * 12 + (startMonth - 1) + 11;
    const endYear = Math.floor(endTotal / 12);
    const endMonth = (endTotal % 12) + 1;
    const leap = endYear % 4 === 0 && (endYear % 100 !== 0 || endYear % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][endMonth - 1] ?? 30;
    endsOn = `${String(endYear).padStart(4, "0")}-${String(endMonth).padStart(2, "0")}-${String(days).padStart(2, "0")}`;
  }
  return {
    ...(name ? { name } : {}),
    ...(amount ? { amount } : {}),
    ...(startsOn ? { startsOn } : {}),
    ...(endsOn ? { endsOn } : {}),
    ...(date ? { purchaseDate: date } : {}),
    ...(journalId ? { sourceJournalId: journalId } : {}),
    ...(postingId ? { sourcePostingId: postingId } : {}),
    ...(kind ? { kind } : {}),
    ...(allocationAccountId ? { allocationAccountId } : {}),
    ...(contraAccountId ? { contraAccountId } : {}),
  };
}

/** Posting the due scheduled entries failed. */
const POST_DUE_FAILED = "The scheduled entries were not posted. Try again.";

export function SchedulesPage() {
  const toast = useToast();
  const list = createLoader<ScheduleList>(() => client.read("schedules.list", {}), {
    peek: () => client.peek("schedules.list", {}),
  });
  const book = createLoader(() => client.read("book.get", {}), {
    peek: () => client.peek("book.get", {}),
  });
  const accountsLoader = createLoader(() => client.read("accounts.list", {}), {
    peek: () => client.peek("accounts.list", {}),
  });

  const initialCreate = readCreateParams();
  const [newOpen, setNewOpen] = createSignal(initialCreate !== undefined);
  const [createInitial, setCreateInitial] = createSignal<
    Partial<ScheduleCreateFormValues> | undefined
  >(initialCreate);
  // A link to one schedule (from the payees report, say) opens it.
  const [selectedId, setSelectedId] = createSignal<string | null>(
    new URLSearchParams(window.location.search).get("schedule"),
  );
  const [detail, setDetail] = createSignal<ScheduleDetailView | null>(null);
  const [preview, setPreview] = createSignal<SchedulePreviewView | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [createError, setCreateError] = createSignal<string | null>(null);
  const [detailError, setDetailError] = createSignal<string | null>(null);

  const mayPost = () => book.value()?.permissions.includes("post") ?? true;

  const accountOptions = createMemo<readonly AccountOption[]>(() => {
    const accounts = accountsLoader.value()?.accounts ?? [];
    return toAccountOptions(accounts);
  });

  const loadDetail = async (id: string) => {
    setDetailError(null);
    try {
      const loaded = await client.read("schedules.get", { scheduleId: id });
      setDetail(loaded as unknown as ScheduleDetailView);
    } catch (cause) {
      setDetailError(cause instanceof Error ? cause.message : "Could not load schedule.");
    }
  };

  createEffect(() => {
    const id = selectedId();
    if (!id) {
      setDetail(null);
      return;
    }
    void loadDetail(id);
  });

  const handlePreview = async (input: {
    amount: string;
    residualValue: string;
    startsOn: string;
    endsOn: string;
    frequency: ScheduleFrequencyView;
  }) => {
    try {
      const res = await client.read("schedules.preview", {
        amount: input.amount,
        residualValue: input.residualValue,
        startsOn: input.startsOn,
        endsOn: input.endsOn,
        frequency: input.frequency,
      });
      setPreview(res as unknown as SchedulePreviewView);
    } catch {
      setPreview(null);
    }
  };

  const handleCreate = async (values: ScheduleCreateFormValues) => {
    setBusy(true);
    setCreateError(null);
    try {
      const created = await client.write(
        "schedules.create",
        {
          name: values.name,
          kind: values.kind,
          allocationAccountId: values.allocationAccountId,
          contraAccountId: values.contraAccountId,
          startsOn: values.startsOn,
          endsOn: values.endsOn,
          residualValue: values.residualValue || "0.00",
          frequency: values.frequency,
          ...(values.notes ? { notes: values.notes } : {}),
          ...(values.sourceJournalId
            ? {
                sourceJournalId: values.sourceJournalId,
                ...(values.sourcePostingId ? { sourcePostingId: values.sourcePostingId } : {}),
                ...(values.amount ? { sourceBasis: values.amount } : {}),
              }
            : {
                sourceBasis: values.amount,
                ...(values.basisAccountId ? { basisAccountId: values.basisAccountId } : {}),
                ...(values.counterpartyAccountId
                  ? { counterpartyAccountId: values.counterpartyAccountId }
                  : {}),
                purchaseDate: values.purchaseDate || values.startsOn,
              }),
        },
        "schedules:create",
      );
      setNewOpen(false);
      setCreateInitial(undefined);
      await list.reload();
      setSelectedId(created.schedule.id);
      toast.show({ message: `Created schedule "${values.name}".` });
    } catch (cause) {
      setCreateError(
        cause instanceof ApplicationRequestError || cause instanceof Error
          ? cause.message
          : "Could not create schedule.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePostDue = async (scheduleId?: string) => {
    setBusy(true);
    setDetailError(null);
    try {
      const asOf = list.value()?.asOf;
      const result = await client.write(
        "schedules.recognize",
        {
          ...(scheduleId ? { scheduleId } : {}),
          ...(asOf ? { throughOn: asOf } : {}),
        },
        "schedules:recognize-due",
      );
      await list.reload();
      const currentSelected = selectedId();
      if (currentSelected) await loadDetail(currentSelected);
      toast.show({
        message:
          result.postedCount === 0
            ? "No scheduled entries were due."
            : `Posted ${result.postedCount} scheduled ${result.postedCount === 1 ? "entry" : "entries"}.`,
      });
    } catch (cause) {
      // Said in words, where the button is and in a toast that stays until it is dismissed: never the
      // service's message as it is.
      setDetailError(plainCause(cause, POST_DUE_FAILED).text);
      toast.show({ message: POST_DUE_FAILED, tone: "problem" });
    } finally {
      setBusy(false);
    }
  };

  const handlePostSingle = async (scheduleId: string, ordinal: number) => {
    setBusy(true);
    setDetailError(null);
    try {
      const result = await client.write(
        "schedules.recognize",
        { scheduleId, ordinal },
        `schedules:recognize:${scheduleId}:${ordinal}`,
      );
      await list.reload();
      await loadDetail(scheduleId);
      if (result.postedCount > 0) {
        toast.show({ message: "Posted scheduled entry." });
      } else if (result.skipped[0]) {
        setDetailError(result.skipped[0].message);
      }
    } catch (cause) {
      setDetailError(cause instanceof Error ? cause.message : "Could not post scheduled entry.");
    } finally {
      setBusy(false);
    }
  };

  const handleRevise = async (values: ScheduleReviseFormValues) => {
    setBusy(true);
    setDetailError(null);
    try {
      const result = await client.write(
        "schedules.revise",
        {
          scheduleId: values.scheduleId,
          kind: values.kind,
          effectiveOn: values.effectiveOn,
          ...(values.revisedEndsOn ? { revisedEndsOn: values.revisedEndsOn } : {}),
          ...(values.revisedResidualValue
            ? { revisedResidualValue: values.revisedResidualValue }
            : {}),
          reason: values.reason,
        },
        `schedules:revise:${values.scheduleId}`,
      );
      await list.reload();
      const nextId = result.successor?.schedule.id ?? values.scheduleId;
      setSelectedId(nextId);
      await loadDetail(nextId);
      toast.show({
        message:
          values.kind === "termination" || values.kind === "disposal"
            ? "Schedule ended cleanly."
            : "Schedule updated.",
      });
    } catch (cause) {
      setDetailError(cause instanceof Error ? cause.message : "Could not revise schedule.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Show
      when={list.error() === undefined}
      fallback={
        <Notice tone="problem" title="Could not load schedules">
          {list.error() instanceof Error ? (list.error() as Error).message : "Try again."}
        </Notice>
      }
    >
      <Loading ready={list.value() !== undefined} shape="table" label="Loading schedules">
        <Show when={list.value()}>
          {(data) => (
            <>
              <SchedulesView
                currency={data().currency}
                asOf={data().asOf}
                activeCount={data().activeCount}
                dueCount={data().dueCount}
                dueAmount={data().dueAmount}
                totalRemaining={data().totalRemaining}
                schedules={data().schedules}
                busy={busy()}
                mayPost={mayPost()}
                onNew={() => {
                  setCreateInitial(undefined);
                  setCreateError(null);
                  setPreview(null);
                  setNewOpen(true);
                }}
                onSelect={(id) => setSelectedId(id)}
                onPostDue={() => void handlePostDue()}
              />

              <ScheduleDetailDrawer
                open={selectedId() !== null}
                detail={detail()}
                busy={busy()}
                mayPost={mayPost()}
                error={detailError()}
                onClose={() => setSelectedId(null)}
                onPostDue={(id) => void handlePostDue(id)}
                onPostSingle={(id, ord) => void handlePostSingle(id, ord)}
                onRevise={(values) => void handleRevise(values)}
                onSelectSchedule={(id) => setSelectedId(id)}
              />

              <NewScheduleDrawer
                open={newOpen()}
                currency={data().currency}
                accounts={accountOptions()}
                initial={createInitial()}
                preview={preview()}
                busy={busy()}
                error={createError()}
                onClose={() => {
                  setNewOpen(false);
                  setCreateInitial(undefined);
                }}
                onPreview={(input) => void handlePreview(input)}
                onSubmit={(values) => void handleCreate(values)}
              />
            </>
          )}
        </Show>
      </Loading>
    </Show>
  );
}
