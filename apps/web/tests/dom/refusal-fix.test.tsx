import { describe, expect, test } from "bun:test";
import { render, screen, waitFor } from "@solidjs/testing-library";
import { dateFault, NewAccountDrawer, ReverseDialog, UiProvider } from "@rastrata/ui";
import type { JSX } from "solid-js";

// After a warning or a refusal, the reverse dialog and the new account drawer stay open to fix: the fields
// can be changed, a refused field says why, and the button keeps its first name until the fault is fixed.
// There is never a disabled "... anyway".

const wrap = (ui: () => JSX.Element) =>
  render(() => <UiProvider locale="en-US">{ui()}</UiProvider>);

const reversal = (more: Partial<Parameters<typeof ReverseDialog>[0]>) =>
  wrap(() => (
    <ReverseDialog
      open
      label="No. 22"
      description="LINEAR ORBIT"
      entryDate="2026-02-10"
      amount="19.00"
      date="2026-02-10"
      onDate={() => undefined}
      reason="Entered twice"
      onReason={() => undefined}
      stage="review"
      warnings={[]}
      problems={[]}
      onSubmit={() => undefined}
      onConfirm={() => undefined}
      onCancel={() => undefined}
      {...more}
    />
  ));

const values = {
  name: "Software",
  kind: "expense" as const,
  code: "6250",
  parentId: "",
  taxLine: "",
  cashFlowClass: "",
  roleKey: "",
  effectiveOn: "2026-03-21",
};

const drawer = (more: Partial<Parameters<typeof NewAccountDrawer>[0]>) =>
  wrap(() => (
    <NewAccountDrawer
      open
      values={values}
      onChange={() => undefined}
      accounts={[]}
      taxLines={() => []}
      suggestedCode="6250"
      stage="review"
      warnings={[]}
      problems={[]}
      onSubmit={() => undefined}
      onConfirm={() => undefined}
      onCancel={() => undefined}
      {...more}
    />
  ));

describe("a refused reversal", () => {
  test("says the closed month on the date field and waits for a new date", () => {
    reversal({ dateError: dateFault("fiscal_period_admission", "2026-02-10") });
    const date = screen.getByRole("textbox", { name: /Reversal date/ });
    expect(date.hasAttribute("disabled")).toBe(false);
    expect(date.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("February 2026 is closed. Pick a date in an open month.")).toBeTruthy();
    expect(
      (screen.getByRole("textbox", { name: /Reason/ }) as HTMLInputElement).hasAttribute(
        "disabled",
      ),
    ).toBe(false);
    expect(screen.queryByRole("button", { name: "Reverse anyway" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Reverse transaction" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  test("with only a warning keeps the fields open and can still be posted", () => {
    reversal({ warnings: ["This entry is already reconciled."] });
    expect(screen.getByRole("textbox", { name: /Reason/ }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Reverse anyway" }).hasAttribute("disabled")).toBe(
      false,
    );
  });

  test("for a reason the app has no words for says the app's sentence and never the service's text", () => {
    reversal({
      problems: [
        {
          text: "This reversal could not be posted. Try again.",
          raw: "The entry's commodity is not admitted on this account.",
        },
      ],
    });
    expect(screen.getByText("This reversal could not be posted. Try again.")).toBeTruthy();
    // Ruling of 2026-11-28: no raw service text in the web UI, not even under Details.
    expect(screen.queryByRole("button", { name: "Details" })).toBeNull();
    expect(screen.queryByText(/not admitted on this account/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Reverse transaction" }).hasAttribute("disabled"),
    ).toBe(true);
  });
});

describe("a refused new account", () => {
  test("opens Advanced on a refused start date and waits for a new one", async () => {
    drawer({ faults: { effectiveOn: dateFault("fiscal_period_admission", "2026-03-21") } });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Advanced" }).getAttribute("aria-expanded")).toBe(
        "true",
      ),
    );
    const date = screen.getByRole("textbox", { name: /Starts on/ });
    expect(date.hasAttribute("disabled")).toBe(false);
    expect(date.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("March 2026 is closed. Pick a date in an open month.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add anyway" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add account" }).hasAttribute("disabled")).toBe(true);
  });

  test("says a code that is taken on the code field", () => {
    drawer({ stage: "compose", faults: { code: "6250 is already used. Choose another code." } });
    const code = screen.getByRole("textbox", { name: /^Code/ });
    expect(code.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("button", { name: "Add account" }).hasAttribute("disabled")).toBe(true);
  });

  test("with a warning about the start date opens Advanced and keeps every field open", async () => {
    drawer({
      warnings: ["The start date is in a month that is already closed."],
      dateWarned: true,
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Advanced" }).getAttribute("aria-expanded")).toBe(
        "true",
      ),
    );
    expect(screen.getByRole("textbox", { name: /^Name/ }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Add anyway" }).hasAttribute("disabled")).toBe(false);
  });
});
