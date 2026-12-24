import type { StripeStatus } from "@rastrata/application/client-contracts";
import type { BankGroup } from "@rastrata/ui";
import type { BankTileData } from "@rastrata/ui/banking/types";
import { tileWords } from "@rastrata/ui/banking/words";
import type { StripeAppView } from "@rastrata/ui/stripe/types";
import { words } from "@rastrata/ui/stripe/words";

/** Connected Stripe on Banks and cards, drawn as a bank is, so that every place money comes from is in one list (the
 * ruling of 2026-12-10, and Wave 5's "go ahead" of 2026-12-11): Stripe's mark, when it was read, and one row, Stripe
 * balance, with where it is in the books, what waits for review and what it holds. Its figures are the Home tile's, so
 * Home and Banks and cards say the same. Its settings stay on Settings, Stripe: the row's menu leads there, and so
 * does the one button when something needs the person. Before Stripe is connected there is nothing: QuickBooks Online
 * and Mercury connect Stripe from their integrations and not from the bank page, and Xero only inside its one Add bank
 * account search. Pure: the page draws what it returns. */
export interface StripeBankInput {
  /** What `stripe.status` said; null when it could not be read, and then nothing is drawn. */
  readonly status: StripeStatus | null;
  /** The banking summary's Stripe tile: the balance, what Stripe says and what waits for review, as Home shows them. */
  readonly tile: BankTileData | undefined;
  /** The account Stripe's balance is in, named as the page names an account; null before Rastrata has made it. */
  readonly ledger: { readonly id: string; readonly label: string } | null;
  /** Where Stripe is connected with the button (a hosted service): the connection as the control plane says it, null
   * while it is read. Absent where the service holds a Stripe key. */
  readonly app?: StripeAppView | null | undefined;
  /** The person may set right what needs it (an owner); anyone else is told it in grey. */
  readonly canAct: boolean;
  /** Read Stripe now, where the page offers it (a hosted service, as each of its banks). */
  readonly onSync?: (() => void) | undefined;
  readonly syncing?: boolean | undefined;
  /** An instant in words ("today 9:12 AM"). */
  readonly when: (instant: string) => string;
  /** Open a page of the application. */
  readonly go: (path: string) => void;
}

/** Whether Stripe is, or was, connected: only then does Banks and cards list it. */
export function stripeListed(
  status: StripeStatus | null,
  hosted: boolean,
  app?: StripeAppView | null,
): boolean {
  if (!status) return false;
  if (status.through !== null) return true;
  return hosted
    ? status.link !== null || app?.stage === "connected" || app?.stage === "stopped"
    : status.key.present;
}

export function stripeBankGroup(input: StripeBankInput): BankGroup | null {
  const { status, tile, app } = input;
  const hosted = input.app !== undefined;
  if (!status || !stripeListed(status, hosted, app)) return null;
  // Disconnected: by the person with the button, or, where the service holds a key, no key is held any more.
  const stopped = hosted ? app?.stage === "stopped" : !status.key.present;
  const last = status.lastRead ?? status.lastSync;
  const read = last ? (last.finishedAt ?? last.startedAt) : null;
  const at = (hosted && app?.syncedAt) || read;
  const practice = hosted
    ? app?.stage === "connected"
      ? !app.live
      : status.link?.livemode === false
    : status.key.mode === "test";
  const note = stopped ? words.disconnected : practice ? words.practice : undefined;
  // What needs the person, most pressing first; a stopped connection asks nothing.
  const removed = status.roles.some(
    (role) =>
      role.removed === true && (role.role !== "tax.sales" || status.settings?.salesTax !== "none"),
  );
  const problem = stopped
    ? null
    : removed
      ? words.removedAttention
      : (app?.problem ?? tile?.connection?.problem ?? null);
  const toSettings = () => input.go("/settings/stripe");
  const reported =
    tile &&
    tile.statementBalance !== undefined &&
    (tile.statementSource ?? "feed") === "feed" &&
    tile.statementBalance !== tile.bookBalance
      ? { label: tileWords.stripeSays, amount: tile.statementBalance }
      : null;
  const canSync =
    hosted && !stopped && app?.stage === "connected" && app.canReadNow && input.onSync;
  return {
    institution: words.title,
    mark: "stripe",
    dateline: at ? (stopped ? words.lastUpdated : words.updated)(input.when(at)) : null,
    ...(problem !== null
      ? input.canAct
        ? {
            attention: { text: problem, action: { label: words.connection, onSelect: toSettings } },
          }
        : { note: problem }
      : {}),
    ...(canSync ? { onSync: canSync, syncing: input.syncing ?? false } : {}),
    accounts: [
      {
        id: "stripe-balance",
        name: words.balanceRow,
        ending: null,
        ...(note ? { note } : {}),
        ledger: input.ledger
          ? {
              label: input.ledger.label,
              href: `/ledger?accountId=${encodeURIComponent(input.ledger.id)}`,
            }
          : null,
        unplaced: words.madeWhenNeeded,
        review: tile ? { count: tile.toReview, href: "/inbox?provider=stripe" } : null,
        balance: tile?.bookBalance ?? null,
        reported,
        ...(!reported && tile?.waitingForPayout ? { balanceNote: tileWords.waitingForPayout } : {}),
        actions: [
          { id: "payouts", label: words.viewPayouts, onSelect: () => input.go("/accounts/stripe") },
          { id: "connection", label: words.connection, onSelect: toSettings },
        ],
      },
    ],
  };
}
