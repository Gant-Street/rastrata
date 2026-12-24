import type { Reconciliation } from "@rastrata/application/client-contracts";
import { canonicalStatementBalance } from "@rastrata/application/reconcile-engine";
import {
  Button,
  buttonAttrs,
  DateValue,
  Dialog,
  DialogClose,
  formatDate,
  formatMoney,
  isNegativeMoney,
  listAccountLabel,
  Notice,
  PageHeader,
  PageSkeleton,
  type PlainProblem,
  plainCause,
  ProblemText,
  ReconcileDiscardDialog,
  ReconcileFinishDialog,
  type ReconcileLine,
  ReconcileOutstanding,
  ReconcileRecordLines,
  ReconcileReportButton,
  ReconcileReportStatus,
  ReconcileSummary,
  ReconcileVoidDialog,
  reconcileWords as words,
  ReconcileWorkspace,
  ReconcileWorkspaceActions,
  type ReportFileState,
  Status,
  TextField,
  type TransactionDrawerPreview,
  DateField,
} from "@rastrata/ui";
import { useParams } from "@tanstack/solid-router";
import { createEffect, createMemo, createSignal, onMount, Show } from "solid-js";
import { AppLink, useGoTo } from "../../app-link";
import { ApplicationRequestError, BrowserApplicationClient } from "../../application-client";
import { saveFile } from "../../download";
import { createKeyedLoader, createLoader } from "../../loader";
import { AppTransactionDrawer } from "../accounting/transaction-drawer";
import { createDraft } from "./draft-controller";
import { totalOf } from "./figures";
import { outstandingView, reportBlob, reportFileName } from "./report";

/** The account as a title and a sentence say it: its name, and its number first only when the owner asked
 * for numbers (Settings, Accounting). */
const accountName = (account: Reconciliation["account"]) =>
  listAccountLabel(account.name, account.code);

/** A line as the columns show it, with its entry, so "View entry" opens it beside the reconciliation. */
type EntryLine = ReconcileLine & { readonly journalId: string };

function toLine(line: Reconciliation["lines"][number], revision: string): EntryLine {
  return {
    id: line.postingId,
    journalId: line.journalId,
    date: line.date,
    description: line.narration,
    ...(line.name ? { name: line.name } : {}),
    amount: line.amount,
    href: `/journal/${encodeURIComponent(line.journalId)}?revision=${encodeURIComponent(revision)}`,
  };
}

/** What a person reads about a failure: the reconcile words for the service's code, the words every screen
 * shares, or `fallback` with the service's text in a quiet fold. Never the service's message as it is: it
 * names postings and reconciliations by their ids. */
const plain = (cause: unknown, fallback: string): PlainProblem =>
  plainCause(cause, fallback, words.problems);

/** The way back to every account's reconciliations, in the head of each state of this page: a draft is kept as it
 * is, so stepping back loses nothing. It says where it goes, so it never reads as the page's own action; it
 * stays among the actions, since a page has no "Back to" line above its title (rulings, 2026-11-18). */
function BackToReconcile() {
  return (
    <AppLink {...buttonAttrs({ variant: "quiet", size: "sm" })} href="/reconcile">
      {words.allReconciliations}
    </AppLink>
  );
}

/** The failures a refresh of the transactions fixes: Finish then offers the refresh in place of itself. */
const REFRESHABLE: ReadonlySet<string> = new Set([
  "reconcile_line_conflict",
  "reconcile_stale",
  "reconcile_selection_stale",
  "reconcile_line_unavailable",
]);

/** What a line's "View entry" opens: the entry in the transaction sheet over the reconciliation, read at the
 * revision the lines were read at, with focus going back to the button that opened it. */
function createEntrySheet(onChanged?: () => void | Promise<void>) {
  const [opened, setOpened] = createSignal<{
    id: string;
    preview: TransactionDrawerPreview;
    revision?: string;
  } | null>(null);
  let trigger: HTMLElement | null = null;
  /** Opens entries read at `revision`. */
  const opener =
    (revision?: string) =>
    (
      journalId: string,
      preview?: {
        date?: string | undefined;
        description?: string | undefined;
        amount?: string | undefined;
      },
      element?: HTMLElement | null,
    ) => {
      trigger = element ?? null;
      setOpened({
        id: journalId,
        preview: { id: journalId, ...preview },
        ...(revision ? { revision } : {}),
      });
    };
  const Sheet = () => (
    <AppTransactionDrawer
      journalId={opened()?.id ?? null}
      preview={opened()?.preview}
      revision={opened()?.revision}
      returnFocus={() =>
        trigger?.isConnected ? trigger : document.getElementById("reconcile-title")
      }
      onClose={() => setOpened(null)}
      onChanged={onChanged}
    />
  );
  return { opener, Sheet };
}

