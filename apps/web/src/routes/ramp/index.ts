import { whenTheServiceCan } from "../../service-needs.tsx";
import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const RampPage = screen(() => import("./page.tsx"), "RampPage");

export const ui: LaneUi = {
  routes: [
    {
      path: "/settings/ramp",
      component: whenTheServiceCan("rampApp", RampPage),
      nav: {
        section: "settings",
        label: "Ramp",
        group: "Connections",
        order: 46,
        needs: "rampApp",
        keywords: ["ramp", "corporate card", "receipts", "connect", "expenses"],
      },
    },
  ],
  homeCards: [],
};
