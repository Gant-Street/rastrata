import { expect, test } from "bun:test";
import { bankfeedChoices, bankfeedHint, waitingAccounts } from "../src/bankfeed/choices";
import {
  BANKFEED_NEW_ACCOUNT,
  BANKFEED_SKIP,
  type BankfeedAccountView,
} from "../src/bankfeed/types";
import { RAMP_NEW_ACCOUNT, rampCardChoices, rampSuggestion } from "../src/ramp/choices";

// What a connected account's question offers, and the answer Ramp chooses before the owner is asked. The names are
// made up.

const chart = [
  { value: "acc-1000", label: "1000 Business Checking" },
  { value: "acc-2000", label: "2000 Company Card" },
];

const waiting = (over: Partial<BankfeedAccountView> = {}): BankfeedAccountView => ({
  id: "ACT-1",
  name: "J. SMITH CHECKING",
  bank: "Example Bank",
  currency: "USD",
  foreignCurrency: false,
  balance: "100.00",
  balanceOn: "2026-10-04",
  state: "unlinked",
  unsupported: null,
  link: null,
  suggested: "acc-1000",
  startsOn: "2026-09-21",
  ...over,
});

test("a page that does not say otherwise offers a new account and skipping, around the books' accounts", () => {
  expect(bankfeedChoices(waiting(), chart).map((item) => item.value)).toEqual([
    BANKFEED_NEW_ACCOUNT,
    "acc-1000",
    "acc-2000",
    BANKFEED_SKIP,
  ]);
  expect(bankfeedChoices(waiting(), chart)[0]?.label).toBe("New account: J. SMITH CHECKING");
});

test("each offer is off unless the page turns it on, so a page that offers nothing lists only the books' accounts", () => {
  expect(bankfeedChoices(waiting(), chart, {}).map((item) => item.value)).toEqual([
    "acc-1000",
    "acc-2000",
  ]);
  expect(bankfeedChoices(waiting(), chart, { newAccount: true }).map((item) => item.value)).toEqual(
    [BANKFEED_NEW_ACCOUNT, "acc-1000", "acc-2000"],
  );
  expect(bankfeedChoices(waiting(), chart, { skip: true }).map((item) => item.value)).toEqual([
    "acc-1000",
    "acc-2000",
    BANKFEED_SKIP,
  ]);
});

test("the day it starts is said only for the answer chosen already, and skipping says it is not read", () => {
  expect(bankfeedHint(waiting(), "acc-1000")).toContain("From");
  expect(bankfeedHint(waiting(), "acc-2000")).toBeNull();
  expect(bankfeedHint(waiting(), "")).toBeNull();
  expect(bankfeedHint(waiting(), BANKFEED_SKIP)).toBe("It will not be read.");
  expect(bankfeedHint(waiting({ foreignCurrency: true, currency: "EUR" }), "acc-2000")).toContain(
    "EUR",
  );
});

test("only an account that is not read and not skipped waits for an answer", () => {
  const read = waiting({ id: "ACT-2", state: "linked" });
  const skipped = waiting({ id: "ACT-3", skipped: true });
  const gone = waiting({ id: "ACT-4", state: "gone" });
  expect(waitingAccounts([waiting(), read, skipped, gone]).map((account) => account.id)).toEqual([
    "ACT-1",
  ]);
});

test("Ramp goes into the one card account named for it, else the only card account, and never a guess between two", () => {
  const ramp = { id: "c-ramp", label: "Ramp Card" };
  const other = { id: "c-other", label: "Company Card" };
  const travel = { id: "c-travel", label: "Travel Card" };
  expect(rampSuggestion([other, ramp, travel])).toBe("c-ramp");
  expect(rampSuggestion([other])).toBe("c-other");
  expect(rampSuggestion([other, travel])).toBe("");
  expect(rampSuggestion([other, travel], true)).toBe("");
  // "Trampoline" is not Ramp.
  expect(rampSuggestion([{ id: "c-t", label: "Trampoline Card" }, other])).toBe("");
});

test("with no card account in the books, Ramp makes one only when the page can", () => {
  expect(rampSuggestion([])).toBe("");
  expect(rampSuggestion([], true)).toBe(RAMP_NEW_ACCOUNT);
  expect(rampCardChoices([], "Ramp card")).toEqual([
    { value: RAMP_NEW_ACCOUNT, label: "New account: Ramp card" },
  ]);
  expect(rampCardChoices([{ id: "c-1", label: "Company Card" }])).toEqual([
    { value: "c-1", label: "Company Card" },
  ]);
});
