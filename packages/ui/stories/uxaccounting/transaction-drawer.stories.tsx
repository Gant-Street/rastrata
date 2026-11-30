import { createSignal, type JSX } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  Button,
  EntryNotes,
  type EntryNotesValue,
  TransactionDetailDrawer,
  type TransactionDrawerEntry,
  type TransactionDrawerPreview,
  UiProvider,
} from "../../src";

/** The list the application opens the sheet from. */
function Frame(props: { children: JSX.Element }): JSX.Element {
  return (
    <UiProvider locale="en-US">
      <div class="rt-theme" style={{ padding: "1.5rem" }}>
        {props.children}
      </div>
    </UiProvider>
  );
}

const expense: TransactionDrawerEntry = {
  id: "j_341",
  postingSequence: "341",
  date: "2026-03-18",
  narration: "Figma annual plan",
  currency: "USD",
  correction: null,
  lines: [
    { id: "l1", code: "6200", name: "Software", debit: "540.00", credit: "0.00" },
    { id: "l2", code: "1000", name: "Business checking", debit: "0.00", credit: "540.00" },
  ],
};

const receiptNotes: EntryNotesValue = {
  workpaper: "Renews every March. Used by the whole studio.",
  externalRef: "INV-2026-0318",
  payeeId: "pay_figma",
  taxTag: null,
  businessPct: null,
  attachments: [
    {
      sha256: "a".repeat(64),
      kind: "invoice",
      filename: "figma-invoice-2026-03.pdf",
      mediaType: "application/pdf",
      size: 84_200,
      summary: "Figma, Inc. Professional plan, 12 months, $540.00",
    },
  ],
};

const preview: TransactionDrawerPreview = {
  id: expense.id,
  entryNumber: expense.postingSequence,
  date: expense.date,
  description: expense.narration,
  amount: "540.00",
  currency: "USD",
  lines: expense.lines,
};

/** One evidence file, made in the page: the viewer opens it without a service. */
const loadEvidence = async () => ({
  blob: new Blob(["Figma, Inc.\nProfessional plan, 12 months\nTotal 540.00 USD"], {
    type: "text/plain",
  }),
  mediaType: "text/plain",
  filename: "figma-invoice-2026-03.txt",
});

type Shown = {
  entry?: TransactionDrawerEntry | undefined;
  preview?: TransactionDrawerPreview | undefined;
  notes?: EntryNotesValue | undefined;
  loading?: boolean;
  linked?: Record<string, TransactionDrawerEntry>;
  withActions?: boolean;
};

/** The sheet with a row that opens it again, so Escape, the close button and a linked entry can be tried. Nothing
 * is sent. */
function Drawer(props: Shown) {
  const [open, setOpen] = createSignal(true);
  const [current, setCurrent] = createSignal(props.entry);
  const [said, setSaid] = createSignal("");
  return (
    <Frame>
      <Button
        label="Figma annual plan"
        variant="secondary"
        tabIndex={-1}
        onClick={() => setOpen(true)}
      />
      <p role="status" class="rt-hint">
        {said()}
      </p>
      <TransactionDetailDrawer
        open={open()}
        onClose={() => setOpen(false)}
        returnFocus={() => document.querySelector<HTMLElement>("button.rt-button")}
        preview={current() ? undefined : props.preview}
        entry={current()}
        loading={props.loading}
        detailHref={`#/journal/${current()?.id ?? props.preview?.id ?? ""}`}
        actions={
          props.withActions
            ? [
                {
                  id: "change-account",
                  label: "Change account",
                  onSelect: () => setSaid("Change account chosen in this preview."),
                },
                {
                  id: "reverse",
                  label: "Reverse",
                  onSelect: () => setSaid("Reverse chosen in this preview."),
                },
              ]
            : []
        }
        onOpenEntry={(id) => {
          const next = props.linked?.[id];
          if (next) setCurrent(next);
        }}
        notes={
          <EntryNotes
            entryId={current()?.id ?? ""}
            value={props.notes ?? receiptNotes}
            payees={[{ id: "pay_figma", name: "Figma, Inc." }]}
            editable
            evidenceHref={(sha256) => `#evidence-${sha256.slice(0, 8)}`}
            onLoadEvidence={loadEvidence}
            date={current()?.date}
            onSave={async () => {
              setSaid("Notes saved in this preview.");
            }}
          />
        }
      />
    </Frame>
  );
}

const original: TransactionDrawerEntry = {
  id: "j_212",
  postingSequence: "212",
  date: "2026-02-04",
  narration: "Adobe Creative Cloud",
  currency: "USD",
  correction: {
    kind: "reversal",
    originalJournalId: "j_212",
    correctionJournalId: "j_219",
    originalPostingSequence: "212",
    correctionPostingSequence: "219",
  },
  lines: [
    { id: "o1", code: "6200", name: "Software", debit: "89.99", credit: "0.00" },
    { id: "o2", code: "2100", name: "Business card", debit: "0.00", credit: "89.99" },
  ],
};

const reversal: TransactionDrawerEntry = {
  id: "j_219",
  postingSequence: "219",
  date: "2026-02-06",
  narration: "Reversal of No. 212: Entered twice",
  currency: "USD",
  correction: original.correction,
  lines: [
    { id: "r1", code: "2100", name: "Business card", debit: "89.99", credit: "0.00" },
    { id: "r2", code: "6200", name: "Software", debit: "0.00", credit: "89.99" },
  ],
};

const meta = {
  title: "Lanes/UXAccounting/Transaction drawer",
  component: Drawer,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "One posted transaction, opened from a list without leaving it. The sheet draws at once from the row that was clicked and fills in as the entry is read: what it was, its number, date and amount, its debits and credits, then its notes and receipts. A receipt or a reversal opened from inside closes alone on Escape.",
      },
    },
  },
} satisfies Meta<typeof Drawer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PostedWithReceipt: Story = {
  args: { entry: expense, withActions: true },
};

export const LoadingFromPreview: Story = {
  args: { preview, loading: true },
};

export const ReversedEntry: Story = {
  args: {
    entry: original,
    notes: {
      workpaper: null,
      externalRef: null,
      payeeId: null,
      taxTag: null,
      businessPct: null,
      attachments: [],
    },
    linked: { j_219: reversal, j_212: original },
  },
};
