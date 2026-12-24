import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { plainProblem, TaxExportPanel, taxProblemWords, taxWords } from "../../src";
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
  name: "Export: the books do not cover the year, with a way to choose another",
  render: () => (
    <Frame>
      <TaxExportPanel
        {...common}
        failure={plainProblem(
          {
            code: "calendar_not_configured",
            message:
              "Jan 1, 2025 is outside the book's fiscal calendar. The book's calendar covers Jan 1, 2026 to Dec 31, 2026. Extend the calendar to report on that date.",
            details: [{ path: "from", message: "2025-01-01 is not covered by a fiscal period" }],
          },
          { fallback: taxWords.cpaPacketFailed, words: taxProblemWords },
        )}
        onChooseYear={noop}
      />
    </Frame>
  ),
};

/** A code the screen has no words for: one plain sentence, and the service's own text folded for support. */
export const ExportFailedUnknown: Story = {
  name: "Export: could not be built for a reason the screen has no words for",
  render: () => (
    <Frame>
      <TaxExportPanel
        {...common}
        failure={plainProblem(
          {
            code: "report_does_not_tie",
            message: "The tax worksheet does not reconcile to the profit and loss",
          },
          { fallback: taxWords.cpaPacketFailed, words: taxProblemWords },
        )}
      />
    </Frame>
  ),
};
