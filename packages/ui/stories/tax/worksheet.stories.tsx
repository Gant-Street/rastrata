import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { NoTaxWorksheet, TaxWorksheetView } from "../../src";
import {
  draftWorksheet,
  lineOptions,
  worksheet,
  worksheetNoLines,
  worksheetPlain,
} from "./fixtures";
import { Frame } from "./frame";

const meta = {
  title: "Lanes/Tax/Worksheet",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const activity = (account: { accountId: string; from: string; to: string }) =>
  `/ledger?accountId=${account.accountId}&from=${account.from}&to=${account.to}`;

const taxLines = { options: lineOptions, onSave: () => {} };

/** The worksheet once the seven lines are saved: every account is on its line. */
const worksheetSaved = {
  ...worksheet,
  unmapped: worksheet.unmapped.filter((account) => account.reason === "other_form"),
};

export const WorksheetScheduleC: Story = {
  name: "Worksheet: Schedule C with a meals limit, one account that needs a tax line, one on another form",
  render: () => (
    <Frame>
      <TaxWorksheetView
        worksheet={worksheet}
        activityHref={activity}
        unmappedActivityHref={activity}
        fixHref="/accounts"
        taxLines={taxLines}
      />
    </Frame>
  ),
};

/** A C corporation: no form is drawn in place of its own. */
export const WorksheetNotForThisBusiness: Story = {
  name: "Worksheet: a C corporation, whose form has none",
  render: () => (
    <Frame>
      <NoTaxWorksheet
        form="Form 1120"
        message="The business is set up as a C corporation, which files Form 1120, and Rastrata has no worksheet for that form. The CPA packet has what the return is prepared from: the profit and loss, balance sheet, trial balance and general ledger."
        href="#export"
      />
    </Frame>
  ),
};

/** New: a business brought in from another system, whose accounts have no tax lines yet. The worksheet does not
 * lead with totals of 0.00: it says how many accounts need a tax line, lists them with the line their name suggests
 * already chosen, and saves them with one button. The form waits until an account has a line. */
export const WorksheetNoTaxLines: Story = {
  name: "Worksheet: no account has a tax line yet, the likely line chosen for each",
  render: () => (
    <Frame>
      <TaxWorksheetView
        worksheet={worksheetNoLines}
        activityHref={activity}
        unmappedActivityHref={activity}
        fixHref="/accounts"
        taxLines={taxLines}
      />
    </Frame>
  ),
};

/** New: the lines are being saved; the choices and the button wait. */
export const WorksheetSavingTaxLines: Story = {
  name: "Worksheet: saving the tax lines",
  render: () => (
    <Frame>
      <TaxWorksheetView
        worksheet={worksheetNoLines}
        activityHref={activity}
        fixHref="/accounts"
        taxLines={{ ...taxLines, pending: true }}
      />
    </Frame>
  ),
};

/** New: the lines could not be saved. Nothing was changed, the choices are kept, and the button is there to try
 * again. */
export const WorksheetTaxLinesFailed: Story = {
  name: "Worksheet: the tax lines could not be saved",
  render: () => (
    <Frame>
      <TaxWorksheetView
        worksheet={worksheetNoLines}
        activityHref={activity}
        fixHref="/accounts"
        taxLines={{
          ...taxLines,
          error: "Account 6150 changed since the worksheet was read. Read it again and save.",
        }}
      />
    </Frame>
  ),
};

/** New: the lines are saved and the worksheet is read again: the three figures lead, and the one account on
 * another form is listed with its line. */
export const WorksheetTaxLinesSaved: Story = {
  name: "Worksheet: the tax lines are saved, the figures lead",
  render: () => (
    <Frame>
      <TaxWorksheetView
        worksheet={worksheetSaved}
        activityHref={activity}
        unmappedActivityHref={activity}
        fixHref="/accounts"
        taxLines={{ ...taxLines, saved: "Saved 1 tax line." }}
      />
    </Frame>
  ),
};

/** New: an application that cannot save tax lines from the worksheet yet: the list, and a way to the chart. */
export const WorksheetNoTaxLinesElsewhere: Story = {
  name: "Worksheet: no account has a tax line yet, chosen in the chart of accounts",
  render: () => (
    <Frame>
      <TaxWorksheetView worksheet={worksheetNoLines} activityHref={activity} fixHref="/accounts" />
    </Frame>
  ),
};

export const WorksheetEmptyLines: Story = {
  name: "Worksheet: with the empty form lines shown",
  render: () => (
    <Frame>
      <TaxWorksheetView
        worksheet={worksheet}
        activityHref={activity}
        unmappedActivityHref={activity}
        fixHref="/accounts"
        taxLines={taxLines}
        showEmpty
      />
    </Frame>
  ),
};

export const WorksheetOneColumn: Story = {
  name: "Worksheet: nothing differs between booked and the form",
  render: () => (
    <Frame>
      <TaxWorksheetView worksheet={worksheetPlain} activityHref={activity} fixHref="/accounts" />
    </Frame>
  ),
};

export const WorksheetDraftForm: Story = {
  name: "Worksheet: an IRS early-release draft form",
  render: () => (
    <Frame>
      <TaxWorksheetView worksheet={draftWorksheet} activityHref={activity} fixHref="/accounts" />
    </Frame>
  ),
};

export const WorksheetRefreshing: Story = {
  name: "Worksheet: read again, the figures stay and are marked busy",
  render: () => (
    <Frame>
      <TaxWorksheetView
        worksheet={worksheet}
        activityHref={activity}
        fixHref="/accounts"
        taxLines={taxLines}
        busy
      />
    </Frame>
  ),
};

export const WorksheetRtl: Story = {
  name: "Worksheet: right-to-left page",
  render: () => (
    <Frame dir="rtl">
      <TaxWorksheetView
        worksheet={worksheet}
        activityHref={activity}
        fixHref="/accounts"
        taxLines={taxLines}
      />
    </Frame>
  ),
};