/** One reconciliation: a draft you work in, or a completed or voided record you read. */
export function ReconcileDetailPage() {
  // The router's types know only the core routes; this lane's path carries one parameter, id.
  const params = useParams({ strict: false }) as () => { id?: string };
  return (
    <Show when={params().id} keyed>
      {(id) => <Detail id={id} />}
    </Show>
  );
}

function Detail(props: { id: string }) {
  const client = new BrowserApplicationClient(window.localStorage);
  // Held in plain signals (see loader.ts): reading the reconciliation never suspends the page.
  const loaded = createLoader(() => client.read("reconcile.get", { id: props.id }), {
    peek: () => client.peek?.("reconcile.get", { id: props.id }),
  });
  const [replaced, setReplaced] = createSignal<{ view: Reconciliation; completed: boolean } | null>(
    null,
  );
  const current = () => replaced()?.view ?? loaded.value();
  return (
    <section class="rt-recon-page">
      {/* The page has a title while it opens and when it could not be opened; once the reconciliation
          is there, its own screen has one. */}
      <Show
        when={loaded.value() !== undefined || loaded.error() !== undefined}
        fallback={
          <>
            <PageHeader title="Reconciliation" actions={<BackToReconcile />} />
            <PageSkeleton shape="statement" label="Opening the reconciliation…" />
          </>
        }
      >
        <Show
          when={loaded.error() === undefined}
          fallback={
            <>
              <PageHeader title="Reconciliation" actions={<BackToReconcile />} />
              <Notice title="This reconciliation could not be opened" tone="error" role="alert">
                <p>It may not exist, or the service could not be reached. Nothing was changed.</p>
                <Button
                  variant="secondary"
                  label="Try again"
                  onClick={() => void loaded.reload()}
                />
              </Notice>
            </>
          }
        >
          <Show when={current()} keyed>
            {(view) =>
              view.status === "draft" ? (
                <DraftScreen
                  initial={view}
                  onCompleted={(done) => setReplaced({ view: done, completed: true })}
                />
              ) : (
                <RecordScreen
                  record={view}
                  completed={replaced()?.completed === true}
                  onChanged={(next) => setReplaced({ view: next, completed: false })}
                />
              )
            }
          </Show>
        </Show>
      </Show>
    </section>
  );
}

