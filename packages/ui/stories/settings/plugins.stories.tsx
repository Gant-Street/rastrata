import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { expect, within } from "storybook/test";
import {
  type PluginAccountKind,
  type PluginAccountOption,
  type PluginCatalogEntry,
  type PluginDetailItem,
  PluginsView,
  UiProvider,
} from "../../src";

/** The verified catalog as Settings, Plugins offers it (apps/web/src/routes/plugins/catalog.ts), cut to what the
 * dialog shows. */
const manifest = (id: string, name: string, description: string, domain: string) => ({
  id,
  version: "1.0.0",
  name,
  description,
  domains: [domain],
  authKind: "api_key" as const,
  roles: [],
});
const CATALOG: readonly PluginCatalogEntry[] = [
  {
    id: "stripe",
    version: "1.0.0",
    name: "Stripe",
    description:
      "Brings in each Stripe payout with its sales, fees, refunds and tax, and matches it to the bank deposit.",
    tier: "official",
    manifest: manifest(
      "stripe",
      "Stripe",
      "Brings in each Stripe payout with its sales, fees, refunds and tax, and matches it to the bank deposit.",
      "api.stripe.com",
    ),
  },
  {
    id: "ramp",
    version: "1.0.0",
    name: "Ramp",
    description: "Brings in your Ramp card spending with memos and receipts.",
    tier: "official",
    manifest: manifest(
      "ramp",
      "Ramp",
      "Brings in your Ramp card spending with memos and receipts.",
      "api.ramp.com",
    ),
  },
];

const none = () => undefined;

/** Settings, Plugins on a person's own computer with nothing installed, and the dialog that installs one open on its
 * catalog. */
function Plugins(props: {
  readonly stripeConnected?: boolean;
  readonly plugins?: readonly PluginDetailItem[];
  readonly accounts?: readonly PluginAccountOption[];
}) {
  return (
    <UiProvider>
      <div class="rt-theme" style={{ "max-width": "56rem" }}>
        <PluginsView
          plugins={props.plugins ?? []}
          catalog={CATALOG}
          connectedElsewhere={props.stripeConnected ? { stripe: "/settings/stripe" } : undefined}
          accounts={props.accounts ?? []}
          loading={false}
          canConfigure
          canManageTokens
          installOpen={props.plugins === undefined}
          removingPlugin={null}
          tokensPlugin={null}
          tokens={[]}
          onRetry={none}
          onOpenInstall={none}
          onCloseInstall={none}
          onInstall={none}
          onSavePlugin={none}
          onToggleEnabled={none}
          onAskRemove={none}
          onCancelRemove={none}
          onConfirmRemove={none}
          onOpenTokens={none}
          onCloseTokens={none}
          onCreateToken={none}
          onRevokeToken={none}
        />
      </div>
    </UiProvider>
  );
}

