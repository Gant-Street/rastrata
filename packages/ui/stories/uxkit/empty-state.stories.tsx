import { createSignal, For } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { Button, EmptyState, Notice, TextField } from "../../src";
import { LEDGER_MARK_NAMES, LedgerMark } from "../../src/kit/ledger-marks";
import { Frame, darkUnlessAsked } from "./frame";

const meta = {
  title: "Lanes/UXKit/EmptyState",
  component: EmptyState,
  // Every story renders its own page; these are the props the component needs to be typed without them.
  args: { children: "Nothing here yet." },
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta<typeof EmptyState>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One sentence and one action. It says what is true ("Nothing imported yet") and what to do about it;
 * it never claims a success that has not happened ("Caught up"). */
export const Default: Story = {
  render: () => (
    <Frame label="For review, on a new book.">
      <EmptyState title="Nothing imported yet" action={<Button label="Import statement" />}>
        Import a statement and the transactions in it will wait here for you to review.
      </EmptyState>
    </Frame>
  ),
};

/** The sentence alone, where there is nothing to offer: a list that is empty for a reason no click fixes. */
export const SentenceOnly: Story = {
  render: () => (
    <Frame label="Reconcile, with no bank or card accounts.">
      <EmptyState>No accounts to reconcile yet.</EmptyState>
    </Frame>
  ),
};

/** Two actions, only where the plan says so: a new book's For review offers both ways in. */
export const TwoActions: Story = {
  render: () => (
    <Frame>
      <EmptyState
        title="Nothing here yet"
        action={
          <>
            <Button label="Import statement" />
            <Button label="Connect account" variant="secondary" />
          </>
        }
      >
        Import a statement or connect a bank or card to bring transactions in.
      </EmptyState>
    </Frame>
  ),
};

/** A list that is still being read is not empty. It says it is reading; only a list that was read and
 * had nothing in it says "empty". */
export const Loading: Story = {
  render: () => (
    <Frame label="While reading: a status line, not an empty state.">
      <p class="rt-hint" role="status" style={{ padding: "2rem 0" }}>
        Reading your transactions…
      </p>
    </Frame>
  ),
};

/** A read that failed is a problem with a way to try again. It is not empty either. */
export const ErrorState: Story = {
  render: () => (
    <Frame label="A failed read: a problem with Try again, not an empty state.">
      <Notice tone="problem" title="Your transactions could not be read" role="alert">
        Nothing was changed.
        <div style={{ "margin-top": "0.5rem" }}>
          <Button label="Try again" variant="secondary" size="sm" />
        </div>
      </Notice>
    </Frame>
  ),
};

/** Long words and a narrow column wrap; the action stays under the sentence. */
export const LongContent: Story = {
  render: () => (
    <Frame width="20rem">
      <EmptyState
        title="No transactions match 'Pneumonoultramicroscopicsilicovolcanoconiosis Consulting Services Incorporated'"
        action={<Button label="Clear the search and the filters" variant="secondary" />}
      >
        Try a shorter search, or another account, or a wider range of dates; transactions that were
        reviewed or excluded are in their own tabs.
      </EmptyState>
    </Frame>
  ),
};

function Filtered() {
  const [query, setQuery] = createSignal("");
  const rows = ["COWORKING MONTHLY", "LINEAR ORBIT", "NOTION LABS", "STRIPE TRANSFER ST-7E69"];
  const shown = () => rows.filter((row) => row.toLowerCase().includes(query().toLowerCase()));
  return (
    <>
      <TextField
        label="Search transactions"
        hint="Try a name that is not there."
        value={query()}
        onInput={(event) => setQuery(event.currentTarget.value)}
      />
      {shown().length > 0 ? (
        <ul style={{ padding: "1rem 0 1rem 1.25rem", margin: 0 }}>
          {shown().map((row) => (
            <li>{row}</li>
          ))}
        </ul>
      ) : (
        <EmptyState
          live
          title="No transactions match"
          action={
            <Button label="Clear the search" variant="secondary" onClick={() => setQuery("")} />
          }
        >
          Nothing here matches "{query()}".
        </EmptyState>
      )}
    </>
  );
}

/** Where the empty state replaces rows that were there a moment ago, `live` makes a screen reader say so. */
export const FilterFoundNothing: Story = {
  render: () => (
    <Frame>
      <Filtered />
    </Frame>
  ),
};

/** The dark theme. */
export const Dark: Story = {
  render: () => (
    <Frame>
      <EmptyState title="Nothing imported yet" action={<Button label="Import statement" />}>
        Import a statement and the transactions in it will wait here for you to review.
      </EmptyState>
    </Frame>
  ),
  decorators: [darkUnlessAsked],
};

/* ---- Marks ------------------------------------------------------------------------------------------- */

function MarkGallery() {
  return (
    <ul
      style={{
        display: "grid",
        "grid-template-columns": "repeat(auto-fill, minmax(8rem, 1fr))",
        gap: "1.5rem 1rem",
        margin: 0,
        padding: 0,
        "list-style": "none",
      }}
    >
      <For each={LEDGER_MARK_NAMES}>
        {(name) => (
          <li style={{ display: "grid", "justify-items": "start", gap: "0.5rem" }}>
            <span style={{ display: "flex", "align-items": "end", gap: "0.75rem" }}>
              <LedgerMark name={name} />
              <LedgerMark name={name} size={40} />
            </span>
            <code
              class="rt-hint"
              style={{ "font-family": "var(--rt-mono)", "font-size": "0.75rem" }}
            >
              {name}
            </code>
          </li>
        )}
      </For>
    </ul>
  );
}

/** The ten isometric marks, each at 48 px and at 40 px: one projection, one stroke, one way of lighting a
 * face (paper on top, the well to the left, a 45° hatch to the right), in the theme's own colours and never
 * in orange. */
export const Marks: Story = {
  render: () => (
    <Frame width="64rem" label="Every mark at 48 and 40 pixels.">
      <MarkGallery />
    </Frame>
  ),
};

/** The marks in the dark theme. */
export const MarksDark: Story = {
  render: () => (
    <Frame width="64rem" label="Every mark at 48 and 40 pixels.">
      <MarkGallery />
    </Frame>
  ),
  decorators: [darkUnlessAsked],
};

function AccomplishedStates() {
  return (
    <div style={{ display: "grid", gap: "0" }}>
      <EmptyState mark="caught-up" tone="accomplished" title="All caught up" headingLevel={2}>
        Every transaction has been decided. New ones will wait here as your bank sends them.
      </EmptyState>
      <EmptyState mark="caught-up" tone="accomplished" title="All clear" headingLevel={2}>
        Nothing needs you right now.
      </EmptyState>
      <EmptyState
        mark="balanced"
        tone="accomplished"
        title="Checking is reconciled"
        headingLevel={2}
      >
        Checking matches its October statement, and the reconciliation is saved.
      </EmptyState>
      <EmptyState
        mark="closed-book"
        tone="accomplished"
        title="Fiscal year 2026 closed"
        headingLevel={2}
        action={<Button label="Download the year's reports" variant="secondary" />}
      >
        Its figures are locked, and the year's profit has moved to retained earnings.
      </EmptyState>
    </div>
  );
}

/** Where the emptiness is the person's own work done, a mark above a human sentence says so: no banner, no
 * colour, no burst. Only for a success that has happened. */
export const Accomplished: Story = {
  render: () => (
    <Frame label="Work done: caught up, all clear, balanced, a year closed.">
      <AccomplishedStates />
    </Frame>
  ),
};

/** The same, in the dark theme. */
export const AccomplishedDark: Story = {
  render: () => (
    <Frame label="Work done: caught up, all clear, balanced, a year closed.">
      <AccomplishedStates />
    </Frame>
  ),
  decorators: [darkUnlessAsked],
};

/** A place that is ready for its first thing, with the mark that says what it is for. */
export const Ready: Story = {
  render: () => (
    <Frame label="Ready for the first thing: marks beside the default tone.">
      <EmptyState
        mark="ready-inbox"
        title="Ready for your first transactions"
        action={<Button label="Connect account" />}
      >
        Connect a bank or card, or import a statement, and each transaction will wait here for you
        to decide.
      </EmptyState>
      <EmptyState
        mark="rules-sort"
        title="No rules yet"
        action={<Button label="New rule" variant="secondary" />}
      >
        A rule files the transactions you see every month, the same way each time.
      </EmptyState>
      <EmptyState
        mark="filter-empty"
        title="No transactions match"
        action={<Button label="Clear the search" variant="secondary" />}
      >
        Try a shorter search or a wider range of dates.
      </EmptyState>
    </Frame>
  ),
};

/** A phone's column: the sentences wrap within it, and on a phone's screen (under 30rem) the mark draws at
 * 40 px. */
export const AccomplishedNarrow: Story = {
  render: () => (
    <Frame width="22.5rem">
      <AccomplishedStates />
    </Frame>
  ),
};
