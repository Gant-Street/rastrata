import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { ExportMenu, TaxReadiness, TaxYearBar } from "../../src";
import { allClear, checks, normalMidYear } from "./fixtures";
import { Frame } from "./frame";

const meta = {
  title: "Lanes/Tax/Readiness",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => undefined;

export const ReadinessToReview: Story = {
  name: "Readiness: two things change the figures, counted in orange",
  render: () => (
    <Frame>
      <TaxReadiness checks={checks} year={2026} state="ready" />
    </Frame>
  ),
};

export const ReadinessChecklistOpen: Story = {
  name: "Readiness: the checklist, open: what to review first, then what is left, then what is done",
  render: () => (
    <Frame>
      <TaxReadiness checks={checks} year={2026} state="ready" defaultOpen />
    </Frame>
  ),
};

export const ReadinessNormalMidYear: Story = {
  name: "Readiness: an ordinary book in its first year shows no orange at all",
  render: () => (
    <Frame>
      <TaxReadiness checks={normalMidYear} year={2026} state="ready" />
    </Frame>
  ),
};

export const ReadinessAllClear: Story = {
  name: "Readiness: everything that can be done has been",
  render: () => (
    <Frame>
      <TaxReadiness checks={allClear} year={2026} state="ready" />
    </Frame>
  ),
};

export const ReadinessLoading: Story = {
  name: "Readiness: loading",
  render: () => (
    <Frame>
      <TaxReadiness checks={[]} year={2026} state="loading" />
    </Frame>
  ),
};

export const ReadinessError: Story = {
  name: "Readiness: could not be read",
  render: () => (
    <Frame>
      <TaxReadiness checks={[]} year={2026} state="error" onRetry={noop} />
    </Frame>
  ),
};

export const ReadinessStale: Story = {
  name: "Readiness: could not be read again, the last answer says so",
  render: () => (
    <Frame>
      <TaxReadiness checks={checks} year={2026} state="error" onRetry={noop} />
    </Frame>
  ),
};

export const ReadinessRtl: Story = {
  name: "Readiness: right-to-left page",
  render: () => (
    <Frame dir="rtl">
      <TaxReadiness checks={checks} year={2026} state="ready" defaultOpen />
    </Frame>
  ),
};

export const YearBar: Story = {
  name: "Year bar: the year and the one Export menu",
  render: () => (
    <Frame>
      <TaxYearBar
        years={[2025, 2026]}
        year={2026}
        onYear={noop}
        actions={
          <ExportMenu
            label="Export"
            actions={[
              { id: "worksheet", label: "Worksheet (CSV)", onSelect: noop },
              { id: "accounts", label: "Accounts (CSV)", onSelect: noop },
              { id: "postings", label: "Postings (CSV)", onSelect: noop },
            ]}
          />
        }
      />
    </Frame>
  ),
};
