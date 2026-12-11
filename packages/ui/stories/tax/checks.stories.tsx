import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  ExportMenu,
  HelpTip,
  SelectField,
  TaxReadiness,
  TaxSourceList,
  TaxYearBar,
  taxWords,
} from "../../src";
import { allClear, checks, normalMidYear, scheduleCSources } from "./fixtures";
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

/** The row of choices as the tax page draws it: the year, the form with where it comes from one help button away
 * beside its label, the share of business meals with its own help button, and Export. On a phone each choice takes
 * a row and its help button stays beside its label. */
export const YearBarWithFormChoices: Story = {
  name: "Year bar: the form and business meals, each help button beside its label",
  render: () => (
    <Frame>
      <TaxYearBar
        years={[2025, 2026]}
        year={2026}
        onYear={noop}
        actions={
          <ExportMenu
            label="Export"
            actions={[{ id: "worksheet", label: "Worksheet (CSV)", onSelect: noop }]}
          />
        }
      >
        <SelectField
          label={taxWords.formLabel}
          items={[
            { value: "scheduleC", label: taxWords.formScheduleC },
            { value: "form1120S", label: taxWords.form1120S },
            { value: "form1065", label: taxWords.form1065 },
          ]}
          value="scheduleC"
          aside={
            <HelpTip topic={taxWords.formSources} title={taxWords.formSources}>
              <TaxSourceList sources={scheduleCSources} />
            </HelpTip>
          }
        />
        <SelectField
          label={taxWords.mealsLabel}
          items={[
            { value: "50", label: taxWords.meals50 },
            { value: "80", label: taxWords.meals80 },
          ]}
          value="50"
          aside={<HelpTip topic={taxWords.mealsLabel}>{taxWords.mealsHint}</HelpTip>}
        />
      </TaxYearBar>
    </Frame>
  ),
};
