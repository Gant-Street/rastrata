import {
  accountingWords,
  Button,
  buttonAttrs,
  DateValue,
  EntryHistory,
  EntryMadeBy,
  EntryNotes,
  type EntryAttachmentKind,
  type EntryNotesPatch,
  type EntryNotesValue,
  type EntryTaxTag,
  formatInstant,
  transactionName,
  isZeroMoney,
  listAccountLabel,
  madeByKnown,
  Money,
  moneySum,
  Notice,
  PageHeader,
  PageSkeleton,
  plainNarration,
  scrollEdges,
  useToast,
  useUi,
} from "@rastrata/ui";
import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import { useParams, useRouter } from "@tanstack/solid-router";
import { createMemo, createSignal, For, Show } from "solid-js";
import { AppLink, goTo } from "../app-link";
import { BrowserApplicationClient } from "../application-client";
import { createKeyedLoader, createLoader } from "../loader";
import { createReverseController } from "./reverse";
import { ReversalWaiting, ReverseEntryDialog } from "./reverse-dialog";
import { describeFailure, Failure } from "./reports/failure";
import { spreadHref } from "./spread-link";
import { loadEvidenceFile } from "./evidence";
import { uploadEvidence } from "./statements/upload";

type Correction = NonNullable<ApplicationOutputs["journal.get"]["correction"]>;

/** The screens an entry is opened from, and what the way back to each is called. The list of transactions is
 * not one of them: Transactions, marked in the bar, is the way back to it (ruling of 2026-11-18). */
