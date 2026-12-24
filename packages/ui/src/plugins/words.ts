/** Every string rendered on the Plugins screen, in one place.
 * Plain American English, concise, zero screen-in-sentence references, zero fine print. */

export const words = {
  title: "Plugins",
  lead: "External connectors that bring transactions into your books.",
  empty: "Bring in transactions from banks, payment processors, and custom tools.",
  emptyMember: "An owner can install and configure plugins.",
  installButton: "Install a plugin",
  loading: "Loading plugins…",
  unavailableTitle: "Plugins could not be loaded",
  unavailableBody: "Your books were not changed.",
  tryAgain: "Try again",

  // Empty state quickstart command
  cliInstallLabel: "Or install from the command line",
  cliInstallCommand: (pluginId: string) => `rastrata plugin install ${pluginId}`,
  cliSyncCommand: (pluginId: string) => `rastrata plugin sync ./plugin-${pluginId}`,
  copyCommand: "Copy",
  commandCopied: "Copied",

  // Plugin block header & actions
  paused: "Paused",
  updated: (when: string) => `Updated ${when}`,
  actionsFor: (name: string) => `Actions for ${name}`,
  actionConfigure: "Configure",
  actionTokens: "Access tokens",
  actionPause: "Pause",
  actionResume: "Resume",
  actionRemove: "Remove",

  // Attention rows (orange cell only when something needs the person)
  needAccounts: (names: string) => `Choose an account for ${names}.`,
  chooseAccounts: "Choose accounts",
  syncProblem: (source: string, message: string) => `${source}: ${message}`,

  // Summary rows of each plugin
  columns: {
    source: "Source",
    account: "Account in books",
    updated: "Last synced",
  },
  unassignedAccount: "Not linked yet",
  clearingNote: (accountLabel: string, days: number) =>
    `Matches bank deposits through ${accountLabel} within ${days} ${days === 1 ? "day" : "days"}.`,
  waitingFirstSync: "Ready for its first sync.",

  // Configure, a sheet at the side
  configureTitle: (name: string) => `Configure ${name}`,
  closeSheet: "Close",
  rolesHeading: "Accounts",
  optional: "Optional",
  /** Said once under the Accounts heading, in place of "From chart" on every picker. */
  fromChartHint: "Each account comes from your chart of accounts unless you choose another.",
  noAccount: "Choose an account",
  roleNeedsAccount: "Choose an account.",
  accountsHeading: "Linked accounts",
  sourceKeyLabel: "Source key",
  sourceKeyPlaceholder: "bank:checking_01",
  ledgerAccountLabel: "Account in books",
  startDateLabel: "Start date",
  addAccount: "Add account",
  removeRow: "Remove",
  settingsHeading: "Settings",
  domainsLabel: "Allowed outbound hosts",
  domainsNone: "None (offline only)",
  save: "Save",
  saving: "Saving…",
  saved: "Saved",
  saveFailed: "Could not save changes",

  // Install dialog
  installTitle: "Install a plugin",
  installDescription: "Choose a verified connector or paste a manifest from a custom plugin.",
  catalogSearchLabel: "Search plugins",
  catalogSearchPlaceholder: "Stripe, bank, CSV",
  catalogEmpty: "No matching plugins.",
  catalogInstalled: "Installed",
  /** A catalog card for something already connected another way (Stripe in Settings): it says so, and opens that
   * page in place of Install, so the same money cannot come in twice. */
  catalogConnected: "Connected",
  catalogOpen: "Open",
  catalogOpenLabel: (name: string) => `Open ${name}`,
  catalogTab: "Catalog",
  customTab: "Add your own plugin",
  manifestLabel: "Manifest JSON",
  manifestHint: "Only the manifest is stored. Provider API keys stay on your computer.",
  manifestFileLabel: "Load manifest file",
  previewName: "Plugin",
  previewHosts: "Outbound hosts",
  /** On a catalog card: the only places the plugin talks to, in words. */
  catalogHosts: (hosts: string) => `Connects only to ${hosts}.`,
  previewRoles: "Accounts",
  previewAuth: "Authentication",
  installSubmit: "Install",
  installing: "Installing…",
  cancel: "Cancel",
  installFailed: "Could not install plugin",

  // Remove confirmation dialog
  removeTitle: (name: string) => `Remove ${name}?`,
  removeBody:
    "Access tokens for this plugin are revoked right away. Archived records and posted entries stay in your books.",
  keepPlugin: "Cancel",
  confirmRemove: "Remove plugin",
  removing: "Removing…",

  // Access tokens dialog
  tokensTitle: (name: string) => `${name} access tokens`,
  tokensDescription:
    "Each token can only check status and send transactions for this plugin. It cannot read reports or post entries.",
  tokenLabel: "Label",
  tokenLabelPlaceholder: "Laptop sync",
  tokenExpiry: "Expires in",
  expiryChoices: [
    { value: "30", label: "30 days" },
    { value: "90", label: "90 days" },
    { value: "365", label: "365 days" },
  ] as const,
  createToken: "Create token",
  creatingToken: "Creating…",
  tokenRevealNotice: "Copy this token now. It will not be shown again.",
  tokensEmpty: "No access tokens yet.",
  tokensLoading: "Loading tokens…",
  tokenCreated: (when: string) => `Created ${when}`,
  tokenExpires: (when: string) => `Expires ${when}`,
  tokenLastUsed: (when: string) => `Last used ${when}`,
  tokenRevoked: "Revoked",
  tokenExpired: "Expired",
  revokeToken: "Revoke",
  revokingToken: "Revoking…",
  close: "Done",
} as const;
