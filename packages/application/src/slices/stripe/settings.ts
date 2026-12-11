import { ApplicationError } from "../../errors.ts";
import { addDays, isDate, isTimeZone } from "../../stripe/dates.ts";
import {
  EAGER_ROLES,
  NEW_ACCOUNT_NAMES,
  ROLE_KINDS,
  ROLE_LABELS,
  STRIPE_ROLES,
  type StripeRole,
  isStripeRole,
} from "../../stripe/roles.ts";

/** What the owner decides about the Stripe connection, kept as one record that is replaced whole.
 * A retried or repeated `stripe.configure` therefore gives the same result, and a screen always
 * shows the complete truth instead of a patch history. */

export interface RoleAccount {
  readonly role: StripeRole;
  readonly accountId: string;
}

export interface StripeSettings {
  readonly mapping: readonly RoleAccount[];
  /** The first day to import, YYYY-MM-DD. */
  readonly syncFrom: string;
  /** The IANA zone that decides which day a Stripe instant falls on. */
  readonly timeZone: string;
  /** `stripe`: take sales tax from the Checkout Session or invoice Stripe reports it on. */
  readonly salesTax: "stripe" | "none";
  /** How far before the last applied point each sync reads again, to catch late arrivals. */
  readonly overlapDays: number;
  /** How many days from its arrival date a bank deposit may be and still match a payout. */
  readonly matchWindowDays: number;
  /** "stripe:acct_...", learned from Stripe on the first sync and never changed afterwards. */
  readonly accountKey: string | null;
}

export interface ChartAccount {
  readonly id: string;
  readonly code: string;
  readonly role: string;
  readonly closedOn: string | null;
}

export const DEFAULT_OVERLAP_DAYS = 3;
export const DEFAULT_MATCH_WINDOW_DAYS = 2;

export function defaultSettings(syncFrom: string): StripeSettings {
  return {
    mapping: [],
    syncFrom,
    timeZone: "UTC",
    salesTax: "stripe",
    overlapDays: DEFAULT_OVERLAP_DAYS,
    matchWindowDays: DEFAULT_MATCH_WINDOW_DAYS,
    accountKey: null,
  };
}

export function parseSettings(body: string | null): StripeSettings | null {
  if (!body) return null;
  try {
    const value = JSON.parse(body) as StripeSettings;
    return {
      mapping: value.mapping.filter((m) => isStripeRole(m.role)),
      syncFrom: value.syncFrom,
      timeZone: value.timeZone,
      salesTax: value.salesTax,
      overlapDays: value.overlapDays,
      matchWindowDays: value.matchWindowDays,
      accountKey: value.accountKey ?? null,
    };
  } catch {
    return null;
  }
}

export function serialiseSettings(settings: StripeSettings): string {
  return JSON.stringify({
    mapping: [...settings.mapping].sort((a, b) => a.role.localeCompare(b.role)),
    syncFrom: settings.syncFrom,
    timeZone: settings.timeZone,
    salesTax: settings.salesTax,
    overlapDays: settings.overlapDays,
    matchWindowDays: settings.matchWindowDays,
    accountKey: settings.accountKey,
  });
}

/** The roles an import cannot run without: every payout books them. When the chart names no account for one,
 * Rastrata makes it the first time it reads Stripe, so a person is never asked. Sales tax, disputes and other
 * adjustments are made when a payout first needs them, and refunds go where sales go, so none of those is needed
 * before a reading. */
export function requiredRoles(): readonly StripeRole[] {
  return EAGER_ROLES;
}

/** How a role came to have an account, or why it has none:
 *  - `chosen`: in the Stripe settings, by the owner or by Rastrata when it made the account.
 *  - `tagged`: none chosen, and exactly one open account carries the role key.
 *  - `default`: Refunds alone. None chosen and no account carries its key, so refunds go where sales go.
 *  - `missing`: none chosen and no open account carries the key. Rastrata makes one when it is first needed.
 *  - `ambiguous`: none chosen and more than one open account carries the key. Rastrata makes its own rather than guess.
 *  - `unusable`: an account is named (chosen, or the only one tagged) but cannot be used: it is closed, no longer in
 *    the chart, or the wrong kind of account. When the account was closed or taken out of the chart (`removed`),
 *    that is the one thing the owner is asked; otherwise Rastrata makes its own. */
