import { expect, test } from "bun:test";
import { createErrorCooldown, maskFinancialText } from "../../src/observability";

function makeElement(matches: readonly string[], parent?: HTMLElement | null): HTMLElement {
  const el = {
    closest(selector: string) {
      const parts = selector.split(",").map((s) => s.trim());
      if (parts.some((p) => matches.includes(p))) return el;
      return parent ? parent.closest(selector) : null;
    },
  };
  return el as unknown as HTMLElement;
}

test("fintech replay masker masks all text by default and unmasks ONLY explicit static .ph-unmask chrome", () => {
  // Default unannotated element (e.g., bank balance, vendor name, journal memo) is strictly masked.
  const balance = makeElement([]);
  expect(maskFinancialText("$45,231.89", balance)).toBe("**********");
  expect(maskFinancialText("Chase Checking 4421", balance)).toBe("*******************");

  // Missing element is masked.
  expect(maskFinancialText("$99.00", null)).toBe("******");

  // Explicit static UI chrome annotated with .ph-unmask stays legible.
  const navLabel = makeElement([".ph-unmask"]);
  expect(maskFinancialText("Transactions", navLabel)).toBe("Transactions");

  // Child inside .ph-unmask inherits unmasking UNLESS inside a sensitive selector.
  const buttonSpan = makeElement([], navLabel);
  expect(maskFinancialText("Connect Stripe", buttonSpan)).toBe("Connect Stripe");

  // Even inside .ph-unmask, sensitive elements (.ph-mask, input, email, business name) stay masked.
  const nestedEmail = makeElement([".gate-foot-who"], navLabel);
  expect(maskFinancialText("founder@acme.com", nestedEmail)).toBe("****************");
  const nestedInput = makeElement(["input"], navLabel);
  expect(maskFinancialText("secret balance", nestedInput)).toBe("**************");
  const nestedMask = makeElement([".ph-mask"], navLabel);
  expect(maskFinancialText("$12,000.00", nestedMask)).toBe("**********");
});

test("API error cooldown deduplicates identical 5xx signals inside the window without blocking distinct errors", () => {
  const allow = createErrorCooldown(60_000);
  expect(allow("journal.list|503|service_unavailable", 1_000)).toBe(true);
  expect(allow("journal.list|503|service_unavailable", 30_000)).toBe(false);
  expect(allow("book.get|500|internal_contract_error", 30_000)).toBe(true);
  expect(allow("journal.list|503|service_unavailable", 61_000)).toBe(true);
});
