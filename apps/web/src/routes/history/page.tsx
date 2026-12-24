import type {
  ApplicationInputs,
  HistoryMapping,
  HistoryPreview,
} from "@rastrata/application/client-contracts";
import {
  Button,
  buttonAttrs,
  type ButtonLinkProps,
  Details,
  HistoryCompare,
  HistoryHandoff,
  type HistoryPreviewView,
  HistoryReview,
  type HistoryRole,
  HistorySetAside,
  type HistoryStage,
  HistoryYears,
  type HistoryYearStatusView,
  historyWords,
  ImportFileDrop,
  Notice,
  PageHeader,
  PageSkeleton,
  RowMenu,
  type TieOutView,
} from "@rastrata/ui";
import { formatCount, formatDate, formatFiguresInText } from "@rastrata/ui/format";
import { batch, createMemo, createSignal, For, type JSX, Show } from "solid-js";
import { AppLink, useGoTo } from "../../app-link";
import { ApplicationRequestError, BrowserApplicationClient } from "../../application-client";
import { capabilities } from "../../capabilities";
import { createLoader } from "../../loader";
import { type UploadReceipt, UploadError, uploadStatement } from "../statements/upload";
import { refuseJournal } from "./file";

const words = historyWords;
const WORKFLOW = "history";
const TIEOUT_WORKFLOW = "history-tieout";
const CHART_WORKFLOW = "history-xero-chart";
const CLOSE_WORKFLOW = "history-close-year";
/** How long one call may take before the next asks for fewer entries; the client gives up at ten seconds. */
const SLOW_MS = 6000;
const FAST_MS = 2000;

type DateOrder = "auto" | "mdy" | "dmy" | "ymd";
type Upload = { state: "idle" | "uploading" | "error"; name: string; size: number; error?: string };
type ViewMode = "overview" | "import" | "compare";

const link = (props: ButtonLinkProps): JSX.Element => <AppLink {...props} />;
const messageOf = (cause: unknown, fallback: string): string =>
  cause instanceof Error && cause.message ? cause.message : fallback;

/** Why a file could not be uploaded. A book keeps an upload in one entry of its record, which holds a few
 * megabytes of entries at most; the service says so in words made for a statement, so for a history they are ours. */
const uploadMessage = (cause: unknown): string =>
  cause instanceof UploadError && cause.code === "entry_too_large"
    ? "That file is more than the book can take in one go. Export the history in parts of a few years each, and bring in each part, oldest first."
    : messageOf(cause, "The file could not be uploaded. Try again.");

/** Settings, Import at its older address (/settings/history). */
export function HistoryPage() {
  return <HistoryWorkspace />;
}

/** Settings, Bring in your books / Bring in history: drop one or more exports (.xlsx or .csv) — Chart of
 * Accounts, past entries, Trial Balance — review only unrecognized accounts, track every year in one calm
 * ledger with inline Check trial balance / Close actions, and hand off cleanly to live transactions. */
