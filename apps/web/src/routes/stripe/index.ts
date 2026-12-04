import { whenTheServiceCan } from "../../service-needs.tsx";
import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const StripePage = screen(() => import("./page.tsx"), "StripePage");
const StripePayoutsPage = screen(() => import("./page.tsx"), "StripePayoutsPage");

// Stripe is one of the two cards on Settings, Connections for self-hosted services; on the hosted service,
// where the owner connects Stripe with one button, it lives directly in Settings under Connections. That page
// is the connection. The payouts, which are read and matched and not set, are a page under Accounts: the
// Stripe row there and Home's line about payouts open it (docs/reference/program/settings.md).
export const ui: LaneUi = {
  routes: [
    {
      path: "/accounts/stripe",
      component: whenTheServiceCan("stripe", StripePayoutsPage),
      nav: {
        section: "accounts",
        label: "Stripe payouts",
        parent: "/accounts",
        needs: "stripe",
        keywords: ["stripe", "payouts", "match deposit", "sales", "fees"],
      },
    },
    {
      path: "/settings/stripe",
      component: whenTheServiceCan("stripe", StripePage),
      nav: { section: "settings", parent: "/settings/connections", needs: "connections" },
    },
    {
      path: "/settings/stripe",
      component: whenTheServiceCan("stripe", StripePage),
      nav: {
        section: "settings",
        label: "Stripe",
        group: "Connections",
        order: 45,
        needs: "stripeApp",
        keywords: ["stripe", "connect", "disconnect", "sync", "start date"],
      },
    },
  ],
  homeCards: [],
};
