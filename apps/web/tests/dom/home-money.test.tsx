import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { MoneyInOut } from "@rastrata/ui";

/** "Money in and out" on Home: each month is a button that opens one card right above it with the
 * month's in, out and net, and the line under the chart (the net of the months it draws) never moves. */

const MONTHS = [
  {
    month: "2026-05",
    name: "May 2026",
    short: "May",
    income: null,
    expenses: null,
    note: "Before your books began",
  },
  { month: "2026-06", name: "June 2026", short: "Jun", income: "4170.00", expenses: "1200.50" },
  { month: "2026-07", name: "July 2026", short: "Jul", income: "0.00", expenses: "0.00" },
  { month: "2026-08", name: "August 2026", short: "Aug", income: "2500.10", expenses: "2500.10" },
  { month: "2026-09", name: "September 2026", short: "Sep", income: "980.25", expenses: "310.00" },
  { month: "2026-10", name: "October 2026", short: "Oct", income: "1628.46", expenses: "2718.00" },
] as const;

const chart = (overrides: Partial<Parameters<typeof MoneyInOut>[0]> = {}) =>
  render(() => <MoneyInOut months={MONTHS} cash currency="USD" state="ready" any {...overrides} />);

const monthButton = (name: string): HTMLButtonElement =>
  screen.getByRole("button", { name: new RegExp(`^${name}:`) }) as HTMLButtonElement;

/** Keyboard focus, as a person tabbing to it: the key comes first, so the focus is a visible one. */
const tabTo = (element: HTMLElement) => {
  fireEvent.keyDown(document.body, { key: "Tab" });
  element.focus();
};

const readout = (): HTMLElement | null => document.querySelector<HTMLElement>(".rt-inout-readout");

const shownReadout = async (): Promise<HTMLElement> => {
  await waitFor(() => {
    const card = readout();
    if (!card || card.hidden) throw new Error("the card is not open");
  });
  return readout() as HTMLElement;
};

const rows = (card: HTMLElement): string[][] =>
  [...card.querySelectorAll(".rt-inout-readout-rows > div")].map((row) => [
    row.querySelector("dt")?.textContent?.trim() ?? "",
    row.querySelector("dd")?.textContent?.trim() ?? "",
  ]);

afterEach(cleanup);