function DraftScreen(props: {
  initial: Reconciliation;
  onCompleted: (done: Reconciliation) => void;
}) {
  const draft = createDraft(props.initial.id, props.initial);
  const goTo = useGoTo();
  const view = () => draft.draft() ?? props.initial;
  const [finishOpen, setFinishOpen] = createSignal(false);
  const [discardOpen, setDiscardOpen] = createSignal(false);
  const [editOpen, setEditOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [dialogError, setDialogError] = createSignal<PlainProblem | undefined>();
  const [dialogCode, setDialogCode] = createSignal("");
  let heading: HTMLHeadingElement | undefined;
  onMount(() => heading?.focus());
  // A reversal posted from the sheet changes the books under the lines: they are read again.
  const sheet = createEntrySheet(async () => {
    await draft.load();
  });

  const lines = createMemo(() => view().lines.map((line) => toLine(line, view().snapshotRevision)));
  const figures = () => {
    const mine = draft.figures();
    return {
      statementBalance: view().statementBalance,
      openingBalance: view().openingBalance,
      selectedCount: mine?.selectedCount ?? 0,
      selectedTotal: mine?.selectedTotal ?? "0.00",
      clearedBalance: mine?.clearedBalance ?? view().openingBalance,
      difference: mine?.difference ?? view().difference,
    };
  };
  const ready = () => figures().difference === "0.00";
  const saved = () => draft.saveState() === "saved";
  const hint = () =>
    view().stale
      ? words.finishNeedsFresh
      : !ready()
        ? words.finishNeedsZero
        : !saved()
          ? words.finishNeedsSave
          : words.finishReady;

  async function run(work: () => Promise<void>, fallback: string) {
    setBusy(true);
    setDialogError(undefined);
    setDialogCode("");
    try {
      await work();
    } catch (cause) {
      // A lost reply is not a failure: the workspace says so and offers to check, so the dialog steps aside.
      if (cause instanceof ApplicationRequestError && cause.uncertain) {
        setFinishOpen(false);
        setDiscardOpen(false);
        setEditOpen(false);
        return;
      }
      setDialogError(plain(cause, fallback));
      setDialogCode(cause instanceof ApplicationRequestError ? cause.code : "");
    } finally {
      setBusy(false);
    }
  }
  const refresh = () =>
    run(() => draft.restate(view().statementDate, view().statementBalance), words.refreshFailed);

  return (
    <>
      <PageHeader
        titleId="reconcile-title"
        titleRef={(element) => {
          heading = element;
        }}
        title={accountName(view().account)}
        status="Draft"
        description={
          <>
            Statement ending{" "}
            <strong>
              <DateValue value={view().statementDate} />
            </strong>{" "}
            with a balance of{" "}
            <strong class="rt-recon-amount">{formatMoney(view().statementBalance)}</strong>. Check
            off the transactions that are on the statement until the difference is 0.00.
          </>
        }
        actions={
          <>
            <ReconcileWorkspaceActions
              saveState={draft.saveState()}
              stale={view().stale}
              onEditStatement={() => {
                setDialogError(undefined);
                setEditOpen(true);
              }}
              onRefresh={() => void refresh()}
            />
            <BackToReconcile />
          </>
        }
      />
      <Show
        when={draft.loadState() !== "error"}
        fallback={
          <Notice title="The reconciliation could not be reloaded" tone="error" role="alert">
            <Button label="Try again" onClick={() => void draft.load()} />
          </Notice>
        }
      >
        <ReconcileWorkspace
          account={{
            code: view().account.code,
            name: view().account.name,
            kind: view().account.role === "liability" ? "liability" : "asset",
          }}
          figures={figures()}
          lines={lines()}
          selected={draft.selected()}
          columnTotals={draft.totals()}
          saveState={draft.saveState()}
          stale={view().stale}
          warnings={view().warnings.map(
            (warning) => words.warnings[warning.code] ?? words.warningOther,
          )}
          notice={draft.notice() || undefined}
          onDismissNotice={draft.dismissNotice}
          finish={{
            disabled: !ready() || !saved() || view().stale,
            hint: hint(),
            onFinish: () => {
              setDialogError(undefined);
              setFinishOpen(true);
            },
          }}
          onToggle={draft.toggle}
          onClearAll={() => draft.setAll(false)}
          onRefresh={() => void refresh()}
          onResume={() => void draft.resume()}
          onDiscard={() => {
            setDialogError(undefined);
            setDiscardOpen(true);
          }}
          onOpenEntry={sheet.opener(view().snapshotRevision)}
        />
      </Show>
      <sheet.Sheet />
      <ReconcileFinishDialog
        open={finishOpen()}
        onOpenChange={setFinishOpen}
        account={accountName(view().account)}
        statementDate={view().statementDate}
        lineCount={figures().selectedCount}
        statementBalance={view().statementBalance}
        pending={busy()}
        error={dialogError()}
        onRefresh={
          REFRESHABLE.has(dialogCode())
            ? () =>
                void run(async () => {
                  await draft.restate(view().statementDate, view().statementBalance);
                  setFinishOpen(false);
                }, words.refreshFailed)
            : undefined
        }
        onConfirm={() =>
          void run(async () => {
            const done = await draft.finish();
            setFinishOpen(false);
            props.onCompleted(done);
          }, words.finishFailed)
        }
      />
      <ReconcileDiscardDialog
        open={discardOpen()}
        onOpenChange={setDiscardOpen}
        pending={busy()}
        error={dialogError()}
        onConfirm={() =>
          void run(async () => {
            await draft.discard();
            goTo("/reconcile");
          }, words.discardFailed)
        }
      />
      <EditStatement
        open={editOpen()}
        onOpenChange={setEditOpen}
        date={view().statementDate}
        balance={view().statementBalance}
        pending={busy()}
        error={dialogError()}
        onSave={(date, balance) =>
          void run(async () => {
            await draft.restate(date, balance);
            setEditOpen(false);
          }, words.statementFailed)
        }
      />
    </>
  );
}

function EditStatement(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  date: string;
  balance: string;
  pending: boolean;
  error: PlainProblem | undefined;
  onSave: (date: string, balance: string) => void;
}) {
  const [date, setDate] = createSignal(props.date);
  const [balance, setBalance] = createSignal(props.balance);
  const [problem, setProblem] = createSignal("");
  createEffect(() => {
    if (props.open) {
      setDate(props.date);
      setBalance(props.balance);
      setProblem("");
    }
  });
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        props.onOpenChange(open);
      }}
      title="Edit the statement"
      description="Correct the date or the ending balance. The transactions you cleared stay cleared when they still belong."
      footer={
        <>
          <DialogClose class="rt-button" data-variant="secondary" data-size="md">
            {words.cancel}
          </DialogClose>
          <Button
            label="Save statement"
            pending={props.pending}
            onClick={() => {
              if (!date().trim() || canonicalStatementBalance(balance().trim()) === null) {
                setProblem(words.statementBalanceHint);
                return;
              }
              props.onSave(date().trim(), balance().trim());
            }}
          />
        </>
      }
    >
      <DateField
        label={words.statementDate}
        required
        value={date()}
        onChange={(value) => setDate(value)}
      />
      <TextField
        label={words.statementBalanceField}
        required
        inputmode="decimal"
        autocomplete="off"
        hint={words.statementBalanceHint}
        value={balance()}
        onInput={(event) => setBalance(event.currentTarget.value)}
        {...(problem() ? { error: problem() } : {})}
      />
      <Show when={props.error}>
        {(error) => (
          <Notice title={words.statementErrorTitle} tone="error" role="alert">
            <ProblemText problem={error()} />
          </Notice>
        )}
      </Show>
    </Dialog>
  );
}

