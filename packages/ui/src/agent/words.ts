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
  intro: "Connect Claude Code, Codex or another agent to your books.",

  // Access level. Three clean modes: draft for approval, read only, or auto (full access).
  choiceTitle: "Access level",
  choices: {
    draft: {
      name: "Prepare",
      label: "Prepare, for my approval",
      detail: "Reads and drafts entries. Nothing is posted until you accept it.",
      ask: "Review this week’s transactions and show me what you would post.",
    },
    "read-only": {
      name: "Read only",
      label: "Read only",
      detail: "Reads balances, transactions and reports. Cannot change anything.",
      ask: "How did last month go?",
    },
    auto: {
      name: "Auto",
      label: "Auto (full access)",
      detail: "Sets up, imports, posts, reconciles and closes periods. Every change is logged.",
      ask: "Set up my books and migrate my history from Xero.",
    },
  },

  // The one command.
  commandTitle: "Run in your agent's folder",
  getCommand: "Get the command",
  gettingCommand: "Getting the command…",
  codeOnce: "The code works once, for ten minutes.",
  codeRanOut: "That code ran out.",
  nowConnected: (name: string) => `${name} is connected.`,
  another: "Connect another",
  install: "Install the command line",
  copyCommand: "Copy",
  commandCopied: "Copied",
  commandFailed: "The command could not be made. Try again.",

  // Quiet prompt hint under the command.
  askTitle: "Try asking",
  askHint: (prompt: string) => `Try asking: “${prompt}”`,

  // What is connected.
  connectedTitle: "Connected",
  connectedEmpty: "No agents connected yet.",
  connectedLoading: "Reading what is connected…",
  connectedFailed: "What is connected could not be read",
  retry: "Try again",
  used: (age: string) => `Used ${age}`,
  notUsed: "Not used yet",
  ends: (date: string) => `Ends ${date}`,
  ended: (date: string) => `Ended ${date}`,
  disconnect: "Disconnect",
  disconnectFor: (name: string) => `Disconnect ${name}`,
  disconnecting: "Disconnecting…",
  changes: "What agents changed",

  // Disconnecting.
  disconnectTitle: (name: string) => `Disconnect ${name}?`,
  disconnectBody: "It stops working within a few minutes. What it did stays in the books.",
  disconnectKeep: "Keep it",
  disconnectConfirm: "Disconnect",
  disconnectFailed: "It could not be disconnected. It is still connected.",
  disconnected: (name: string) => `${name} was disconnected`,
};
