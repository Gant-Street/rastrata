import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const ChangesPage = screen(() => import("./page.tsx"), "ChangesPage");

export const ui: LaneUi = {
  routes: [
    {
      path: "/changes",
      component: ChangesPage,
      nav: {
        // The record of who changed what is read, not set: it is a report, in the list's Detail group (where
        // QuickBooks lists its audit log among its reports). Home says when someone else changed something.
        section: "reports",
        label: "Activity",
        parent: "/reports",
        keywords: [
          "changes",
          "history",
          "audit",
          "activity",
          "what changed",
          "who did this",
          "looked at",
          "agent did",
        ],
      },
    },
  ],
  homeCards: [],
};
