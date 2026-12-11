import { describePrincipal } from "../../agent/principal.ts";
import { accountKeyOf } from "../../bankfeed/normalise.ts";
import type {
  AccountList,
  BankfeedLinkInput,
  BankfeedLinkResult,
  BankfeedUnlinkInput,
  BankfeedUnlinkResult,
  InboxSourceChange,
} from "../../client-contracts.gen.ts";
import { ApplicationError } from "../../errors.ts";
import { deriveUuid } from "../../ingest/hash.ts";
import { isCalendarDate, sanitizeText } from "../../ingest/text.ts";
import { callOperation } from "../shadow/operations.ts";
import type { SliceContext } from "../types.ts";
import { accountViews, booksView, firstDayFor } from "./accounts.ts";
import { bankfeedRuntime } from "./runtime.ts";
import { bankfeedStore } from "./store.ts";

/** Roles whose accounts are Stripe's own: a bank feed does not feed them. */
const STRIPE_ROLE_KEYS = new Set(["stripe.balance", "payouts.in-transit"]);

const WHY: Readonly<Record<string, string>> = {
  custom_currency:
    "This account is in a custom currency (a URL, not a national currency), which Rastrata cannot book.",
  bad_id:
    "This account's id from SimpleFIN Bridge cannot be used as a key, so it cannot be linked.",
  ambiguous:
    "Another account in SimpleFIN Bridge's list has the same id, so Rastrata cannot ask for this one on its own and will not link it.",
};

/** Say where an account SimpleFIN Bridge lists goes in the books, and from which day; or that it is not read at all.
 *
 * Linking is the owner's choice and the only thing that makes an account read: an account that appears later is
 * listed as waiting and nothing is asked for it. The status suggests the pairing from evidence (`match`), and only a
 * person (or an agent with the grant) saves it. It contacts nothing: it records the choice, and tells the Inbox where
 * the account is booked and from which day (`inbox.configureSource`), so a line before the cutover date is set aside,
 * visibly, the same way a statement or Stripe source does it. With no first day given, it starts the day after the last
 * line already in that account (a statement file, another connection, imported history), so nothing comes in twice.
 * `skip` remembers that the owner does not want the account read: it is listed and asks nothing until it is linked. */