function RecordScreen(props: {
  record: Reconciliation;
  completed: boolean;
  onChanged: (next: Reconciliation) => void;
}) {
  const client = new BrowserApplicationClient(window.localStorage);
  const latest = createKeyedLoader(
    () => props.record.account.id,
    (accountId) => client.read("reconcile.status", { accountId }),
    { peek: (accountId) => client.peek?.("reconcile.status", { accountId }) },
  );
  // What the statement did not show yet, worked out by the service from the record and the books as they were
  // when it was finished. The record above it does not wait for this.
  const report = createKeyedLoader(
    () => props.record.id,
    (id) => client.read("reconcile.report", { id }),
    { peek: (id) => client.peek?.("reconcile.report", { id }) },
  );
  const outstanding = createMemo(() => {
    const read = report.value();
    if (read === undefined) return undefined;
    const view = outstandingView(read);
    // Each line carries its entry, so "View entry" opens it over the record.
    return {
      ...view,
      lines: view.lines.map((line, index) => ({
        ...line,
        journalId: read.outstanding.lines[index]?.journalId,
      })),
    };
  });
  const sheet = createEntrySheet();
  const outstandingState = () =>
    report.value() !== undefined
      ? "ready"
      : report.error() !== undefined && !report.loading()
        ? "error"
        : "loading";
  const [fileState, setFileState] = createSignal<ReportFileState>("idle");
  const [fileName, setFileName] = createSignal<string | undefined>();
  const [fileError, setFileError] = createSignal<PlainProblem | undefined>();
  const [voidOpen, setVoidOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<PlainProblem | undefined>();
  let heading: HTMLHeadingElement | undefined;
  onMount(() => heading?.focus());

  const record = () => props.record;
  const lines = createMemo(() =>
    record().lines.map((line) => toLine(line, record().snapshotRevision)),
  );
  const out = createMemo(() => lines().filter((line) => isNegativeMoney(line.amount)));
  const into = createMemo(() => lines().filter((line) => !isNegativeMoney(line.amount)));
  const kind = () => (record().account.role === "liability" ? "liability" : "asset");
  const canVoid = () =>
    record().status === "completed" &&
    latest.value()?.accounts[0]?.lastReconciliationId === record().id;

  /** Ask the service for the report as a spreadsheet and hand it to the browser to save. A press while the file
   * is being made does nothing; "saved" is said only after the browser has the file. */
  async function downloadReport() {
    if (fileState() === "preparing") return;
    setFileState("preparing");
    setFileError(undefined);
    try {
      const made = await client.read("reconcile.report", { id: record().id, file: "csv" });
      if (!made.file) throw new Error("The service sent no file.");
      const name = reportFileName(made.file.filename);
      saveFile(reportBlob(made.file), name);
      setFileName(name);
      setFileState("saved");
    } catch (cause) {
      setFileError(plain(cause, words.reportFailedBody));
      setFileState("failed");
    }
  }

  async function voidIt(reason: string) {
    setBusy(true);
    setError(undefined);
    try {
      const next = await client.write(
        "reconcile.void",
        { id: record().id, reason },
        `reconcile:void:${record().id}`,
      );
      setVoidOpen(false);
      props.onChanged(next);
    } catch (cause) {
      setError(
        cause instanceof ApplicationRequestError && cause.uncertain
          ? { text: words.voidUnconfirmed }
          : plain(cause, words.voidFailed),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        titleId="reconcile-title"
        titleRef={(element) => {
          heading = element;
        }}
        title={accountName(record().account)}
        status={
          record().status === "voided" ? <Status tone="neutral">{words.voided}</Status> : undefined
        }
        description={
          <>
            Statement ending{" "}
            <strong>
              <DateValue value={record().statementDate} />
            </strong>
            <Show when={record().completedAt}>
              {(completedAt) => <>, completed {formatDate(completedAt())}</>}
            </Show>
          </>
        }
        actions={
          <>
            <BackToReconcile />
            <ReconcileReportButton
              state={fileState()}
              onDownload={() => void downloadReport()}
              onPrint={() => window.print()}
            />
          </>
        }
      />
      <ReconcileReportStatus state={fileState()} fileName={fileName()} error={fileError()} />
      <Show when={props.completed}>
        <p role="status" class="rt-recon-done-note">
          Reconciliation completed.
        </p>
      </Show>
      <Show when={record().void}>
        {(voided) => (
          <Notice title="This reconciliation was voided">
            <p>
              <bdi>{voided().reason}</bdi>
            </p>
            <p class="rt-hint">
              Voided {formatDate(voided().voidedAt)}. The record is kept as it was.
            </p>
          </Notice>
        )}
      </Show>
      <ReconcileSummary
        finished
        figures={{
          statementBalance: record().statementBalance,
          openingBalance: record().openingBalance,
          selectedCount: record().selectedCount,
          selectedTotal: record().selectedTotal,
          clearedBalance: record().clearedBalance,
          difference: record().difference,
        }}
      />
      <div class="rt-recon-columns">
        <ReconcileRecordLines
          title={words.moneyOut[kind()]}
          noun={words.noun.out[kind()]}
          lines={out()}
          total={totalOf(record().lines.filter((line) => isNegativeMoney(line.amount)))}
          onOpenEntry={sheet.opener(record().snapshotRevision)}
        />
        <ReconcileRecordLines
          title={words.moneyIn[kind()]}
          noun={words.noun.in[kind()]}
          lines={into()}
          total={totalOf(record().lines.filter((line) => !isNegativeMoney(line.amount)))}
          onOpenEntry={sheet.opener(record().snapshotRevision)}
        />
      </div>
      <ReconcileOutstanding
        view={outstanding()}
        state={outstandingState()}
        error={
          report.error() === undefined
            ? undefined
            : plain(report.error(), words.outstandingFailedBody)
        }
        onRetry={() => void report.reload()}
        onOpenEntry={sheet.opener(report.value()?.bookRevision)}
      />
      <sheet.Sheet />
      <Show when={record().previous}>
        {(previous) => (
          <p class="rt-hint">
            Continues from{" "}
            <AppLink href={`/reconcile/${previous().id}`}>
              the statement ending {formatDate(previous().statementDate)}
            </AppLink>
            .
          </p>
        )}
      </Show>
      <Show when={record().status === "completed"}>
        <div class="rt-recon-actions">
          <Show
            when={canVoid()}
            fallback={
              <p class="rt-hint">
                <Show when={!latest.loading()} fallback="Checking whether this can be voided…">
                  Only the newest reconciliation of an account can be voided. Void the later ones
                  first.
                </Show>
              </p>
            }
          >
            <Button
              variant="danger"
              label={words.void}
              onClick={() => {
                setError(undefined);
                setVoidOpen(true);
              }}
            />
          </Show>
        </div>
      </Show>
      <ReconcileVoidDialog
        open={voidOpen()}
        onOpenChange={setVoidOpen}
        account={accountName(record().account)}
        statementDate={record().statementDate}
        pending={busy()}
        error={error()}
        onConfirm={(reason) => void voidIt(reason)}
      />
    </>
  );
}
