import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import {
  Steps,
  TaxLineChooser,
  type TaxLineChoiceView,
  type TaxLineOptionView,
  type TaxUnmappedView,
  UiProvider,
} from "@rastrata/ui";
import { openApp } from "./support/app";
import { type Book, openBook } from "./support/book";

// Two screens that ask once and save once. Opening balances: "Review the entry" saves the start date and prepares
// the entry, and "Post opening balances" posts exactly that plan. The tax worksheet: the accounts with no tax line
// are listed with the line the book suggests already chosen, and one Save keeps the chosen ones. Both run the
// whole application against a real book in this process (support/book.ts), so what is asked of the service is
// what a browser would ask.

afterEach(cleanup);

describe("a step at a time", () => {
  test("what a step says can change while a person types in it, and the field they are in stays theirs", () => {
    const [said, setSaid] = createSignal<string | undefined>(undefined);
    render(() => (
      <UiProvider locale="en-US">
        <Steps
          label="Opening balances, step by step"
          steps={[
            { id: "balances", title: "Balances", done: said() !== undefined, said: said() },
            { id: "review", title: "Review and post" },
          ]}
          open="balances"
          onOpen={() => undefined}
          changeLabel="Change"
        >
          {(id) => (id === "balances" ? <input aria-label="Balance" /> : <p>Entry</p>)}
        </Steps>
      </UiProvider>
    ));
    const field = screen.getByRole("textbox", { name: "Balance" });
    setSaid("1 account");
    setSaid("2 accounts");
    expect(screen.getByRole("textbox", { name: "Balance" })).toBe(field);
  });
});

/** A few of Schedule C's lines, as the chart offers them to an account of each role. */
const lineOptions = (role: string): readonly TaxLineOptionView[] =>
  role === "income"
    ? [
        { value: "scheduleC.line1", label: "Line 1: Gross receipts or sales" },
        { value: "scheduleC.line6", label: "Line 6: Other income" },
      ]
    : [
        { value: "scheduleC.line15", label: "Line 15: Insurance (other than health)" },
        { value: "scheduleC.line18", label: "Line 18: Office expense" },
      ];

const unmapped = (
  code: string,
  name: string,
  role: string,
  amount: string,
  suggestedLine?: string,
): TaxUnmappedView => ({
  accountId: code,
  code,
  name,
  role,
  amount,
  reason: "no_tax_line",
  taxLine: null,
  from: "2026-01-01",
  to: "2026-12-31",
  postings: 1,
  ...(suggestedLine ? { suggestedLine } : {}),
});

describe("the tax line chooser", () => {
  const accounts = [
    unmapped("4050", "Client fees", "income", "2500.00", "scheduleC.line1"),
    unmapped("6810", "Insurance Expense", "expense", "900.00", "scheduleC.line15"),
    unmapped("6820", "Management Fees", "expense", "1000.00"),
  ];

  test("each account starts on the line the book suggests, one nothing suggests waits, and Save keeps only the chosen", () => {
    const saved: (readonly TaxLineChoiceView[])[] = [];
    render(() => (
      <UiProvider locale="en-US">
        <TaxLineChooser
          accounts={accounts}
          options={lineOptions}
          onSave={(choices) => saved.push(choices)}
        />
      </UiProvider>
    ));
    expect(screen.getByRole("heading", { name: "3 accounts need a tax line" })).toBeTruthy();
    const field = (name: string) => screen.getByRole("combobox", { name: `Tax line for ${name}` });
    expect(field("6810 Insurance Expense").textContent).toContain("Line 15");
    expect(field("4050 Client fees").textContent).toContain("Line 1:");
    expect(field("6820 Management Fees").textContent).toContain("Choose a tax line");
    // One button, counting what it saves: the account nothing suggests is left on the list.
    const save = screen.getByRole("button", { name: "Save 2 tax lines" });
    fireEvent.click(save);
    expect(saved).toEqual([
      [
        { accountId: "4050", taxLine: "scheduleC.line1" },
        { accountId: "6810", taxLine: "scheduleC.line15" },
      ],
    ]);
  });

  test("nothing chosen is nothing to save", () => {
    render(() => (
      <UiProvider locale="en-US">
        <TaxLineChooser
          accounts={[accounts[2] as TaxUnmappedView]}
          options={lineOptions}
          onSave={() => undefined}
        />
      </UiProvider>
    ));
    const save = screen.getByRole("button", { name: "Save tax lines" });
    expect(save.hasAttribute("disabled") || save.getAttribute("aria-disabled") === "true").toBe(
      true,
    );
  });

  test("a save whose reply was lost says so and asks for the same press again", () => {
    render(() => (
      <UiProvider locale="en-US">
        <TaxLineChooser
          accounts={accounts}
          options={lineOptions}
          onSave={() => undefined}
          uncertain
          error="ignored while uncertain"
        />
      </UiProvider>
    ));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("We could not confirm whether the tax lines saved.");
    expect(alert.textContent).toContain("Save again to check.");
    expect(document.body.textContent).not.toContain("ignored while uncertain");
  });

  test("without a way to save here, the list leads to the chart of accounts", () => {
    render(() => (
      <UiProvider locale="en-US">
        <TaxLineChooser accounts={accounts} fixHref="/accounts" />
      </UiProvider>
    ));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByRole("link", { name: "Choose tax lines" }).getAttribute("href")).toBe(
      "/accounts",
    );
  });
});

