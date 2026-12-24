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

  // A terminal agent (the block on the hosted page, its dialog, and the block on this computer).
  terminalTitle: "Claude Code, Codex or another terminal agent",
  terminalBody: "Choose what it may do, then run a one-time command in your terminal.",
  connectCli: "Connect a terminal agent",
  cliDialogTitle: "Connect a terminal agent",
  cliDialogDescription: "Choose what it may do, then run the one-time command in your terminal.",
  cliDialogClose: "Close",
  getCommand: "Get a connect code",
  gettingCommand: "Getting a code…",
  codeOnce: "This code works once, for ten minutes.",
  codeRanOut: "That code expired.",
  nowConnected: (name: string) => `${name} is connected.`,
  another: "Connect another",
  install: "Install the command line tool",
  copyCommand: "Copy",
  commandCopied: "Copied",
  commandFailed: "The command could not be created. Try again.",

  // Claude or ChatGPT, by the address they connect to (Claude Code can use it too).
  mcpTitle: "Claude or ChatGPT",
  mcpAddress: "Connector address",
  mcpSteps: [
    "In Claude, open Connectors and add a custom connector. In ChatGPT, turn on Developer mode under Apps and Connectors, then create an app.",
    "Paste the connector address. In Claude Code, add it as an HTTP MCP server instead.",
    "Sign in to Rastrata, then choose your businesses and what the agent may do.",
  ] as readonly string[],

  // OAuth consent screen.
  oauthTitle: (name: string) => `Connect ${name}`,
  oauthSubtitle: (name: string) => `Choose what ${name} may do in your books.`,
  oauthBusiness: "Business",
  oauthBusinesses: "Businesses",
  oauthAllow: (name: string) => `Allow ${name}`,
  oauthAllowing: "Connecting…",
  oauthCancel: "Cancel",
  oauthSignedInAs: "Signed in as",
  oauthExpiry: "Expires in 90 days",
  oauthRenews: "Stays connected while you use it",
  oauthNoBusiness: "Create a business in Rastrata first, then try connecting again.",
  oauthCreateSubtitle: (name: string) => `Add your business to connect with ${name}.`,
  oauthBusinessName: "Business name",
  oauthReferralLabel: "How did you hear about Rastrata?",
  oauthReferralHint: "Optional",
  oauthReferralPlaceholder: "ChatGPT, Claude, Google, a friend, GitHub",
  oauthAddBusiness: "Add business",
  oauthCreatingBusiness: "Creating…",
  oauthDefaultsChange: "Change",
  oauthDefaultsDone: "Done",
  oauthOpenApp: "Open Rastrata",

  // Connected agents table.
  connectedTitle: "Connected",
  colAgent: "Agent",
  colAccess: "Access",
  colLastUsed: "Last used",
  colExpires: "Expires",
  colEnded: "Ended",
  endedTitle: "Ended",
  /** Access given another way (the command line, the API) that is none of the three choices. */
  customAccess: "Custom",
  connectedEmpty: "No agents connected yet.",
  connectedLoading: "Reading what is connected…",
  connectedFailed: "We could not load your connected agents",
  retry: "Try again",
  used: (age: string) => age,
  notUsed: "Never",
  /** The grey line under an agent's name on a phone: "Prepare, used 2 hours ago, expires Feb 15, 2027". */
  separator: ", ",
  usedAgo: (age: string) => `used ${age}`,
  neverUsed: "never used",
  expiresOn: (date: string) => `expires ${date}`,
  /** A connector has no end date while it is used. */
  expiresUnused: "After a year unused",
  expiresUnusedLine: "expires after a year unused",
  endedOn: (date: string) => `ended ${date}`,
  disconnect: "Disconnect",
  disconnectFor: (name: string) => `Disconnect ${name}`,
  disconnecting: "Disconnecting…",
  changes: "Agent activity",
  remove: "Remove",
  removeFor: (name: string) => `Remove ${name}`,
  removing: "Removing…",
  removeFailed: (name: string) => `We could not remove ${name}. Try again.`,
  removed: (name: string) => `${name} was removed`,

  // Disconnecting.
  disconnectTitle: (name: string) => `Disconnect ${name}?`,
  /** How soon it stops: a key on a hosted workspace is good for one short-lived token after the next, so the
   * last one it took runs out within its life (five minutes); on this computer it stops at once. */
  disconnectBody: (minutes?: number) =>
    minutes === undefined
      ? "It stops working at once. What it did stays in the books."
      : `It stops working in this business within ${minutes} minutes. What it did stays in the books.`,
  disconnectKeep: "Cancel",
  disconnectConfirm: "Disconnect",
  disconnectFailed: (name: string) =>
    `${name} is still connected. We could not disconnect it just now. Try again.`,
  disconnected: (name: string) => `${name} was disconnected`,
};
