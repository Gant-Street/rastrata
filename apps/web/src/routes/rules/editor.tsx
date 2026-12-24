import type { RuleRecord } from "@rastrata/application/client-contracts";
import { parseMoney } from "@rastrata/application/money";
import {
  blankRuleDraft,
  Button,
  buttonAttrs,
  formatTransactionDescription,
  Notice,
  PageHeader,
  PageSkeleton,
  RULE_PROVIDERS,
  RuleDeleteDialog,
  type RuleDraft,
  RuleForm,
  RuleHistory,
  RulePreview,
  type RulePreviewData,
  type RuleRevisionRow,
  ruleNotes,
  rulesWords as words,
  RuleTryLine,
  type RuleTryResult,
  Tabs,
} from "@rastrata/ui";
import { useParams } from "@tanstack/solid-router";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
} from "solid-js";
import { AppLink, useGoTo } from "../../app-link";
import { BrowserApplicationClient } from "../../application-client";
import { capabilities } from "../../capabilities.ts";
import type { ChartView } from "./chart.ts";
import {
  draftOf,
  errorsOf,
  firstNarration,
  inputOf,
  isStructural,
  previewOf,
  problemsOf,
  revisionsOf,
  ruleOf,
  splitLeft,
  splitPreview,
  suggestedName,
  summaryOf,
  tryOf,
} from "./draft.ts";
import { createLoader } from "../../loader.ts";
import { codeOf, isUncertain, loadChart, messageOf, peekChart, retained } from "./retained.ts";

const DAY_CHOICES = [30, 90, 180, 365] as const;
const PAUSE = 350;

type Banner = { title: string; tone: "info" | "review" | "calm"; paragraphs: readonly string[] };
type Start = {
  draft: RuleDraft;
  revision: number | null;
  status: "active" | "deleted";
  history: RuleRevisionRow[];
  banner?: Banner;
};

/** A stored rule as the editor holds it. A deleted rule decides nothing, so its switch shows off. */
const storedDraft = (rule: RuleRecord): RuleDraft =>
  rule.status === "deleted" ? { ...draftOf(rule), enabled: false } : draftOf(rule);

/** What the editor starts from: the stored rule when editing; a draft made from an Inbox line when
 * it was opened with `?item=`; otherwise a blank rule. A line that cannot be read, or cannot be
 * generalised, starts a blank rule and says so. Nothing is saved by starting. */
async function begin(
  client: BrowserApplicationClient,
  ruleId: string | undefined,
  itemId: string | null,
): Promise<Start> {
  if (ruleId) {
    const detail = await client.read("rules.get", { ruleId });
    return {
      draft: storedDraft(detail.rule),
      revision: detail.rule.revision,
      status: detail.rule.status,
      history: revisionsOf(detail.history),
      ...(detail.rule.status === "deleted"
        ? {
            banner: {
              title: words.deletedTitle,
              tone: "calm" as const,
              paragraphs: [words.deletedBody],
            },
          }
        : {}),
    };
  }
  const blank = { draft: blankRuleDraft(), revision: null, status: "active" as const, history: [] };
  if (!itemId) return blank;
  try {
    const found = await client.read("inbox.get", { itemId });
    const line = found.item.line;
    const bank = found.item.ledgerAccountId;
    // A line that has already been categorized tells which account to book to.
    const booked = (found.item.decision?.legs ?? []).filter((leg) => leg.accountId !== bank);
    const [only] = booked;
    const suggestion = await client.read("rules.suggest", {
      description: line.description,
      amount: line.amount,
      ...(line.counterparty ? { counterparty: line.counterparty } : {}),
      ...(bank ? { accountId: bank } : {}),
      ...(booked.length === 1 && only ? { categoryAccountId: only.accountId } : {}),
    });
    return {
      ...blank,
      draft: suggestion.rule ? draftOf(suggestion.rule) : blank.draft,
      banner: {
        title: words.fromItemTitle,
        tone: "info",
        paragraphs: [
          words.fromItemBody(formatTransactionDescription(line.description)),
          ...ruleNotes(suggestion.notes),
        ],
      },
    };
  } catch {
    return {
      ...blank,
      banner: {
        title: words.fromItemFailedTitle,
        tone: "review",
        paragraphs: [words.fromItemFailed],
      },
    };
  }
}

