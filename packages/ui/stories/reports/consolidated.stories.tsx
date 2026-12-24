import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  type ConsolidatedAccountChoice,
  type ConsolidatedEliminationRuleView,
  type ConsolidatedReportDataView,
  ConsolidatedReportView,
  type ConsolidatedStatementRowView,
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

/** One account's figures for the bakery and the catering business, the elimination, and the sum. */
const cells = (bakery: string, catering: string) => [
  { workspaceId: "ws-bakery", name: "Harbor Bakery LLC", amount: bakery },
  { workspaceId: "ws-catering", name: "Harbor Catering LLC", amount: catering },
];
const account = (
  code: string,
  name: string,
  role: string,
  [bakery, catering, elimination, consolidated]: readonly [string, string, string, string],
): ConsolidatedStatementRowView => ({
  code,
  name,
  role,
  byEntity: cells(bakery, catering),
  elimination,
  consolidated,
});
const section = (
  label: string,
  rows: readonly ConsolidatedStatementRowView[],
  [bakery, catering, elimination, consolidated]: readonly [string, string, string, string],
) => ({
  label,
  rows,
  byEntityTotal: cells(bakery, catering),
  eliminationTotal: elimination,
  consolidatedTotal: consolidated,
});

/** November for both businesses, worked by hand. The bakery buys ingredients to sell and the caterer food
 * and supplies, so both have cost of goods sold. The 3,000.00 management fee the caterer pays the bakery is
 * eliminated on both sides, and the bakery sold an old oven at a 450.00 gain. Income 70,500.00 less 20,550.50
 * of goods is a gross profit of 49,949.50; with the 450.00 gain and less 24,950.00 of other expenses, a net
 * income of 25,449.50. */
const withCostOfGoods: ConsolidatedReportDataView = {
  groupName: "Harbor businesses",
  currency: "USD",
  from: "2026-11-01",
  asOf: "2026-11-30",
  verified: true,
  entities: [
    {
      workspaceId: "ws-bakery",
      name: "Harbor Bakery LLC",
      currency: "USD",
      ownershipPercent: "100",
    },
    {
      workspaceId: "ws-catering",
      name: "Harbor Catering LLC",
      currency: "USD",
      ownershipPercent: "100",
    },
  ],
  profitLoss: {
    income: section(
      "Income",
      [
        account("4000", "Sales", "income", ["42000.00", "28500.00", "0.00", "70500.00"]),
        account("4100", "Management fees", "income", ["3000.00", "0.00", "-3000.00", "0.00"]),
      ],
      ["45000.00", "28500.00", "-3000.00", "70500.00"],
    ),
    costOfGoodsSold: section(
      "Cost of goods sold",
      [
        account("5000", "Cost of goods sold: Ingredients and supplies", "expense", [
          "12400.50",
          "8150.00",
          "0.00",
          "20550.50",
        ]),
      ],
      ["12400.50", "8150.00", "0.00", "20550.50"],
    ),
    grossProfitByEntity: cells("32599.50", "20350.00"),
    grossProfitElimination: "-3000.00",
    grossProfitConsolidated: "49949.50",
    gains: section(
      "Gains",
      [account("4900", "Gain on sale of equipment", "gain", ["450.00", "0.00", "0.00", "450.00"])],
      ["450.00", "0.00", "0.00", "450.00"],
    ),
    expenses: section(
      "Expenses",
      [
        account("6000", "Rent", "expense", ["4500.00", "3200.00", "0.00", "7700.00"]),
        account("6100", "Management fees", "expense", ["0.00", "3000.00", "-3000.00", "0.00"]),
        account("6200", "Wages", "expense", ["9800.00", "7450.00", "0.00", "17250.00"]),
      ],
      ["14300.00", "13650.00", "-3000.00", "24950.00"],
    ),
    netIncomeByEntity: cells("18749.50", "6700.00"),
    netIncomeElimination: "0.00",
    netIncomeConsolidated: "25449.50",
  },
  balanceSheet: {
    assets: section(
      "Assets",
      [
        account("1000", "Cash", "asset", ["60450.00", "25000.00", "0.00", "85450.00"]),
        account("1200", "Due from Catering", "asset", ["5000.00", "0.00", "-5000.00", "0.00"]),
      ],
      ["65450.00", "25000.00", "-5000.00", "85450.00"],
    ),
    liabilities: section(
      "Liabilities",
      [account("2200", "Due to Bakery", "liability", ["0.00", "5000.00", "-5000.00", "0.00"])],
      ["0.00", "5000.00", "-5000.00", "0.00"],
    ),
    equity: section(
      "Equity",
      [
        account("3000", "Owner capital", "equity", ["46700.50", "13300.00", "0.00", "60000.50"]),
        account("", "Net income", "equity", ["18749.50", "6700.00", "0.00", "25449.50"]),
      ],
      ["65450.00", "20000.00", "0.00", "85450.00"],
    ),
    liabilitiesAndEquityByEntity: cells("65450.00", "25000.00"),
    liabilitiesAndEquityElimination: "-5000.00",
    liabilitiesAndEquityConsolidated: "85450.00",
    balances: true,
  },
  appliedEliminations: [
    {
      id: "elim-1",
      description: "Monthly management fee",
      statement: "profitLoss",
      debitWorkspaceName: "Harbor Bakery LLC",
      debitAccountName: "Management fees",
      creditWorkspaceName: "Harbor Catering LLC",
      creditAccountName: "Management fees",
      amount: "3000.00",
      autoMatched: true,
    },
  ],
  diagnostics: [],
};

/** The same two businesses with Stripe connected to each: a payout was on its way to each bank at the end of
 * November, listed under Stripe (each business's own Stripe account is 0.00 between payouts). Cash is that much
 * lower, so every total is the same. */
const withStripe: ConsolidatedReportDataView = {
  ...withCostOfGoods,
  balanceSheet: {
    ...withCostOfGoods.balanceSheet,
    assets: section(
      "Assets",
      [
        account("1000", "Cash", "asset", ["59200.00", "24619.60", "0.00", "83819.60"]),
        account("1100", "Stripe", "asset", ["0.00", "0.00", "0.00", "0.00"]),
        {
          ...account("1110", "Stripe payouts on the way", "asset", [
            "1250.00",
            "380.40",
            "0.00",
            "1630.40",
          ]),
          detailOf: "Stripe",
        },
        account("1200", "Due from Catering", "asset", ["5000.00", "0.00", "-5000.00", "0.00"]),
      ],
      ["65450.00", "25000.00", "-5000.00", "85450.00"],
    ),
  },
};

function Consolidated(props: { saveError?: string; report?: ConsolidatedReportDataView }) {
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
        report={props.report ?? null}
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

/** Two businesses that sell goods: their cost of goods sold has its own section after the income, with the
 * gross profit under it, then the gains, the other expenses and net income. A business with none shows 0.00
 * there. */
export const WithCostOfGoodsSold: Story = { args: { report: withCostOfGoods } };

/** The balance sheet of two businesses with Stripe: each business's payouts on the way are listed under Stripe,
 * with every column its own and the totals as they were. Press Balance sheet. */
export const WithStripe: Story = { args: { report: withStripe } };
