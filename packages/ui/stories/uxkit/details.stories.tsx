import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { Button, Details, DetailsList, Notice, type DetailsItem } from "../../src";
import { Frame, darkUnlessAsked } from "./frame";

/** A bank reference a person may read out to their bank: the one fact on a transaction worth copying. */
const BANK_REFERENCE = "482019374";

/** By account, inside a fold of suggested accounts: plain counts, no keys. */
const accountFacts: DetailsItem[] = [
  { label: "Office supplies", value: "4 transactions" },
  { label: "Software and subscriptions", value: "3 transactions" },
  { label: "Repairs", value: "3 transactions" },
];

/** Where a transaction came from, in the words a person would use (no internal keys, revisions or
 * fingerprints: the ruling of 2026-11-28). */
const entryFacts: DetailsItem[] = [
  { label: "Imported from", value: "Business checking, October statement" },
  { label: "Imported on", value: "Oct 3, 2026" },
  {
    label: "Check number",
    value: "10482",
    mono: true,
    copy: true,
    copyLabel: "check number",
  },
  {
    label: "Bank reference",
    value: BANK_REFERENCE,
    mono: true,
    copy: true,
    copyLabel: "bank reference",
  },
  { label: "What the bank wrote", value: "CHECK 10482 J SMITH PLUMBING" },
];

const longFacts: DetailsItem[] = [
  {
    label: "The name of the file this transaction was imported from, as it was saved",
    value: "business-checking-statement-october-2026-corrected-copy-for-the-accountant.csv",
    mono: true,
    copy: true,
    copyLabel: "file name",
  },
  {
    label: "Bank reference",
    value: BANK_REFERENCE,
    mono: true,
    copy: true,
    copyLabel: "bank reference",
  },
  {
    label: "Note",
    value:
      "Imported from a file whose name is longer than the column it is shown in, and which a person may need to find again later.",
  },
];

function DetailsDemo(props: {
  summary?: string;
  preview?: string;
  copy?: { value: string; label?: string };
  open?: boolean;
  items?: DetailsItem[];
  width?: string;
  label?: string;
  children?: import("solid-js").JSX.Element;
  /** A second, closed fold inside this one. */
  nested?: boolean;
}) {
  return (
    <Frame
      {...(props.width ? { width: props.width } : {})}
      {...(props.label ? { label: props.label } : {})}
    >
      <Details
        summary={props.summary ?? "Details"}
        {...(props.preview ? { preview: props.preview } : {})}
        {...(props.copy ? { copy: props.copy } : {})}
        defaultOpen={props.open ?? false}
      >
        {props.nested ? (
          <>
            <p>Learned from 10 transactions across 3 accounts.</p>
            <Details summary="By account" preview="3 accounts">
              <DetailsList items={accountFacts} />
            </Details>
          </>
        ) : (
          (props.children ?? <DetailsList items={props.items ?? entryFacts} />)
        )}
      </Details>
    </Frame>
  );
}

const meta = {
  title: "Lanes/UXKit/Details",
  component: DetailsDemo,
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta<typeof DetailsDemo>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Closed, as a page ships it: a hairline, the label, and the one fact people look for beside it with a
 * Copy button. One click opens the rest. */
export const Default: Story = {
  args: {
    summary: "Transaction details",
    preview: "Imported from your October statement",
    copy: { value: BANK_REFERENCE, label: "bank reference" },
    items: entryFacts,
    label: "A transaction: where it came from, one click away.",
  },
};

/** Open: every fact with its label, set in the monospaced face when it is a number a person reads out, with
 * a Copy button for the ones worth taking away. */
export const Open: Story = { args: { open: true, items: entryFacts } };

/** A fold inside an open fold: the inner one is closed and looks closed, its chevron pointing along. */
export const Nested: Story = {
  args: {
    open: true,
    summary: "Suggested accounts",
    nested: true,
  },
};

/** Nothing recorded: say so in a sentence, not an empty box. */
export const Empty: Story = {
  render: () => (
    <DetailsDemo open>
      <p class="rt-hint">Nothing more is recorded for this transaction.</p>
    </DetailsDemo>
  ),
};

/** While the facts are being read the disclosure is open and says so, politely. */
export const Loading: Story = {
  render: () => (
    <DetailsDemo open>
      <p class="rt-hint" role="status">
        Reading the details…
      </p>
    </DetailsDemo>
  ),
};

/** A read that failed is a problem, with a way to try again; it is not an empty list. */
export const ErrorState: Story = {
  render: () => (
    <DetailsDemo open>
      <Notice tone="problem" title="The details could not be read" role="alert">
        Nothing was changed.
        <div style={{ "margin-top": "0.5rem" }}>
          <Button label="Try again" variant="secondary" size="sm" />
        </div>
      </Notice>
    </DetailsDemo>
  ),
};

/** A file name with no spaces and a label longer than its column wrap inside the page instead of widening it,
 * and a narrow column stacks the label over the value. */
export const LongContent: Story = {
  args: { open: true, items: longFacts, width: "22rem", summary: "Details" },
};

/** The dark theme. */
export const Dark: Story = {
  args: {
    open: true,
    items: entryFacts,
    summary: "Details",
    preview: "Imported from your October statement",
    copy: { value: BANK_REFERENCE, label: "bank reference" },
  },
  decorators: [darkUnlessAsked],
};