export type RoleState = "chosen" | "tagged" | "default" | "missing" | "ambiguous" | "unusable";

export interface RoleResolution {
  readonly role: StripeRole;
  readonly required: boolean;
  readonly state: RoleState;
  readonly accountId: string | null;
  readonly code: string | null;
  /** What is wrong and what happens about it; null when the role has its account. */
  readonly problem: string | null;
  /** The account the role used was closed or taken out of the chart. Rastrata does not replace it by itself: the
   * owner chooses where that money goes now. */
  readonly removed: boolean;
}

/** The role key an account carries on a date (the chart's tag, versioned by effective date). */
export type RoleKeyOf = (accountId: string, asOf: string) => string | undefined;

/** Closing on a date takes the account out of use from that date, so the day it closes is already
 * too late: the answer is deliberately the cautious one. */
const openOn = (account: ChartAccount, asOf: string): boolean =>
  account.closedOn === null || account.closedOn > asOf;

const codes = (accounts: readonly ChartAccount[]): string => accounts.map((a) => a.code).join(", ");

const kindsOf = (role: StripeRole): string => {
  const kinds = ROLE_KINDS[role] as readonly string[];
  return `${/^[aeiou]/.test(kinds[0] ?? "") ? "an" : "a"} ${kinds.join(" or ")} account`;
};

/** When Rastrata makes the account a role lacks, in words for the end of a sentence. */
const whenMade = (role: StripeRole): string =>
  (EAGER_ROLES as readonly StripeRole[]).includes(role)
    ? "the first time it reads Stripe"
    : "the first time a payout needs it";

/** Which chart account each Stripe role uses on `asOf`: the one in the Stripe settings, else the one open account
 * that carries the role key on that date, never one guessed from a name or a code. Refunds with neither go where
 * sales go. A journal is dated, so the date it is booked on decides which tag applies. */
