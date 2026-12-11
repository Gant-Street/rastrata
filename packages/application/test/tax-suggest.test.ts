import { describe, expect, test } from "bun:test";
import { taxForm } from "../src/chart/tax-lines.ts";
import { worksheetLayout } from "../src/tax/forms.ts";
import { nameScore, taxLineSuggester } from "../src/tax/suggest.ts";

const suggesterFor = (form: "scheduleC" | "form1120S" | "form1065", year: number) => {
  const layout = worksheetLayout(form, year);
  const forms = layout.forms.flatMap((id) => {
    const found = taxForm(id, year);
    return found ? [found] : [];
  });
  return taxLineSuggester(form, forms, year);
};

describe("nameScore", () => {
  test("the same name is 1, and words that only say what kind of account it is are set aside", () => {
    expect(nameScore("Depreciation", "depreciation")).toBe(1);
    expect(nameScore("Depreciation Expense", "Depreciation")).toBe(1);
    expect(nameScore("Insurance Expense", "Insurance (other than health)")).toBe(0.8);
    expect(nameScore("Office Rent", "Rent or lease: Office space")).toBe(0.8);
  });

  test("names that share no meaningful word score 0", () => {
    expect(nameScore("Management Fees", "Advertising and marketing")).toBe(0);
    expect(nameScore("Expense", "Expenses")).toBe(0);
  });
});

describe("taxLineSuggester", () => {
  const scheduleC = suggesterFor("scheduleC", 2026);

  test("an expense account close to a template account or a line's caption is suggested its line", () => {
    expect(scheduleC.suggest({ name: "Insurance Expense", role: "expense" })).toBe(
      "scheduleC.line15",
    );
    expect(scheduleC.suggest({ name: "Office Rent", role: "expense" })).toBe("scheduleC.line20b");
    expect(scheduleC.suggest({ name: "Depreciation Expense", role: "expense" })).toBe(
      "scheduleC.line13",
    );
    expect(scheduleC.suggest({ name: "Utilities", role: "expense" })).toBe("scheduleC.line25");
    // The template's account wins over a caption: interest moved between years.
    expect(scheduleC.suggest({ name: "Interest expense", role: "expense" })).toBe(
      "scheduleC.line16c",
    );
    expect(
      suggesterFor("scheduleC", 2025).suggest({ name: "Interest expense", role: "expense" }),
    ).toBe("scheduleC.line16b");
  });

  test("an expense account that matches nothing is suggested nothing", () => {
    expect(scheduleC.suggest({ name: "Management Fees", role: "expense" })).toBeUndefined();
    expect(scheduleC.suggest({ name: "Software & Tools", role: "expense" })).toBeUndefined();
  });

  test("income is gross receipts unless its name says other income or returns", () => {
    expect(scheduleC.suggest({ name: "Client fees", role: "income" })).toBe("scheduleC.line1");
    expect(scheduleC.suggest({ name: "Retainers", role: "income" })).toBe("scheduleC.line1");
    expect(scheduleC.suggest({ name: "Interest income", role: "income" })).toBe("scheduleC.line6");
    expect(scheduleC.suggest({ name: "Other income", role: "income" })).toBe("scheduleC.line6");
    expect(scheduleC.suggest({ name: "Customer refunds", role: "income" })).toBe("scheduleC.line2");
  });

  test("only a line of the worksheet's own forms is suggested, in that form's numbering", () => {
    const sCorp = suggesterFor("form1120S", 2026);
    expect(sCorp.suggest({ name: "Office Rent", role: "expense" })).toBe("form1120S.line11");
    expect(sCorp.suggest({ name: "Client fees", role: "income" })).toBe("form1120S.line1a");
    for (const name of ["Insurance Expense", "Office Rent", "Client fees", "Depreciation"]) {
      const line = sCorp.suggest({ name, role: name === "Client fees" ? "income" : "expense" });
      expect(
        line === undefined || line.startsWith("form1120S.") || line.startsWith("form1125A."),
        name,
      ).toBe(true);
    }
  });
});
