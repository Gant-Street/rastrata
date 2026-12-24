import type { AccountChoice, RegisterCorrection, RegisterEntry } from "./accounting-types";
import { listAccountLabel } from "./entries/display";

/** How an entry stands to the reversal it is part of: it was reversed by another entry, or it is the
 * reversal of one. `number` is the other entry's number when the application gave it. */
export type CorrectionNote = {
  readonly kind: "reversedBy" | "reverses";
  readonly journalId: string;
  readonly number: string | undefined;
};

export function correctionNote(
  entryId: string,
  corrections: readonly RegisterCorrection[] | undefined,
): CorrectionNote | undefined {
  for (const link of corrections ?? []) {
    if (link.originalJournalId === entryId)
      return {
        kind: "reversedBy",
        journalId: link.correctionJournalId,
        number: link.correctionPostingSequence,
      };
    if (link.correctionJournalId === entryId)
      return {
        kind: "reverses",
        journalId: link.originalJournalId,
        number: link.originalPostingSequence,
      };
  }
  return undefined;
}

/** What a reversal says in words. The ledger writes its narration with the identifier of the entry it
 * reverses ("Reversal of ed68952c-9494-...: Entered twice"); a person reads that entry by its number
 * ("Reversal of No. 28: Entered twice"). Any other narration is returned as it is. */
export function plainNarration(
  narration: string,
  entryId: string,
  corrections: readonly RegisterCorrection[] | undefined,
  entryNumber: (sequence: string) => string,
): string {
  const link = (corrections ?? []).find((item) => item.correctionJournalId === entryId);
  if (!link?.originalPostingSequence || !narration.includes(link.originalJournalId))
    return narration;
  return narration.replace(link.originalJournalId, entryNumber(link.originalPostingSequence));
}

/** The accounts an entry touches, read as money moving: the accounts it credits are where the money
 * came from and the accounts it debits are where it went. "Business checking → Software" is a payment
 * for software; "Sales → Business checking" is a customer paying. Names only: an account's code is for
 * the chart, the pickers and the reports. */
export type AccountFlow = {
  /** The accounts credited, in the order the entry names them, each once. */
  from: readonly string[];
  /** The accounts debited, in the order the entry names them, each once. */
  to: readonly string[];
  /** Accounts the entry names with no amount yet (a draft being filled in). */
  open: readonly string[];
};

const hasAmount = (value: string | null): boolean => value !== null && value !== "";

export type AccountLookup = readonly AccountChoice[] | ReadonlyMap<string, AccountChoice>;

const findAccount = (accounts: AccountLookup, id: string): AccountChoice | undefined =>
  accounts instanceof Map
    ? accounts.get(id)
    : (accounts as readonly AccountChoice[]).find((account) => account.value === id);

/** The name an account is listed by: its own name when it has one (with its number before it when the
 * owner asked for numbers in lists), otherwise what it is called in a picker (a code and a name),
 * otherwise its identifier. */
export function accountName(accounts: AccountLookup, id: string): string {
  const choice = findAccount(accounts, id);
  if (choice?.name) return listAccountLabel(choice.name, choice.code);
  return choice?.label ?? id;
}

export function accountFlow(
  entry: Pick<RegisterEntry, "lines">,
  accounts: AccountLookup,
): AccountFlow {
  const from: string[] = [];
  const to: string[] = [];
  const open: string[] = [];
  const add = (list: string[], id: string) => {
    const name = accountName(accounts, id);
    if (!list.includes(name)) list.push(name);
  };
  const credited: string[] = [];
  const debited: string[] = [];
  for (const line of entry.lines) {
    if (hasAmount(line.credit) && !hasAmount(line.debit)) {
      add(from, line.accountId);
      credited.push(line.accountId);
    } else if (hasAmount(line.debit) && !hasAmount(line.credit)) {
      add(to, line.accountId);
      debited.push(line.accountId);
    } else if (hasAmount(line.debit) && hasAmount(line.credit)) {
      add(from, line.accountId);
      add(to, line.accountId);
    } else add(open, line.accountId);
  }
  // Income earned from what was owed (unearned revenue, a deposit held): credits run "from", so it would read
  // "Retainer revenue → Unearned revenue", as if the income went into the liability. The arrow points at the
  // income instead, the way the money is understood: what was held became earned.
  const groupOf = (id: string) => findAccount(accounts, id)?.group?.toLowerCase();
  const earned =
    credited.some((id) => ["income", "revenue", "gain"].includes(groupOf(id) ?? "")) &&
    debited.length > 0 &&
    debited.every((id) => groupOf(id) === "liability");
  return earned ? { from: to, to: from, open } : { from, to, open };
}