export async function linkAccount(
  context: SliceContext,
  input: BankfeedLinkInput,
  operationId: string,
): Promise<BankfeedLinkResult> {
  const { service } = context;
  return service.retainAsyncRequest(operationId, "bankfeed.link", input, async () => {
    const store = bankfeedStore(service);
    const setup = service.setupState();
    if (!setup) throw new ApplicationError("book_not_configured", "Book is not configured", 409);
    const row = store.account(input.accountId);
    if (row === null || !row.listed)
      throw new ApplicationError(
        "bankfeed_account_unknown",
        "SimpleFIN Bridge has not listed that account. Check for new accounts first, then choose where one of them goes.",
        404,
      );
    if (input.skip === true) return skipAccount(context, input, row.accountId);
    if (input.ledgerAccountId === undefined)
      throw new ApplicationError(
        "invalid_input",
        "Say which account in your books it goes to, or skip it.",
        400,
        [{ path: "input.ledgerAccountId", message: "Required unless skip is true" }],
      );
    if (row.support !== "ok")
      throw new ApplicationError(
        "bankfeed_account_unsupported",
        WHY[row.support] ?? "This account cannot be linked.",
        422,
      );
    const key = accountKeyOf(row.accountId);
    if (key === null)
      throw new ApplicationError("bankfeed_account_unsupported", WHY.bad_id as string, 422);

    const chart = await callOperation<AccountList>(context, "accounts.list");
    const target = chart.accounts.find((account) => account.id === input.ledgerAccountId);
    if (!target)
      throw new ApplicationError("account_not_found", "That account is not in your books.", 404);
    if (target.role !== "asset" && target.role !== "liability")
      throw new ApplicationError(
        "account_role_invalid",
        `${target.code} ${target.name} is not a bank, card or loan account, so a bank's transactions cannot go there.`,
        422,
      );
    if (target.closedOn !== null)
      throw new ApplicationError(
        "account_closed",
        `${target.code} ${target.name} is closed, so nothing can be booked to it.`,
        422,
      );
    if (STRIPE_ROLE_KEYS.has(target.tags?.roleKey ?? ""))
      throw new ApplicationError(
        "account_is_stripe",
        `${target.code} ${target.name} is one of the Stripe accounts, which are fed from Stripe and never from a bank.`,
        422,
      );
    // An account SimpleFIN Bridge no longer lists reads nothing, so the same bank account listed again under a new id
    // carries on in its place. One that is still listed keeps it.
    const taken = store.linkByLedger(target.id);
    const takenRow = taken === null ? null : store.account(taken.accountId);
    if (taken !== null && taken.accountId !== row.accountId && takenRow?.listed !== false)
      throw new ApplicationError(
        "bankfeed_ledger_account_taken",
        `${target.code} ${target.name} already takes the transactions of another bank account. Stop reading that one first.`,
        409,
      );

    // The first day: the owner's, else the day after the last line already in that account, never before the cutover
    // date or the day the books start.
    const startOn = input.startOn ?? (await firstDayFor(context, target.id, key)).startOn;
    if (!isCalendarDate(startOn))
      throw new ApplicationError(
        "invalid_date",
        "The first day is not a real date, YYYY-MM-DD.",
        400,
        [{ path: "input.startOn", message: "Use a real date, YYYY-MM-DD" }],
      );

    // Tell the Inbox where this account is booked and from which day. A source that already has
    // drafts or posted entries cannot move to another chart account: the Inbox says so.
    await callOperation<InboxSourceChange>(
      context,
      "inbox.configureSource",
      { provider: "simplefin", accountKey: key, ledgerAccountId: target.id, startOn },
      deriveUuid(["bankfeed.link", operationId, key]),
    );
    const previous = store.link(row.accountId);
    store.transaction(() => {
      if (taken !== null && taken.accountId !== row.accountId) store.deleteLink(taken.accountId);
      store.deleteSkip(row.accountId);
      store.saveLink({
        accountId: row.accountId,
        ledgerAccountId: target.id,
        startOn,
        connId: row.connId,
        linkedAt: previous?.linkedAt ?? bankfeedRuntime(service).now(),
        linkedBy: previous?.linkedBy ?? describePrincipal(context.access.principal),
      });
    });

    const notes: string[] = [];
    if (row.isoCurrency !== null && row.isoCurrency !== setup.currency)
      notes.push(
        `This account is in ${row.isoCurrency} and the books are in ${setup.currency}. Rastrata does not convert currencies, so its transactions arrive in ${row.isoCurrency} and each waits for you in For review. No balance check is made for it.`,
      );
    if (startOn > new Date(bankfeedRuntime(service).now()).toISOString().slice(0, 10))
      notes.push(`The first day, ${startOn}, has not come yet, so nothing is read until it does.`);

    const books = await booksView(context, setup.currency, true);
    const account = accountViews(store, books).find((item) => item.id === row.accountId);
    if (!account) throw new Error("The linked account is missing from its own view");
    return { account, notes: notes.slice(0, 10).map((note) => sanitizeText(note, 700)) };
  });
}

/** Remember that the owner does not want an account read. A linked account is stopped first, on purpose: skipping is
 * for an account that waits for an answer. */
async function skipAccount(
  context: SliceContext,
  input: BankfeedLinkInput,
  accountId: string,
): Promise<BankfeedLinkResult> {
  const { service } = context;
  const store = bankfeedStore(service);
  const setup = service.setupState();
  if (!setup) throw new ApplicationError("book_not_configured", "Book is not configured", 409);
  if (input.ledgerAccountId !== undefined || input.startOn !== undefined)
    throw new ApplicationError(
      "invalid_input",
      "A skipped account goes nowhere, so it takes no account in your books and no first day.",
      400,
      [{ path: "input.skip", message: "Give skip without ledgerAccountId or startOn" }],
    );
  if (store.link(accountId) !== null)
    throw new ApplicationError(
      "bankfeed_account_linked",
      "That account is read already. Stop reading it first.",
      409,
    );
  store.saveSkip(
    accountId,
    bankfeedRuntime(service).now(),
    describePrincipal(context.access.principal),
  );
  const books = await booksView(context, setup.currency, false);
  const account = accountViews(store, books).find((item) => item.id === accountId);
  if (!account) throw new Error("The skipped account is missing from its own view");
  return { account, notes: [] };
}

/** Stop reading an account. Lines already imported stay in the Inbox and in the books; the Inbox's
 * own record of the account (its chart account and first day) is left alone. */
export async function unlinkAccount(
  context: SliceContext,
  input: BankfeedUnlinkInput,
  operationId: string,
): Promise<BankfeedUnlinkResult> {
  const { service } = context;
  return service.retainAsyncRequest(operationId, "bankfeed.unlink", input, async () => {
    const store = bankfeedStore(service);
    const setup = service.setupState();
    if (!setup) throw new ApplicationError("book_not_configured", "Book is not configured", 409);
    const link = store.link(input.accountId);
    const unlinked = link !== null;
    if (link !== null) store.deleteLink(input.accountId);
    const books = await booksView(context, setup.currency, false);
    const account = accountViews(store, books).find((item) => item.id === input.accountId) ?? null;
    return { account, unlinked };
  });
}
