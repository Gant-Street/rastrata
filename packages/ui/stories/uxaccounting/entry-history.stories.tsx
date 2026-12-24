import { For, Show } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  Button,
  DateValue,
  EntryHistory,
  EntryMadeBy,
  EntryNotes,
  type EntryNotesValue,
  listAccountLabel,
  madeByKnown,
  Money,
  moneySum,
  PageHeader,
  type TransactionDrawerEntry,
  UiProvider,
} from "../../src";

/** Who made the entries below, as Activity names them. The names are made up. */
const you = { kind: "owner", label: "owner" } as const;
const weeklyRun = { kind: "agent", label: "weekly-run", id: "tok_7f3a91c2" } as const;
const booksAgent = { kind: "agent", label: "Books agent", id: "tok_02be5d19" } as const;
/** An agent named, as `rastrata connect` names one, for the computer it runs on. */
const macAgent = { kind: "agent", label: "Agent on MacBook-Pro", id: "tok_9d41c6a0" } as const;

const figma: TransactionDrawerEntry = {
  id: "j_9",
  postingSequence: "9",
  date: "2026-10-12",
  narration: "Annual Figma Enterprise renewal",
  currency: "USD",
  correction: null,
  lines: [
    { id: "l1", code: "6200", name: "Software & Tools", debit: "2400.00", credit: "0.00" },
    { id: "l2", code: "1000", name: "Checking", debit: "0.00", credit: "2400.00" },
  ],
};

const noNotes: EntryNotesValue = {
  workpaper: null,
  externalRef: null,
  payeeId: null,
  taxTag: null,
  businessPct: null,
  attachments: [],
};

const withReceipt: EntryNotesValue = {
  ...noNotes,
  workpaper: "Renews every October. Used by the whole studio.",
  attachments: [
    {
      sha256: "a".repeat(64),
      kind: "receipt",
      filename: "figma-receipt-2026-10.pdf",
      mediaType: "application/pdf",
      size: 84_200,
      summary: null,
    },
  ],
};

/** An entry's own page as /journal/{id} lays it out: what it was, its number and date, who posted it, its lines,
 * its notes and receipts, and its history. Nothing is sent. */
function EntryPage(props: {
  entry: TransactionDrawerEntry;
  notes: EntryNotesValue;
  recordedAt?: string;
}) {
  const total = () => moneySum(props.entry.lines.map((line) => line.debit ?? "0.00"));
  return (
    <UiProvider locale="en-US">
      <section
        class="rt-theme rt-acct-page"
        style={{ padding: "1.5rem", "max-width": "90rem", margin: "0 auto" }}
        aria-labelledby="entry-title"
      >
        <PageHeader
          titleId="entry-title"
          title={props.entry.narration}
          actions={
            <Show when={props.entry.correction === null}>
              <Button variant="secondary" size="sm" label="Spread over months" />
              <Button variant="secondary" size="sm" label="Reverse" />
            </Show>
          }
        />
        <p class="entry-facts-row">
          <span>No. {props.entry.postingSequence}</span>
          <span>
            <DateValue value={props.entry.date} />
          </span>
          <Show when={!madeByKnown(props.entry) && props.recordedAt}>
            {(at) => (
              <span>
                Recorded <DateValue value={at()} />
              </span>
            )}
          </Show>
        </p>
        <EntryMadeBy
          block
          class="entry-made-by"
          postedBy={props.entry.postedBy}
          postedAt={props.entry.postedAt}
          approvedBy={props.entry.approvedBy}
          caller={props.entry.caller}
        />
        <Show when={props.entry.correction}>
          {(link) => (
            <p class="entry-correction">
              Reversed by <a href="#j_14">No. {link().correctionPostingSequence}</a>
            </p>
          )}
        </Show>
        <section class="rt-table-scroll rt-txn-lines" aria-label="Entry lines">
          <table class="rt-table">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col" class="rt-number">
                  Debit
                </th>
                <th scope="col" class="rt-number">
                  Credit
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={props.entry.lines}>
                {(line) => (
                  <tr>
                    <th scope="row">{listAccountLabel(line.name ?? "", line.code)}</th>
                    <td class="rt-number">
                      <Show when={line.debit !== "0.00"}>
                        <Money value={line.debit ?? ""} />
                      </Show>
                    </td>
                    <td class="rt-number">
                      <Show when={line.credit !== "0.00"}>
                        <Money value={line.credit ?? ""} />
                      </Show>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td class="rt-number">
                  <Money value={total()} />
                </td>
                <td class="rt-number">
                  <Money value={total()} />
                </td>
              </tr>
            </tfoot>
          </table>
        </section>
        <EntryNotes
          entryId={props.entry.id}
          value={props.notes}
          payees={[]}
          editable
          evidenceHref={(sha256) => `#evidence-${sha256.slice(0, 8)}`}
          onSave={async () => {}}
        />
        <EntryHistory
          events={props.entry.history}
          caller={props.entry.caller}
          postedBy={props.entry.postedBy}
          approvedBy={props.entry.approvedBy}
        />
      </section>
    </UiProvider>
  );
}

const meta = {
  title: "Lanes/UXAccounting/Entry history",
  component: EntryPage,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "Who posted an entry and who approved it, in one line under its date, and what was done to it since, at its foot. The makers are named as Activity names them, from the same records. An entry whose maker the books never recorded says nothing of who made it.",
      },
    },
  },
} satisfies Meta<typeof EntryPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The owner decided the bank line in For review, their agent posted it, and the owner added the receipt. */
export const PostedByYourAgent: Story = {
  args: {
    entry: {
      ...figma,
      caller: you,
      postedBy: weeklyRun,
      postedAt: "2026-12-09T15:15:00.000Z",
      approvedBy: you,
      history: [
        { kind: "created", at: "2026-12-08T16:02:00.000Z", by: you },
        { kind: "posted", at: "2026-12-09T15:15:00.000Z", by: weeklyRun },
        { kind: "noted", at: "2026-12-09T17:40:00.000Z", by: you },
        { kind: "attached", at: "2026-12-09T17:40:00.000Z", by: you, attachment: "receipt" },
      ],
    },
    notes: withReceipt,
  },
};

