import { whenTheServiceCan } from "../../service-needs.tsx";
import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const BankfeedPage = screen(() => import("./page.tsx"), "BankfeedPage");

// The bank connection of a service that keeps a credential beside the book (a person's own computer): an entry of
// Settings under Connections, named as the hosted service's bank page is (Banks and cards, docs/reference/program/settings.md),
// so the two lists read the same. Its old home, Settings, Connections, opens it.
export const ui: LaneUi = {
  routes: [
    {
      path: "/settings/bankfeed",
      component: whenTheServiceCan("connections", BankfeedPage),
      nav: {
        section: "settings",
        label: "Banks and cards",
        group: "Connections",
        order: 40,
        // Listed where the hosted Banks and cards (`/settings/banks`, the same place in the list) is not.
        needs: "bankfeed",
        keywords: [
          "bank",
          "bank connection",
          "bank feed",
          "simplefin",
          "connect",
          "link",
          "checking",
          "card",
          "credit card",
        ],
      },
    },
  ],
  homeCards: [],
};