export function resolveRoles(
  settings: Pick<StripeSettings, "mapping" | "salesTax">,
  chart: readonly ChartAccount[],
  roleKeyOf: RoleKeyOf,
  asOf: string,
): RoleResolution[] {
  const byId = new Map(chart.map((a) => [a.id, a]));
  const required = new Set(requiredRoles());
  const holders = new Map<string, ChartAccount[]>();
  const closedHolders = new Map<string, ChartAccount[]>();
  for (const account of chart) {
    const key = roleKeyOf(account.id, asOf);
    if (key === undefined || !isStripeRole(key)) continue;
    const into = openOn(account, asOf) ? holders : closedHolders;
    into.set(key, [...(into.get(key) ?? []), account]);
  }
  const first = STRIPE_ROLES.map((role): RoleResolution => {
    const label = ROLE_LABELS[role];
    const base = { role, required: required.has(role), removed: false };
    const made = `Rastrata makes an account named ${NEW_ACCOUNT_NAMES[role]} ${whenMade(role)}.`;
    const unusable = (
      account: ChartAccount | null,
      problem: string,
      removed = false,
    ): RoleResolution => ({
      ...base,
      state: "unusable",
      accountId: null,
      code: account?.code ?? null,
      problem,
      removed,
    });
    const wrongKind = (account: ChartAccount): string | null =>
      (ROLE_KINDS[role] as readonly string[]).includes(account.role)
        ? null
        : `${label} must be ${kindsOf(role)}; ${account.code} is ${account.role}.`;

    const chosen = settings.mapping.find((m) => m.role === role);
    if (chosen) {
      const account = byId.get(chosen.accountId);
      if (!account)
        return unusable(
          null,
          `The account chosen for ${label} is no longer in the chart. Choose another account.`,
          true,
        );
      if (!openOn(account, asOf))
        return unusable(
          account,
          `Account ${account.code}, chosen for ${label}, is closed. Choose another account.`,
          true,
        );
      const wrong = wrongKind(account);
      if (wrong) return unusable(account, `${wrong} Choose another account.`);
      return { ...base, state: "chosen", accountId: account.id, code: account.code, problem: null };
    }
    const tagged = holders.get(role) ?? [];
    const [only] = tagged;
    if (!only) {
      const [closed] = closedHolders.get(role) ?? [];
      if (closed)
        return unusable(
          closed,
          `Account ${closed.code}, which carries the role key for ${label}, is closed. Choose another account.`,
          true,
        );
      return {
        ...base,
        state: "missing",
        accountId: null,
        code: null,
        problem: `No account in the chart carries the role key for ${label}. ${role === "refunds" ? "Refunds go where sales go." : made}`,
      };
    }
    if (tagged.length > 1)
      return {
        ...base,
        state: "ambiguous",
        accountId: null,
        code: null,
        problem: `Accounts ${codes(tagged)} are all assigned to ${label}, so Rastrata cannot tell which to use. ${role === "refunds" ? "Refunds go where sales go." : `Rather than guess, ${made}`}`,
      };
    const wrong = wrongKind(only);
    if (wrong)
      return unusable(only, `${wrong} ${role === "refunds" ? "Refunds go where sales go." : made}`);
    return { ...base, state: "tagged", accountId: only.id, code: only.code, problem: null };
  });
  // The Stripe balance is its own account: nothing else Stripe books to may be the same one.
  const balance = first.find((r) => r.role === "stripe.balance" && isResolved(r));
  const separate = !balance
    ? first
    : first.map((r) =>
        r.role !== "stripe.balance" && isResolved(r) && r.accountId === balance.accountId
          ? {
              ...r,
              state: "unusable" as const,
              accountId: null,
              problem: `${ROLE_LABELS[r.role]} cannot use account ${r.code}: it is the Stripe balance. ${
                r.state === "chosen"
                  ? "Choose another account."
                  : r.role === "refunds"
                    ? "Refunds go where sales go."
                    : `Rastrata makes an account named ${NEW_ACCOUNT_NAMES[r.role]} ${whenMade(r.role)}.`
              }`,
            }
          : r,
      );
  // Refunds with no account of their own (none chosen, and none or no usable one tagged) go where sales go: a
  // refund is a sale given back. An account chosen for them that cannot be used is said, never folded into sales.
  const sales = separate.find((r) => r.role === "revenue.sales");
  const refundsChosen = settings.mapping.some((m) => m.role === "refunds");
  return separate.map((r) =>
    r.role === "refunds" &&
    !refundsChosen &&
    !isResolved(r) &&
    !r.removed &&
    sales &&
    isResolved(sales)
      ? {
          ...r,
          state: "default" as const,
          accountId: sales.accountId,
          code: sales.code,
          problem: null,
        }
      : r,
  );
}

/** What the owner chose must work. A choice that cannot is refused when it is made; what the chart's role keys give
 * is only reported, and Rastrata makes its own account instead. Only the choices this request makes or changes are
 * checked: one made earlier whose account has since been closed is the question the screen asks, not a reason to
 * refuse a change to another role. */
export function rejectUnusableChoices(
  settings: Pick<StripeSettings, "mapping">,
  roles: readonly RoleResolution[],
  before: Pick<StripeSettings, "mapping"> = { mapping: [] },
): void {
  for (const role of roles) {
    if (role.state !== "unusable" || !role.problem) continue;
    const chosen = settings.mapping.find((m) => m.role === role.role);
    if (!chosen) continue;
    const kept = before.mapping.some(
      (m) => m.role === chosen.role && m.accountId === chosen.accountId,
    );
    if (!kept) invalid(role.problem, "input.mapping");
  }
}

export const isResolved = (r: RoleResolution): boolean =>
  r.state === "chosen" || r.state === "tagged" || r.state === "default";

/** Every role an import cannot run without has its account. */
export const isReady = (roles: readonly RoleResolution[]): boolean =>
  roles.every((r) => !r.required || isResolved(r));

