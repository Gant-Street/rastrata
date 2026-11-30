import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { TaxExportPanel, taxWords } from "../../src";
import { Frame } from "./frame";
import { pack } from "./fixtures";

const meta = {
  title: "Lanes/Tax/Export for your CPA",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => undefined;
const common = {
  onDownloadCpa: noop,
  others: [
    { id: "pack", label: taxWords.exportYearEnd, onSelect: noop },
    { id: "accountant", label: taxWords.exportAccountant, onSelect: noop },
    { id: "template", label: taxWords.exportTemplate, onSelect: noop },
  ],
} as const;

export const ExportIdle: Story = {
  name: "Export: one main button, the other exports in a menu",
  render: () => (
    <Frame>
      <TaxExportPanel {...common} />
    </Frame>
  ),
};

export const ExportBuilding: Story = {
  name: "Export: building the CPA packet",
  render: () => (
    <Frame>
      <TaxExportPanel {...common} building busy />
    </Frame>
  ),
};

export const ExportDownloaded: Story = {
  name: "Export: downloaded, every file with what it is and its size",
  render: () => (
    <Frame>
      <TaxExportPanel {...common} pack={pack} message="Saved rastrata-year-end-2026.zip." />
    </Frame>
  ),
};

export const ExportStale: Story = {
  name: "Export: the books changed since the last download",
  render: () => (
    <Frame>
      <TaxExportPanel {...common} pack={pack} stale />
    </Frame>
  ),
};

export const ExportFailed: Story = {
  name: "Export: could not be built",
  render: () => (
    <Frame>
      <TaxExportPanel {...common} failure="This range is outside the book's fiscal calendar." />
    </Frame>
  ),
};