/** What the Category column says of an entry, as a bank's list says it: the one account the money was for, Split
 * when it went to several, and for a move between two accounts of the same kind (a transfer between two banks, a
 * card paid off from checking) both of them, in the order the money went. An entry still being filled in lists
 * the accounts it names. */
export type EntryCategory =
  | { readonly kind: "account"; readonly name: string }
  | { readonly kind: "split" }
  | { readonly kind: "between"; readonly from: string; readonly to: string }
  | { readonly kind: "accounts"; readonly names: readonly string[] };

/** Which side of a two-account entry is its category: income and expense over equity, equity over what the
 * business holds and owes. A purchase on a card is its expense, an owner's draw is the draw, a depreciation is
 * the depreciation. */
const categoryRank = (group: string | undefined): number => {
  const kind = group?.toLowerCase() ?? "";
  if (["income", "revenue", "gain", "expense", "expenses", "cost"].includes(kind)) return 2;
  return kind === "equity" ? 1 : 0;
};

/** The category of an entry. With an account being looked at (the list filtered to it), the category is the
 * other side of the entry from that account, as an account's register says it. Otherwise it is read from the
 * kinds of the accounts, and never guessed: when both sides are of the same kind, both are named. */
export function entryCategory(
  entry: Pick<RegisterEntry, "lines">,
  accounts: AccountLookup,
  viewedAccountId?: string,
): EntryCategory {
  const ids: string[] = [];
  for (const line of entry.lines) if (!ids.includes(line.accountId)) ids.push(line.accountId);
  const name = (id: string) => accountName(accounts, id);
  if (viewedAccountId && ids.includes(viewedAccountId)) {
    const others = ids.filter((id) => id !== viewedAccountId);
    if (others.length > 1) return { kind: "split" };
    const [other] = others;
    if (other !== undefined) return { kind: "account", name: name(other) };
  }
  const open = entry.lines.some((line) => !hasAmount(line.debit) && !hasAmount(line.credit));
  if (open) return { kind: "accounts", names: ids.map(name) };
  if (ids.length > 2) return { kind: "split" };
  const [only] = ids;
  if (ids.length === 1 && only !== undefined) return { kind: "account", name: name(only) };
  const credited = ids.filter((id) =>
    entry.lines.some((line) => line.accountId === id && hasAmount(line.credit)),
  );
  const debited = ids.filter((id) =>
    entry.lines.some((line) => line.accountId === id && hasAmount(line.debit)),
  );
  const [from] = credited;
  const [to] = debited;
  if (credited.length !== 1 || debited.length !== 1 || from === undefined || to === undefined)
    return { kind: "accounts", names: ids.map(name) };
  const groupOf = (id: string) => findAccount(accounts, id)?.group;
  const rankFrom = categoryRank(groupOf(from));
  const rankTo = categoryRank(groupOf(to));
  if (rankFrom === rankTo) return { kind: "between", from: name(from), to: name(to) };
  return { kind: "account", name: name(rankFrom > rankTo ? from : to) };
}

/** How many bank accounts and cards the book has, closed ones too, since their transactions are still listed. */
export function bankAndCardCount(accounts: AccountLookup): number {
  let count = 0;
  for (const account of accounts.values()) if (account.kind !== undefined) count += 1;
  return count;
}

/** The bank account or card an entry's money went through, as a bank's list of every account says it: the one
 * among its lines that the Category column does not already name. Nothing for a move between two of them (the
 * category names both), an entry that touches none (a depreciation), or one that touches several. */
