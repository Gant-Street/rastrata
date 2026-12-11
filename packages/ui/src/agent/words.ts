/** Every word the Agents components own, in one place, in plain terms: say what happened and what to do
 * next, and never claim an outcome that is not confirmed. Data (names, dates) is never in this file. */
import type { TokenPermission } from "./types";

export const permissionWords: Record<
  TokenPermission,
  { name: string; effect: string; changesBooks: boolean }
> = {
  read: {
    name: "Read",
    effect:
      "See the chart of accounts, transactions, reports and what is waiting for review. Always included.",
    changesBooks: false,
  },
  draft: {
    name: "Draft",
    effect:
      "Save drafts, prepare entries, bring bank and Stripe transactions in for review, categorize them, write rules and start reconciliations. Nothing is posted.",
    changesBooks: false,
  },
  post: {
    name: "Post",
    effect:
      "Post prepared entries and reviewed transactions to the books. Posting is permanent: a mistake is fixed with a reversal, never by editing.",
    changesBooks: true,
  },
  configure: {
    name: "Configure",
    effect:
      "Change how the books are set up: accounts, tags and tax lines, the calendar, where transactions come from, Stripe and classifier settings, and make backups and exports.",
    changesBooks: true,
  },
  correct: {
    name: "Correct",
    effect: "Reverse posted journals.",
    changesBooks: true,
  },
  close: {
    name: "Close",
    effect:
      "Finish or void reconciliations, close and reopen accounting periods and close a fiscal year.",
    changesBooks: true,
  },
};

export const words = {
  title: "Agents",
  intro: "Connect Claude, ChatGPT, or a coding agent to your books.",
  introLocal: "Connect Claude Code, Codex, or another command-line agent to your books.",

  // Access level. Three clean modes: auto (full access), prepare for approval, or read only.
  choiceTitle: "Access level",
  choices: {
    draft: {
      name: "Prepare",
      label: "Prepare, for my approval",
      detail: "Reads and drafts entries. Nothing is posted until you accept it.",
    },
    "read-only": {
      name: "Read only",
      label: "Read only",
      detail: "Reads balances, transactions and reports. Cannot change anything.",
    },
    auto: {
      name: "Auto",
      label: "Auto (full access)",
      detail: "Sets up, imports, posts, reconciles and closes periods. Every change is logged.",
    },
  },

  // Command-line connection (header CTA, modal, and local CLI card).
  connectCli: "Connect CLI",
  cliTitle: "Command line",
  cliDialogTitle: "Connect command line",
  cliDialogDescription: "Choose an access level, then run the one-time command in your terminal.",
  cliDialogClose: "Close",
  getCommand: "Get command",
  gettingCommand: "Getting command…",
  codeOnce: "This code works once, for ten minutes.",
  codeRanOut: "That code expired.",
  nowConnected: (name: string) => `${name} is connected.`,
  another: "Connect another",
  install: "Install CLI",
  copyCommand: "Copy",
  commandCopied: "Copied",
  commandFailed: "The command could not be created. Try again.",

  // Remote MCP server card (Claude, ChatGPT, Claude Code).
  mcpTitle: "MCP server",
  mcpClients: "Claude, ChatGPT, Claude Code",
  mcpSteps: [
    "In Claude, open Connectors and add a custom connector. In ChatGPT, enable Developer mode under Apps & Connectors and create an app.",
    "Paste the URL above, or add it in Claude Code as an HTTP MCP server.",
    "Sign in to Rastrata to pick your business and access level.",
  ] as readonly string[],

  // OAuth consent screen.
  oauthTitle: (name: string) => `Connect ${name}`,
  oauthSubtitle: (name: string) => `Choose what ${name} may do in your books.`,
  oauthBusiness: "Business",
  oauthAllow: (name: string) => `Allow ${name}`,
  oauthAllowing: "Connecting…",
  oauthCancel: "Cancel",
  oauthSignedInAs: "Signed in as",
  oauthExpiry: "Expires in 90 days",
  oauthNoBusiness: "Create a business in Rastrata first, then try connecting again.",
  oauthOpenApp: "Open Rastrata",

  // Connected agents table.
  connectedTitle: "Connected",
  colAgent: "Agent",
  colAccess: "Access",
  colLastUsed: "Last used",
  connectedEmpty: "No agents connected yet.",
  connectedLoading: "Reading what is connected…",
  connectedFailed: "We could not load your connected agents",
  retry: "Try again",
  used: (age: string) => age,
  notUsed: "Never",
  ends: (date: string) => `Ends ${date}`,
  ended: (date: string) => `Ended ${date}`,
  disconnect: "Disconnect",
  disconnectFor: (name: string) => `Disconnect ${name}`,
  disconnecting: "Disconnecting…",
  changes: "Agent activity",

  // Disconnecting.
  disconnectTitle: (name: string) => `Disconnect ${name}?`,
  disconnectBody: "It stops working within a few minutes. What it did stays in the books.",
  disconnectKeep: "Cancel",
  disconnectConfirm: "Disconnect",
  disconnectFailed: "It could not be disconnected. It is still connected.",
  disconnected: (name: string) => `${name} was disconnected`,
};
