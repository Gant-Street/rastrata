import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import {
  BOOKKEEPING_GUIDE_TOOL,
  NEW_OPERATION_TOOL,
  UPLOAD_STATEMENT_TOOL,
  type MappedTool,
} from "@rastrata/mcp-tools";
import type { ApplicationClient } from "./client.ts";

export {
  BOOKKEEPING_GUIDE_INPUT_SCHEMA,
  BOOKKEEPING_GUIDE_TOOL,
  NEW_OPERATION_INPUT_SCHEMA,
  NEW_OPERATION_TOOL,
  UPLOAD_STATEMENT_INPUT_SCHEMA,
  UPLOAD_STATEMENT_MAX_BYTES,
  UPLOAD_STATEMENT_MEDIA_TYPES,
  UPLOAD_STATEMENT_TOOL,
  allowsOperation,
  hiddenOperations,
  inlineSchema,
  mappedTools,
  newOperationIds,
  operationIdSchema,
  toolDescription,
  type MappedTool,
} from "@rastrata/mcp-tools";

export function availableTools(client: ApplicationClient, mapped: readonly MappedTool[]): Tool[] {
  return [
    ...mapped.filter((item) => client.allows(item.operation)).map((item) => item.tool),
    ...(client.permissions.includes("draft") ? [UPLOAD_STATEMENT_TOOL] : []),
    NEW_OPERATION_TOOL,
    BOOKKEEPING_GUIDE_TOOL,
  ];
}