const BACK_LABELS: readonly (readonly [RegExp, string])[] = [
  [/^\/journal\//, "Back to transaction"],
  [/^\/ledger(\?|$)/, "Back to account"],
  [/^\/reports\/payees(\?|$)/, "Back to payees"],
  [/^\/reports(\/|\?|$)/, "Back to report"],
  [/^\/tax(\?|$)/, "Back to tax"],
  [/^\/reconcile(\/|\?|$)/, "Back to reconciliation"],
  [/^\/changes(\?|$)/, "Back to activity"],
];

/** Where the way back from an entry leads, and what it is called. `back` in the address is data: only a path
 * of this app's that an entry is opened from is taken (never another site, `//`, a backslash or a space);
 * anything else, or nothing, has no way back of its own: the bar is the way back. */
export function journalBack(value: string | null): { href: string; label: string } | undefined {
  if (value === null || value.includes("//") || /[\s\\#]/.test(value)) return undefined;
  for (const [pattern, label] of BACK_LABELS)
    if (pattern.test(value)) return { href: value, label };
  return undefined;
}

export function JournalDetailPage() {
  const ui = useUi();
  const toast = useToast();
  const w = accountingWords.entry;
  const params = useParams({ strict: false });
  const router = useRouter();
  const scope = new URLSearchParams(window.location.search);
  const client = new BrowserApplicationClient(window.localStorage);
  // A pinned revision only when the address names one (the list pins the revision it was read at). A
  // report's population (its as-of date and fingerprint, and the start of its range when that was not the
  // fiscal year's first day) verifies that this entry belongs to the figures the reader came from.
  const [pinned, setPinned] = createSignal<string | undefined>(scope.get("revision") ?? undefined);
  const reportScoped = Boolean(scope.get("asOf") && scope.get("population"));
  const back = journalBack(scope.get("back"));
  const detailQuery = () => {
    const query = new URLSearchParams();
    const revision = pinned();
    if (revision) query.set("revision", revision);
    for (const key of ["asOf", "population", "reportFrom"])
      if (scope.get(key)) query.set(key, scope.get(key) as string);
    return query;
  };
  const entryInput = (id: string) => ({
    journalId: id,
    ...(pinned() ? { revision: pinned() as string } : {}),
    ...(reportScoped
      ? {
          asOf: scope.get("asOf") as string,
          populationHash: scope.get("population") as string,
          ...(scope.get("reportFrom") ? { reportFrom: scope.get("reportFrom") as string } : {}),
        }
      : {}),
  });
  // A loader, not a resource: a read never suspends the page (see loader.ts).
  const entry = createKeyedLoader(
    () => params().entryId,
    (id) => client.read("journal.get", entryInput(id)),
    { peek: (id) => client.peek?.("journal.get", entryInput(id)) },
  );
  /** The entry the address names, and never another one that was read before it. */
  const named = () => {
    const value = entry.value();
    return value && value.id === params().entryId ? value : undefined;
  };
  const book = createLoader(() => client.read("book.get", {}), {
    peek: () => client.peek?.("book.get", {}),
  });
  const payees = createLoader(() => client.read("payees.list", { page: 1, pageSize: 200 }), {
    peek: () => client.peek?.("payees.list", { page: 1, pageSize: 200 }),
  });
  const periods = createLoader(() => client.read("periods.list", {}), {
    peek: () => client.peek?.("periods.list", {}),
  });
  const entryNumber = (sequence: string) => ui.messages.register.entryNumber(sequence);
  const canAnnotate = () => Boolean(book.value()?.permissions?.includes("draft")) && !reportScoped;
  const payeeOptions = createMemo(() =>
    (payees.value()?.payees ?? []).map((p) => ({ id: p.id, name: p.name })),
  );
  const notesValue = createMemo<EntryNotesValue>(() => {
    const current = named();
    const ann = current?.annotation;
    return {
      workpaper: ann?.workpaper ?? current?.workpaper ?? null,
      externalRef: ann?.externalRef ?? null,
      payeeId: ann?.payeeId ?? null,
      taxTag: (ann?.taxTag ?? null) as EntryTaxTag | null,
      businessPct: ann?.businessPct ?? null,
      attachments: (ann?.attachments ?? []).map((att) => ({
        sha256: att.sha256,
        kind: att.kind as EntryAttachmentKind,
        filename: att.filename,
        mediaType: att.mediaType,
        size: att.size,
        summary: att.summary,
        attachedAt: att.attachedAt,
      })),
    };
  });
  const saveNotes = async (journalId: string, patch: EntryNotesPatch) => {
    const current = notesValue();
    const payload: Record<string, unknown> = { journalId };
    if (patch.workpaper !== current.workpaper) payload.workpaper = patch.workpaper;
    if (patch.externalRef !== current.externalRef) payload.externalRef = patch.externalRef;
    if (patch.payeeId !== current.payeeId) payload.payeeId = patch.payeeId;
    if (patch.taxTag !== current.taxTag) payload.taxTag = patch.taxTag;
    if (patch.businessPct !== current.businessPct) payload.businessPct = patch.businessPct;
    if (patch.newAttachments.length > 0) {
      payload.attachments = patch.newAttachments.map((att) => ({
        sha256: att.sha256,
        kind: att.kind,
        ...(att.filename ? { filename: att.filename } : {}),
      }));
    }
    await client.write(
      "entries.annotate",
      payload as Parameters<typeof client.write<"entries.annotate">>[1],
      `entry:annotate:${journalId}`,
    );
    await entry.reload();
    toast.show({ message: "Notes and receipts saved." });
  };

  /** What the reversal dialog says of this entry. */
  const target = () => {
    const current = named();
    return current
      ? {
          id: current.id,
          label: entryNumber(current.postingSequence),
          description: transactionName(current.narration, current.name),
          date: current.date,
          amount: moneySum(current.lines.map((line) => line.debit)),
        }
      : undefined;
  };
  const reverse = createReverseController({
    periods: periods.value,
    lookup: (journalId) => {
      const current = target();
      return current && current.id === journalId ? current : undefined;
    },
    onReversed: async () => {
      // The page was read at an earlier revision. From here it follows the book, so it can show the
      // reversal that was just posted.
      if (pinned()) {
        setPinned(undefined);
        const url = new URL(window.location.href);
        url.searchParams.delete("revision");
        window.history.replaceState(window.history.state, "", url);
      }
      await Promise.all([entry.reload(), periods.reload()]);
      toast.show({ message: w.reversedToast });
    },
  });
  /** What the entry was, in a person's words: the page's title, as it is the drawer's. */
  const described = () => {
    const current = named();
    return current
      ? transactionName(
          plainNarration(
            current.narration,
            current.id,
            current.correction ? [current.correction as Correction] : [],
            entryNumber,
          ),
          current.name,
        )
      : "";
  };
  /** What can be spread over months, as from the drawer: what journal.get offers, to someone who may post. */
  const spreadable = () =>
    !reportScoped && book.value()?.permissions?.includes("post") ? named()?.spread : undefined;
  /** A reversal is of an entry no reversal has linked, seen as the book stands now: a page pinned to an
   * older revision (a report's, or the list's as it was read) does not know of a reversal made since. */
  const reversible = () => {
    const current = named();
    const head = periods.value()?.bookRevision;
    return (
      current !== undefined &&
      head !== undefined &&
      !reportScoped &&
      current.correction === null &&
      current.viewedAtRevision === head
    );
  };

  return (
    <section class="app-journal-detail rt-acct-page" aria-labelledby="entry-title">
      {/* One head wherever an entry opens: what it was as the title, its number and date under it, and the
          same actions as the drawer beside the list. */}
      <PageHeader
        titleId="entry-title"
        title={
          named() ? described() || entryNumber(named()?.postingSequence ?? "") : w.titleWhileLoading
        }
        actions={
          <>
            <Show when={back}>
              {(way) => (
                <AppLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href={way().href}>
                  {way().label}
                </AppLink>
              )}
            </Show>
            <Show when={spreadable()}>
              {(spread) => (
                <Button
                  variant="secondary"
                  size="sm"
                  label={w.spread}
                  onClick={() => {
                    const current = named();
                    if (current) goTo(router, spreadHref(current, spread(), described()));
                  }}
                />
              )}
            </Show>
            <Show when={reversible()}>
              <Button
                id="reverse-entry"
                variant="secondary"
                size="sm"
                label={w.reverse}
                onClick={() => {
                  const found = target();
                  if (found) reverse.begin(found);
                }}
              />
            </Show>
          </>
        }
      />
      <ReversalWaiting controller={reverse} />
      <Show
        when={!(named() === undefined && entry.loading())}
        fallback={<PageSkeleton shape="statement" label={w.loading} />}
      >
        <Show
          when={entry.error() === undefined}
          fallback={
            // A report that is older than the book, a calendar and a missing book have states of their
            // own; any other failure is this entry not opening.
            <Show
              when={describeFailure(entry.error()).state === "failed"}
              fallback={<Failure error={entry.error()} retry={() => void entry.reload()} />}
            >
              <Notice title={w.failedTitle} tone="problem" role="alert">
                <Show when={describeFailure(entry.error()).detail}>
                  {(detail) => <p>{detail()}</p>}
                </Show>
                <p>{w.failedBody}</p>
                <Button variant="secondary" label={w.retry} onClick={() => void entry.reload()} />
              </Notice>
            </Show>
          }
        >
          <Show
            when={named()}
            fallback={
              <Notice title={w.noBookTitle}>
                <p>{w.noBookBody}</p>
              </Notice>
            }
          >
            {(current) => (
              <>
                <p class="entry-facts-row">
                  <span>{entryNumber(current().postingSequence)}</span>
                  <span>
                    <DateValue value={current().date} />
                  </span>
                  {/* The currency is said only when it is not the one nearly every book keeps. */}
                  <Show when={current().currency !== "USD"}>
                    <span>
                      <bdi>{current().currency}</bdi>
                    </span>
                  </Show>
                  {/* When the books recorded who posted it, the line under this one says it and when; an
                      entry posted before makers were recorded says when it was recorded, as it always has. */}
                  <Show when={!madeByKnown(current())}>
                    <span>
                      {w.recorded} {formatInstant(current().recordedAt)}
                    </span>
                  </Show>
                </p>
                <EntryMadeBy
                  block
                  class="entry-made-by"
                  postedBy={current().postedBy}
                  postedAt={current().postedAt}
                  approvedBy={current().approvedBy}
                  caller={current().caller}
                />
                <ReverseEntryDialog
                  controller={reverse}
                  client={client}
                  returnFocus={() => document.getElementById("reverse-entry")}
                />
                <Show when={current().correction}>
                  {(link) => {
                    const reversedBy = () => link().originalJournalId === current().id;
                    const otherId = () =>
                      reversedBy() ? link().correctionJournalId : link().originalJournalId;
                    const otherNumber = () =>
                      reversedBy()
                        ? link().correctionPostingSequence
                        : link().originalPostingSequence;
                    return (
                      <p class="entry-correction">
                        {reversedBy() ? `${w.reversedBy} ` : `${w.reversal} `}
                        <AppLink
                          href={`/journal/${encodeURIComponent(otherId())}?${detailQuery().toString()}`}
                        >
                          {otherNumber() ? entryNumber(otherNumber() as string) : w.otherEntry}
                        </AppLink>
                      </p>
                    );
                  }}
                </Show>
                <section
                  class="report-scroll rt-table-scroll"
                  tabindex="0"
                  aria-label={w.linesLabel}
                  ref={scrollEdges}
                >
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">{w.columnAccount}</th>
                        <th scope="col">{w.columnDebit}</th>
                        <th scope="col">{w.columnCredit}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={current().lines}>
                        {(line) => (
                          <tr>
                            <th scope="row">
                              <bdi>
                                {listAccountLabel(line.name ?? "Unavailable account", line.code)}
                              </bdi>
                              <Show when={line.description}>
                                {(said) => (
                                  <span class="rt-line-note">
                                    <bdi>{said()}</bdi>
                                  </span>
                                )}
                              </Show>
                            </th>
                            <td>
                              <Show when={!isZeroMoney(line.debit)}>
                                <Money value={line.debit} />
                              </Show>
                            </td>
                            <td>
                              <Show when={!isZeroMoney(line.credit)}>
                                <Money value={line.credit} />
                              </Show>
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row">{w.total}</th>
                        <td>
                          <Money value={moneySum(current().lines.map((line) => line.debit))} />
                        </td>
                        <td>
                          <Money value={moneySum(current().lines.map((line) => line.credit))} />
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </section>
                <EntryNotes
                  entryId={current().id}
                  value={notesValue()}
                  payees={payeeOptions()}
                  editable={canAnnotate()}
                  evidenceHref={(sha256) => `/v1/evidence/${encodeURIComponent(sha256)}`}
                  onLoadEvidence={loadEvidenceFile}
                  date={current().date}
                  onUpload={(file) => uploadEvidence(file, book.value()?.bookId ?? "local-book")}
                  onSave={(patch) => saveNotes(current().id, patch)}
                />
                <EntryHistory
                  events={current().history}
                  caller={current().caller}
                  postedBy={current().postedBy}
                  approvedBy={current().approvedBy}
                />
              </>
            )}
          </Show>
        </Show>
      </Show>
    </section>
  );
}