/** The required roles that still lack an account. */
export const unresolvedRoles = (roles: readonly RoleResolution[]): RoleResolution[] =>
  roles.filter((r) => r.required && !isResolved(r));

/** The roles whose account was closed or taken out of the chart: the one thing the owner is asked. */
export const removedRoles = (roles: readonly RoleResolution[]): RoleResolution[] =>
  roles.filter((r) => r.removed);

/** The roles of `among` that have no account Rastrata may use and are not waiting for the owner: the accounts it
 * makes. */
export const rolesToMake = (
  roles: readonly RoleResolution[],
  among: readonly StripeRole[],
): StripeRole[] =>
  roles.filter((r) => among.includes(r.role) && !isResolved(r) && !r.removed).map((r) => r.role);

export function accountOf(roles: readonly RoleResolution[], role: StripeRole): string | null {
  const found = roles.find((r) => r.role === role);
  return found && isResolved(found) ? found.accountId : null;
}

function invalid(message: string, path?: string): never {
  throw new ApplicationError(
    "stripe_settings_invalid",
    message,
    400,
    path ? [{ path, message }] : [],
  );
}

/** Check a mapping against the chart: each account exists and is open, is of a kind the role can
 * use, and the accounts that must differ do. Messages name accounts by code, never by name. An entry that is
 * already saved as it is (`before`) is kept without the check: an account closed since is asked about on the
 * screen, and is no reason to refuse a change to another role. */
export function validateMapping(
  mapping: readonly RoleAccount[],
  chart: readonly ChartAccount[],
  before: readonly RoleAccount[] = [],
): void {
  const byId = new Map(chart.map((a) => [a.id, a]));
  const seen = new Set<string>();
  for (const entry of mapping) {
    if (!isStripeRole(entry.role))
      invalid(`${String(entry.role)} is not a Stripe role.`, "input.mapping");
    if (seen.has(entry.role)) invalid(`${entry.role} is mapped twice.`, "input.mapping");
    seen.add(entry.role);
    if (before.some((m) => m.role === entry.role && m.accountId === entry.accountId)) continue;
    const account = byId.get(entry.accountId);
    if (!account)
      invalid(
        `The account for ${ROLE_LABELS[entry.role]} is not in the chart. Use an account id from the chart.`,
        "input.mapping",
      );
    if (account.closedOn !== null)
      invalid(
        `Account ${account.code} is closed and cannot be used for ${ROLE_LABELS[entry.role]}.`,
      );
    if (!(ROLE_KINDS[entry.role] as readonly string[]).includes(account.role))
      invalid(
        `${ROLE_LABELS[entry.role]} must be ${kindsOf(entry.role)}; ${account.code} is ${account.role}.`,
      );
  }
}

export interface ConfigureInput {
  readonly mapping?: readonly RoleAccount[];
  readonly syncFrom?: string;
  readonly timeZone?: string;
  readonly salesTax?: "stripe" | "none";
  readonly overlapDays?: number;
  readonly matchWindowDays?: number;
}

/** The settings after applying `input` to `current`, checked. `today` is the book's current date. */
export function applyConfigure(
  current: StripeSettings,
  input: ConfigureInput,
  chart: readonly ChartAccount[],
  today: string,
): StripeSettings {
  const next: StripeSettings = {
    mapping: input.mapping ?? current.mapping,
    syncFrom: input.syncFrom ?? current.syncFrom,
    timeZone: input.timeZone ?? current.timeZone,
    salesTax: input.salesTax ?? current.salesTax,
    overlapDays: input.overlapDays ?? current.overlapDays,
    matchWindowDays: input.matchWindowDays ?? current.matchWindowDays,
    accountKey: current.accountKey,
  };
  if (!isDate(next.syncFrom) || next.syncFrom < "2000-01-01" || next.syncFrom > addDays(today, 1))
    invalid("The start date must be a real date no later than today.", "input.syncFrom");
  if (!isTimeZone(next.timeZone))
    invalid(
      "The time zone must be a valid IANA time zone, such as America/Denver or UTC.",
      "input.timeZone",
    );
  validateMapping(next.mapping, chart, current.mapping);
  return next;
}
