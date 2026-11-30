import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { IndexList, LinkProvider, UiLink } from "@rastrata/ui";
import type { JSX } from "solid-js";

/** The shared link: a real anchor that a `LinkProvider` turns into a move inside the application on a plain
 * click, and that is left to the browser for everything else (a new tab, another site, a part of the page, a
 * download, a named window) and wherever there is no provider (a story, one component on its own). */

interface Seen {
  navigated: string[];
  intended: string[];
}

/** Renders `link` under a provider that writes down what it was asked. */
function provided(link: () => JSX.Element): Seen {
  const seen: Seen = { navigated: [], intended: [] };
  render(() => (
    <LinkProvider
      onNavigate={(href) => seen.navigated.push(href)}
      onIntent={(href) => seen.intended.push(href)}
    >
      {link()}
    </LinkProvider>
  ));
  return seen;
}

/** Clicks `element` and says whether the page's handlers kept the browser from following it. The browser's
 * own following is stopped afterwards here, on the window (after Solid's handlers on the document), so the
 * test's page never moves. */
function click(element: Element, init: MouseEventInit = {}): boolean {
  let prevented = false;
  const listener = (event: Event) => {
    prevented = event.defaultPrevented;
    event.preventDefault();
  };
  window.addEventListener("click", listener);
  try {
    fireEvent.click(element, { button: 0, ...init });
  } finally {
    window.removeEventListener("click", listener);
  }
  return prevented;
}

afterEach(cleanup);

describe("UiLink under a LinkProvider", () => {
  test("a plain click on an address of the site goes through the provider, not the browser", () => {
    const seen = provided(() => <UiLink href="/inbox?item=abc">For review</UiLink>);
    const link = screen.getByRole("link", { name: "For review" });
    expect(link.getAttribute("href")).toBe("/inbox?item=abc");
    expect(click(link)).toBe(true);
    expect(seen.navigated).toEqual(["/inbox?item=abc"]);
  });

  test("pointing at, pressing or focusing the link asks for its screen ahead of the click", () => {
    const seen = provided(() => <UiLink href="/reports">Reports</UiLink>);
    const link = screen.getByRole("link", { name: "Reports" });
    fireEvent.pointerEnter(link);
    fireEvent.pointerDown(link);
    fireEvent.focus(link);
    expect(seen.intended).toEqual(["/reports", "/reports", "/reports"]);
    expect(seen.navigated).toEqual([]);
  });

  test("a click with a modifier or another button is the browser's (a new tab or window)", () => {
    const seen = provided(() => <UiLink href="/accounts">Accounts</UiLink>);
    const link = screen.getByRole("link", { name: "Accounts" });
    for (const init of [
      { metaKey: true },
      { ctrlKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ])
      expect(click(link, init)).toBe(false);
    expect(seen.navigated).toEqual([]);
  });

  test("another site, a part of the page, a download and a named window are left to the browser", () => {
    const seen = provided(() => (
      <>
        <UiLink href="https://www.irs.gov/forms-pubs/about-form-1099-nec">IRS</UiLink>
        <UiLink href="//example.com/page">Elsewhere</UiLink>
        <UiLink href="#detail-1">Detail</UiLink>
        <UiLink href="mailto:someone@example.com">Mail</UiLink>
        <UiLink href="/v1/evidence/file.pdf" download="file.pdf">
          Download
        </UiLink>
        <UiLink href="/help" target="_blank">
          Help in a new tab
        </UiLink>
      </>
    ));
    for (const name of ["IRS", "Elsewhere", "Detail", "Mail", "Download", "Help in a new tab"]) {
      const link = screen.getByRole("link", { name });
      fireEvent.pointerEnter(link);
      fireEvent.focus(link);
      expect(click(link)).toBe(false);
    }
    expect(seen.navigated).toEqual([]);
    expect(seen.intended).toEqual([]);
  });

  test("its own click handler runs first, and one that keeps the click keeps it", () => {
    const calls: string[] = [];
    const seen = provided(() => (
      <>
        <UiLink href="/journal" onClick={() => calls.push("first")}>
          Journal
        </UiLink>
        <UiLink href="/tax?tab=vendors" onClick={(event) => event.preventDefault()}>
          Vendors
        </UiLink>
      </>
    ));
    expect(click(screen.getByRole("link", { name: "Journal" }))).toBe(true);
    expect(calls).toEqual(["first"]);
    expect(click(screen.getByRole("link", { name: "Vendors" }))).toBe(true);
    expect(seen.navigated).toEqual(["/journal"]);
  });

  test("a component of the kit draws its links through the provider", () => {
    const seen = provided(() => (
      <IndexList
        label="Ways in"
        entries={[
          { label: "Bank accounts", href: "/banks" },
          { label: "Import a statement", href: "/import" },
        ]}
      />
    ));
    expect(click(screen.getByRole("link", { name: /Import a statement/ }))).toBe(true);
    expect(seen.navigated).toEqual(["/import"]);
  });
});

describe("UiLink without a provider", () => {
  test("is an ordinary anchor the browser follows", () => {
    render(() => (
      <UiLink href="/inbox" class="rt-link" aria-label="Open For review">
        For review
      </UiLink>
    ));
    const link = screen.getByRole("link", { name: "Open For review" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/inbox");
    expect(link.getAttribute("class")).toBe("rt-link");
    fireEvent.pointerEnter(link);
    expect(click(link)).toBe(false);
  });
});