describe("Money in and out", () => {
  test("every month is a button named with its figures and an exact net, and one of them is in the tab order", () => {
    chart();
    const october = monthButton("October 2026");
    expect(october.tagName).toBe("BUTTON");
    expect(october.getAttribute("type")).toBe("button");
    expect(october.getAttribute("aria-label")).toBe(
      "October 2026: Money in 1,628.46, Money out 2,718.00, Net −1,089.54",
    );
    // The card is not read twice: the name already says what it shows.
    expect(october.hasAttribute("aria-describedby")).toBe(false);
    expect(monthButton("May 2026").getAttribute("aria-label")).toBe(
      "May 2026: Before your books began",
    );
    const stops = screen.getAllByRole("button").filter((button) => button.tabIndex === 0);
    expect(stops).toHaveLength(1);
    expect(stops[0]).toBe(monthButton("May 2026"));
  });

  test("focusing a month opens its card with money in, money out and a negative net worked out to the cent", async () => {
    chart();
    tabTo(monthButton("October 2026"));
    const card = await shownReadout();
    expect(card.getAttribute("role")).toBe("tooltip");
    expect(card.querySelector(".rt-inout-readout-month")?.textContent).toBe("October 2026");
    expect(rows(card)).toEqual([
      ["Money in", "1,628.46"],
      ["Money out", "2,718.00"],
      ["Net", "−1,089.54"],
    ]);
    expect(card.querySelector("[data-net] .rt-money")?.hasAttribute("data-negative")).toBe(true);
    // The month looked at stands out; the others step back.
    expect(monthButton("October 2026").hasAttribute("data-seen")).toBe(true);
    expect(document.querySelector(".rt-inout-cols")?.hasAttribute("data-active")).toBe(true);
  });

  test("the arrows move between the months, and the card follows", async () => {
    chart();
    tabTo(monthButton("June 2026"));
    expect(rows(await shownReadout())[2]).toEqual(["Net", "2,969.50"]);
    fireEvent.keyDown(monthButton("June 2026"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(monthButton("July 2026"));
    await waitFor(() => expect(rows(readout() as HTMLElement)[2]).toEqual(["Net", "0.00"]));
    fireEvent.keyDown(monthButton("July 2026"), { key: "End" });
    expect(document.activeElement).toBe(monthButton("October 2026"));
    expect(monthButton("October 2026").tabIndex).toBe(0);
    expect(monthButton("June 2026").tabIndex).toBe(-1);
  });

  test("pointing at a month opens its card at once, and pointing at the next moves it there", async () => {
    chart();
    fireEvent.pointerMove(monthButton("September 2026"), { pointerType: "mouse" });
    expect(rows(await shownReadout())[2]).toEqual(["Net", "670.25"]);
    fireEvent.pointerLeave(monthButton("September 2026"), { pointerType: "mouse" });
    fireEvent.pointerMove(monthButton("October 2026"), { pointerType: "mouse" });
    await waitFor(() => expect(rows(readout() as HTMLElement)[2]).toEqual(["Net", "−1,089.54"]));
    expect(monthButton("October 2026").hasAttribute("data-seen")).toBe(true);
    expect(monthButton("September 2026").hasAttribute("data-seen")).toBe(false);
    // Still open once the closing delay has passed: moving across months never drops the card.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(readout()?.hidden).toBe(false);
  });

  test("a tap opens a month and a second tap puts it away; Escape closes it too", async () => {
    chart();
    const august = monthButton("August 2026");
    fireEvent.pointerDown(august, { pointerType: "touch" });
    fireEvent.pointerUp(august, { pointerType: "touch" });
    fireEvent.click(august);
    expect(rows(await shownReadout())).toEqual([
      ["Money in", "2,500.10"],
      ["Money out", "2,500.10"],
      ["Net", "0.00"],
    ]);
    fireEvent.pointerDown(august, { pointerType: "touch" });
    fireEvent.click(august);
    await waitFor(() => expect(readout()?.hidden ?? true).toBe(true));

    fireEvent.click(august);
    await shownReadout();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(readout()?.hidden ?? true).toBe(true));
    expect(document.querySelector(".rt-inout-cols")?.hasAttribute("data-active")).toBe(false);
  });

  test("a month before the books began says so in its card", async () => {
    chart();
    tabTo(monthButton("May 2026"));
    const card = await shownReadout();
    expect(card.querySelector(".rt-inout-readout-note")?.textContent).toBe(
      "Before your books began",
    );
    expect(card.querySelector(".rt-inout-readout-rows")).toBeNull();
  });

  test("looking at a month never changes the line under the chart", async () => {
    chart();
    const facts = document.querySelector(".rt-inout-facts") as HTMLElement;
    const before = facts.textContent;
    expect(before).toContain("Last 6 months");
    expect(before).toContain("Net profit 2,550.21");
    tabTo(monthButton("October 2026"));
    await shownReadout();
    fireEvent.pointerMove(monthButton("June 2026"), { pointerType: "mouse" });
    expect(document.querySelector(".rt-inout-facts")).toBe(facts);
    expect(facts.textContent).toBe(before);
  });

  test("a loss is said as a loss; a month that could not be read leaves the line out and says so", () => {
    const loss = MONTHS.map((month) =>
      month.income === null ? month : { ...month, income: month.expenses, expenses: month.income },
    );
    chart({ months: loss });
    expect(document.querySelector(".rt-inout-facts")?.textContent).toContain("Net loss 2,550.21");
    cleanup();
    chart({
      months: MONTHS.map((month) =>
        month.month === "2026-09"
          ? {
              ...month,
              income: null,
              expenses: null,
              note: "Could not be read",
              gap: "unread" as const,
            }
          : month,
      ),
    });
    expect(document.querySelector(".rt-inout-facts")).toBeNull();
    expect(document.querySelector('[data-gap="unread"] .rt-inout-month-note')?.textContent).toBe(
      "Not read",
    );
    expect(document.querySelector(".rt-inout-before")?.textContent).toBe("Before your books began");
  });

  test("the grid is cut in four from zero to an easy top", () => {
    chart();
    const ticks = [...document.querySelectorAll(".rt-inout-tick")].map((tick) => tick.textContent);
    expect(ticks).toEqual(["0", "1,500", "3,000", "4,500", "6,000"]);
    // One pattern of hatching per chart, used by the bars that are out.
    const pattern = document.querySelector(".rt-inout-defs pattern");
    expect(pattern?.id).toMatch(/^rt-inout-hatch-/);
    const fills = [...document.querySelectorAll('.rt-inout-bar[data-series="out"] rect')].map(
      (rect) => rect.getAttribute("fill"),
    );
    expect(new Set(fills)).toEqual(new Set([`url(#${pattern?.id})`]));
  });

  test("two charts on a page have hatchings of their own", () => {
    render(() => (
      <>
        <MoneyInOut months={MONTHS} cash currency="USD" state="ready" any />
        <MoneyInOut months={MONTHS} cash={false} currency="USD" state="ready" any />
      </>
    ));
    const ids = [...document.querySelectorAll(".rt-inout-defs pattern")].map(
      (pattern) => pattern.id,
    );
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  test("an accrual book says income and expenses", () => {
    chart({ cash: false });
    expect(monthButton("October 2026").getAttribute("aria-label")).toBe(
      "October 2026: Income 1,628.46, Expenses 2,718.00, Net −1,089.54",
    );
  });

  test("nothing recorded is one sentence and no buttons", () => {
    chart({ any: false, months: [] });
    expect(screen.getByText("Nothing recorded in these months yet.")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(document.querySelector(".rt-inout-facts")).toBeNull();
  });

  test("no middle dot anywhere it shows", async () => {
    chart();
    tabTo(monthButton("October 2026"));
    await shownReadout();
    // Built from its code point, so this file holds no middle dot of its own.
    const dot = String.fromCodePoint(0xb7);
    expect(document.body.textContent).not.toContain(dot);
    for (const button of screen.getAllByRole("button"))
      expect(button.getAttribute("aria-label") ?? "").not.toContain(dot);
  });
});
