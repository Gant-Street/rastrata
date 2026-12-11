import { orSettings } from "../../service-needs.tsx";
import type { LaneUi } from "../registry.ts";
import { screen } from "../screen.ts";

const HistoryPage = screen(() => import("../history/page.tsx"), "HistoryPage");
const AccountingPage = screen(() => import("./accounting.tsx"), "AccountingPage");
const BringInPage = screen(() => import("./bring-in.tsx"), "BringInPage");
const BusinessPage = screen(() => import("./business.tsx"), "BusinessPage");
const ConnectionsRedirect = screen(
  () => import("./connections-redirect.tsx"),
  "ConnectionsRedirect",
);
const MembersPage = screen(() => import("./members.tsx"), "MembersPage");
const WorkspaceRedirect = screen(() => import("./workspace-redirect.tsx"), "WorkspaceRedirect");

/** Settings holds what is set once and left: who the business is, how its books are kept, who and what may
 * work in them, where its transactions come from, and what it pays. The list, in that order (the map of
 * 2026-12-02 and its change of 2026-12-11, docs/reference/program/settings.md):
 *
 *   Business, Accounting, Billing, Import     the business itself (no heading: it is what Settings opens on)
 *   Access: Members, Agents                   who may work in the books
 *   Connections: Banks and cards, Stripe, Ramp where transactions come from (Plugins in place of Ramp on a
 *                                             person's own computer, with the same two names before it)
 *
 * This file registers the shell's own (Business, Accounting, Members, Import with the pages under it, and the
 * old address of the Connections page); the others are their lanes'. What is not set and left is not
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
      // Where there are no accounts (a person's own computer), the address opens Settings.
      component: orSettings("accounts", MembersPage),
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
      // The page that held a card for the bank and one for Stripe is gone: each is an entry under Connections,
      // named as on the hosted service, and its address opens the first (Banks and cards).
      path: "/settings/connections",
      component: ConnectionsRedirect,
      nav: { section: "settings", parent: "/settings/bankfeed", needs: "bankfeed" },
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
          "history",
          "bring in history",
          "journal",
          "general ledger",
          "past years",
          "previous years",
          "quickbooks",
          "old books",
        ],
      },
    },
    {
      // Import at an older address: the same page, under the one name it has everywhere.
      path: "/settings/history",
      component: HistoryPage,
      nav: { section: "settings", parent: "/settings/bring-in" },
    },
    {
      path: "/settings/move",
      // The page that listed Xero's three steps is Import now; its address still opens. Search lists Import from
      // Xero, Compare with Xero and Things to check by their own names.
      component: BringInPage,
      nav: { section: "settings", parent: "/settings/bring-in" },
    },
  ],
  homeCards: [],
};