/** The same, by an agent named for the computer it runs on: the name comes last in every line, so it reads as a
 * sentence. */
export const PostedByAgentOnMacBookPro: Story = {
  args: {
    entry: {
      ...figma,
      caller: you,
      postedBy: macAgent,
      postedAt: "2026-12-09T15:15:00.000Z",
      approvedBy: you,
      history: [
        { kind: "created", at: "2026-12-08T16:02:00.000Z", by: you },
        { kind: "posted", at: "2026-12-09T15:15:00.000Z", by: macAgent },
        { kind: "noted", at: "2026-12-09T15:16:00.000Z", by: macAgent },
      ],
    },
    notes: { ...noNotes, workpaper: "Renews every October. Used by the whole studio." },
  },
};

/** A bank line the owner decided in For review and posted: the line says who posted it, and a history of "created"
 * and "posted" by the owner would only repeat it, so there is none. */
export const PostedByYou: Story = {
  args: {
    entry: {
      ...figma,
      caller: you,
      postedBy: you,
      postedAt: "2026-12-09T15:15:00.000Z",
      history: [
        { kind: "created", at: "2026-12-09T15:14:00.000Z", by: you },
        { kind: "posted", at: "2026-12-09T15:15:00.000Z", by: you },
      ],
    },
    notes: noNotes,
  },
};

/** An agent named for what it is decided and posted the entry, and the owner reversed it. */
export const ReversedByYou: Story = {
  args: {
    entry: {
      ...figma,
      correction: {
        kind: "reversal",
        originalJournalId: "j_9",
        correctionJournalId: "j_14",
        originalPostingSequence: "9",
        correctionPostingSequence: "14",
      },
      caller: you,
      postedBy: booksAgent,
      postedAt: "2026-12-09T15:15:00.000Z",
      history: [
        { kind: "created", at: "2026-12-09T15:14:00.000Z", by: booksAgent },
        { kind: "posted", at: "2026-12-09T15:15:00.000Z", by: booksAgent },
        { kind: "reversed", at: "2026-12-11T16:30:00.000Z", by: you },
      ],
    },
    notes: noNotes,
  },
};

/** An entry posted before Rastrata recorded who posted: the page says when it was recorded, as it always has, and
 * nothing about who. */
export const PostedBeforeMakersWereRecorded: Story = {
  args: { entry: figma, notes: noNotes, recordedAt: "2026-12-09T15:15:00.000Z" },
};
