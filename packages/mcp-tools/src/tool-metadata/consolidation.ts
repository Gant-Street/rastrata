import type { ToolMetadata } from "./types.ts";

/** MCP tool metadata for multi-company consolidation operations. */
export const consolidationTools: Readonly<Record<string, ToolMetadata>> = {
  "consolidation.source": {
    name: "rastrata_export_consolidation_source",
    title: "Export a business snapshot for consolidation",
    description:
      "Export a pinned, balanced trial-balance and period-activity snapshot for this business so it can be combined with other businesses in a consolidated Profit & Loss or Balance Sheet. An account on a cost of goods sold tax line is marked costOfGoodsSold.",
  },
  "consolidation.compile": {
    name: "rastrata_compile_consolidation",
    title: "Compile consolidated statements",
    description:
      "Compile verified Consolidated Profit & Loss and Consolidated Balance Sheet statements across multiple business snapshots with intercompany eliminations using the accounting kernel. When an account marked costOfGoodsSold has an amount in the dates, the Profit & Loss has a costOfGoodsSold section and a gross profit (income less cost of goods sold) for each business, the eliminations and the group, then a gains section when a gain has an amount; income then holds no gains, expenses holds the other expenses, and net income is unchanged.",
  },
  "consolidation.groups": {
    name: "rastrata_list_consolidation_groups",
    title: "List consolidation groups",
    description:
      "List saved multi-company consolidation groups and their configured intercompany elimination rules.",
  },
  "consolidation.saveGroup": {
    name: "rastrata_save_consolidation_group",
    title: "Save a consolidation group",
    description:
      "Save or update a multi-company consolidation group, member ownership percentages, account mappings, and intercompany elimination rules.",
  },
  "consolidation.deleteGroup": {
    name: "rastrata_delete_consolidation_group",
    title: "Delete a consolidation group",
    description: "Remove a saved multi-company consolidation group configuration.",
    destructive: true,
  },
};