/** The way back to the rules, in the head of every state of the editor: nobody has to scroll to the foot of a
 * long or read-only rule to leave it. */
function BackToRules() {
  return (
    <AppLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href="/rules">
      {words.title}
    </AppLink>
  );
}

export function NewRulePage() {
  return <Editor />;
}

export function EditRulePage() {
  // The router's types know only the core routes; this lane's path carries one parameter.
  const params = useParams({ strict: false }) as () => { ruleId?: string };
  return (
    <Show when={params().ruleId} keyed>
      {(ruleId) => <Editor ruleId={ruleId} />}
    </Show>
  );
}

function Editor(props: { ruleId?: string }) {
  const client = new BrowserApplicationClient(window.localStorage);
  const itemId = new URLSearchParams(window.location.search).get("item");
  const chart = createLoader(() => loadChart(client), { peek: () => peekChart(client) });
  const start = createLoader(() => begin(client, props.ruleId, itemId), {
    peek: () => {
      if (!props.ruleId && !itemId) {
        return { draft: blankRuleDraft(), revision: null, status: "active" as const, history: [] };
      }
      if (props.ruleId) {
        const cached = client.peek?.("rules.get", { ruleId: props.ruleId });
        if (cached) {
          return {
            draft: storedDraft(cached.rule),
            revision: cached.rule.revision,
            status: cached.rule.status,
            history: revisionsOf(cached.history),
            ...(cached.rule.status === "deleted"
              ? {
                  banner: {
                    title: words.deletedTitle,
                    tone: "calm" as const,
                    paragraphs: [words.deletedBody],
                  },
                }
              : {}),
          };
        }
      }
      return undefined;
    },
  });
  // The page has a title whatever state it is in: while it opens, when it could not be opened, and
  // once the form is there (which has its own).
  const title = () => (props.ruleId ? words.editorEditTitle : words.editorNewTitle);
  return (
    <section class="rt-rules-page">
      <Show
        when={!chart.error() && !start.error()}
        fallback={
          <>
            <PageHeader title={title()} actions={<BackToRules />} />
            <Notice
              title={start.error() ? words.ruleFailedTitle : words.listFailedTitle}
              tone="error"
              role="alert"
            >
              <Show when={start.error()}>
                <p>{words.ruleFailedBody}</p>
              </Show>
              <Button
                variant="secondary"
                label={words.retry}
                onClick={() => {
                  void chart.reload();
                  void start.reload();
                }}
              />
            </Notice>
          </>
        }
      >
        <Show
          when={chart.value() && start.value()}
          fallback={
            <>
              <PageHeader title={title()} actions={<BackToRules />} />
              <PageSkeleton shape="form" label={words.loadingRule} />
            </>
          }
        >
          <Show when={start.value()} keyed>
            {(initial) => (
              <EditorForm
                client={client}
                chart={chart.value() as ChartView}
                start={initial}
                ruleId={props.ruleId}
                onReload={() => void start.reload()}
              />
            )}
          </Show>
        </Show>
      </Show>
    </section>
  );
}

