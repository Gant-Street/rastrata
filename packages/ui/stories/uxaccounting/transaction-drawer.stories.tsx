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

/** Who made the entries below, as Activity names them. The names are made up. */
const you = { kind: "owner", label: "owner" } as const;
const weeklyRun = { kind: "agent", label: "weekly-run", id: "tok_7f3a91c2" } as const;
const booksAgent = { kind: "agent", label: "Books agent", id: "tok_02be5d19" } as const;
const accountant = { kind: "person", label: "accountant", id: "usr_5c1e0b77" } as const;
/** An agent named, as `rastrata connect` names one, for the computer it runs on. */
const macAgent = { kind: "agent", label: "Agent on MacBook-Pro", id: "tok_9d41c6a0" } as const;

/** The owner decided the bank line in For review, the agent posted it and wrote the note, and the owner added the
 * invoice. */
const postedByAgent: TransactionDrawerEntry = {
  ...expense,
  caller: you,
  postedBy: weeklyRun,
  postedAt: "2026-03-19T15:15:00.000Z",
  approvedBy: you,
  history: [
    { kind: "created", at: "2026-03-18T16:02:00.000Z", by: you },
    { kind: "posted", at: "2026-03-19T15:15:00.000Z", by: weeklyRun },
    { kind: "noted", at: "2026-03-19T15:16:00.000Z", by: weeklyRun },
    { kind: "attached", at: "2026-03-19T17:40:00.000Z", by: you, attachment: "invoice" },
  ],
};

/** The same, by an agent named for the computer it runs on: the name comes last, so it reads as a sentence. */
const postedByMacAgent: TransactionDrawerEntry = {
  ...postedByAgent,
  postedBy: macAgent,
  history: [
    { kind: "created", at: "2026-03-18T16:02:00.000Z", by: you },
    { kind: "posted", at: "2026-03-19T15:15:00.000Z", by: macAgent },
    { kind: "attached", at: "2026-03-19T17:40:00.000Z", by: you, attachment: "invoice" },
  ],
};

/** An entry the owner made by hand: the line says it all, so there is no history under it. */
const postedByYou: TransactionDrawerEntry = {
  ...expense,
  caller: you,
  postedBy: you,
  postedAt: "2026-03-18T16:20:00.000Z",
  history: [{ kind: "posted", at: "2026-03-18T16:20:00.000Z", by: you }],
};

/** What the accountant reads of an entry the owner posted, and noted later. */
const seenByAccountant: TransactionDrawerEntry = {
  ...expense,
  caller: accountant,
  postedBy: you,
  postedAt: "2026-03-18T16:20:00.000Z",
  history: [
    { kind: "posted", at: "2026-03-18T16:20:00.000Z", by: you },
    { kind: "noted", at: "2026-04-02T14:05:00.000Z", by: accountant },
  ],
};

/** An entry posted before Rastrata recorded who posted: nothing is said of who posted it, and the invoice the owner
 * added since is all its history says. */
const olderEntry: TransactionDrawerEntry = {
  ...expense,
  caller: you,
  history: [{ kind: "attached", at: "2026-11-02T15:30:00.000Z", by: you, attachment: "invoice" }],
};

/** An entry an agent decided and posted on its own, which the owner reversed. */
const reversedByYou: TransactionDrawerEntry = {
  ...original,
  caller: you,
  postedBy: booksAgent,
  postedAt: "2026-02-04T16:10:00.000Z",
  history: [
    { kind: "created", at: "2026-02-04T16:09:00.000Z", by: booksAgent },
    { kind: "posted", at: "2026-02-04T16:10:00.000Z", by: booksAgent },
    { kind: "noted", at: "2026-02-05T15:00:00.000Z", by: booksAgent },
    { kind: "reversed", at: "2026-02-06T17:25:00.000Z", by: you },
  ],
};

const reversalByYou: TransactionDrawerEntry = {
  ...reversal,
  caller: you,
  postedBy: you,
  postedAt: "2026-02-06T17:25:00.000Z",
  history: [{ kind: "posted", at: "2026-02-06T17:25:00.000Z", by: you }],
};

const noNotes: EntryNotesValue = {
  workpaper: null,
  externalRef: null,
  payeeId: null,
  taxTag: null,
  businessPct: null,
  attachments: [],
};

