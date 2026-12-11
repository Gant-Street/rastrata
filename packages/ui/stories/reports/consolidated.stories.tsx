import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  type ConsolidatedAccountChoice,
  type ConsolidatedEliminationRuleView,
  ConsolidatedReportView,
  type DateRangeValue,
} from "../../src";
import { Frame } from "./frame";

/** Two businesses of one owner (made up), their accounts, and one elimination pair between them. */
const businesses = [
  { id: "ws-bakery", name: "Harbor Bakery LLC" },
  { id: "ws-catering", name: "Harbor Catering LLC" },
];
const accounts: Record<string, readonly ConsolidatedAccountChoice[]> = {
  "ws-bakery": [
    { code: "4100", name: "Management fees", role: "income" },
    { code: "1200", name: "Due from Catering", role: "asset" },
  ],
  "ws-catering": [
    { code: "6100", name: "Management fees", role: "expense" },
    { code: "2200", name: "Due to Bakery", role: "liability" },
  ],
};
const eliminations: readonly ConsolidatedEliminationRuleView[] = [
  {
    id: "elim-1",
    description: "Monthly management fee",
    debitWorkspaceId: "ws-bakery",
    debitAccountCode: "4100",
    creditWorkspaceId: "ws-catering",
    creditAccountCode: "6100",
    amount: null,
  },
];
const range: DateRangeValue = { preset: "thisMonth", from: "2026-11-01", to: "2026-11-30" };

function Consolidated(props: { saveError?: string }) {
  return (
    <Frame>
      <ConsolidatedReportView
        businesses={businesses}
        selectedBusinessIds={businesses.map((business) => business.id)}
        accountsByBusiness={accounts}
        eliminations={eliminations}
        calendar={{
          years: [{ startsOn: "2026-01-01", endsOn: "2026-12-31" }],
          today: "2026-11-30",
        }}
        range={range}
        report={null}
        saveError={props.saveError}
        onRetrySave={() => undefined}
        onChangeRange={() => undefined}
        onToggleBusiness={() => undefined}
        onSaveEliminations={() => undefined}
        onExportCsv={() => undefined}
      />
    </Frame>
  );
}

const meta = {
  title: "Lanes/Reports/Consolidated",
  component: Consolidated,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Consolidated>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Saving the elimination rules failed. Press Eliminations (1): the drawer says so where the rules are added,
 * with Try again, and the toast that came with it stays until it is dismissed. */
export const EliminationsNotSaved: Story = {
  args: { saveError: "Your elimination rules were not saved" },
};
