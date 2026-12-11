import { createHash } from "node:crypto";
import { calendarCoverage } from "../../calendar/kernel-calendar.ts";
import { ApplicationError } from "../../errors.ts";
import { ledgerView } from "../../reports/ledger.ts";
import type { ApplicationService } from "../../service.ts";
import { addDays } from "../../stripe/dates.ts";
import {
  type AccountKind,
  NEW_ACCOUNT_NAMES,
  ROLE_KINDS,
  type StripeRole,
} from "../../stripe/roles.ts";
import type { Committer } from "../changes/store.ts";
import { tagAccount } from "../chart/handlers.ts";
import type { RoleAccount } from "./settings.ts";

/** The accounts Stripe needs and the chart does not name, made by Rastrata instead of asked for.
 *
 * Each is named plainly for what it holds (`NEW_ACCOUNT_NAMES`): "Stripe", "Stripe sales", "Stripe fees", "Stripe
 * payouts on the way", and when a payout first needs them "Sales tax collected", "Disputes" and "Other Stripe
 * adjustments". An open account of the right kind that already has exactly that name (one the owner made by hand) is
 * used rather than made twice. The rest are made in one configuration change, opening the day after the latest entry
 * (the earliest day the ledger lets a new account open, as the Accounts screen suggests), numbered after the highest
 * code of their kind, and tagged as the chart template tags its Stripe accounts: the role key where no other account
 * carries it, and a cash-flow class for the balance-sheet ones. Making an account is configuration, not posting:
 * nothing is booked to it here, and every entry still waits for review. The caller saves what was made in the
 * Stripe settings, where it is that role's account from then on. */

/** Where a kind's codes start when the chart has none of its own (packages/ui's `suggestCode` uses the same). */
const FIRST_CODE: Readonly<Record<AccountKind, number>> = {
  asset: 1100,
  liability: 2100,
  equity: 3000,
  income: 4000,
  expense: 6000,
};

/** The cash-flow class a made balance-sheet account carries, as the chart template's Stripe accounts do. */
const CASH_FLOW: Partial<Record<StripeRole, "cash" | "operating">> = {
  "stripe.balance": "cash",
  "payouts.in-transit": "cash",
  "tax.sales": "operating",
};

/** The book's account, as far as this needs it. */
interface Held {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly role: string;
  readonly closedOn?: string | undefined;
}

const plainName = (name: string): string => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The next free code for a kind, in tens after the highest it has: 6290 is followed by 6300, and 6025 by 6040. */
function nextCode(accounts: readonly Held[], kind: AccountKind, used: Set<string>): string {
  const numbers = accounts
    .filter((account) => account.role === kind)
    .map((account) => Number(account.code))
    .filter((value) => Number.isInteger(value) && value > 0);
  let next = numbers.length > 0 ? Math.max(...numbers) + 10 : FIRST_CODE[kind];
  next = Math.ceil(next / 10) * 10;
  while (used.has(String(next))) next += 10;
  used.add(String(next));
  return String(next);
}

/** A stable action identity for one making: the same sync, asking for the same accounts, makes them once. */
function actionId(operationId: string, request: unknown): string {
  const hex = createHash("sha256")
    .update(`stripe.accounts\n${operationId}\n${JSON.stringify(request)}`)
    .digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export interface Maker {
  /** Who the change is made for, as the book records a caller (`describePrincipal`). */
  readonly principal: string;
  /** The operation that asked for it. */
  readonly operation: string;
  readonly operationId: string;
}

/** Make (or find, by its plain name) an account for each role, and say which account each role now uses. */
export async function makeStripeAccounts(
  service: ApplicationService,
  roles: readonly StripeRole[],
  inUse: ReadonlySet<string>,
  maker: Maker,
): Promise<RoleAccount[]> {
  if (roles.length === 0) return [];
  const { aggregate } = await service.readAggregate();
  const state = aggregate.state;
  const accounts = state.admissionSnapshot.accounts as readonly Held[];
  const used = new Set(accounts.map((account) => account.code.trim().toLowerCase()));
  const taken = new Set(inUse);
  const found: RoleAccount[] = [];
  const wanted: { role: StripeRole; code: string; name: string; kind: AccountKind }[] = [];
  for (const role of roles) {
    const kind = ROLE_KINDS[role][0] as AccountKind;
    const name = NEW_ACCOUNT_NAMES[role];
    const same = accounts.filter(
      (account) =>
        !account.closedOn &&
        account.role === kind &&
        !taken.has(account.id) &&
        plainName(account.name) === plainName(name),
    );
    const [only] = same;
    if (only && same.length === 1) {
      taken.add(only.id);
      found.push({ role, accountId: only.id });
      continue;
    }
    wanted.push({ role, code: nextCode(accounts, kind, used), name, kind });
  }
  if (wanted.length === 0) return found;

  // A new account opens the day after the latest entry, which is the first day the ledger lets a configuration
  // change take effect, or the first day of the books when there is none.
  const latest = ledgerView(state).latestJournalDate;
  const effectiveOn = latest ? addDays(latest, 1) : calendarCoverage(state.periods).startsOn;
  const request = {
    accounts: wanted.map(({ code, name, kind }) => ({ code, name, role: kind })),
    effectiveOn,
  };
  const committer: Committer = { by: maker.principal, operation: maker.operation };
  const receipt = await service.createAccounts(
    { actionId: actionId(maker.operationId, request), ...request },
    committer,
  );
  if (!("disposition" in receipt) || receipt.disposition !== "committed")
    throw new ApplicationError(
      "stripe_accounts_not_made",
      `Rastrata could not make the accounts Stripe needs (${wanted.map((w) => w.name).join(", ")}). ${
        "diagnostics" in receipt ? receipt.diagnostics.join(" ").slice(0, 400) : ""
      }`.trim(),
      409,
    );
  const after = (await service.readAggregate()).aggregate.state.admissionSnapshot
    .accounts as readonly Held[];
  for (const made of wanted) {
    const account = after.find((a) => a.code.toLowerCase() === made.code.toLowerCase());
    if (!account)
      throw new ApplicationError(
        "stripe_accounts_not_made",
        `Rastrata made the account ${made.name}, but it could not be found in the chart.`,
        500,
      );
    found.push({ role: made.role, accountId: account.id });
    await tagMade(service, account.id, made.role, effectiveOn, maker);
  }
  return found;
}

/** Tag a made account as the chart template tags its Stripe accounts. The role key is left off where another
 * account carries it (the chart lane allows a role key on one account): the Stripe settings name the account anyway. */
async function tagMade(
  service: ApplicationService,
  accountId: string,
  role: StripeRole,
  effectiveOn: string,
  maker: Maker,
): Promise<void> {
  const flow = CASH_FLOW[role];
  const tags = { ...(flow ? { cashFlowClass: flow } : {}) };
  try {
    await tagAccount(
      service,
      { accountId, effectiveOn, tags: { ...tags, roleKey: role } },
      maker.operationId,
      maker.principal,
    );
    return;
  } catch (error) {
    if (!(error instanceof ApplicationError) || error.code !== "role_key_in_use") throw error;
  }
  if (Object.keys(tags).length > 0)
    await tagAccount(service, { accountId, effectiveOn, tags }, maker.operationId, maker.principal);
}
