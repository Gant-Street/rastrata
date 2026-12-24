import { whenTheServiceCan } from "../../service-needs.tsx";
import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const BanksPage = screen(() => import("./page.tsx"), "BanksPage");

// The hosted service's bank connections: an owner connects a bank in Stripe's window, and chooses which account in the books each of its accounts belongs to. The page lives in Settings
// under Connections (and "Connect a bank" on Accounts opens it too), only where the service can connect a bank (the control plane has Stripe's keys); on a service that keeps a
// credential beside the book, the entry of the same name is the SimpleFIN bank connection (`/settings/bankfeed`).
export const ui: LaneUi = {
  routes: [
    {
      path: "/settings/banks",
      component: whenTheServiceCan("banks", BanksPage),
      nav: {
        section: "settings",
        label: "Banks and cards",
        group: "Connections",
        order: 40,
        needs: "banks",
        keywords: [
          "bank",
          "bank feed",
          "connect",
          "transactions",
          "link",
          "stripe",
          "checking",
          "card",
          "credit card",
        ],
      },
    },
  ],
  homeCards: [],
};