/** Post one balanced entry the way a person does: a draft, its plan, the plan committed. */
async function post(
  book: Book,
  date: string,
  lines: readonly (readonly [string, string, string])[],
): Promise<void> {
  const draft = await book.call<{ id: string; version: number }>("drafts.create", {
    data: {
      date,
      reference: "Seed",
      narration: "Seed",
      lines: lines.map(([accountId, debit, credit]) => ({ accountId, debit, credit })),
    },
  });
  const plan = await book.call<{ planId: string; planHash: string }>("journal.prepare", {
    draftId: draft.id,
    expectedVersion: draft.version,
  });
  await book.call("operations.commit", { planId: plan.planId, planHash: plan.planHash });
}

describe("the tax worksheet on a real book", () => {
  let book: Book;
  beforeAll(async () => {
    book = await openBook();
    await book.call("book.setup", {
      name: "Harbor Studio",
      currency: "USD",
      fiscalYear: 2026,
      periodModel: "monthly",
      basis: "cash",
      accounts: [
        { code: "1000", name: "Operating cash", role: "asset", tags: { cashFlowClass: "cash" } },
        { code: "3000", name: "Owner's investment", role: "equity" },
        { code: "4050", name: "Client fees", role: "income" },
        { code: "6810", name: "Insurance Expense", role: "expense" },
        { code: "6820", name: "Management Fees", role: "expense" },
      ],
    });
    await post(book, "2026-03-10", [
      ["1000", "2500.00", ""],
      ["4050", "", "2500.00"],
    ]);
    await post(book, "2026-03-15", [
      ["6810", "900.00", ""],
      ["1000", "", "900.00"],
    ]);
    await post(book, "2026-03-16", [
      ["6820", "1000.00", ""],
      ["1000", "", "1000.00"],
    ]);
  });
  afterAll(async () => {
    await book.close();
  });

  test("one Save keeps the suggested lines, the worksheet counts them, and the account nothing suggested stays listed", async () => {
    await openApp("/tax?tab=worksheet&year=2026&form=scheduleC");
    await screen.findByRole("heading", { name: "3 accounts need a tax line" });
    const save = await screen.findByRole("button", { name: "Save 2 tax lines" });
    expect(book.asked).not.toContain("accounts.setTaxLines");
    fireEvent.click(save);
    await screen.findByText("Saved 2 tax lines.");
    expect(book.asked.filter((name) => name === "accounts.setTaxLines")).toHaveLength(1);
    await screen.findByRole("heading", { name: "1 account needs a tax line" });
    const left = screen
      .getByRole("heading", { name: "1 account needs a tax line" })
      .closest("section");
    expect(within(left as HTMLElement).getByText("Management Fees")).toBeTruthy();
    // The book holds them from the day each account opened, so the whole year counts.
    const worksheet = await book.call<{
      parts: { lines: { key: string; amount: string }[] }[];
    }>("taxWorksheet.get", { taxYear: 2026, form: "scheduleC" });
    const amount = (id: string) =>
      worksheet.parts.flatMap((part) => part.lines).find((line) => line.key === id)?.amount;
    expect(amount("scheduleC.line1")).toBe("2500.00");
    expect(amount("scheduleC.line15")).toBe("900.00");
  });
});

