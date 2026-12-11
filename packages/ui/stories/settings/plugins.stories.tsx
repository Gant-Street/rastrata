import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { expect, within } from "storybook/test";
import { type PluginCatalogEntry, PluginsView, UiProvider } from "../../src";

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
function Plugins(props: { readonly stripeConnected?: boolean }) {
  return (
    <UiProvider>
      <div class="rt-theme" style={{ "max-width": "56rem" }}>
        <PluginsView
          plugins={[]}
          catalog={CATALOG}
          connectedElsewhere={props.stripeConnected ? { stripe: "/settings/stripe" } : undefined}
          accounts={[]}
          loading={false}
          canConfigure
          canManageTokens
          installOpen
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
