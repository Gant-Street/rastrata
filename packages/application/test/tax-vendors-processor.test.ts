import { afterEach, describe, expect, test } from "bun:test";
import { suggestedContractorAccount } from "../src/slices/tax/vendors.ts";
import { act, cleanUpTax, type Json, taxFixture } from "./tax-support.ts";

afterEach(cleanUpTax);

/** A payment processor's fees are reported by the network on Form 1099-K (IRC section 6050W), never by
 * the business on a 1099-NEC, so the list of accounts that may hold contractor payments never suggests
 * one, whatever line it is tagged with. */
describe("1099 account suggestions leave out payment processors", () => {
  test("an account tagged with a 1099-NEC line is suggested", () => {
    expect(
      suggestedContractorAccount({ name: "Contract labor", taxLine: "scheduleC.line11" }),
    ).toBe(true);
    expect(
      suggestedContractorAccount({ name: "Commissions and fees", taxLine: "scheduleC.line10" }),
    ).toBe(true);
    expect(suggestedContractorAccount({ name: "Rent", taxLine: "scheduleC.line20b" })).toBe(true);
  });

  test("an account with no such line is not", () => {
    expect(suggestedContractorAccount({ name: "Supplies", taxLine: "scheduleC.line22" })).toBe(
      false,
    );
    expect(suggestedContractorAccount({ name: "Contract labor" })).toBe(false);
  });

  test("the Stripe fees role is never suggested, whatever it is called", () => {
    expect(
      suggestedContractorAccount({
        name: "Online sales costs",
        taxLine: "scheduleC.line10",
        roleKey: "stripe.fees",
      }),
    ).toBe(false);
  });

  test("a processing-fee account is never suggested by its name", () => {
    for (const name of [
      "Stripe fees",
      "PayPal fees",
      "Merchant fees",
      "Merchant services",
      "Payment processing",
      "Payment processing fees",
      "Card processing fees",
      "Square fees",
      "Transaction fees",
    ])
      expect(suggestedContractorAccount({ name, taxLine: "scheduleC.line10" })).toBe(false);
  });

  test("the online-business add-on's Stripe fees (6025) is not suggested on a real book", async () => {
    const f = await taxFixture({ today: "2027-02-01" });
    await f.setupFromTemplate({
      templateId: "sole-proprietor",
      basis: "cash",
      taxYear: 2026,
      addOns: ["online-business"],
    });
    const list = await act(f, "taxVendors.list", { taxYear: 2026 });
    const stripe = list.accounts.find((account: Json) => account.code === "6025");
    expect(stripe).toMatchObject({ name: "Stripe fees", suggested: false });
    const suggested = list.accounts
      .filter((account: Json) => account.suggested)
      .map((account: Json) => account.code)
      .sort();
    // Contract labor (line 11), legal and professional services (17), commissions and fees (10) and
    // the two rent accounts (20a, 20b): the same as a book without Stripe.
    expect(suggested).toEqual(["6020", "6030", "6080", "6110", "6120"]);
    // A person can still mark it: a suggestion is only a hint.
    const marked = await act(f, "taxVendors.setAccounts", { add: [stripe.accountId] });
    expect(marked.reportable).toContain(stripe.accountId);
  });
});
