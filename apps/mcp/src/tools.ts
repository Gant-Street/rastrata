import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { BOOKKEEPING_GUIDE_TOOL, NEW_OPERATION_TOOL, type MappedTool } from "@rastrata/mcp-tools";
import type { ApplicationClient } from "./client.ts";

export {
  BOOKKEEPING_GUIDE_TOOL,
  NEW_OPERATION_TOOL,
  allowsOperation,
  hiddenOperations,
  inlineSchema,
  mappedTools,
  operationIdSchema,
  toolDescription,
  type MappedTool,
} from "@rastrata/mcp-tools";

export function availableTools(client: ApplicationClient, mapped: readonly MappedTool[]): Tool[] {
  return [
    ...mapped.filter((item) => client.allows(item.operation)).map((item) => item.tool),
    NEW_OPERATION_TOOL,
    BOOKKEEPING_GUIDE_TOOL,
  ];
}
