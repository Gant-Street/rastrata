import { whenTheServiceCan } from "../../service-needs.tsx";
import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const StripePage = screen(() => import("./page.tsx"), "StripePage");
const StripePayoutsPage = screen(() => import("./page.tsx"), "StripePayoutsPage");

// Stripe is an entry of Settings under Connections, on the hosted service (where the owner connects it with one
// button) and on a person's own computer (where the service keeps its key) alike. That page is the connection.
// The payouts, which are read and matched and not set, are a page under Accounts: the Stripe row there and Home's
// line about payouts open it (docs/reference/program/settings.md).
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
      // Either way to have Stripe (`stripe`: a key the service keeps, or the button).
      path: "/settings/stripe",
      component: whenTheServiceCan("stripe", StripePage),
      nav: {
        section: "settings",
        label: "Stripe",
        group: "Connections",
        order: 45,
        needs: "stripe",
        keywords: ["stripe", "connect", "disconnect", "sync", "start date", "key"],
      },
    },
  ],
  homeCards: [],
};
