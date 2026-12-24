import {
  array,
  date,
  hash,
  id,
  money,
  nullable,
  object,
  operation,
  ref,
  revision,
  role,
  signedMoney,
  text,
  type Schema,
} from "../../schema-kit.ts";
import type { SliceSchema } from "../types.ts";

const flag: Schema = { type: "boolean" };
const oneOf = (...values: string[]): Schema => ({ type: "string", enum: values });
const nonEmptyText = (maxLength: number): Schema => ({
  ...text(maxLength),
  minLength: 1,
  pattern: "\\S",
});

const definitions: Readonly<Record<string, Schema>> = {
  ConsolidationControlKind: oneOf("controlled", "jointlyControlled", "significantInfluence"),

  ConsolidationEntityRef: object({
    workspaceId: text(120),
    name: text(120),
    currency: text(3),
    ownershipPercent: text(20),
    bookRevision: revision,
    populationHash: hash,
  }),

  ConsolidationGroupMember: object(
    {
      workspaceId: nonEmptyText(120),
      name: nonEmptyText(120),
      ownershipPercent: text(20),
      control: ref("ConsolidationControlKind"),
    },
    ["workspaceId", "name"],
  ),

  ConsolidationEliminationRule: object(
    {
      id,
      description: nonEmptyText(200),
      debitWorkspaceId: nonEmptyText(120),
      debitAccountCode: id,
      creditWorkspaceId: nonEmptyText(120),
      creditAccountCode: id,
      amount: nullable(money),
    },
    [
      "id",
      "description",
      "debitWorkspaceId",
      "debitAccountCode",
      "creditWorkspaceId",
      "creditAccountCode",
    ],
  ),

  ConsolidationAccountOverride: object({
    sourceWorkspaceId: nonEmptyText(120),
    sourceAccountCode: id,
    targetCode: id,
    targetName: nonEmptyText(120),
  }),

  ConsolidationGroup: object({
    id,
    name: nonEmptyText(120),
    currency: text(3),
    members: array(ref("ConsolidationGroupMember"), 50),
    eliminations: array(ref("ConsolidationEliminationRule"), 200),
    accountOverrides: array(ref("ConsolidationAccountOverride"), 500),
    updatedAt: text(40),
  }),

  ConsolidationGroupsInput: object({}, []),

  ConsolidationGroupsOutput: object({
    groups: array(ref("ConsolidationGroup"), 100),
  }),

  ConsolidationSaveGroupInput: object(
    {
      id,
      name: nonEmptyText(120),
      currency: text(3),
      members: array(ref("ConsolidationGroupMember"), 50),
      eliminations: array(ref("ConsolidationEliminationRule"), 200),
      accountOverrides: array(ref("ConsolidationAccountOverride"), 500),
    },
    ["name", "members"],
  ),

  ConsolidationDeleteGroupInput: object({
    groupId: id,
  }),

  ConsolidationDeleteGroupOutput: object({
    deleted: flag,
    groupId: id,
  }),

  ConsolidationSourceInput: object(
    {
      from: date,
      asOf: date,
      workspaceId: text(120),
      name: text(120),
    },
    ["asOf"],
  ),

  /** `costOfGoodsSold` is true on an expense account whose tax line on `asOf` is a cost of goods sold line,
   * which the consolidated profit and loss shows under Cost of goods sold. `detailOf` is the id of the
   * account this one is listed under on the business's balance sheet (Stripe's payouts on the way, under
   * the Stripe balance); absent, it is a line of its own. */
  ConsolidationSourceAccount: object(
    {
      id,
      code: id,
      name: text(120),
      role,
      periodSigned: signedMoney,
      cumulativeSigned: signedMoney,
      samplePostingId: nullable(id),
      costOfGoodsSold: flag,
      detailOf: id,
    },
    ["id", "code", "name", "role", "periodSigned", "cumulativeSigned", "samplePostingId"],
  ),

  ConsolidationSourceOutput: object({
    workspaceId: nonEmptyText(120),
    name: nonEmptyText(120),
    currency: text(3),
    from: date,
    asOf: date,
    bookRevision: revision,
    postingSequence: revision,
    populationHash: hash,
    accounts: array(ref("ConsolidationSourceAccount"), 1000),
    netIncome: signedMoney,
    trialBalanceZero: flag,
  }),

  ConsolidationCompileInput: object(
    {
      from: date,
      asOf: date,
      currency: text(3),
      groupName: text(120),
      sources: array(ref("ConsolidationSourceOutput"), 50),
      members: array(ref("ConsolidationGroupMember"), 50),
      eliminations: array(ref("ConsolidationEliminationRule"), 200),
      accountOverrides: array(ref("ConsolidationAccountOverride"), 500),
    },
    ["from", "asOf", "sources"],
  ),

  ConsolidationEntityAmount: object({
    workspaceId: text(120),
    name: text(120),
    amount: signedMoney,
  }),

  /** `detailOf` is the name of the row this one is listed under, right after it, as a business's own
   * balance sheet lists Stripe's payouts on the way under Stripe. It groups lines and nothing else:
   * every row keeps its own figures, and a row listed above a detail stays even when it is all zero. */
  ConsolidationStatementRow: object(
    {
      // Empty for a row that is no one account (the earnings of every year, the non-controlling interest).
      code: text(120),
      name: text(120),
      role,
      detailOf: text(120),
      byEntity: array(ref("ConsolidationEntityAmount"), 50),
      elimination: signedMoney,
      consolidated: signedMoney,
    },
    ["code", "name", "role", "byEntity", "elimination", "consolidated"],
  ),

  ConsolidationStatementSection: object({
    label: text(80),
    rows: array(ref("ConsolidationStatementRow"), 500),
    byEntityTotal: array(ref("ConsolidationEntityAmount"), 50),
    eliminationTotal: signedMoney,
    consolidatedTotal: signedMoney,
  }),

  /** `costOfGoodsSold` and the gross profit (income less cost of goods sold) are there when a business's cost
   * of goods sold account has an amount in the period; `expenses` then holds the other expenses. On such a
   * statement the gains are not in `income`: `gains` holds them, after the gross profit, whenever one has an
   * amount, as on a business's own profit and loss. Net income is income less cost of goods sold, plus gains,
   * less expenses. Without cost of goods sold, gains stay in `income` as they always were. */
  ConsolidationProfitLoss: object(
    {
      income: ref("ConsolidationStatementSection"),
      costOfGoodsSold: ref("ConsolidationStatementSection"),
      grossProfitByEntity: array(ref("ConsolidationEntityAmount"), 50),
      grossProfitElimination: signedMoney,
      grossProfitConsolidated: signedMoney,
      gains: ref("ConsolidationStatementSection"),
      expenses: ref("ConsolidationStatementSection"),
      netIncomeByEntity: array(ref("ConsolidationEntityAmount"), 50),
      netIncomeElimination: signedMoney,
      netIncomeConsolidated: signedMoney,
    },
    ["income", "expenses", "netIncomeByEntity", "netIncomeElimination", "netIncomeConsolidated"],
  ),

  ConsolidationBalanceSheet: object({
    assets: ref("ConsolidationStatementSection"),
    liabilities: ref("ConsolidationStatementSection"),
    equity: ref("ConsolidationStatementSection"),
    liabilitiesAndEquityByEntity: array(ref("ConsolidationEntityAmount"), 50),
    liabilitiesAndEquityElimination: signedMoney,
    liabilitiesAndEquityConsolidated: signedMoney,
    balances: flag,
  }),

  ConsolidationAppliedElimination: object({
    id,
    description: text(200),
    statement: oneOf("profitLoss", "balanceSheet"),
    debitWorkspaceName: text(120),
    debitAccountName: text(120),
    creditWorkspaceName: text(120),
    creditAccountName: text(120),
    amount: money,
    autoMatched: flag,
  }),

  ConsolidationCompileOutput: object({
    groupName: text(120),
    currency: text(3),
    from: date,
    asOf: date,
    verified: flag,
    compilationId: id,
    compilationHash: hash,
    entities: array(ref("ConsolidationEntityRef"), 50),
    profitLoss: ref("ConsolidationProfitLoss"),
    balanceSheet: ref("ConsolidationBalanceSheet"),
    appliedEliminations: array(ref("ConsolidationAppliedElimination"), 200),
    diagnostics: array(text(500), 50),
  }),
};

