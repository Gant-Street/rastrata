import { whenTheServiceCan } from "../../service-needs.tsx";
import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const PluginsPage = screen(() => import("./page.tsx"), "PluginsPage");

export const ui: LaneUi = {
  routes: [
    {
      path: "/settings/plugins",
      component: whenTheServiceCan("connections", PluginsPage),
      nav: {
        section: "settings",
        label: "Plugins",
        group: "Connections",
        order: 55,
        needs: "connections",
        keywords: ["plugins", "connectors", "integrations", "mercury", "stripe", "shopify", "sync"],
      },
    },
  ],
  homeCards: [],
};
