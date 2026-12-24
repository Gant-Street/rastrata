import type {
  AccountRow,
  ReconcileStatus,
  StripeStatus,
} from "@rastrata/application/client-contracts";
import { sumMoney } from "@rastrata/application/money";
import type { BankTileData } from "@rastrata/ui/banking/types";
import { formatMoney, isZeroMoney } from "@rastrata/ui/format";
import { homeWords } from "@rastrata/ui/home-words";

/** Internal clearing and in-transit accounts whose role keys are cash-classified on the cash-flow
 * statement but are not standalone bank accounts in the Accounts band. */
const CLEARING_ROLE_KEYS: ReadonlySet<string> = new Set(["stripe.balance", "payouts.in-transit"]);

const isCashAsset = (account: AccountRow): boolean =>
  account.role === "asset" &&
  account.closedOn === null &&
  (account.tags?.cashFlowClass === "cash" ||
    account.tags?.kind === "bank" ||
    account.tags?.roleKey === "stripe.balance");

const isInTransitAccount = (account: AccountRow): boolean => {
  const roleKey = account.tags?.roleKey ?? "";
  return (
    roleKey === "payouts.in-transit" ||
    roleKey.includes("in-transit") ||
    roleKey.startsWith("stripe.")
  );
};

export interface HomeCashSummary {
  /** Total cash on hand across all open cash asset accounts, matching the Balance Sheet. */
  readonly value: string;
  /** Subtitle count matching the bank/cash accounts shown in Home's Accounts band, with clearing or
   * in-transit balances clarified only when they actually hold money. */
  readonly note: string;
}

/** Compute Home's "Cash on hand" KPI figure and count so the summary strip never contradicts the
 * Accounts tiles right below it (e.g., hidden zero-balance clearing/in-transit accounts never
 * inflate the displayed cash account count, while any non-zero in-transit balance stays in the
 * total and is noted clearly). */
export function homeCashSummary(input: {
  readonly accounts: readonly AccountRow[];
  readonly reconcile?: ReconcileStatus | null | undefined;
  readonly stripe?: StripeStatus | null | undefined;
  readonly tiles?: readonly BankTileData[] | null | undefined;
}): HomeCashSummary | null {
  const cashAccounts = input.accounts.filter(isCashAsset);
  if (cashAccounts.length === 0) return null;

  let visibleIds: Set<string>;
  if (input.tiles) {
    visibleIds = new Set(
      input.tiles
        .filter(
          (tile) =>
            tile.accountId !== "" &&
            (tile.kind === "bank" ||
              (tile.kind === "stripe" && tile.connection?.state !== "not_connected")),
        )
        .map((tile) => tile.accountId),
    );
  } else {
    const stripeConnected = Boolean(
      input.stripe && (input.stripe.key.present || input.stripe.link != null),
    );
    const trackedAssetIds = input.reconcile
      ? new Set(
          input.reconcile.accounts
            .filter((row) => row.tracked && row.account.role === "asset")
            .map((row) => row.account.id),
        )
      : null;
    visibleIds = new Set(
      cashAccounts
        .filter((account) => {
          const roleKey = account.tags?.roleKey ?? "";
          if (roleKey === "stripe.balance") return stripeConnected;
          if (trackedAssetIds) return trackedAssetIds.has(account.id);
          return !CLEARING_ROLE_KEYS.has(roleKey);
        })
        .map((account) => account.id),
    );
  }

  const displayed = cashAccounts.filter((account) => visibleIds.has(account.id));
  const hidden = cashAccounts.filter((account) => !visibleIds.has(account.id));
  const hiddenNonZero = hidden.filter((account) => !isZeroMoney(account.balance));
  const total = sumMoney(cashAccounts.map((account) => account.balance));

  let note: string;
  if (displayed.length === 0) {
    note = homeWords.summary.cashNote(cashAccounts.length);
  } else if (hiddenNonZero.length === 0) {
    note = homeWords.summary.cashNote(displayed.length);
  } else if (hiddenNonZero.every(isInTransitAccount)) {
    const inTransitTotal = sumMoney(hiddenNonZero.map((account) => account.balance));
    note = homeWords.summary.cashNoteInTransit(displayed.length, formatMoney(inTransitTotal));
  } else {
    note = homeWords.summary.cashNoteOther(displayed.length, hiddenNonZero.length);
  }

  return { value: total, note };
}
