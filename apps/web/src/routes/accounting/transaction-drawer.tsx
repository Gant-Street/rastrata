import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import {
  accountingWords,
  catchallWords,
  EntryNotes,
  type EntryAttachmentKind,
  type EntryNotesPatch,
  type EntryNotesValue,
  type EntryTaxTag,
  formatTransactionDescription,
  moneySum,
  plainNarration,
  TransactionDetailDrawer,
  type TransactionDrawerAction,
  type TransactionDrawerPreview,
  useToast,
  useUi,
} from "@rastrata/ui";
import { useRouter } from "@tanstack/solid-router";
import { createComputed, createMemo, createSignal, on, Show } from "solid-js";
import { AppLink, goTo } from "../../app-link";
import { BrowserApplicationClient } from "../../application-client";
import { createKeyedLoader } from "../../loader";
import { loadEvidenceFile } from "../evidence";
import { describeFailure } from "../reports/failure";
import { createReverseController, type ReverseTarget } from "../reverse";
import { ReversalWaiting, ReverseEntryDialog } from "../reverse-dialog";
import { uploadEvidence } from "../statements/upload";

type JournalEntry = ApplicationOutputs["journal.get"];

export type AppTransactionDrawerProps = {
  /** The entry to show, or null while the sheet is closed. */
  journalId: string | null;
  /** What the row that was clicked holds, drawn on the first frame while the entry is read. */
  preview?: TransactionDrawerPreview | undefined;
  /** The revision the list was read at; the entry is read as it stood then. */
  revision?: string | undefined;
  returnFocus?: (() => HTMLElement | null) | undefined;
  onClose: () => void;
  /** Something about the entry changed (a reversal posted, notes saved): the host reads its list again. */
  onChanged?: (() => void | Promise<void>) | undefined;
  /** Optional extra action like "Change account" provided by the host register. */
  onChangeAccount?: ((journalId: string) => void) | undefined;
  /** Optional callback when user switches to a linked reversal/original entry inside the drawer. Without it the
   * sheet switches by itself. */
  onSelectEntry?: ((journalId: string) => void) | undefined;
  /** The client to read and write with; a test passes its own. */
  client?: BrowserApplicationClient | undefined;
};

/** The side sheet of one posted transaction on a list (Transactions, an account's register, a reconciliation,
 * Activity): what the row holds is drawn at once and the entry is read behind it. The book, its payees and its
 * periods are read the first time a sheet opens, and kept for every opening after it, so a list reads nothing
 * more until a row is clicked. */
