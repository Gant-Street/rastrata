import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { createSignal } from "solid-js";
import { GeneralLedgerView } from "../../src";
import { generalLedger, hrefs } from "./fixtures";
import { Frame } from "./frame";

/** What some lines say of their own, by their place on the page; the rest read as their entry's. */
const LINE_DESCRIPTIONS: Readonly<Record<number, string>> = {
  1: "Studio rent, unit 4",
  2: "Logo revisions, second round",
  3: "Second half of the October retainer",
};

function Ledger(props: { lines?: number; empty?: boolean; described?: boolean }) {
  const [page, setPage] = createSignal(1);
  const data = () => {
    const ledger = generalLedger({
      ...(props.lines !== undefined ? { lines: props.lines } : {}),
      page: page(),
    });
    if (props.empty) return { ...ledger, accounts: [], lines: [], count: 0 };
    return props.described
      ? {
          ...ledger,
          lines: ledger.lines.map((line, index) =>
            LINE_DESCRIPTIONS[index] ? { ...line, description: LINE_DESCRIPTIONS[index] } : line,
          ),
        }
      : ledger;
  };
  return (
    <Frame>
      <GeneralLedgerView data={data()} hrefs={hrefs} bookName="Harbor Studio" onPage={setPage} />
    </Frame>
  );
}

export default {
  title: "Lanes/Reports/General ledger",
  component: Ledger,
  parameters: { layout: "fullscreen", controls: { disable: true } },
} satisfies Meta<typeof Ledger>;

type Story = StoryObj<typeof Ledger>;

/** Every account's postings with a running balance. A balance-sheet account carries its balance from
 * the start of the book; an income or expense account starts each fiscal year at zero. */
export const Default: Story = { render: () => <Ledger /> };

/** A full page of one hundred lines, with the pager. */
export const ManyLines: Story = { render: () => <Ledger lines={100} /> };

export const NoPostings: Story = { render: () => <Ledger empty /> };

/** Lines that were given a description of their own say it under their entry's; the rest read as their
 * entry's and say nothing more. */
export const LineDescriptions: Story = { render: () => <Ledger described /> };
