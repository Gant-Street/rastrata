import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const TaxPage = screen(() => import("./page.tsx"), "TaxPage");

/** Taxes is a page under Reports: the list's Tax time group opens it on each of its four tools (worksheet,
 * 1099 vendors, sales tax, export for the CPA). */
export const ui: LaneUi = {
  routes: [
    {
      path: "/tax",
      component: TaxPage,
      nav: {
        section: "reports",
        label: "Taxes",
        parent: "/reports",
        keywords: [
          "tax",
          "1099",
          "schedule c",
          "sales tax",
          "year-end pack",
          "accountant pack",
          "cpa packet",
          "export",
          "worksheet",
        ],
      },
    },
  ],
  homeCards: [],
};
