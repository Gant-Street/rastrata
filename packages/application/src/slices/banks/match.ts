import type { AccountList } from "../../client-contracts.gen.ts";
import type { BankAccountRow } from "./store.ts";

/** Which account in the books a connected bank account is, when that can be told from evidence rather than guessed.
 *
 * Mature products ask one thing per connected account (QuickBooks: "Use my existing QuickBooks account", Actual:
 * "Account in Actual", YNAB: "Link to an Existing Account"), and preselect an answer only when it is unambiguous
 * (Actual leaves the choice empty when guessing "would risk claiming the wrong row"). A reconnection of an account
 * that is already linked is recognised, never shown as a new account (Ramp: "This bank account is already connected";
 * Lunch Money sets the first day after the merged account's last line). Three kinds of evidence count here, strongest
 * first:
 *
 * - `same_account`: an earlier connection of the same bank account (same bank, last four digits and kind) is already
 *   booked. Stripe makes a new account each time a bank is connected again, so the same account comes back with a new
 *   identifier. Its chart account is the answer, and nothing is asked while the earlier connection still works.
 * - `last4`: exactly one chart account that could take it has the account's last four digits in its name
 *   ("Skyline Club Business 6618").
 * - `name`: no chart account has those digits, and exactly one is named as the bank names the account ("D. REYES").
 *
 * A chart account whose name carries other four digits is never suggested by name: it is evidently another account.
 * A chart account that two connected accounts could each be is suggested for neither, unless one of them has the
 * stronger evidence. Anything else is no match: the owner chooses, and nothing is preselected. */

export type BankMatchReason = "same_account" | "last4" | "name";

export interface BankMatch {
  readonly ledgerAccountId: string;
  /** "2000 Skyline Club Business 6618"; null when the chart was not read. */
  readonly ledgerAccount: string | null;
  readonly reason: BankMatchReason;
  /** The earlier connection of the same bank account (`same_account` only), else null. */
  readonly sameAs: string | null;
}

const ASSET_KINDS = new Set(["checking", "savings"]);
const LIABILITY_KINDS = new Set(["credit_card", "line_of_credit", "mortgage"]);
const STRIPE_ROLE_KEYS = new Set(["stripe.balance", "payouts.in-transit"]);
const STRENGTH: Readonly<Record<BankMatchReason, number>> = { same_account: 3, last4: 2, name: 1 };

type ChartAccount = AccountList["accounts"][number];

/** The groups of exactly four digits in a name: "Checking 4417" has "4417"; "Account 12345" has none. */
function fourDigitGroups(name: string): readonly string[] {
  return [...name.matchAll(/(?<![0-9])[0-9]{4}(?![0-9])/g)].map((found) => found[0]);
}

/** A name as it is compared: case, spacing and punctuation at the ends do not count. */
function plain(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .toLowerCase();
}

/** The same bank account through another connection: same bank, same last four digits, same kind. */
export function isSameBankAccount(a: BankAccountRow, b: BankAccountRow): boolean {
  return (
    a.accountId !== b.accountId &&
    a.last4 !== null &&
    a.last4 === b.last4 &&
    a.kind === b.kind &&
    plain(a.institution) === plain(b.institution)
  );
}

/** The chart accounts a connected account could be booked to: open, of the side its kind is on (a bank account is an
 * asset; a card, line of credit or mortgage a liability), not Stripe's, and not fed by another connection. */
function fits(row: BankAccountRow, account: ChartAccount, taken: ReadonlySet<string>): boolean {
  if (account.closedOn !== null) return false;
  if (STRIPE_ROLE_KEYS.has(account.tags?.roleKey ?? "")) return false;
  if (taken.has(account.id)) return false;
  if (ASSET_KINDS.has(row.kind)) return account.role === "asset";
  if (LIABILITY_KINDS.has(row.kind)) return account.role === "liability";
  return account.role === "asset" || account.role === "liability";
}

/** The match for every connected account that is not booked and can be, by its identifier. */
export function matchesFor(
  rows: readonly BankAccountRow[],
  chart: AccountList | null,
): ReadonlyMap<string, BankMatch> {
  const accounts = chart?.accounts ?? [];
  const labels = new Map(
    accounts.map((account) => [account.id, `${account.code} ${account.name}`]),
  );
  const taken = new Set(
    rows.flatMap((row) => (row.ledgerAccountId !== null ? [row.ledgerAccountId] : [])),
  );
  const waiting = rows.filter((row) => row.ledgerAccountId === null && row.state === "active");
  const found = new Map<string, BankMatch>();

  for (const row of waiting) {
    const earlier = rows.find(
      (other) => other.ledgerAccountId !== null && isSameBankAccount(row, other),
    );
    if (earlier?.ledgerAccountId) {
      found.set(row.accountId, {
        ledgerAccountId: earlier.ledgerAccountId,
        ledgerAccount: labels.get(earlier.ledgerAccountId) ?? null,
        reason: "same_account",
        sameAs: earlier.accountId,
      });
      continue;
    }
    const open = accounts.filter((account) => fits(row, account, taken));
    const byDigits = row.last4
      ? open.filter((account) => fourDigitGroups(account.name).includes(row.last4 as string))
      : [];
    if (byDigits.length === 1 && byDigits[0]) {
      found.set(row.accountId, {
        ledgerAccountId: byDigits[0].id,
        ledgerAccount: labels.get(byDigits[0].id) ?? null,
        reason: "last4",
        sameAs: null,
      });
      continue;
    }
    if (byDigits.length > 1) continue;
    const byName = open.filter(
      (account) =>
        plain(account.name) !== "" &&
        plain(account.name) === plain(row.name) &&
        fourDigitGroups(account.name).every((digits) => digits === row.last4),
    );
    if (byName.length === 1 && byName[0])
      found.set(row.accountId, {
        ledgerAccountId: byName[0].id,
        ledgerAccount: labels.get(byName[0].id) ?? null,
        reason: "name",
        sameAs: null,
      });
  }

  // One chart account is one bank account: when two connected accounts point at the same one, only the one with the
  // strictly stronger evidence keeps it. Same-account matches are exempt: those rows are the same bank account.
  const claims = new Map<string, string[]>();
  for (const [accountId, match] of found)
    if (match.reason !== "same_account")
      claims.set(match.ledgerAccountId, [...(claims.get(match.ledgerAccountId) ?? []), accountId]);
  for (const claimants of claims.values()) {
    if (claimants.length < 2) continue;
    const strength = (id: string) => STRENGTH[(found.get(id) as BankMatch).reason];
    const best = Math.max(...claimants.map(strength));
    const strongest = claimants.filter((id) => strength(id) === best);
    for (const id of claimants) if (strongest.length > 1 || strength(id) < best) found.delete(id);
  }
  return found;
}
