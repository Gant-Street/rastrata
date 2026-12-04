import { whenTheServiceCan } from "../../service-needs.tsx";
import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const HistoryPage = screen(() => import("../history/page.tsx"), "HistoryPage");
const AccountingPage = screen(() => import("./accounting.tsx"), "AccountingPage");
const BringInPage = screen(() => import("./bring-in.tsx"), "BringInPage");
const BusinessPage = screen(() => import("./business.tsx"), "BusinessPage");
const ConnectionsPage = screen(() => import("./connections.tsx"), "ConnectionsPage");
const MembersPage = screen(() => import("./members.tsx"), "MembersPage");
const WorkspaceRedirect = screen(() => import("./workspace-redirect.tsx"), "WorkspaceRedirect");

/** Settings holds what is set once and left: who the business is, how its books are kept, who and what may
 * work in them, where its transactions come from, and what it pays. The list, in that order (the map of
 * 2026-12-02, docs/reference/program/settings.md):
 *
 *   Business, Accounting, Billing, Import    the business itself (no heading: it is what Settings opens on)
 *   Access: Members, Agents                  who may work in the books
 *   Connections: Bank accounts, Stripe, Ramp where transactions come from
 *
 * This file registers the shell's own (Business, Accounting, Members, Connections on a person's own computer,
 * Import with the pages under it); the others are their lanes'. What is not set and left is not
 * here: closing a month is a task that Home brings (its page is opened from Accounting, on the row that says
 * how far the books are closed), and the record of who changed what is a report (Reports, Activity). */
export const ui: LaneUi = {
  routes: [
    {
      path: "/settings",
      component: BusinessPage,
      nav: {
        section: "settings",
        label: "Business",
        order: 10,
        keywords: [
          "business name",
          "company",
          "legal name",
          "ein",
          "address",
          "entity",
          "export",
          "download",
          "take my data",
          "delete business",
          "delete workspace",
        ],
      },
    },
    {
      path: "/settings/accounting",
      component: AccountingPage,
      nav: {
        section: "settings",
        label: "Accounting",
        order: 15,
        keywords: [
          "fiscal year",
          "accounting method",
          "cash",
          "accrual",
          "currency",
          "date format",
          "account numbers",
          "policies",
          "closing date",
          "lock date",
        ],
      },
    },
    {
      path: "/settings/members",
      component: MembersPage,
      nav: {
        section: "settings",
        label: "Members",
        group: "Access",
        order: 30,
        needs: "accounts",
        keywords: ["people", "team", "users", "invite", "access", "roles", "workspace", "leave"],
      },
    },
    {
      // The page that held the export and the deletion is gone: both are at the foot of Business, and its
      // address opens Business.
      path: "/settings/workspace",
      component: WorkspaceRedirect,
      nav: { section: "settings", parent: "/settings" },
    },
    {
      path: "/settings/connections",
      component: whenTheServiceCan("connections", ConnectionsPage),
      nav: {
        section: "settings",
        label: "Connections",
        group: "Connections",
        order: 54,
        needs: "connections",
        keywords: ["bank connection", "bank feed", "stripe", "simplefin", "link"],
      },
    },
    {
      path: "/settings/bring-in",
      component: BringInPage,
      nav: {
        section: "settings",
        label: "Import",
        order: 25,
        keywords: [
          "import",
          "bring in",
          "bring in your books",
          "migrate",
          "switch",
          "opening balances",
          "history",
          "xero",
          "quickbooks",
          "old books",
        ],
      },
    },
    {
      path: "/settings/history",
      component: HistoryPage,
      nav: {
        section: "settings",
        label: "Bring in history",
        parent: "/settings/bring-in",
        keywords: [
          "import",
          "journal",
          "general ledger",
          "past years",
          "previous years",
          "quickbooks",
          "old books",
          "history",
        ],
      },
    },
    {
      path: "/settings/move",
      // The page that listed Xero's three steps is Bring in your books now; its address still opens.
      component: BringInPage,
      nav: {
        section: "settings",
        label: "Move from Xero",
        parent: "/settings/bring-in",
        keywords: ["xero", "import from xero", "migrate", "switch", "compare", "tie-out"],
      },
    },
  ],
  homeCards: [],
};