const meta = {
  title: "Lanes/UXAccounting/Transaction drawer",
  component: Drawer,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "One posted transaction, opened from a list without leaving it. The sheet draws at once from the row that was clicked and fills in as the entry is read: what it was, its number, date and amount, its debits and credits, then its notes and receipts, then a feed of what was done to it and by whom. Its buttons sit in a bar along the bottom: Open full page on the left and what can be done to the entry on the right; on a phone the actions sit side by side over Open full page. A receipt or a reversal opened from inside closes alone on Escape.",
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

/** The owner decided the bank line, their agent posted it and wrote the note, and the owner added the invoice: the
 * line under the date says who posted it and that the owner approved it, and the history at the foot lists each
 * step. */
export const PostedByYourAgent: Story = {
  args: { entry: postedByAgent, withActions: true },
};

/** An agent named for the computer it runs on posted what the owner decided. Every line names the maker last, so a
 * name with words of its own in it reads as well as any other. */
export const PostedByAgentOnMacBookPro: Story = {
  args: {
    entry: postedByMacAgent,
    notes: { ...noNotes, attachments: receiptNotes.attachments },
    withActions: true,
  },
};

/** An entry the owner posted by hand. The line says so, and a history would only repeat it, so there is none. */
export const PostedByYou: Story = {
  args: { entry: postedByYou, notes: noNotes, withActions: true },
};

/** A member reads an entry the owner posted: the owner is named as Activity names them, and the member is "you". */
export const SeenByYourAccountant: Story = {
  args: { entry: seenByAccountant, notes: noNotes },
};

/** An agent decided and posted the entry, noted why, and the owner reversed it. The reversal opens in the same
 * sheet and says who posted it. */
export const ReversedByYou: Story = {
  args: {
    entry: reversedByYou,
    notes: {
      ...noNotes,
      workpaper: "Card statement shows this charge twice. Kept the first one.",
    },
    linked: { j_219: reversalByYou, j_212: reversedByYou },
  },
};

/** An entry posted before Rastrata recorded who posted: nothing is said of who posted it, and nothing is guessed. An
 * invoice added since is all its history says. */
export const PostedBeforeMakersWereRecorded: Story = {
  args: { entry: olderEntry, notes: { ...noNotes, attachments: receiptNotes.attachments } },
};

const payroll: TransactionDrawerEntry = {
  id: "j_356",
  postingSequence: "356",
  date: "2026-03-31",
  narration: "March payroll",
  currency: "USD",
  correction: null,
  lines: [
    { id: "p1", code: "6100", name: "Wages and salaries", debit: "8000.00", credit: "0.00" },
    {
      id: "p2",
      code: "6110",
      name: "Payroll taxes",
      description: "Employer Social Security and Medicare",
      debit: "612.00",
      credit: "0.00",
    },
    {
      id: "p3",
      code: "2100",
      name: "Payroll liabilities",
      description: "Withholding and employer taxes due April 15",
      debit: "0.00",
      credit: "2148.00",
    },
    {
      id: "p4",
      code: "1000",
      name: "Business checking",
      description: "Net pay to J. SMITH and A. JONES",
      debit: "0.00",
      credit: "6464.00",
    },
  ],
};

/** An entry whose lines carry descriptions of their own: each is said under its account. The wages line has
 * none, so it reads as the entry's and says nothing more. */
export const LineDescriptions: Story = {
  args: {
    entry: payroll,
    withActions: true,
    notes: {
      workpaper: null,
      externalRef: null,
      payeeId: null,
      taxTag: null,
      businessPct: null,
      attachments: [],
    },
  },
};

/** A Stripe payout's entry, written down by Stripe's id before payouts were named in words: the sheet names it by
 * what it carried, as the list does. Its stored words, and what agents read, still name the payout by its id. */
const payout: TransactionDrawerEntry = {
  id: "j_41",
  postingSequence: "41",
  date: "2026-09-18",
  narration: "Stripe payout po_1QZ9ExampleAbCdEf (4 transactions)",
  name: "Stripe payout, 4 sales",
  currency: "USD",
  correction: null,
  lines: [
    { id: "p1", code: "1110", name: "Stripe payouts on the way", debit: "227.22", credit: "0.00" },
    { id: "p2", code: "6025", name: "Stripe fees", debit: "5.28", credit: "0.00" },
    { id: "p3", code: "4000", name: "Sales", debit: "0.00", credit: "232.50" },
  ],
};

export const StripePayout: Story = {
  args: { entry: payout, notes: noNotes, withActions: true },
};
