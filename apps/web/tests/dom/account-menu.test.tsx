import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import {
  type AccountBilling,
  AccountMenu,
  type AccountTheme,
  accountInitials,
  UiProvider,
} from "@rastrata/ui";
import { createSignal } from "solid-js";
import { expect, test, type Page } from "./support/playwright";

// The signed-in application has no page footer: Settings and Help are icons in the header's tools, and the person's
// own menu at the header's right edge holds who is signed in, the theme and Sign out (the founder's ruling of
// 2026-11-29, docs/reference/rulings.md). The tests share one book and run one after another.
test.describe.configure({ mode: "serial" });

const version = "rastrata-application-v1";

const headerHelp = (page: Page) =>
  page.locator("header.app-header").getByRole("link", { name: "Help", exact: true });
const accountButton = (page: Page) =>
  page.locator("header.app-header").getByRole("button", { name: /^Account/ });

test("before there is a book the page has no footer, and the account menu is already there", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Set up your books" })).toBeVisible();
  await expect(page.locator(".app-footer")).toHaveCount(0);
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
  // The first run's header is the wordmark, Help (on setting up the books) and the account menu: no
  // Settings yet.
  await expect(headerHelp(page)).toHaveAttribute("href", /set-up-your-books/);
  await expect(
    page.locator("header.app-header").getByRole("link", { name: "Settings", exact: true }),
  ).toHaveCount(0);
  const trigger = accountButton(page);
  await expect(trigger).toHaveAccessibleName("Account");
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("radiogroup", { name: "Theme" })).toBeVisible();
  // The development service signs no one in: nothing to sign out of, and no account of one's own.
  await expect(page.getByRole("menuitem", { name: "Sign out" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Account" })).toHaveCount(0);
});

test("a book is set up through the API", async ({ request }) => {
  const response = await request.post("/v1/book.setup", {
    data: {
      version,
      bookId: "local-book",
      operationId: crypto.randomUUID(),
      input: {
        name: "Cedar Row Studio",
        currency: "USD",
        fiscalYear: 2026,
        periodModel: "monthly",
        accounts: [
          { code: "1000", name: "Business checking", role: "asset" },
          { code: "3000", name: "Owner's investment", role: "equity" },
          { code: "4000", name: "Sales", role: "income" },
        ],
      },
    },
  });
  expect(response.ok()).toBe(true);
});

test("Help in the header opens the how-to for the page a person is on, inside the application, and is never marked current", async ({
  page,
}) => {
  await page.goto("/reconcile");
  await expect(page.locator(".app-footer")).toHaveCount(0);
  const help = headerHelp(page);
  await expect(help).toHaveAttribute("href", "/help/reconcile-an-account");
  await expect(help).toHaveAttribute("title", "Help");
  await expect(help).not.toHaveAttribute("aria-current", /.*/);
  const shell = document.querySelector(".app-shell");
  await help.click();
  await expect(page).toHaveURL(/\/help\/reconcile-an-account$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Reconcile a bank or card account" }),
  ).toBeVisible();
  // A move inside the application: the shell that was there is still there.
  expect(shell?.isConnected).toBe(true);
  // Help is not one of the places: the bar underlines none of them, Help included.
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }).locator("[aria-current]"),
  ).toHaveCount(0);
  // From a topic it is the way to the list.
  await expect(headerHelp(page)).toHaveAttribute("href", "/help");
});

test("Settings in the header is an icon named Settings, marked while Settings is open", async ({
  page,
}) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const settings = nav.getByRole("link", { name: "Settings", exact: true });
  await expect(settings).toBeVisible();
  await expect(settings).toHaveAttribute("title", "Settings");
  await expect(settings).not.toHaveAttribute("aria-current", /.*/);
  await settings.click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(settings).toHaveAttribute("aria-current", /page|true/);
});

test("the theme changes from the account menu at once, and the menu stays open", async ({
  page,
}) => {
  await page.goto("/");
  const trigger = accountButton(page);
  await trigger.click();
  await page.getByRole("radio", { name: "Dark", exact: true }).click();
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(window.localStorage.getItem("rastrata-theme")).toBe("dark");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("radiogroup", { name: "Theme" })).toBeVisible();
  await page.getByRole("radio", { name: "Light", exact: true }).click();
  expect(document.documentElement.dataset.theme).toBe("light");
  await page.getByRole("radio", { name: "System", exact: true }).click();
  expect(document.documentElement.dataset.theme).toBe("system");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
});

test("a service reading its books says so in one banner at the top, and nothing when it is done", async ({
  page,
}) => {
  await page.route("**/health", (route) =>
    route.fulfill({
      json: {
        ok: true,
        service: "rastrata",
        version: "0.0.0",
        warming: true,
        warmup: { state: "reading", done: 5, total: 100, secondsLeft: 41 },
      },
    }),
  );
  await page.goto("/");
  await expect(page.locator(".app-notice")).toContainText("Reading your books, about 40 seconds");
  await page.unroute("**/health");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.locator(".app-notice")).toHaveCount(0);
});

// ---- The account menu on its own -----------------------------------------------------------------------------------

test("the initials come from the address: two names, one name, or a person icon", () => {
  expect(accountInitials("jane.smith@example.com")).toBe("JS");
  expect(accountInitials("jane_smith@example.com")).toBe("JS");
  expect(accountInitials("jane-smith@example.com")).toBe("JS");
  expect(accountInitials("eric@example.com")).toBe("E");
  expect(accountInitials(undefined)).toBe("");
  expect(accountInitials("")).toBe("");
});

