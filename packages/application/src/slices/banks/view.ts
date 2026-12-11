import type { AccountList } from "../../client-contracts.gen.ts";
import type { BankMatch } from "./match.ts";
import type { BankAccountRow } from "./store.ts";

/** How the book shows a bank connection's account: what the connection is, where it is booked, and what (if anything) the owner has to do about it, in a sentence. */

export interface BankAccountView {
  readonly id: string;
  readonly institution: string;
  readonly name: string;
  readonly last4: string | null;
  readonly kind: BankAccountRow["kind"];
  readonly state: BankAccountRow["state"];
  readonly attention: string | null;
  readonly booking: {
    readonly ledgerAccountId: string;
    readonly ledgerAccount: string | null;
    readonly startOn: string;
    readonly bookedAt: string;
  } | null;
  readonly lastReceivedAt: string | null;
  readonly queuedLines: number;
  /** Which account in the books this one is, when the evidence says so (see match.ts); null when it is booked or the owner has to choose. */
  readonly match: BankMatchView | null;
}

/** A match, with the first day a booking there starts on when no first day is named: the day after the last line
 * already on that account (`after`), else the cutover date or the day the books start (`after` null). */
export interface BankMatchView extends BankMatch {
  readonly startOn: string;
  readonly after: string | null;
}

/** What else the status knows about an account that is not booked: its match, and whether the earlier connection of the same bank account still works. */
export interface BankAccountContext {
  readonly match: BankMatchView | null;
  readonly earlierWorks: boolean;
}

const NO_CONTEXT: BankAccountContext = { match: null, earlierWorks: false };

/** What the owner is asked to do about an account, or null when nothing needs a person. */
export function attentionOf(
  row: BankAccountRow,
  context: BankAccountContext = NO_CONTEXT,
): string | null {
  if (row.state === "inactive")
    return "The bank no longer lets Rastrata read this account. Sign in to the bank again to keep receiving its transactions.";
  if (row.state === "disconnected")
    return "This connection was stopped, so no new transactions arrive. Connect the bank again to receive them.";
  if (row.ledgerAccountId === null) {
    const { match } = context;
    // The same bank account, connected again while the earlier connection still feeds the books: nothing to do.
    if (match?.reason === "same_account" && context.earlierWorks) return null;
    if (match?.reason === "same_account")
      return `This is the account already in ${match.ledgerAccount ?? "your books"}, connected again. Book it there to carry on where the earlier connection stopped.`;
    return "Choose which account in your books these transactions belong to. Nothing is read into your books until you do.";
  }
  return null;
}

/** The chart's account labels by identifier ("1000 Business Checking"), for the accounts that are booked. */
export function labelsOf(chart: AccountList | null): ReadonlyMap<string, string> {
  return new Map((chart?.accounts ?? []).map((a) => [a.id, `${a.code} ${a.name}`]));
}

export function accountView(
  row: BankAccountRow,
  labels: ReadonlyMap<string, string>,
  context: BankAccountContext = NO_CONTEXT,
): BankAccountView {
  return {
    id: row.accountId,
    institution: row.institution,
    name: row.name,
    last4: row.last4,
    kind: row.kind,
    state: row.state,
    attention: attentionOf(row, context),
    booking:
      row.ledgerAccountId !== null && row.startOn !== null && row.bookedAt !== null
        ? {
            ledgerAccountId: row.ledgerAccountId,
            ledgerAccount: labels.get(row.ledgerAccountId) ?? null,
            startOn: row.startOn,
            bookedAt: row.bookedAt,
          }
        : null,
    lastReceivedAt: row.lastReceivedAt,
    queuedLines: row.queuedLines,
    match: row.ledgerAccountId === null ? context.match : null,
  };
}
