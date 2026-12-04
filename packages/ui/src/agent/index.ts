// Components for Settings, Agents: remote MCP server setup, CLI connect modal, connected agents table, and OAuth consent.
// Export them here; the package index re-exports this file.
export { AgentCliDialog } from "./cli-dialog";
export { AgentConnect } from "./connect";
export { AgentMcpCard } from "./mcp-card";
export {
  OAuthConsent,
  type OAuthConsentProps,
  type OAuthConsentWorkspace,
} from "./oauth-consent";
export { AgentConnectedList, agentDisconnectId } from "./connected";
export { AgentDisconnectDialog } from "./disconnect-dialog";
export { type AgentHomeSummary, summarizeTokens } from "./summary";
export { CopyButton, copyText } from "./copy";
export {
  AGENT_CHOICES,
  accessName,
  choicesFor,
  connectCommand,
  connectedLine,
  connectedRows,
  lastUsedText,
  localConnectCommand,
  permissionList,
} from "./text";
export { permissionWords, words as agentWords } from "./words";
export type {
  AgentChoice,
  AgentChoiceId,
  AgentConnectedRow,
  AgentTokenRow,
  OwnerAccess,
  TokenPermission,
  TokenStatus,
} from "./types";
