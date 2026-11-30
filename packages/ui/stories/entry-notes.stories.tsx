import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { EntryNotes, type EntryNotesValue } from "../src";

const samplePayees = [
  { id: "pay_apple", name: "Apple Inc." },
  { id: "pay_rivera", name: "Rivera Architecture LLC" },
];

const populatedValue: EntryNotesValue = {
  workpaper:
    "50% business / 50% owner draw split under IRS de minimis safe harbor (under $2,500 per item).\nTotal Apple invoice: $2,181.91 (Dr $1,090.96 Office expense, Dr $1,090.95 Owner's draw).",
  externalRef: "APPLE-INV-99881",
  payeeId: "pay_apple",
  taxTag: "mixed_use",
  businessPct: 50,
  attachments: [
    {
      sha256: "a".repeat(64),
      kind: "invoice",
      filename: "apple-iphone-invoice.pdf",
      mediaType: "application/pdf",
      size: 148_200,
      summary: "Apple Store — iPhone Pro + Silicone Case — $2,181.91",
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