export function AppTransactionDrawer(props: AppTransactionDrawerProps) {
  const ui = useUi();
  const toast = useToast();
  const router = useRouter();
  const w = accountingWords.entry;
  const client = props.client ?? new BrowserApplicationClient(window.localStorage);
  const entryNumber = (sequence: string) => ui.messages.register.entryNumber(sequence);

  // A linked entry opened inside the sheet, when the host does not follow it itself. A new row starts clean.
  const [linked, setLinked] = createSignal<string | null>(null);
  const [pinned, setPinned] = createSignal<string | undefined>(props.revision);
  createComputed(
    on(
      () => [props.journalId, props.revision] as const,
      ([, revision]) => {
        setLinked(null);
        setPinned(revision);
      },
      { defer: true },
    ),
  );
  const activeId = () => linked() ?? props.journalId;
  const preview = () => {
    const given = props.preview;
    return given && given.id === activeId() ? given : undefined;
  };

  // Read once a sheet has been opened, and kept for every opening after it.
  const [opened, setOpened] = createSignal(false);
  createComputed(() => {
    if (props.journalId !== null) setOpened(true);
  });
  const once = () => (opened() ? true : undefined);
  const book = createKeyedLoader(once, () => client.read("book.get", {}), {
    peek: () => client.peek?.("book.get", {}),
  });
  const payees = createKeyedLoader(
    once,
    () => client.read("payees.list", { page: 1, pageSize: 200 }),
    { peek: () => client.peek?.("payees.list", { page: 1, pageSize: 200 }) },
  );
  const periods = createKeyedLoader(once, () => client.read("periods.list", {}), {
    peek: () => client.peek?.("periods.list", {}),
  });

  const entry = createKeyedLoader(
    () => activeId() ?? undefined,
    (journalId) => {
      const revision = pinned();
      return client.read("journal.get", { journalId, ...(revision ? { revision } : {}) });
    },
    {
      peek: (journalId) => {
        const revision = pinned();
        return client.peek?.("journal.get", { journalId, ...(revision ? { revision } : {}) });
      },
    },
  );
  /** The entry the sheet names, and never another one that was read before it. */
  const named = (): JournalEntry | undefined => {
    const value = entry.value();
    return value && value.id === activeId() ? value : undefined;
  };
  /** The entry with its narration in plain words (a reversal names the entry it reverses by its number). */
  const shown = createMemo(() => {
    const current = named();
    if (!current) return undefined;
    return {
      ...current,
      narration: plainNarration(
        current.narration,
        current.id,
        current.correction ? [current.correction] : [],
        entryNumber,
      ),
    };
  });

  const canAnnotate = () => Boolean(book.value()?.permissions?.includes("draft"));
  const payeeOptions = createMemo(() =>
    (payees.value()?.payees ?? []).map((payee) => ({ id: payee.id, name: payee.name })),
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
    await props.onChanged?.();
  };

  /** What the reversal dialog says of this entry. */
  const target = (): ReverseTarget | undefined => {
    const current = shown();
    return current
      ? {
          id: current.id,
          label: entryNumber(current.postingSequence),
          description: formatTransactionDescription(current.narration),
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
      // The list was read at an earlier revision. From here the sheet follows the book, so it shows the reversal
      // that was just posted.
      setPinned(undefined);
      await Promise.all([entry.reload(), periods.reload()]);
      toast.show({ message: w.reversedToast });
      await props.onChanged?.();
    },
  });
  /** An entry no reversal has linked, seen as the book stands now: a sheet read at an older revision does not know
   * of a reversal made since. */
  const reversible = () => {
    const current = named();
    const head = periods.value()?.bookRevision;
    return (
      current !== undefined &&
      head !== undefined &&
      current.correction === null &&
      current.viewedAtRevision === head
    );
  };

  const actions = createMemo<TransactionDrawerAction[]>(() => {
    const current = named();
    if (!current) return [];
    const list: TransactionDrawerAction[] = [];
    const change = props.onChangeAccount;
    if (change && current.correction === null)
      list.push({
        id: "change-account",
        label: catchallWords.change.action,
        onSelect: () => change(current.id),
      });
    if (current.correction === null && (book.value()?.permissions.includes("post") ?? true)) {
      const total = moneySum(current.lines.map((line) => line.debit));
      const desc = formatTransactionDescription(current.narration);
      list.push({
        id: "spread-schedule",
        label: "Spread over months",
        onSelect: () => {
          props.onClose();
          const params = new URLSearchParams({
            new: "1",
            journalId: current.id,
            amount: total,
            name: desc,
            date: current.date,
          });
          goTo(router, `/schedules?${params.toString()}`);
        },
      });
    }
    if (reversible())
      list.push({
        id: "reverse",
        label: w.reverse,
        onSelect: () => {
          const found = target();
          if (found) reverse.begin(found);
        },
      });
    return list;
  });

  const openEntry = (journalId: string) => {
    if (props.onSelectEntry) {
      setLinked(null);
      props.onSelectEntry(journalId);
    } else setLinked(journalId);
  };

  const error = () => {
    const cause = entry.error();
    return cause === undefined ? undefined : (describeFailure(cause).detail ?? w.failedBody);
  };
  const detailHref = () => {
    const id = activeId();
    return id ? `/journal/${encodeURIComponent(id)}` : undefined;
  };

  return (
    <TransactionDetailDrawer
      open={props.journalId !== null}
      onClose={props.onClose}
      returnFocus={props.returnFocus}
      preview={preview()}
      entry={shown()}
      loading={entry.loading()}
      error={error()}
      onRetry={() => void entry.reload()}
      actions={actions()}
      detailHref={detailHref()}
      renderLink={(link) => {
        const { href, children, ...attrs } = link;
        return (
          <AppLink {...attrs} href={href} onClick={() => props.onClose()}>
            {children}
          </AppLink>
        );
      }}
      onOpenEntry={openEntry}
      notes={
        <Show when={named()}>
          {(current) => (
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
          )}
        </Show>
      }
    >
      <ReversalWaiting controller={reverse} />
      <ReverseEntryDialog
        controller={reverse}
        client={client}
        returnFocus={() => document.querySelector<HTMLElement>('[data-action="reverse"]')}
      />
    </TransactionDetailDrawer>
  );
}
