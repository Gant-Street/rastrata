/** What of a posted entry can be spread over months. A schedule takes an amount out of a balance-sheet account and puts it
 * into profit and loss a month at a time, so the amount has to be there to take. Spreading anything else counts it
 * twice (an expense is booked a second time) or makes up a cost (a transfer or an owner's draw becomes one). The server
 * refuses the rest, and journal.get says what the screen may offer. */
import type { AccountTags } from "../../account-tags.ts";
import type { ScheduleKind } from "./store.ts";

export interface SpreadAccount {
  readonly name: string;
  readonly role: string;
  readonly tags: AccountTags;
}

export interface SpreadLine {
  readonly postingId: string;
  readonly accountId: string;
  /** The side the line is on: a debit, or else a credit. */
  readonly debit: boolean;
}

type AccountOf = (accountId: string) => SpreadAccount | undefined;

/** A bank account, a card or cash. What it holds is money, and money is not used up over months. */
const holdsMoney = ({ tags }: SpreadAccount): boolean =>
  tags.kind === "bank" || tags.kind === "card" || tags.cashFlowClass === "cash";

/** Whether a schedule of this kind may draw from the account: the asset being used up, or the liability being
 * earned. A loan is not money taken in advance for work, and neither is tax collected for someone else. */
export function canBeDrawnFrom(kind: ScheduleKind, account: SpreadAccount): boolean {
  if (holdsMoney(account)) return false;
  if (kind !== "deferredRevenue") return account.role === "asset";
  return (
    account.role === "liability" &&
    account.tags.cashFlowClass !== "financing" &&
    !account.tags.roleKey?.startsWith("tax.")
  );
}

/** The lines of an entry that a schedule of this kind can spread: what the entry put into such an account. A sale (it
 * credits income) bought nothing to use up, and a cost (it debits an expense) took nothing in advance. */
export function spreadLines<L extends SpreadLine>(
  kind: ScheduleKind,
  lines: readonly L[],
  accountOf: AccountOf,
): L[] {
  const advance = kind === "deferredRevenue";
  const contrary = advance ? "expense" : "income";
  if (lines.some((line) => line.debit === advance && accountOf(line.accountId)?.role === contrary))
    return [];
  return lines.filter((line) => {
    const account = accountOf(line.accountId);
    return line.debit !== advance && account !== undefined && canBeDrawnFrom(kind, account);
  });
}

/** The one line of an entry to offer "Spread over months" for, if exactly one plainly fits: an amount paid into a
 * prepaid account, equipment bought, or money taken in advance. A schedule for any other account can still be made
 * from the list of schedules. */
export function spreadOffer<L extends SpreadLine>(
  lines: readonly L[],
  accountOf: AccountOf,
): { readonly kind: ScheduleKind; readonly line: L } | undefined {
  const found: { kind: ScheduleKind; line: L }[] = [];
  for (const line of spreadLines("prepaid", lines, accountOf)) {
    const account = accountOf(line.accountId);
    if (account?.tags.cashFlowClass === "investing") found.push({ kind: "depreciation", line });
    else if (account && /prepaid/i.test(account.name)) found.push({ kind: "prepaid", line });
  }
  for (const line of spreadLines("deferredRevenue", lines, accountOf))
    if (/unearn|defer|advance|deposit/i.test(accountOf(line.accountId)?.name ?? ""))
      found.push({ kind: "deferredRevenue", line });
  return found.length === 1 ? found[0] : undefined;
}