export function entryBankOrCard(
  entry: Pick<RegisterEntry, "lines">,
  accounts: AccountLookup,
): string | undefined {
  const category = entryCategory(entry, accounts);
  if (category.kind !== "account" && category.kind !== "split") return undefined;
  const named = category.kind === "account" ? category.name : undefined;
  const ids: string[] = [];
  for (const line of entry.lines)
    if (
      !ids.includes(line.accountId) &&
      findAccount(accounts, line.accountId)?.kind !== undefined &&
      accountName(accounts, line.accountId) !== named
    )
      ids.push(line.accountId);
  const [only] = ids;
  return ids.length === 1 && only !== undefined ? accountName(accounts, only) : undefined;
}

/** Whether a posted/draft entry is primarily money coming in (income credited), money going out
 * (expense debited), or neutral (transfers, opening balances, balance-sheet adjustments). Used to
 * give the All transactions register clear directional sign without altering underlying amounts. */
export function entryDirection(
  entry: Pick<RegisterEntry, "lines">,
  accounts: AccountLookup,
): "in" | "out" | "neutral" {
  let hasIncomeCredit = false;
  let hasIncomeDebit = false;
  let hasExpenseDebit = false;
  let hasExpenseCredit = false;
  for (const line of entry.lines) {
    const group = findAccount(accounts, line.accountId)?.group?.toLowerCase();
    if (!group) continue;
    if (group === "income" || group === "revenue" || group === "gain") {
      if (hasAmount(line.credit)) hasIncomeCredit = true;
      if (hasAmount(line.debit)) hasIncomeDebit = true;
    } else if (group === "expense" || group === "expenses" || group === "cost") {
      if (hasAmount(line.debit)) hasExpenseDebit = true;
      if (hasAmount(line.credit)) hasExpenseCredit = true;
    }
  }
  if (hasIncomeCredit && !hasExpenseDebit) return "in";
  if (hasExpenseDebit && !hasIncomeCredit) return "out";
  if (hasIncomeDebit && !hasIncomeCredit) return "out";
  if (hasExpenseCredit && !hasExpenseDebit) return "in";
  return "neutral";
}

/** A side of an entry as a sentence fragment: up to `limit` names, then how many more there are. */
export function sideText(
  names: readonly string[],
  limit: number,
  more: (count: number) => string,
): string {
  if (names.length <= limit) return names.join(", ");
  return `${names.slice(0, limit).join(", ")}, ${more(names.length - limit)}`;
}

export type RegisterFilterEntry = {
  readonly id: "isoDate" | "accounts" | "type" | "status";
  readonly value: unknown;
};

export interface ServerRegisterFilterInput {
  readonly from: string;
  readonly to: string;
  readonly accountId: string;
  readonly status: string;
  readonly type?: string | undefined;
}

/** Active non-search filters derived from server-mode props, in display order. */
export function serverRegisterFilters(
  server: ServerRegisterFilterInput,
): readonly RegisterFilterEntry[] {
  const active: RegisterFilterEntry[] = [];
  if (server.from || server.to) active.push({ id: "isoDate", value: [server.from, server.to] });
  if (server.accountId) active.push({ id: "accounts", value: [server.accountId] });
  if (server.type) active.push({ id: "type", value: server.type });
  if (server.status) active.push({ id: "status", value: server.status });
  return active;
}

/** How many selected entries fall outside the current filter set. In server mode with multiple pages,
 * only the current page's IDs are known on the client, so 0 is returned rather than misreporting rows
 * on other pages as outside filters. */
export function outsideFilterSelectionCount(
  selectedIds: readonly string[],
  visibleIds: readonly string[],
  server?: { readonly page: number; readonly count: number },
): number {
  if (selectedIds.length === 0) return 0;
  if (server && (server.page !== 1 || server.count > visibleIds.length)) return 0;
  const visible = new Set(visibleIds);
  return selectedIds.filter((id) => !visible.has(id)).length;
}