describe("opening balances on a real book", () => {
  let book: Book;
  beforeAll(async () => {
    book = await openBook();
    await book.call("book.setup", {
      name: "Harbor Studio",
      currency: "USD",
      fiscalYear: 2026,
      periodModel: "monthly",
      basis: "accrual",
      accounts: [
        { code: "1000", name: "Operating cash", role: "asset", tags: { cashFlowClass: "cash" } },
        { code: "2000", name: "Card balance", role: "liability" },
        { code: "3900", name: "Opening balance equity", role: "equity" },
        { code: "4000", name: "Design fees", role: "income" },
      ],
    });
  });
  afterAll(async () => {
    await book.close();
  });

  const WATCHED = new Set(["cutover.set", "opening.plan", "operations.commit"]);
  const writes = () => book.asked.filter((name) => WATCHED.has(name));
  const type = (label: string, value: string) => {
    const field = screen.getByLabelText(label) as HTMLInputElement;
    fireEvent.input(field, { target: { value } });
    fireEvent.blur(field);
  };

  test("Review the entry saves the start date and prepares the entry; Post posts exactly that plan", async () => {
    await openApp("/opening");
    await screen.findByLabelText("Balance for Operating cash");
    const date = screen.getByLabelText("Start date") as HTMLInputElement;
    fireEvent.input(date, { target: { value: "2026-01-01" } });
    fireEvent.blur(date);
    type("Balance for Operating cash", "500.00");
    type("Balance for Card balance", "120.00");
    expect(writes()).toEqual([]);

    // Press one: the date is saved first, then the entry is prepared. Nothing is posted.
    const review = await screen.findByRole("button", { name: "Review the entry" });
    await waitFor(() => expect(review.hasAttribute("disabled")).toBe(false));
    fireEvent.click(review);
    const entry = await screen.findByRole("table", { name: "Opening entry dated Jan 1, 2026" });
    expect(writes()).toEqual(["cutover.set", "opening.plan"]);
    expect(
      within(entry).getByRole("row", { name: /Opening balance equity/ }).textContent,
    ).toContain("380.00");
    const saved = await book.call<{ cutover: { cutoverDate: string } | null }>("cutover.get", {});
    expect(saved.cutover?.cutoverDate).toBe("2026-01-01");

    // A balance changed after the review takes it away. Reviewing again does not save the date again: it has
    // not changed since it was saved.
    fireEvent.click(screen.getByRole("button", { name: /Balances.*accounts, starting/ }));
    type("Balance for Operating cash", "600.00");
    const again = await screen.findByRole("button", { name: "Review the entry" });
    await waitFor(() => expect(again.hasAttribute("disabled")).toBe(false));
    fireEvent.click(again);
    const second = await screen.findByRole("table", { name: "Opening entry dated Jan 1, 2026" });
    await waitFor(() =>
      expect(
        within(second).getByRole("row", { name: /Opening balance equity/ }).textContent,
      ).toContain("480.00"),
    );
    expect(writes()).toEqual(["cutover.set", "opening.plan", "opening.plan"]);

    // Press two.
    fireEvent.click(screen.getByRole("button", { name: "Post opening balances" }));
    await screen.findByRole("heading", { name: "Opening balances are posted." });
    expect(writes()).toEqual(["cutover.set", "opening.plan", "opening.plan", "operations.commit"]);
    // The page shows the balances the entry holds, read back from the ledger.
    const held = await screen.findByRole("table", { name: "Balances on Jan 1, 2026" });
    expect(within(held).getByRole("row", { name: /Operating cash/ }).textContent).toContain(
      "600.00",
    );
    expect(book.asked).toContain("journal.get");

    // Reversing is in the page's menu, with the books' own reversal dialog; the balances can then be entered
    // again.
    const menu = screen.getByRole("button", { name: "More actions" });
    fireEvent.pointerDown(menu, { pointerType: "mouse", button: 0 });
    fireEvent.click(menu);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Reverse and start again" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toContain("the opening entry");
    fireEvent.input(within(dialog).getByRole("textbox", { name: /Reason/ }), {
      target: { value: "Typed the card balance on the wrong side" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reverse transaction" }));
    await screen.findByText("The opening entry was reversed. You can enter the balances again.");
    await screen.findByLabelText("Balance for Operating cash");
  });
});

describe("opening balances after past years are brought in", () => {
  let book: Book;
  let stop: () => void = () => undefined;
  beforeAll(async () => {
    book = await openBook();
    await book.call("book.setup", {
      name: "Harbor Studio",
      currency: "USD",
      fiscalYear: 2026,
      periodModel: "monthly",
      basis: "accrual",
      accounts: [
        { code: "1000", name: "Operating cash", role: "asset", tags: { cashFlowClass: "cash" } },
        { code: "3900", name: "Opening balance equity", role: "equity" },
      ],
    });
    // The years as a history import leaves them: 240 entries brought in, the last on Dec 31, 2025.
    stop = book.intercept(async (request, proceed) => {
      if (new URL(request.url).pathname !== "/v1/history.status") return undefined;
      const body = await (await proceed()).json();
      return Response.json({
        ...body,
        data: {
          ...body.data,
          historyImported: true,
          lastEntryDate: "2025-12-31",
          years: [
            {
              fiscalYear: 2025,
              startsOn: "2025-01-01",
              endsOn: "2025-12-31",
              entries: 240,
              historyEntries: 240,
              closed: false,
              openPeriods: 12,
              tieOut: null,
            },
          ],
        },
      });
    });
  });
  afterAll(async () => {
    stop();
    await book.close();
  });

  test("the page asks first whether balances are needed, and Enter balances anyway starts the day after", async () => {
    await openApp("/opening");
    await screen.findByRole("heading", {
      name: "Your books already have 240 entries up to Dec 31, 2025.",
    });
    expect(screen.queryByLabelText("Balance for Operating cash")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Enter balances anyway" }));
    await screen.findByLabelText("Balance for Operating cash");
    expect((screen.getByLabelText("Start date") as HTMLInputElement).value).toBe("01/01/2026");
    expect(book.asked).not.toContain("cutover.set");
  });

  test("Start live transactions saves the day after the last entry, and the balances stay open below", async () => {
    await openApp("/opening");
    fireEvent.click(
      await screen.findByRole("button", { name: "Start live transactions on Jan 1, 2026" }),
    );
    await screen.findByText(
      "Live transactions start on Jan 1, 2026. If you still need opening balances, enter them below.",
    );
    const saved = await book.call<{ cutover: { cutoverDate: string } | null }>("cutover.get", {});
    expect(saved.cutover?.cutoverDate).toBe("2026-01-01");
    await screen.findByLabelText("Balance for Operating cash");
  });
});