function EditorForm(props: {
  client: BrowserApplicationClient;
  chart: ChartView;
  start: Start;
  ruleId: string | undefined;
  onReload: () => void;
}) {
  const client = props.client;
  const chart = props.chart;
  const goTo = useGoTo();
  const [draft, setDraft] = createSignal(props.start.draft);
  // A new rule is named from what it does until the person types a name of their own (or one came with it).
  const [named, setNamed] = createSignal(
    props.ruleId !== undefined || props.start.draft.name.trim() !== "",
  );
  const changeDraft = (next: RuleDraft) => {
    if (next.name !== draft().name) setNamed(next.name.trim() !== "");
    setDraft(next);
  };
  createEffect(() => {
    if (named()) return;
    const name = suggestedName(draft(), chart);
    if (name !== untrack(draft).name) setDraft((current) => ({ ...current, name }));
  });
  const [attempted, setAttempted] = createSignal(false);
  const [attempt, setAttempt] = createSignal(0);
  const [saving, setSaving] = createSignal(false);
  const [failure, setFailure] = createSignal<{ conflict: boolean; message: string } | null>(null);
  const [days, setDays] = createSignal<number>(90);
  const [splitAmount, setSplitAmount] = createSignal("120.00");
  const [tryValues, setTryValues] = createSignal({
    description: "",
    counterparty: "",
    amount: "",
    accountId: "",
  });
  const [tryResult, setTryResult] = createSignal<RuleTryResult | null>(null);
  const [tryProblem, setTryProblem] = createSignal<string | undefined>();
  const [tryErrors, setTryErrors] = createSignal<{ description?: string; amount?: string }>({});
  const [trying, setTrying] = createSignal(false);
  const [confirming, setConfirming] = createSignal(false);
  const [deleting, setDeleting] = createSignal(false);
  const [deleteError, setDeleteError] = createSignal<string | undefined>();
  const workflow = props.ruleId ? `rules:update:${props.ruleId}` : "rules:create";
  const change = retained(client, workflow);
  const removal = retained(client, `rules:delete:${props.ruleId ?? ""}`);
  const retired = props.start.status === "deleted";
  let page: HTMLDivElement | undefined;

  onMount(() => {
    change.sync();
    if (props.ruleId) removal.sync();
    page?.querySelector<HTMLElement>("h1")?.focus();
  });

  // ---- What is wrong, and what is shown of it ------------------------------------------------------

  // A saved rule may keep the account conditions it was saved with, as they were; a new one has none.
  const kept = props.ruleId !== undefined ? ruleOf(props.start.draft) : null;
  const problems = createMemo(() => problemsOf(draft(), chart, kept));
  // Problems appear once a save has been tried, and then follow the draft as it is fixed.
  const shown = createMemo(() => (attempted() ? problems() : []));
  const errors = createMemo(() => errorsOf(shown()));
  const summary = createMemo(() => summaryOf(shown()));
  // A split part with no account yet cannot be sent: the service wants an account on every part.
  const unsendable = createMemo(
    () => draft().action.kind === "split" && draft().action.parts.some((part) => !part.accountId),
  );
  const blocked = createMemo(() => problems().some(isStructural) || unsendable());

  // ---- The live check -----------------------------------------------------------------------------------

  type Check = { key: string; rule: ReturnType<typeof inputOf>; windowDays: number };
  const [settled, setSettled] = createSignal<Check | null>(null);
  const wanted = createMemo((): Check | null => {
    if (blocked()) return null;
    const rule = inputOf(draft(), words.untitled);
    const windowDays = days();
    return { key: JSON.stringify([rule, props.ruleId ?? null, windowDays]), rule, windowDays };
  });
  // The check waits until typing pauses, then asks once.
  createEffect(() => {
    const next = wanted();
    if (!next) {
      setSettled(null);
      return;
    }
    const timer = setTimeout(() => setSettled(next), PAUSE);
    onCleanup(() => clearTimeout(timer));
  });
  // The check is held in plain signals, not a resource: a resource read while it loads suspends the
  // router's boundary, which would detach the form and drop the focus of the person typing.
  const [preview, setPreview] = createSignal<RulePreviewData | null>(null);
  const [checking, setChecking] = createSignal(false);
  const [checkFailure, setCheckFailure] = createSignal<unknown>(undefined);
  const [asking, setAsking] = createSignal(0);
  let asked = 0;
  createEffect(() => {
    const check = settled();
    asking();
    if (!check) return;
    asked += 1;
    const mine = asked;
    setChecking(true);
    setCheckFailure(() => undefined);
    void client
      .read("rules.test", {
        rule: check.rule,
        ...(props.ruleId ? { ruleId: props.ruleId } : {}),
        days: check.windowDays,
        samples: 5,
      })
      .then(
        (result) => {
          if (mine !== asked) return;
          setPreview(() => previewOf(result, chart));
          setChecking(false);
        },
        (cause) => {
          if (mine !== asked) return;
          setCheckFailure(() => cause);
          setChecking(false);
        },
      );
  });
  onCleanup(() => {
    asked = Number.MAX_SAFE_INTEGER;
  });
  // A draft the service cannot read at all is one that is not finished, not one that failed. Until a save has
  // marked its fields it is said as not yet filled in, since nothing on the form is marked to fix.
  const previewState = () =>
    blocked() || codeOf(checkFailure()) === "invalid_input"
      ? attempted()
        ? "incomplete"
        : "idle"
      : checkFailure()
        ? "error"
        : wanted()?.key !== settled()?.key || checking()
          ? "loading"
          : "ready";
  const narrationExample = createMemo(() =>
    draft().action.kind === "exclude" ? undefined : firstNarration(preview()),
  );

  // ---- Try a line -------------------------------------------------------------------------------------------

  async function tryLine() {
    const values = tryValues();
    setTryResult(null);
    setTryProblem(undefined);
    const description = values.description.trim();
    const amount = values.amount.trim();
    const mistakes: { description?: string; amount?: string } = {};
    if (description === "") mistakes.description = words.tryNeedsDescription;
    try {
      parseMoney(amount);
    } catch {
      mistakes.amount = words.tryNeedsAmount;
    }
    setTryErrors(mistakes);
    if (mistakes.description || mistakes.amount) return;
    // The conditions are all a test needs: with no category chosen yet it says whether they catch the line.
    if (blocked()) {
      setTryProblem(problems().some(isStructural) ? words.tryNeedsRule : words.tryNeedsParts);
      return;
    }
    setTrying(true);
    try {
      const result = await client.read("rules.test", {
        rule: inputOf(draft(), words.untitled),
        ...(props.ruleId ? { ruleId: props.ruleId } : {}),
        days: 1,
        samples: 0,
        lines: [
          {
            description,
            amount,
            ...(values.counterparty.trim() ? { counterparty: values.counterparty.trim() } : {}),
            ...(values.accountId ? { accountId: values.accountId } : {}),
          },
        ],
      });
      const [line] = result.lines;
      setTryResult(line ? tryOf(line, chart) : null);
    } catch (cause) {
      setTryProblem(messageOf(cause, words.tryFailed));
    } finally {
      setTrying(false);
    }
  }

  // ---- Saving, and deleting --------------------------------------------------------------------------------

  const leave = (record: RuleRecord) => goTo(`/rules?saved=${encodeURIComponent(record.id)}`);

  function report(cause: unknown) {
    if (isUncertain(cause)) return;
    setFailure({
      conflict: codeOf(cause) === "rule_revision_conflict",
      message: messageOf(cause, words.failed),
    });
  }

  async function save() {
    setAttempted(true);
    setAttempt((count) => count + 1);
    setFailure(null);
    if (problems().length > 0) return;
    setSaving(true);
    try {
      const rule = inputOf(draft());
      leave(
        props.ruleId
          ? await client.write(
              "rules.update",
              {
                ruleId: props.ruleId,
                expectedRevision: props.start.revision ?? 0,
                rule,
              },
              workflow,
            )
          : await client.write("rules.create", { rule }, workflow),
      );
    } catch (cause) {
      report(cause);
    } finally {
      change.sync();
      setSaving(false);
    }
  }

  async function resume() {
    setSaving(true);
    setFailure(null);
    try {
      const done = await client.resume(workflow);
      if (done.name === "rules.create" || done.name === "rules.update") leave(done.data);
    } catch (cause) {
      report(cause);
    } finally {
      change.sync();
      setSaving(false);
    }
  }

  async function remove(reason: string) {
    if (!props.ruleId) return;
    setDeleting(true);
    setDeleteError(undefined);
    try {
      await client.write(
        "rules.delete",
        {
          ruleId: props.ruleId,
          expectedRevision: props.start.revision ?? 0,
          ...(reason ? { reason } : {}),
        },
        `rules:delete:${props.ruleId}`,
      );
      goTo("/rules");
    } catch (cause) {
      if (isUncertain(cause)) setConfirming(false);
      else setDeleteError(messageOf(cause, words.deleteFailedTitle));
    } finally {
      removal.sync();
      setDeleting(false);
    }
  }

  async function resumeRemoval() {
    if (!props.ruleId) return;
    setDeleting(true);
    setFailure(null);
    try {
      const done = await client.resume(`rules:delete:${props.ruleId}`);
      if (done.name === "rules.delete") goTo("/rules");
    } catch (cause) {
      report(cause);
    } finally {
      removal.sync();
      setDeleting(false);
    }
  }

  // ---- The page --------------------------------------------------------------------------------------------------

  const hasUncertain = () =>
    Boolean(change.pending() || change.broken() || removal.pending() || removal.broken());

  const banner = (
    <>
      <Show when={props.start.banner}>
        {(note) => (
          <Notice title={note().title} tone={note().tone} role="status">
            <For each={note().paragraphs}>{(text) => <p>{text}</p>}</For>
          </Notice>
        )}
      </Show>
      <Show when={hasUncertain()}>
        <Notice title={words.uncertainTitle} tone="review" role="status">
          <p>{change.broken() ?? removal.broken() ?? words.uncertainBody}</p>
          <Show
            when={!change.broken() && change.pending()}
            fallback={
              <Show when={!removal.broken() && removal.pending()}>
                <Button
                  label={words.resume}
                  pending={deleting()}
                  onClick={() => void resumeRemoval()}
                />
              </Show>
            }
          >
            <Button label={words.resume} pending={saving()} onClick={() => void resume()} />
          </Show>
        </Notice>
      </Show>
      <Show when={!hasUncertain() ? failure() : null}>
        {(problem) => (
          <Notice
            title={problem().conflict ? words.conflictTitle : words.failed}
            tone="error"
            role="alert"
          >
            <p>{problem().message}</p>
            <Show when={problem().conflict}>
              <p>{words.conflictBody}</p>
              <Button
                variant="secondary"
                label={words.conflictLoad}
                onClick={() => props.onReload()}
              />
            </Show>
          </Notice>
        )}
      </Show>
    </>
  );

  return (
    <div ref={page}>
      <RuleForm
        mode={props.ruleId ? "edit" : "new"}
        {...(retired && draft().name.trim() ? { title: draft().name } : {})}
        draft={draft()}
        onChange={changeDraft}
        errors={errors()}
        summary={summary()}
        attempt={attempt()}
        accounts={chart.withCurrent(chart.bookable, [
          draft().action.accountId,
          ...draft().action.parts.map((part) => part.accountId),
        ])}
        transferAccounts={chart.withCurrent(chart.own, [draft().action.accountId])}
        lineAccounts={chart.withCurrent(chart.own, [
          ...draft().accountIds,
          ...[...draft().conditions, ...draft().groups.flatMap((group) => group.conditions)]
            .filter((condition) => condition.field === "account")
            .map((condition) => condition.value),
        ])}
        providers={capabilities().connections ? [...RULE_PROVIDERS, "simplefin"] : RULE_PROVIDERS}
        split={{
          amount: splitAmount(),
          onAmount: setSplitAmount,
          // The example says nothing of a split the form already says is wrong under its parts.
          preview: errors()["action.allocations"]
            ? null
            : splitPreview(draft(), splitAmount(), chart),
          left: splitLeft(draft()),
        }}
        narrationExample={narrationExample()}
        banner={banner}
        saving={saving()}
        locked={retired}
        cancelHref="/rules"
        onSubmit={() => void save()}
        onDelete={props.ruleId && !retired ? () => setConfirming(true) : undefined}
        headerActions={
          <AppLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href="/rules">
            {words.rulesLink}
          </AppLink>
        }
        catches={(() => {
          const found = previewState() === "ready" ? preview() : null;
          return found
            ? words.previewCatches(found.inbox.matched, found.history.matched, found.days)
            : undefined;
        })()}
        aside={
          retired ? undefined : (
            <Tabs
              label={words.asideTabs}
              items={[
                {
                  value: "matches",
                  label: words.matchesTab,
                  content: (
                    <RulePreview
                      state={previewState()}
                      data={preview()}
                      days={days()}
                      dayChoices={DAY_CHOICES}
                      onDays={setDays}
                      onRetry={() => setAsking((count) => count + 1)}
                    />
                  ),
                },
                {
                  value: "try",
                  label: words.tryTab,
                  content: (
                    <RuleTryLine
                      values={tryValues()}
                      onChange={(values) => {
                        setTryValues(values);
                        setTryErrors({});
                      }}
                      accounts={chart.own}
                      onRun={() => void tryLine()}
                      pending={trying()}
                      problem={tryProblem()}
                      errors={tryErrors()}
                      result={tryResult()}
                    />
                  ),
                },
              ]}
            />
          )
        }
      />
      <Show when={props.ruleId && props.start.history.length > 0}>
        <RuleHistory revisions={props.start.history} />
      </Show>
      <RuleDeleteDialog
        open={confirming()}
        onOpenChange={setConfirming}
        name={draft().name}
        pending={deleting()}
        error={deleteError()}
        onConfirm={(reason) => void remove(reason)}
      />
    </div>
  );
}
