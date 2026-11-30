import { whenTheServiceCan } from "../../service-needs.tsx";
import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const StripePage = screen(() => import("./page.tsx"), "StripePage");

// Stripe is one of the two cards on Settings, Connections for self-hosted services; on the hosted service,
// where the owner connects Stripe with one button, it lives directly in Settings under Connections (and is
// also linked from Accounts).
export const ui: LaneUi = {
  routes: [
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
        keywords: ["stripe", "payouts", "connect", "sales", "fees"],
      },
    },
  ],
  homeCards: [],
};
