import { describe, expect, test } from "bun:test";
import type {
  AccountRow,
  ReconcileStatus,
  StripeStatus,
} from "@rastrata/application/client-contracts";
import type { BankTileData } from "@rastrata/ui/banking/types";
import { homeCashSummary } from "../../src/routes/home-cash";

const account = (
  id: string,
  code: string,
  name: string,
  role: AccountRow["role"],
  balance: string,
  tags?: AccountRow["tags"],
): AccountRow => ({
  id,
  code,
  name,
  role,
  parentId: null,
  openedOn: "2026-01-01",
  closedOn: null,
  balance,
  ...(tags ? { tags } : {}),
});

const tile = (
  accountId: string,
  name: string,
  kind: BankTileData["kind"],
  bookBalance: string | null,
  connection?: BankTileData["connection"],
): BankTileData => ({
  accountId,
  code: accountId,
  name,
  kind,
  bookBalance,
  toReview: 0,
  imported: true,
  ...(connection ? { connection } : {}),
});

describe("homeCashSummary", () => {
  test("counts only displayed bank/cash accounts when hidden clearing accounts hold zero", () => {
    const accounts: AccountRow[] = [
      account("1000", "1000", "Checking", "asset", "10000.00", {
        cashFlowClass: "cash",
        kind: "bank",
      }),
      account("1010", "1010", "Savings", "asset", "5000.00", {
        cashFlowClass: "cash",
        kind: "bank",
      }),
      account("1020", "1020", "Mercury", "asset", "2000.00", {
        cashFlowClass: "cash",
        kind: "bank",
      }),
      account("1030", "1030", "Rho", "asset", "1000.00", {
        cashFlowClass: "cash",
        kind: "bank",
      }),
      account("1040", "1040", "Reserve", "asset", "500.00", {
        cashFlowClass: "cash",
        kind: "bank",
      }),
      account("1100", "1100", "Stripe balance", "asset", "0.00", {
        cashFlowClass: "cash",
        roleKey: "stripe.balance",
      }),
      account("1110", "1110", "Stripe payouts in transit", "asset", "0.00", {
        cashFlowClass: "cash",
        roleKey: "payouts.in-transit",
      }),
      account("2000", "2000", "Ramp card", "liability", "-118.43", {
        kind: "card",
      }),
    ];
    const tiles: BankTileData[] = [
      tile("1000", "Checking", "bank", "10000.00"),
      tile("1010", "Savings", "bank", "5000.00"),
      tile("1020", "Mercury", "bank", "2000.00"),
      tile("1030", "Rho", "bank", "1000.00"),
      tile("1040", "Reserve", "bank", "500.00"),
      tile("2000", "Ramp card", "card", "-118.43"),
      tile("1100", "Stripe", "stripe", null, { kind: "stripe", state: "not_connected" }),
    ];

    expect(homeCashSummary({ accounts, tiles })).toEqual({
      value: "18500.00",
      note: "5 cash accounts",
    });
  });

  test("includes non-zero in-transit clearing balance in total and clarifies it in the note", () => {
    const accounts: AccountRow[] = [
      account("1000", "1000", "Checking", "asset", "10000.00", {
        cashFlowClass: "cash",
        kind: "bank",
      }),
      account("1100", "1100", "Stripe balance", "asset", "0.00", {
        cashFlowClass: "cash",
        roleKey: "stripe.balance",
      }),
      account("1110", "1110", "Stripe payouts in transit", "asset", "245.50", {
        cashFlowClass: "cash",
        roleKey: "payouts.in-transit",
      }),
    ];
    const tiles: BankTileData[] = [
      tile("1000", "Checking", "bank", "10000.00"),
      tile("1100", "Stripe", "stripe", "0.00", { kind: "stripe", state: "connected" }),
    ];

    expect(homeCashSummary({ accounts, tiles })).toEqual({
      value: "10245.50",
      note: "2 cash accounts, plus 245.50 in transit",
    });
  });

  test("falls back cleanly to reconcile status and stripe connection while tiles are loading", () => {
    const accounts: AccountRow[] = [
      account("1000", "1000", "Checking", "asset", "4000.00", {
        cashFlowClass: "cash",
        kind: "bank",
      }),
      account("1100", "1100", "Stripe balance", "asset", "0.00", {
        cashFlowClass: "cash",
        roleKey: "stripe.balance",
      }),
      account("1110", "1110", "Stripe payouts in transit", "asset", "0.00", {
        cashFlowClass: "cash",
        roleKey: "payouts.in-transit",
      }),
    ];
    const reconcile = {
      bookRevision: "1",
      accounts: [
        {
          account: {
            id: "1000",
            code: "1000",
            name: "Checking",
            role: "asset",
            normalSide: "debit",
          },
          tracked: true,
        },
      ],
    } as unknown as ReconcileStatus;
    const stripeDisconnected = {
      configured: true,
      key: { present: false, problem: null },
      link: null,
    } as unknown as StripeStatus;

    expect(
      homeCashSummary({ accounts, reconcile, stripe: stripeDisconnected, tiles: null }),
    ).toEqual({
      value: "4000.00",
      note: "1 cash account",
    });
  });
});