function drawn(props: {
  email?: string;
  role?: string;
  note?: string;
  accountHref?: string;
  billing?: AccountBilling;
  onSignOut?: () => void;
  themes?: AccountTheme[];
}) {
  const [theme, setTheme] = createSignal<AccountTheme>("system");
  render(() => (
    <UiProvider locale="en-US">
      <AccountMenu
        email={props.email}
        role={props.role}
        note={props.note}
        accountHref={props.accountHref}
        billing={props.billing}
        theme={theme()}
        onTheme={(value) => {
          props.themes?.push(value);
          setTheme(value);
        }}
        onSignOut={props.onSignOut}
      />
    </UiProvider>
  ));
}

test("the trigger shows the initials, or a person icon when no address is known, and is named for the person", () => {
  drawn({ email: "jane.smith@example.com" });
  const two = screen.getByRole("button", { name: "Account: jane.smith@example.com" });
  expect(two.textContent).toBe("JS");
  document.body.innerHTML = "";

  drawn({ email: "eric@example.com" });
  expect(screen.getByRole("button", { name: "Account: eric@example.com" }).textContent).toBe("E");
  document.body.innerHTML = "";

  drawn({});
  const none = screen.getByRole("button", { name: "Account" });
  expect(none.textContent).toBe("");
  expect(none.querySelector("svg")).not.toBeNull();
});

test("the menu says who and as what with no middle dot, switches the theme in place, and Sign out signs out", async () => {
  const user = userEvent.setup();
  const themes: AccountTheme[] = [];
  let signedOut = 0;
  drawn({
    email: "ann.lee@example.com",
    role: "Owner",
    themes,
    onSignOut: () => {
      signedOut += 1;
    },
  });
  const trigger = screen.getByRole("button", { name: "Account: ann.lee@example.com" });
  await user.click(trigger);
  const menu = await screen.findByRole("menu");
  expect(menu.querySelector(".rt-account-email")?.textContent).toBe("ann.lee@example.com");
  expect(menu.querySelector(".rt-account-role")?.textContent).toBe("Owner");
  expect(menu.textContent).not.toContain("·");
  // Nothing that is elsewhere in the header: no Help, no Workspaces.
  expect(menu.textContent).not.toContain("Help");
  expect(menu.textContent).not.toContain("Businesses");

  await user.click(screen.getByRole("radio", { name: "Dark" }));
  expect(themes).toEqual(["dark"]);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("radio", { name: "Dark" })).toHaveProperty("checked", true);

  fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
  await waitFor(() => expect(signedOut).toBe(1));
  await waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
});

test("where people sign in with accounts, Account opens the account's own page, between who is signed in and the theme", async () => {
  const user = userEvent.setup();
  drawn({
    email: "ann.lee@example.com",
    role: "Owner",
    accountHref: "/start?account=1",
    onSignOut: () => undefined,
  });
  await user.click(screen.getByRole("button", { name: "Account: ann.lee@example.com" }));
  const menu = await screen.findByRole("menu");
  const item = screen.getByRole("menuitem", { name: "Account" });
  expect(item.tagName).toBe("A");
  expect(item.getAttribute("href")).toBe("/start?account=1");
  // In order: who, Account, the theme, Sign out.
  const order = [
    menu.querySelector(".rt-account-identity"),
    item,
    menu.querySelector(".rt-account-theme"),
    screen.getByRole("menuitem", { name: "Sign out" }),
  ];
  for (const [index, element] of order.entries())
    if (index > 0)
      expect(
        (order[index - 1] as Element).compareDocumentPosition(element as Element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
});

test("with no account's page (a person's own computer, a service that takes only the owner's key) there is no Account item", async () => {
  const user = userEvent.setup();
  drawn({ email: "ann.lee@example.com", role: "Owner", onSignOut: () => undefined });
  await user.click(screen.getByRole("button", { name: "Account: ann.lee@example.com" }));
  await screen.findByRole("menu");
  expect(screen.queryByRole("menuitem", { name: "Account" })).toBeNull();
});

test("with no address the menu shows the note about the service, and no Sign out when there is nothing to leave", async () => {
  const user = userEvent.setup();
  drawn({ note: "Runs only on this computer. Only the owner can open it." });
  await user.click(screen.getByRole("button", { name: "Account" }));
  const menu = await screen.findByRole("menu");
  expect(menu.querySelector(".rt-account-note")?.textContent).toBe(
    "Runs only on this computer. Only the owner can open it.",
  );
  expect(menu.querySelector(".rt-account-email")).toBeNull();
  expect(screen.queryByRole("menuitem", { name: "Sign out" })).toBeNull();
});

test("when billing standing is provided, the account menu renders a single-line billing row and opens billing on select", async () => {
  const user = userEvent.setup();
  let opened = 0;
  drawn({
    email: "eric@willowlane.co",
    role: "Owner",
    billing: {
      title: "Trial ended",
      meta: "View-only",
      cta: "Subscribe",
      attention: true,
      onOpen: () => {
        opened += 1;
      },
    },
  });
  const trigger = screen.getByRole("button", { name: "Account: eric@willowlane.co" });
  await user.click(trigger);
  const menu = await screen.findByRole("menu");
  const item = menu.querySelector(".rt-account-billing-item");
  expect(item).not.toBeNull();
  expect(item?.querySelector(".rt-account-billing-title")?.textContent).toBe("Trial ended");
  expect(item?.querySelector(".rt-account-billing-meta")?.textContent).toBe("View-only");
  expect(item?.querySelector(".rt-account-billing-cta")?.textContent).toBe("Subscribe");
  expect(item?.querySelector(".rt-account-billing-cell")).not.toBeNull();
  fireEvent.click(item as Element);
  await waitFor(() => expect(opened).toBe(1));
});