export const consolidationSchema: SliceSchema = {
  name: "consolidation",
  preparedPermissions: {},
  definitions,
  operations: [
    operation(
      "consolidation.source",
      "Export a pinned, balanced trial-balance and period-activity snapshot of this business for multi-company consolidation.",
      "read",
      "ConsolidationSourceInput",
      false,
      "ConsolidationSourceOutput",
    ),
    operation(
      "consolidation.compile",
      "Compile verified consolidated Profit & Loss and Balance Sheet statements across multiple businesses with intercompany eliminations using the accounting kernel. When a business's expense account on a cost of goods sold tax line has an amount in the period, the profit and loss adds a Cost of goods sold section and the gross profit it leaves (income less cost of goods sold), then a Gains section when a gain has an amount, and Expenses holds the rest; net income does not change.",
      "read",
      "ConsolidationCompileInput",
      false,
      "ConsolidationCompileOutput",
    ),
    operation(
      "consolidation.groups",
      "List saved multi-company consolidation groups and their intercompany elimination rules.",
      "read",
      "ConsolidationGroupsInput",
      false,
      "ConsolidationGroupsOutput",
    ),
    operation(
      "consolidation.saveGroup",
      "Save or update a multi-company consolidation group, account mappings, and intercompany elimination rules.",
      "configure",
      "ConsolidationSaveGroupInput",
      true,
      "ConsolidationGroup",
    ),
    operation(
      "consolidation.deleteGroup",
      "Delete a saved multi-company consolidation group.",
      "configure",
      "ConsolidationDeleteGroupInput",
      true,
      "ConsolidationDeleteGroupOutput",
    ),
  ],
};
