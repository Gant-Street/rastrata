import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { EntryNotes, type EntryNotesValue } from "../src";

const samplePayees = [
  { id: "pay_oakline", name: "Oakline Inc." },
  { id: "pay_rivera", name: "Rivera Architecture LLC" },
];

const populatedValue: EntryNotesValue = {
  workpaper:
    "50% business / 50% owner draw split under IRS de minimis safe harbor (under $2,500 per item).\nTotal Oakline invoice: $1,849.37 (Dr $924.69 Office expense, Dr $924.68 Owner's draw).",
  externalRef: "OAK-INV-99881",
  payeeId: "pay_oakline",
  taxTag: "mixed_use",
  businessPct: 50,
  attachments: [
    {
      sha256: "a".repeat(64),
      kind: "invoice",
      filename: "desk-invoice.pdf",
      mediaType: "application/pdf",
      size: 148_200,
      summary: "Oakline Office — Standing Desk + Desk Mat — $1,849.37",
    },
    {
      sha256: "b".repeat(64),
      kind: "receipt",
      filename: "card-receipt.png",
      mediaType: "image/png",
      size: 42_500,
      summary: null,
    },
  ],
};

const emptyValue: EntryNotesValue = {
  workpaper: null,
  externalRef: null,
  payeeId: null,
  taxTag: null,
  businessPct: null,
  attachments: [],
};

const meta = {
  title: "Accounting/EntryNotes",
  component: EntryNotes,
  parameters: {
    layout: "padded",
  },
  args: {
    entryId: "j_494",
    value: populatedValue,
    payees: samplePayees,
    editable: true,
    evidenceHref: (sha256: string) => `#evidence-${sha256.slice(0, 8)}`,
    onUpload: async (file: File) => ({
      sha256: "c".repeat(64),
      size: file.size || 24_000,
      mediaType: file.type || "application/pdf",
      name: file.name,
    }),
    onSave: async () => {},
  },
} satisfies Meta<typeof EntryNotes>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Populated: Story = {};

export const Editing: Story = {
  args: {
    initialEditing: true,
  },
};

export const EmptyEditable: Story = {
  args: {
    value: emptyValue,
  },
};
