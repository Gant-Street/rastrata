import { addDays } from "../changes/url-state";
import type { AccountKind } from "../chart/account-kinds";
import { isNegativeMoney } from "../format";
import type { AccountOption, InboxSourceView } from "./types";

/** Pure rules for the category and account fields of Transactions: which kind of account a transaction most
 * likely goes to, how a connected account that is not in the books yet is named, where it most likely goes and
 * from which day. No markup and no wording beyond a name built from the account's own facts. */

/** What a screen asks of its host when a person adds an account from a field ("New category…", or "New
 * account" in the list of where a connected account goes): the form opens with this name and kind, and
 * `chosen` is called with the new account's id once it is saved, so the field it came from holds it. */
export interface NewAccountRequest {
  readonly name: string;
  readonly kind: AccountKind;
  readonly chosen: (accountId: string) => void;
}

/** The kind of category money going one way most likely is: an expense for money out, income for money in. */
export const likelyKind = (amount: string): "expense" | "income" =>
  isNegativeMoney(amount) ? "expense" : "income";

/** The one kind that fits every amount, or undefined when they go both ways (or there are none). */
export function likelyKindOf(amounts: readonly string[]): "expense" | "income" | undefined {
  const kinds = new Set(amounts.map(likelyKind));
  return kinds.size === 1 ? [...kinds][0] : undefined;
}

/** The accounts a category field lists, the likely kind first: a purchase sees its expenses before savings
 * and sales, a deposit its income first. The rest follow in the chart's order, and the order inside each kind
 * is the chart's. With no likely kind the chart's order is kept. */
export function likelyFirst<T extends { readonly role?: string | undefined }>(
  accounts: readonly T[],
  kind: string | undefined,
): readonly T[] {
  if (kind === undefined) return accounts;
  const first = accounts.filter((account) => account.role === kind);
  if (first.length === 0 || first.length === accounts.length) return accounts;
  return [...first, ...accounts.filter((account) => account.role !== kind)];
}

/** A connected account as a person knows it, before it is in the books: what it is and its last digits. */
export interface SourceName {
  /** "Bank account 4417", "Card 1005", "AMEX 1005": the whole name, for a sentence or a list. */
  readonly text: string;
  /** "Bank account": the name without its ending. */
  readonly name: string;
  /** "4417": the account's last digits, shown muted in mono beside the name, or null when unknown. */
  readonly ending: string | null;
  /** The kind of account it would be in the books. */
  readonly kind: "bank" | "card";
}

/** A statement file's key: `ofx:<the bank's routing number, or the institution>:<last four>-<hash>` (see
 * `packages/application/src/statements/ofx.ts`). A bank statement always names its bank's routing number; a
 * card statement names none, so its key carries the institution, or "card". */
const OFX_KEY = /^ofx:([A-Za-z0-9._-]{1,20}):([A-Za-z0-9._-]{1,4})-[0-9a-f]{8}$/;

/** The provider's own name for an account in a key of another shape (`simplefin:Demo%20Checking`): what follows
 * the provider, as text. */
function idOf(key: string): string {
  const id = key.slice(key.indexOf(":") + 1);
  try {
    return decodeURIComponent(id) || key;
  } catch {
    return id || key;
  }
}

/** How a connected account that is not in the books yet is named: from what its file says of it (what it is
 * and its last digits), never by its key. A statement file is the only way one arrives unplaced (a bank
 * connection is placed on Banks and cards before anything is read); a key of another shape is named by the
 * provider's id for the account. */
export function sourceName(source: Pick<InboxSourceView, "accountKey">): SourceName {
  // Stripe's key names its account by Stripe's own id (`stripe:acct_…:usd`): it is called Stripe.
  if (source.accountKey.startsWith("stripe:"))
    return { text: "Stripe", name: "Stripe", ending: null, kind: "bank" };
  const match = OFX_KEY.exec(source.accountKey);
  if (!match) {
    const id = idOf(source.accountKey);
    return { text: id, name: id, ending: null, kind: "bank" };
  }
  const prefix = match[1] ?? "";
  const tail = match[2] ?? "";
  const ending = tail === "" || tail === "none" ? null : tail;
  const bank = /^\d+$/.test(prefix) || prefix === "bank";
  const name = bank ? "Bank account" : prefix === "card" ? "Card" : prefix;
  return { text: ending ? `${name} ${ending}` : name, name, ending, kind: bank ? "bank" : "card" };
}

/** The account in the books a connected account most likely goes to: the one bank, card or other balance
 * sheet account whose name holds its last digits ("Chase checking 4417"). None when no name does, or when
 * more than one does: a guess between two is not evidence. */
export function likelyPlace(
  source: Pick<InboxSourceView, "accountKey">,
  accounts: readonly AccountOption[],
): string {
  const { ending } = sourceName(source);
  if (ending === null || !/^\d{3,}$/.test(ending)) return "";
  const holds = new RegExp(`(^|\\D)${ending}(\\D|$)`);
  const found = accounts.filter(
    (account) =>
      (account.role === "asset" || account.role === "liability") &&
      account.disabled !== true &&
      account.isGroup !== true &&
      holds.test(account.label),
  );
  return found.length === 1 ? (found[0] as AccountOption).value : "";
}

/** The first day a connected account is read from once it goes into `ledgerAccountId`, as Banks and cards
 * starts one: the day it was set to, if it was; else the day after the last line already in that account from
 * anything else, so nothing comes in twice; else `firstDay`, the day the books start. */
export function firstDayFor(
  source: Pick<InboxSourceView, "provider" | "accountKey" | "startOn">,
  ledgerAccountId: string,
  sources: readonly InboxSourceView[],
  firstDay: string | undefined,
): string {
  if (source.startOn) return source.startOn;
  if (ledgerAccountId === "") return firstDay ?? "";
  const covered = sources
    .filter(
      (other) =>
        !(other.provider === source.provider && other.accountKey === source.accountKey) &&
        other.ledgerAccountId === ledgerAccountId &&
        (other.batches ?? 1) > 0 &&
        typeof other.lastLineOn === "string",
    )
    .map((other) => other.lastLineOn as string)
    .sort()
    .at(-1);
  return covered ? addDays(covered, 1) : (firstDay ?? "");
}
