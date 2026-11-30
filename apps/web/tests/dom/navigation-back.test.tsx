import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { render, screen, waitFor } from "@solidjs/testing-library";
import { emptyVendorValues, TaxVendorForm, UiProvider } from "@rastrata/ui";
import { helpAudience } from "../../src/routes/help/audience";
import { topicsByGroup } from "../../src/routes/help/topics";
import { journalBack } from "../../src/routes/journal-detail";
import { activityHref, defaultTaxState, taxBackHref } from "../../src/routes/tax/controller";
import { openApp } from "./support/app";
import { type Book, openBook } from "./support/book";

// Every screen a person can reach has a way back that is a button beside its title, never a sentence with a link.

describe("the 1099 vendor form", () => {
  test("opens as a sheet at the side, as a payee's and an account's do", async () => {
    render(() => (
      <UiProvider locale="en-US">
        <TaxVendorForm
          open
          vendor={null}
          initial={emptyVendorValues("ACME DESIGN")}
          onSave={() => undefined}
          onClose={() => undefined}
        />
      </UiProvider>
    ));
    const sheet = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(".rt-tax-vendorsheet");
      if (!found) throw new Error("no vendor sheet");
      return found;
    });
    expect(sheet.closest(".rt-inspector-positioner")).not.toBeNull();
    expect(sheet.querySelector(".rt-dialog-actions")?.textContent).toContain("Save");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });
});

describe("the way back from an entry", () => {
  test("leads to the screen it was opened from, and to the list of transactions otherwise", () => {
    expect(journalBack(null)).toEqual({ href: "/journal", label: "All transactions" });
    expect(journalBack("/journal?account=1000")).toEqual({
      href: "/journal?account=1000",
      label: "All transactions",
    });
    expect(journalBack("/reports?view=pl").label).toBe("Back to report");
    expect(journalBack("/reports/payees").label).toBe("Back to payees");
    expect(journalBack("/tax?tab=worksheet&year=2026").label).toBe("Back to tax");
    expect(journalBack("/ledger?accountId=a1").label).toBe("Back to account");
    expect(journalBack("/reconcile/rec-1").label).toBe("Back to reconciliation");
    expect(journalBack("/changes").label).toBe("Back to activity");
  });

  test("never leads off the app", () => {
    for (const hostile of [
      "https://evil.com",
      "//evil.com",
      "/journal//evil.com",
      "/reports\\evil",
      "javascript:alert(1)",
      "/settings",
      "/reportsx",
      "/tax?x= y",
      "",
    ])
      expect(journalBack(hostile).href).toBe("/journal");
  });

  describe("on the page", () => {
    let book: Book;
    beforeAll(async () => {
      book = await openBook();
      await book.call("book.setup", {
        name: "Harbor Studio",
        currency: "USD",
        fiscalYear: 2026,
        periodModel: "monthly",
        accounts: [
          { code: "1000", name: "Operating cash", role: "asset" },
          { code: "3000", name: "Owner's investment", role: "equity" },
        ],
      });
    });
    afterAll(async () => {
      await book.close();
    });

    test("an entry opened on its own leads to All transactions", async () => {
      await openApp("/journal/no-such-entry");
      const back = await screen.findByRole("link", { name: "All transactions" });
      expect(back.getAttribute("href")).toBe("/journal");
      expect(back.closest(".rt-page-actions")).not.toBeNull();
    });

    test("an entry opened from Tax leads back to it", async () => {
      const from = "/tax?tab=sales&year=2026";
      await openApp(`/journal/no-such-entry?back=${encodeURIComponent(from)}`);
      const back = await screen.findByRole("link", { name: "Back to tax" });
      expect(back.getAttribute("href")).toBe(from);
    });

    test("another site in the address is ignored", async () => {
      await openApp(`/journal/no-such-entry?back=${encodeURIComponent("https://evil.com")}`);
      const back = await screen.findByRole("link", { name: "All transactions" });
      expect(back.getAttribute("href")).toBe("/journal");
      expect(document.querySelector('a[href*="evil.com"]')).toBeNull();
    });

    test("a Help topic leads to All topics", async () => {
      const topic = topicsByGroup(helpAudience())[0]?.topics[0];
      if (!topic) throw new Error("no Help topic");
      await openApp(`/help/${topic.id}`);
      await screen.findByRole("heading", { level: 1, name: topic.title });
      const all = await screen.findByRole("link", { name: "All topics" });
      expect(all.getAttribute("href")).toBe("/help");
      expect(all.closest(".rt-page-actions")).not.toBeNull();
    });

    test("a missing Help topic leads to All topics, once", async () => {
      await openApp("/help/no-such-topic");
      await screen.findByRole("heading", { level: 1, name: "There is no such topic" });
      const again = await screen.findByRole("link", { name: "All topics" });
      expect(again.getAttribute("href")).toBe("/help");
      expect(screen.getAllByRole("link", { name: "All topics" })).toHaveLength(1);
    });
  });
});

describe("a Tax figure's account activity", () => {
  test("carries the Tax page it was on, tab and year, as the way back", () => {
    const worksheet = taxBackHref({ ...defaultTaxState(), tab: "worksheet", year: 2026 });
    expect(worksheet).toBe("/tax?tab=worksheet&year=2026");
    expect(taxBackHref({ ...defaultTaxState(), tab: "sales", year: 2025, period: "quarter" })).toBe(
      "/tax?tab=sales&year=2025&period=quarter",
    );

    const href = activityHref({
      accountId: "a1",
      asOf: "2026-12-31",
      reportFrom: "2026-01-01",
      population: "p".repeat(8),
      from: "2026-01-01",
      to: "2026-12-31",
      back: worksheet,
    });
    const query = new URL(href, "http://x").searchParams;
    expect(href.startsWith("/ledger?")).toBe(true);
    expect(query.get("back")).toBe("/tax?tab=worksheet&year=2026");
    expect(query.get("accountId")).toBe("a1");
  });

  test("never carries an address that is not a Tax page", () => {
    const href = activityHref({
      accountId: "a1",
      asOf: "2026-12-31",
      reportFrom: "2026-01-01",
      population: "p",
      from: "2026-01-01",
      to: "2026-12-31",
      back: "https://evil.com",
    });
    expect(new URL(href, "http://x").searchParams.get("back")).toBeNull();
  });
});
