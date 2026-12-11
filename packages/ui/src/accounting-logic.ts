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
