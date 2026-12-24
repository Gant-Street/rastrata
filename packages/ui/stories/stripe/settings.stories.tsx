import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  arabicAccounts,
  rolesChosen,
  rolesFromChart,
  rolesMade,
  rolesTroubleMade,
} from "./fixtures";
import { Block, changeOne, StripePage } from "./page";

/** The states the account questions used to have, now shown and never asked: the connected block with its fold open,
 * where each kind of Stripe money goes in the books. Rastrata uses the accounts the chart names and makes the ones it
 * lacks, with plain names. These keep the ids of the old form so the two can be compared. */
const meta = {
  title: "Lanes/Stripe/Settings form",
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const SettingsFromChartKeys: Story = {
  name: "Every account found from the chart",
  render: () => (
    <StripePage connected>
      <Block roles={rolesFromChart} open />
    </StripePage>
  ),
};
export const SettingsUntagged: Story = {
  name: "A chart with no Stripe accounts: the ones needed are made",
  render: () => (
    <StripePage connected>
      <Block roles={rolesMade} open />
    </StripePage>
  ),
};
export const SettingsAmbiguousAndUnusable: Story = {
  name: "Two accounts could be Sales: a new one is made rather than a guess",
  render: () => (
    <StripePage connected>
      <Block roles={rolesTroubleMade} open />
    </StripePage>
  ),
};
export const SettingsSaved: Story = {
  name: "The owner chose some accounts",
  render: () => (
    <StripePage connected>
      <Block roles={rolesChosen} open />
    </StripePage>
  ),
};
export const SettingsWithErrors: Story = {
  name: "A change refused",
  render: () => (
    <StripePage connected>
      <Block
        open
        errors={{
          "stripe.fees":
            "Stripe fees go into an expense account. 2500 Sales tax payable is a liability.",
        }}
      />
    </StripePage>
  ),
  play: async ({ canvasElement }) => changeOne(canvasElement, "Stripe fees"),
};
export const SettingsFirstDayLocked: Story = {
  name: "The first day is changed from the page's menu, not here",
  render: () => (
    <StripePage connected>
      <Block open />
    </StripePage>
  ),
};
export const SettingsSaving: Story = {
  name: "A change being saved",
  render: () => (
    <StripePage connected>
      <Block open saving="stripe.fees" />
    </StripePage>
  ),
  play: async ({ canvasElement }) => changeOne(canvasElement, "Stripe fees"),
};
export const SettingsSalesTaxOff: Story = {
  name: "Sales tax not split from sales, so it has no row",
  render: () => (
    <StripePage connected>
      <Block open salesTax="none" />
    </StripePage>
  ),
};
export const SettingsRightToLeft: Story = {
  name: "Right to left, account names isolated",
  render: () => (
    <StripePage connected dir="rtl">
      <Block open accounts={arabicAccounts} />
    </StripePage>
  ),
};