export function HistoryWorkspace(props: { title?: string } = {}) {
  const goTo = useGoTo();
  const client = new BrowserApplicationClient(window.localStorage);
  const chart = createLoader(() => client.read("accounts.list", {}));
  const status = createLoader(() => client.read("history.status", {}));
  const connections = createLoader(async () => {
    const caps = capabilities();
    const [banks, stripe, ramp] = await Promise.all([
      caps.banks
        ? client
            .read("banks.status", { books: false })
            .then((value) => value.accounts.some((account) => account.booking !== null))
            .catch(() => false)
        : client
            .read("bankfeed.status", { books: false })
            .then((value) => value.connected)
            .catch(() => false),
      client
        .read("stripe.status", { books: false })
        .then((value) => value.key.present || value.link != null)
        .catch(() => false),
      caps.rampApp
        ? client
            .read("plugins.status", { pluginId: "ramp" })
            .then((value) => value.enabled && (value.ready || value.accountMap.length > 0))
            .catch(() => false)
        : Promise.resolve(false),
    ]);
    return { banks, stripe, ramp };
  });
  const [mode, setMode] = createSignal<ViewMode>("overview");
  const [upload, setUpload] = createSignal<Upload>({ state: "idle", name: "", size: 0 });
  const [receipt, setReceipt] = createSignal<UploadReceipt | null>(null);
  const [order, setOrder] = createSignal<DateOrder>("auto");
  const [choices, setChoices] = createSignal<Record<string, string>>({});
  const [preview, setPreview] = createSignal<HistoryPreview | null>(null);
  const [problem, setProblem] = createSignal("");
  const [chartNote, setChartNote] = createSignal("");
  const [setAside, setSetAside] = createSignal(0);
  const [stage, setStage] = createSignal<HistoryStage>("review");
  const [progress, setProgress] = createSignal<{ done: number; total: number } | null>(null);
  const [stopped, setStopped] = createSignal("");
  const [closingYear, setClosingYear] = createSignal<number | null>(null);
  const [closeError, setCloseError] = createSignal("");

  // Focused trial balance check state (scoped to a chosen year when triggered from a row).
  const [compareYear, setCompareYear] = createSignal<number | null>(null);
  const [tbUpload, setTbUpload] = createSignal<Upload>({ state: "idle", name: "", size: 0 });
  const [tbReceipt, setTbReceipt] = createSignal<UploadReceipt | null>(null);
  const [asOf, setAsOf] = createSignal("");
  const [comparing, setComparing] = createSignal(false);
  const [tieOut, setTieOut] = createSignal<TieOutView | null>(null);
  const [tbProblem, setTbProblem] = createSignal("");
  let asked = 0;
  let limit = 20;
  let ceiling = 400;

  const baseTitle = () => props.title ?? words.title;
  const years = createMemo<readonly HistoryYearStatusView[]>(() => status.value()?.years ?? []);
  const hasYears = createMemo(() => years().length > 0);
  const allClosed = createMemo(() => hasYears() && years().every((year) => year.closed));
  const lastEntryDate = createMemo(() => status.value()?.lastEntryDate ?? null);
  const bankHref = () => (capabilities().accounts ? "/settings/banks" : "/settings/bankfeed");
  const singleReviewYear = createMemo(() => {
    const p = preview();
    return p && p.years.length === 1 ? (p.years[0]?.fiscalYear ?? null) : null;
  });
  const compareYearClosed = createMemo(() => {
    const target = compareYear();
    if (target === null) return false;
    return years().some((y) => y.fiscalYear === target && y.closed);
  });

  // An account that differs from the old books opens its ledger for the compared year, up to the date compared.
  const compareLedger = (code: string): string | undefined => {
    const account = (chart.value()?.accounts ?? []).find((each) => each.code === code);
    if (!account) return undefined;
    const year = years().find((each) => each.fiscalYear === compareYear());
    const to = tieOut()?.asOf ?? (asOf() || year?.endsOn);
    const query = new URLSearchParams({ accountId: account.id });
    if (year) query.set("from", year.startsOn);
    if (to) query.set("to", to);
    return `/ledger?${query.toString()}`;
  };

  // The accounts a line can be posted to, names first.
  const options = () =>
    (chart.value()?.accounts ?? [])
      .filter((account) => account.closedOn === null)
      .map((account) => ({ value: account.code, label: `${account.name} (${account.code})` }));

  const mapOf = (): HistoryMapping[] =>
    Object.entries(choices()).flatMap(([account, value]): HistoryMapping[] =>
      value === ""
        ? []
        : value.startsWith("+")
          ? [{ account, add: value.slice(1) as HistoryRole }]
          : [{ account, to: value }],
    );
  const inputOf = (): ApplicationInputs["history.preview"] => {
    const map = mapOf();
    return {
      file: receipt()?.sha256 as string,
      dateOrder: order(),
      ...(map.length > 0 ? { map } : {}),
    };
  };

  function backToYears() {
    batch(() => {
      asked += 1;
      setMode("overview");
      setPreview(null);
      setReceipt(null);
      setUpload({ state: "idle", name: "", size: 0 });
      setProblem("");
      setChartNote("");
      setStopped("");
      setStage("review");
      setCompareYear(null);
      setTbProblem("");
    });
  }

  function startImportAnother() {
    batch(() => {
      asked += 1;
      setMode("import");
      setPreview(null);
      setReceipt(null);
      setChoices({});
      setOrder("auto");
      setUpload({ state: "idle", name: "", size: 0 });
      setProblem("");
      setChartNote("");
      setStopped("");
      setStage("review");
    });
  }

  function openYearCheck(fiscalYear: number) {
    batch(() => {
      setMode("compare");
      setCompareYear(fiscalYear);
      setChartNote("");
      setTbReceipt(null);
      setTbUpload({ state: "idle", name: "", size: 0 });
      setTieOut(null);
      setTbProblem("");
      setAsOf("");
    });
  }

  /** Read the file against the book as the choices stand. The first time a file is read, each account the
   * book lacks is set to the book's account its name says it is, or to be added as the kind its number or
   * name gives, and the file is read again with that; the person can change any of it. */
  async function read(first = false) {
    if (!receipt()) return;
    const mine = ++asked;
    setProblem("");
    try {
      const seen = await client.read("history.preview", inputOf());
      if (mine !== asked) return;
      if (first) {
        const seeded: Record<string, string> = {};
        for (const row of seen.accounts) {
          if (row.account !== null) continue;
          if (row.suggestedAccount) seeded[row.label] = row.suggestedAccount;
          else if (row.suggestedRole !== null) seeded[row.label] = `+${row.suggestedRole}`;
        }
        if (Object.keys(seeded).length > 0) {
          setChoices(seeded);
          return read(false);
        }
      }
      setPreview(seen);
    } catch (cause) {
      if (mine === asked) setProblem(messageOf(cause, "The file could not be read. Try again."));
    }
  }

  /** Upload one or more dropped files (.xlsx / .csv), classify them with intake.scan, and auto-route
   * Chart of Accounts -> xero.chart.import, past entries -> history.preview, Trial Balance -> tie-out. */
  async function chooseFiles(files: File[]) {
    if (files.length === 0) return;
    for (const file of files) {
      const refusal = refuseJournal(file);
      if (refusal) {
        setUpload({ state: "error", name: file.name, size: file.size, error: refusal });
        return;
      }
    }
    const label = files.length === 1 ? (files[0]?.name ?? "") : `${files.length} files`;
    const totalSize = files.reduce((sum, file) => sum + file.size, 0);
    batch(() => {
      asked += 1;
      setMode("import");
      setStopped("");
      setProblem("");
      setStage("review");
      setUpload({ state: "uploading", name: label, size: totalSize });
    });

    try {
      const uploaded: { file: File; receipt: UploadReceipt }[] = [];
      for (const file of files) {
        const stored = await uploadStatement(file, client.bookId);
        uploaded.push({ file, receipt: stored });
      }
      const scanned = await client.read("intake.scan", {
        files: uploaded.map((item) => item.receipt.sha256),
      });
      const roleByHash = new Map(scanned.files.map((item) => [item.sha256, item.role]));

      const charts: { file: File; receipt: UploadReceipt }[] = [];
      const trialBalances: { file: File; receipt: UploadReceipt }[] = [];
      const journals: { file: File; receipt: UploadReceipt }[] = [];
      for (const item of uploaded) {
        const role = roleByHash.get(item.receipt.sha256);
        if (role === "chart_of_accounts") charts.push(item);
        else if (role === "trial_balance") trialBalances.push(item);
        else journals.push(item);
      }

      // 1. Apply any dropped Chart of Accounts first so preview inherits exact Xero account types.
      for (const chartItem of charts) {
        const imported = await client.write(
          "xero.chart.import",
          {
            file: chartItem.receipt.sha256,
            name: chartItem.file.name,
            accept: "likely",
            skipUnreadable: true,
          },
          CHART_WORKFLOW,
        );
        setChartNote(words.chartLoaded(formatCount(imported.preview.counts.accounts)));
        await chart.reload();
        void status.reload();
      }

      // 2. Queue any dropped Trial Balance.
      const tbItem = trialBalances[0];
      if (tbItem) {
        batch(() => {
          setTbReceipt(tbItem.receipt);
          setTbUpload({ state: "idle", name: tbItem.file.name, size: tbItem.file.size });
          setAsOf("");
          setTieOut(null);
          setTbProblem("");
        });
      }

      // 3. Preview any dropped entries file.
      const journalItem = journals[0];
      if (journalItem) {
        batch(() => {
          setReceipt(journalItem.receipt);
          setPreview(null);
          setChoices({});
          setOrder("auto");
          setUpload({ state: "idle", name: journalItem.file.name, size: journalItem.file.size });
        });
        await read(true);
      } else {
        setUpload({ state: "idle", name: "", size: 0 });
        if (tbItem) {
          setMode("compare");
          await compare(tbItem.receipt, "");
        } else {
          setMode("overview");
        }
      }
    } catch (cause) {
      setUpload({
        state: "error",
        name: label,
        size: totalSize,
        error: uploadMessage(cause),
      });
    }
  }

  async function chooseTrialBalance(file: File) {
    const refusal = refuseJournal(file);
    batch(() => {
      setTbReceipt(null);
      setTieOut(null);
      setTbProblem("");
      setAsOf("");
      setTbUpload(
        refusal
          ? { state: "error", name: file.name, size: file.size, error: refusal }
          : { state: "uploading", name: file.name, size: file.size },
      );
    });
    if (refusal) return;
    try {
      const stored = await uploadStatement(file, client.bookId);
      batch(() => {
        setTbReceipt(stored);
        setTbUpload({ state: "idle", name: file.name, size: file.size });
      });
      await compare(stored, "");
    } catch (cause) {
      setTbUpload({
        state: "error",
        name: file.name,
        size: file.size,
        error: uploadMessage(cause),
      });
    }
  }

  async function compare(overrideReceipt?: UploadReceipt, overrideAsOf?: string) {
    const active = overrideReceipt ?? tbReceipt();
    if (!active || comparing()) return;
    const explicitDate = overrideAsOf !== undefined ? overrideAsOf : asOf();
    batch(() => {
      setComparing(true);
      setTbProblem("");
      setTieOut(null);
    });
    // What was chosen for the import goes with it, so that an account the book names differently is
    // compared with the account it was posted to.
    const map = mapOf().filter((pair) => pair.to !== undefined);
    const payload: ApplicationInputs["history.recordTieOut"] = {
      file: active.sha256,
      ...(explicitDate !== "" ? { asOf: explicitDate } : {}),
      ...(map.length > 0 ? { map } : {}),
    };
    try {
      let result: TieOutView;
      try {
        result = await client.write("history.recordTieOut", payload, TIEOUT_WORKFLOW);
      } catch (cause) {
        if (cause instanceof ApplicationRequestError && cause.code === "permission_denied") {
          client.discard(TIEOUT_WORKFLOW);
          result = await client.read("history.tieOut", payload);
        } else throw cause;
      }
      batch(() => {
        if (result.asOf) {
          setAsOf(result.asOf);
          if (compareYear() === null && /^\d{4}-/.test(result.asOf)) {
            setCompareYear(Number(result.asOf.slice(0, 4)));
          }
        }
        setTieOut(result);
        setMode("compare");
      });
      await status.reload();
    } catch (cause) {
      setTbProblem(messageOf(cause, "The comparison could not be made. Try again."));
    } finally {
      setComparing(false);
    }
  }

  function choose(label: string, value: string) {
    setChoices({ ...choices(), [label]: value });
    void read();
  }

  async function closeYear(fiscalYear: number) {
    if (closingYear() !== null) return;
    setClosingYear(fiscalYear);
    setCloseError("");
    try {
      const prepared = await client.write(
        "periods.yearEnd",
        { fiscalYear, reason: "Tied to prior-system trial balance" },
        CLOSE_WORKFLOW,
      );
      if (!prepared.valid) {
        const first = prepared.problems[0]?.message ?? prepared.diagnostics[0];
        setCloseError(first ?? `Fiscal year ${fiscalYear} could not be closed yet.`);
        return;
      }
      await client.write(
        "periods.commitYearEnd",
        { planId: prepared.planId, planHash: prepared.planHash },
        CLOSE_WORKFLOW,
      );
      await status.reload();
      if (mode() === "compare") backToYears();
    } catch (cause) {
      if (cause instanceof ApplicationRequestError && cause.code === "permission_denied")
        client.discard(CLOSE_WORKFLOW);
      setCloseError(messageOf(cause, `Fiscal year ${fiscalYear} could not be closed.`));
    } finally {
      setClosingYear(null);
    }
  }

  async function importAll() {
    const current = preview();
    if (!current || !receipt() || stage() === "importing" || !current.ready) return;
    batch(() => {
      setStopped("");
      setStage("importing");
      setProgress({ done: current.alreadyImported, total: current.entries });
    });
    try {
      for (;;) {
        const started = performance.now();
        let step: Awaited<ReturnType<typeof client.write<"history.import">>>;
        try {
          step = await client.write("history.import", { ...inputOf(), limit }, WORKFLOW);
        } catch (cause) {
          // More than the book's storage takes in one go: nothing was posted, so ask for half as many.
          if (
            cause instanceof ApplicationRequestError &&
            cause.code === "entry_too_large" &&
            limit > 1
          ) {
            ceiling = Math.max(1, limit >> 1);
            limit = ceiling;
            continue;
          }
          throw cause;
        }
        const took = performance.now() - started;
        setProgress({ done: step.importedTotal, total: step.total });
        if (step.failed) {
          setStopped(
            words.stopped(
              step.failed.key,
              formatDate(step.failed.date),
              formatFiguresInText(step.failed.message),
            ),
          );
          setStage("stopped");
          await read();
          return;
        }
        if (step.done) {
          const queuedTb = tbReceipt();
          batch(() => {
            setPreview(null);
            setReceipt(null);
            setChartNote("");
            setSetAside(step.setAside ?? 0);
            setUpload({ state: "idle", name: "", size: 0 });
            setStage("done");
            setMode(queuedTb ? "compare" : "overview");
          });
          await Promise.all([chart.reload(), status.reload()]);
          // If the user dropped a Trial Balance alongside the entries, verify it immediately.
          if (queuedTb) await compare(queuedTb, "");
          return;
        }
        if (step.imported === 0) throw new Error("The import made no progress.");
        // A call that was slow asks for fewer entries next time, and a quick one for more.
        limit =
          took > SLOW_MS
            ? Math.max(10, limit >> 1)
            : took < FAST_MS
              ? Math.min(ceiling, limit * 2)
              : limit;
      }
    } catch (cause) {
      if (cause instanceof ApplicationRequestError && cause.code === "permission_denied")
        client.discard(WORKFLOW);
      setStopped(
        cause instanceof ApplicationRequestError &&
          cause.uncertain &&
          cause.code !== "permission_denied"
          ? "The request did not get an answer. Import again to continue: nothing is posted twice."
          : messageOf(cause, "The import could not be completed. Try again."),
      );
      setStage("stopped");
      await read();
    }
  }

  // The other ways in, each by its page's own name. On the empty page the first two are buttons beside the menu.
  const overflowActions = (includeOtherWays: boolean) => [
    ...(includeOtherWays
      ? [
          {
            id: "opening",
            label: words.startFromDate,
            onSelect: () => goTo("/opening"),
          },
          {
            id: "import-xero",
            label: words.importXero,
            onSelect: () => goTo("/xero"),
          },
        ]
      : []),
    {
      id: "compare-xero",
      label: words.compareXero,
      onSelect: () => goTo("/tie-out"),
    },
    {
      id: "things-to-check",
      label: words.thingsToCheck,
      onSelect: () => goTo("/gaps"),
    },
  ];

  const view = (): HistoryPreviewView | null => preview();
  const isReviewing = () => mode() === "import" && view() !== null;
  const isLoadingOverview = () =>
    mode() === "overview" && status.value() === undefined && status.loading();
  const isEmptyOverview = () => mode() === "overview" && !isLoadingOverview() && !hasYears();
  const isYearsOverview = () => mode() === "overview" && hasYears();

  return (
    <section class="rt-stack rt-history-page" aria-labelledby="history-title">
      <Show when={isLoadingOverview()}>
        <PageHeader titleId="history-title" title={baseTitle()} />
        <PageSkeleton shape="table" label={words.loading} />
      </Show>

      <Show when={isEmptyOverview()}>
        <PageHeader
          titleId="history-title"
          title={baseTitle()}
          description={words.descriptionEmpty}
          actions={
            <div class="rt-history-head-actions">
              <AppLink {...buttonAttrs({ variant: "secondary" })} href="/opening">
                {words.startFromDate}
              </AppLink>
              <AppLink {...buttonAttrs({ variant: "secondary" })} href="/xero">
                {words.importXero}
              </AppLink>
              <RowMenu
                id="history-more-empty"
                label={words.moreOptions}
                actions={overflowActions(false)}
              />
            </div>
          }
        />
      </Show>

      <Show when={isYearsOverview()}>
        <PageHeader
          titleId="history-title"
          title={baseTitle()}
          description={words.descriptionYears}
          actions={
            <div class="rt-history-head-actions">
              <Button
                variant={allClosed() ? "secondary" : "primary"}
                label={words.ledger.importAnother}
                onClick={startImportAnother}
              />
              <RowMenu
                id="history-more-years"
                label={words.moreOptions}
                actions={overflowActions(true)}
              />
            </div>
          }
        />
      </Show>

      <Show when={mode() === "import"}>
        <PageHeader
          titleId="history-title"
          title={isReviewing() ? words.reviewTitle(singleReviewYear()) : words.importTitle}
          description={
            isReviewing()
              ? words.descriptionReview(upload().name, view()?.unmapped ?? 0)
              : words.descriptionEmpty
          }
          actions={
            <Show
              when={isReviewing()}
              fallback={
                <Show when={hasYears()}>
                  <Button variant="secondary" label={words.cancel} onClick={backToYears} />
                </Show>
              }
            >
              <Button
                variant="secondary"
                label={words.changeFile}
                disabled={stage() === "importing"}
                onClick={startImportAnother}
              />
            </Show>
          }
        />
      </Show>

      <Show when={mode() === "compare"}>
        <PageHeader
          titleId="history-title"
          title={
            compareYear() !== null
              ? words.compare.yearTitle(compareYear() as number)
              : words.compare.title
          }
          description={
            tbUpload().name
              ? [tbUpload().name, asOf() ? `As of ${formatDate(asOf())}` : null]
                  .filter(Boolean)
                  .join(", ")
              : undefined
          }
          actions={
            <Show when={hasYears()}>
              <Button
                variant="secondary"
                label={tieOut() ? words.compare.done : words.cancel}
                onClick={backToYears}
              />
            </Show>
          }
        />
      </Show>

      <Show when={chartNote()}>
        {(note) => (
          <Notice title={note()} tone="calm" role="status">
            <p>{words.chartLoadedDetail}</p>
          </Notice>
        )}
      </Show>

      <Show when={setAside() > 0 && !isReviewing()}>
        <HistorySetAside count={setAside()} href="/inbox?tab=excluded" link={AppLink} />
      </Show>

      {/* Empty overview OR choosing a file for import */}
      <Show when={isEmptyOverview() || (mode() === "import" && !isReviewing())}>
        <div class="rt-stack">
          <ImportFileDrop
            state={upload().state === "error" ? "error" : upload().state}
            fileName={upload().name || undefined}
            fileSize={upload().size || undefined}
            error={upload().error}
            disabled={stage() === "importing"}
            multiple
            copy={words.drop}
            onFile={(file) => void chooseFiles([file])}
            onFiles={(files) => void chooseFiles(files)}
          />
          <Show when={isEmptyOverview()}>
            <Details summary={words.exportHelp.summary} defaultOpen={false}>
              <ol class="rt-history-export-steps">
                <For each={words.exportHelp.steps}>{(step) => <li>{step}</li>}</For>
              </ol>
            </Details>
          </Show>
          <Show when={problem()}>
            <Notice title={problem()} tone="problem" role="alert" />
          </Show>
        </div>
      </Show>

      {/* Focused review state */}
      <Show when={mode() === "import" && view()}>
        {(shown) => (
          <div class="rt-stack">
            <Show when={tbUpload().name}>
              <p class="rt-hint" role="status">
                {words.tbQueued(tbUpload().name)}
              </p>
            </Show>
            <Show when={problem()}>
              <Notice title={problem()} tone="problem" role="alert" />
            </Show>
            <HistoryReview
              preview={shown()}
              options={options()}
              choices={choices()}
              onChoose={choose}
              dateOrder={
                shown().dateOrderAssumed || order() !== "auto"
                  ? {
                      value: order() === "dmy" ? "dmy" : "mdy",
                      onChange: (value) => {
                        setOrder(value);
                        void read();
                      },
                    }
                  : undefined
              }
              stage={stage()}
              progress={progress()}
              stopped={stopped() || undefined}
              onImport={() => void importAll()}
              onCancel={hasYears() ? backToYears : startImportAnother}
            />
          </div>
        )}
      </Show>

      {/* Persistent Years ledger + quiet handoff strip */}
      <Show when={isYearsOverview()}>
        <HistoryYears
          years={years()}
          closingYear={closingYear()}
          closeError={closeError() || undefined}
          onCloseYear={(year) => void closeYear(year)}
          onCheckYear={(year) => openYearCheck(year)}
        />
        <HistoryHandoff
          lastEntryDate={lastEntryDate()}
          primary={allClosed()}
          bankHref={bankHref()}
          rampHref={capabilities().rampApp ? "/settings/ramp" : undefined}
          bankConnected={connections.value()?.banks ?? false}
          stripeConnected={connections.value()?.stripe ?? false}
          rampConnected={connections.value()?.ramp ?? false}
          link={link}
        />
      </Show>

      {/* Focused Trial Balance verification for a year */}
      <Show when={mode() === "compare"}>
        <Show when={closeError()}>
          {(message) => <Notice title={message()} tone="problem" role="alert" />}
        </Show>
        <HistoryCompare
          fiscalYear={compareYear()}
          hideTitle
          state={tbUpload().state}
          fileName={tbUpload().name || undefined}
          fileSize={tbUpload().size || undefined}
          uploadError={tbUpload().error}
          onFile={(file) => void chooseTrialBalance(file)}
          date={asOf()}
          onDate={setAsOf}
          problem={tbProblem() || undefined}
          busy={comparing() || stage() === "importing"}
          ready={tbReceipt() !== null}
          onCompare={() => void compare()}
          onReset={() => {
            batch(() => {
              setTbReceipt(null);
              setTbUpload({ state: "idle", name: "", size: 0 });
              setTieOut(null);
              setTbProblem("");
              setAsOf("");
            });
          }}
          onCloseYear={(year) => void closeYear(year)}
          closingYear={closingYear()}
          yearClosed={compareYearClosed()}
          result={tieOut()}
          link={link}
          accountHref={compareLedger}
        />
      </Show>
    </section>
  );
}