const meta = {
  title: "Lanes/Settings/Plugins",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const catalogRow = async (name: string) => {
  const dialog = await within(document.body).findByRole("dialog", { name: "Install a plugin" });
  const row = within(dialog)
    .getAllByRole("listitem")
    .find((item) => item.textContent?.includes(name));
  if (!row) throw new Error(`No ${name} in the catalog`);
  return within(row);
};

/** Nothing connected: each plugin of the catalog is installed in one press. */
export const Catalog: Story = {
  render: () => <Plugins />,
  play: async () => {
    const stripe = await catalogRow("Stripe");
    await expect(stripe.getByRole("button", { name: "Install" })).toBeVisible();
  },
};

/** Stripe is connected in Settings, Stripe: its card says so and opens that page in place of Install, so the same
 * payouts cannot come in twice, and the command line example names Ramp. */
export const CatalogStripeConnected: Story = {
  render: () => <Plugins stripeConnected />,
  play: async () => {
    const stripe = await catalogRow("Stripe");
    await expect(stripe.getByText("Connected")).toBeVisible();
    await expect(stripe.queryByRole("button", { name: "Install" })).toBeNull();
    await expect(stripe.getByRole("link", { name: "Open Stripe" })).toHaveAttribute(
      "href",
      "/settings/stripe",
    );
    const ramp = await catalogRow("Ramp");
    await expect(ramp.getByRole("button", { name: "Install" })).toBeVisible();
  },
};

/** The chart a business with Stripe has: the accounts the plugin's kinds of money go to. */
const STRIPE_CHART: readonly PluginAccountOption[] = [
  { value: "1000", label: "1000 Business checking", kind: "asset" },
  { value: "1110", label: "1110 Stripe payouts on the way", kind: "asset" },
  { value: "2200", label: "2200 Sales tax payable", kind: "liability" },
  { value: "4000", label: "4000 Sales", kind: "income" },
  { value: "4050", label: "4050 Refunds", kind: "income" },
  { value: "6025", label: "6025 Stripe fees", kind: "expense" },
  { value: "6030", label: "6030 Chargebacks and disputes", kind: "expense" },
];

/** The account each of the plugin's kinds of money goes to, in the chart above. */
const STRIPE_ACCOUNTS: Record<string, string | null> = {
  "payouts.in-transit": "1110",
  "revenue.sales": "4000",
  "tax.sales": "2200",
  refunds: "4050",
  chargebacks: "6030",
  "stripe.fees": "6025",
  "stripe.adjustments": null,
};

/** What the Stripe plugin's manifest (packages/plugin-stripe/manifest.json) says, copied here: a story reads only
 * from packages/ui, so it does not import another package's files. */
const stripeManifest = {
  id: "stripe",
  version: "1.1.0",
  name: "Stripe",
  description:
    "Imports Stripe payouts as balanced multi-leg entries (sales, tax, refunds, disputes, fees) with automatic bank-deposit clearing.",
  domains: ["api.stripe.com"],
  authLabel: "Stripe restricted read-only key",
  authEnvVar: "RASTRATA_PLUGIN_STRIPE_KEY",
  roles: [
    {
      key: "payouts.in-transit",
      label: "Payouts on the way",
      kind: "asset",
      required: true,
      defaultRoleKey: "payouts.in-transit",
    },
    {
      key: "revenue.sales",
      label: "Sales",
      kind: "income",
      required: true,
      defaultRoleKey: "revenue.sales",
    },
    {
      key: "tax.sales",
      label: "Sales tax payable",
      kind: "liability",
      required: true,
      defaultRoleKey: "tax.sales",
    },
    {
      key: "refunds",
      label: "Refunds",
      kind: "income",
      required: true,
      defaultRoleKey: "refunds",
    },
    {
      key: "chargebacks",
      label: "Chargebacks and disputes",
      kind: "expense",
      required: true,
      defaultRoleKey: "chargebacks",
    },
    {
      key: "stripe.fees",
      label: "Stripe fees",
      kind: "expense",
      required: true,
      defaultRoleKey: "stripe.fees",
    },
    {
      key: "stripe.adjustments",
      label: "Other Stripe adjustments",
      kind: "expense",
      required: false,
      defaultRoleKey: "stripe.adjustments",
    },
  ],
  clearing: {
    role: "payouts.in-transit",
    windowDays: 7,
  },
} as const;

/** The Stripe plugin installed on a person's own computer, read from the plugin's own manifest: its version and the
 * names of its kinds of money are the ones the plugin ships with. */
const STRIPE_PLUGIN: PluginDetailItem = {
  pluginId: stripeManifest.id,
  version: stripeManifest.version,
  name: stripeManifest.name,
  description: stripeManifest.description,
  enabled: true,
  ready: true,
  domains: stripeManifest.domains,
  authKind: "api_key",
  authLabel: stripeManifest.authLabel,
  authEnvVar: stripeManifest.authEnvVar,
  config: [],
  roles: stripeManifest.roles.map((role) => {
    const accountId = STRIPE_ACCOUNTS[role.key] ?? null;
    return {
      role: role.key,
      label: role.label,
      kind: role.kind as PluginAccountKind,
      required: role.required,
      accountId,
      source: accountId ? "roleKey" : "unmapped",
      problem: null,
    };
  }),
  accountMap: [],
  clearing: stripeManifest.clearing,
  cursors: [],
  installedAt: "2026-12-12T09:00:00.000Z",
  updatedAt: "2026-12-12T09:00:00.000Z",
};

/** The Stripe plugin's accounts, as Configure lists them, with the names the plugin gives its kinds of money: its
 * payouts wait in Stripe payouts on the way, and that kind of money is called "Payouts on the way", as everywhere else
 * (it said "Payouts in transit" before the plugin's 1.1.0). */
export const StripePluginAccounts: Story = {
  render: () => <Plugins plugins={[STRIPE_PLUGIN]} accounts={STRIPE_CHART} />,
  play: async () => {
    const configure = await within(document.body).findByRole("button", { name: "Configure" });
    configure.click();
    const sheet = await within(document.body).findByRole("dialog", { name: "Configure Stripe" });
    await expect(within(sheet).getByText("Sales tax payable")).toBeVisible();
  },
};
