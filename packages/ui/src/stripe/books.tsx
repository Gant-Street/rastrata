import { createEffect, createSignal, For, type JSX, on, Show, untrack } from "solid-js";
import { RowMenu } from "../accounting/row-menu";
import type { RowAction } from "../accounting-types";
import { bankWords } from "../banks/words";
import { Button } from "../button";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { SelectField, type SelectItem } from "../select-field";
import {
  STRIPE_NEW_ACCOUNT,
  type StripeAccountOption,
  type StripeRoleKey,
  type StripeRoleView,
} from "./types";
import { bookLabels, newAccountNames, words } from "./words";
import type { StripeAttention } from "./stripe-account";

/** The kinds of account each kind of Stripe money can go into. */
export const STRIPE_ROLE_KINDS: Readonly<Record<StripeRoleKey, readonly string[]>> = {
  "payouts.in-transit": ["asset"],
  "revenue.sales": ["income"],
  "tax.sales": ["liability"],
  refunds: ["income", "expense"],
  chargebacks: ["expense", "income"],
  "stripe.fees": ["expense"],
  "stripe.adjustments": ["expense", "income"],
  "stripe.balance": ["asset"],
};

/** The fold's rows, in the order a sale is booked: what came in, what went back, what Stripe kept, what is on its way. */
const FOLD_ORDER: readonly StripeRoleKey[] = [
  "revenue.sales",
  "tax.sales",
  "refunds",
  "chargebacks",
  "stripe.fees",
  "stripe.adjustments",
  "payouts.in-transit",
];

type Link = (href: string, children: JSX.Element) => JSX.Element;

/** Where Stripe's money goes in the books, and the way to change one: shared by the block's row and its fold. */
export interface StripeBooksProps {
  readonly roles: readonly StripeRoleView[];
  /** The books' accounts, for the labels and for a change. */
  readonly accounts: readonly StripeAccountOption[];
  /** "none" when sales tax is not split from sales, so it has no row. */
  readonly salesTax?: "stripe" | "none" | undefined;
  /** Where an account's transactions are listed in the books. */
  readonly accountHref?: ((accountId: string) => string) | undefined;
  /** The kind of money being saved right now. */
  readonly saving?: StripeRoleKey | null | undefined;
  /** Why a change was refused, by kind of money, in words. */
  readonly errors?: Partial<Record<StripeRoleKey, string>> | undefined;
  /** Put a kind of money in another account: an account's id, or `STRIPE_NEW_ACCOUNT`. Absent for a person who may not. */
  readonly onChangeAccount?: ((role: StripeRoleKey, accountId: string) => void) | undefined;
  readonly renderLink?: ((href: string, children: JSX.Element) => JSX.Element) | undefined;
}

/** The connected Stripe account, drawn as a bank is on Banks and cards: the mark, the name and when it was read, then
 * one row, Stripe balance, with where it is in the books, what waits for review and what Stripe holds. Under it, folded
 * away, where each kind of Stripe money goes in the books: shown, never asked. Rastrata uses the accounts the chart
 * names and makes the ones it lacks, so a working connection asks nothing. The one question left is an account that is
 * no longer in the books; then the rule is orange, the fold opens, and that row asks with a new account chosen. */
export function StripeBlock(
  props: StripeBooksProps & {
    /** The Stripe account's business name; "Stripe" alone when there is none. */
    readonly name?: string | null | undefined;
    /** The last characters of the key it is read with, where the service holds one ("4f2a"). */
    readonly keyEnding?: string | null | undefined;
    /** The key could change things in Stripe, not only read. Said once, quietly. */
    readonly keyCanWrite?: boolean | undefined;
    /** A plain fact that is not the usual one: "Test mode", "Disconnected". */
    readonly note?: string | undefined;
    /** When it was last read, in words, or that it is being read now. */
    readonly dateline?: string | null | undefined;
    /** What is going on while the first reading runs. */
    readonly progress?: string | null | undefined;
    /** What needs the person besides an account that is gone, most pressing first. */
    readonly attention?: readonly StripeAttention[] | undefined;
    /** The books' currency, for the heading of the balance column. */
    readonly currency: string;
    /** What Stripe holds, a decimal; null before it is read. */
    readonly balance: string | null;
    /** How many of its lines wait for review, and where they are listed; null when that is not known. */
    readonly review: { readonly count: number; readonly href: string } | null;
    /** Where the payouts are listed: the row's menu goes there. */
    readonly onViewPayouts?: (() => void) | undefined;
    /** The fold starts open (a story, or a link to it). It opens by itself when something there needs the person. */
    readonly open?: boolean | undefined;
  },
): JSX.Element {
  const link: Link = (href, children) =>
    props.renderLink ? props.renderLink(href, children) : <UiLink href={href}>{children}</UiLink>;
  const removed = () =>
    props.roles.some((role) => role.removed && shown(role.role, props.salesTax));
  const attention = (): readonly StripeAttention[] => [
    ...(removed() ? [{ text: words.removedAttention }] : []),
    ...(props.attention ?? []),
  ];
  const balanceRole = () => props.roles.find((role) => role.role === "stripe.balance");
  return (
    <section
      class="rt-bankacct rt-stripe-block"
      aria-labelledby="rt-stripe-block-title"
      data-attention={attention().length > 0 ? "" : undefined}
    >
      <header class="rt-bankacct-head">
        <span class="rt-bankacct-mark rt-stripe-mark" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
            <path d="M7.34 5.95c0-.58.48-.8 1.27-.8 1.13 0 2.57.34 3.7.96V2.62C11.07 2.13 9.85 1.94 8.6 1.94 5.58 1.94 3.57 3.52 3.57 6.15c0 4.1 5.65 3.45 5.65 5.22 0 .68-.6.9-1.43.9-1.24 0-2.82-.51-4.08-1.2v3.54c1.39.6 2.8.85 4.08.85 3.1 0 5.23-1.53 5.23-4.2 0-4.43-5.68-3.64-5.68-5.31z" />
          </svg>
        </span>
        <div class="rt-bankacct-name">
          <h2 id="rt-stripe-block-title">{words.title}</h2>
          <p class="rt-stripe-block-sub">
            <Show when={props.name?.trim()}>
              {(name) => (
                <span>
                  <bdi>{name()}</bdi>
                </span>
              )}
            </Show>
            <Show when={props.keyEnding}>{(last) => <span>{words.keyEnding(last())}</span>}</Show>
            <Show when={props.note}>
              <span>{props.note}</span>
            </Show>
          </p>
          <For each={attention()}>
            {(item) => (
              <p class="rt-bankacct-attention">
                <span class="rt-cell" data-tone="attention" aria-hidden="true" />
                <bdi>{item.text}</bdi>
              </p>
            )}
          </For>
          <Show when={props.keyCanWrite}>
            <p class="rt-stripe-block-quiet">{words.keyCanWrite}</p>
          </Show>
        </div>
        <Show when={props.dateline}>
          <span class="rt-bankacct-dateline">{props.dateline}</span>
        </Show>
        <Show when={attention().find((item) => item.action)?.action}>
          {(action) => (
            <Button
              size="sm"
              label={action().label}
              pending={action().pending ?? false}
              onClick={() => action().onSelect()}
            />
          )}
        </Show>
      </header>
      <div class="rt-bankacct-labels" aria-hidden="true">
        <span>{bankWords.columns.account}</span>
        <span>{bankWords.columns.books}</span>
        <span>{bankWords.columns.review}</span>
        <span>{bankWords.columns.balance(props.currency)}</span>
        <span />
      </div>
      <ul class="rt-bankacct-rows">
        <li>
          <BookRow
            books={props}
            role={balanceRole()}
            name={words.balanceRow}
            link={link}
            extra={
              props.onViewPayouts
                ? [{ id: "payouts", label: words.viewPayouts, onSelect: props.onViewPayouts }]
                : []
            }
            figures={
              <>
                <div class="rt-bankacct-review">
                  <Show when={props.review}>
                    {(review) => (
                      <Show
                        when={review().count > 0}
                        fallback={
                          <span class="rt-bankacct-count">
                            <span class="rt-cell" aria-hidden="true" />0
                            <span class="rt-bankacct-count-words">{bankWords.countWords}</span>
                          </span>
                        }
                      >
                        {link(
                          review().href,
                          <span class="rt-bankacct-count" data-waiting="">
                            <span class="rt-cell" data-tone="attention" aria-hidden="true" />
                            {review().count}
                            <span class="rt-bankacct-count-words">{bankWords.countWords}</span>
                          </span>,
                        )}
                      </Show>
                    )}
                  </Show>
                </div>
                <div class="rt-bankacct-balance">
                  <Show when={props.balance}>{(amount) => <Money value={amount()} />}</Show>
                </div>
              </>
            }
          />
        </li>
      </ul>
      <Show when={props.progress}>
        <p class="rt-stripe-block-progress" role="status">
          {props.progress}
        </p>
      </Show>
      <StripeBooks {...props} open={props.open || removed()} />
    </section>
  );
}

/** Whether a kind of money has a row in the fold: sales tax only where it is split from sales. */
function shown(role: StripeRoleKey, salesTax: "stripe" | "none" | undefined): boolean {
  return role !== "stripe.balance" && (role !== "tax.sales" || salesTax !== "none");
}

/** Where each kind of Stripe money goes in the books, as a quiet fold of rows: the kind, its account as a link, and a
 * menu to change it in place. A kind with no account yet says it is made the first time Stripe needs it. `open` opens
 * the fold (an account that is gone asks there) and never closes it: once the person has answered, what they saved
 * stays in view until they fold it away themselves. */
export function StripeBooks(
  props: StripeBooksProps & { readonly open?: boolean | undefined },
): JSX.Element {
  let fold: HTMLDetailsElement | undefined;
  createEffect(() => {
    if (props.open && fold) fold.open = true;
  });
  const link: Link = (href, children) =>
    props.renderLink ? props.renderLink(href, children) : <UiLink href={href}>{children}</UiLink>;
  const rows = () =>
    FOLD_ORDER.filter((role) => shown(role, props.salesTax)).map(
      (role) => props.roles.find((view) => view.role === role) ?? fallbackView(role),
    );
  return (
    <details class="rt-stripe-books" ref={fold} open={untrack(() => props.open === true)}>
      <summary>{words.booksFold}</summary>
      <ul class="rt-bankacct-rows" aria-label={words.booksFold}>
        <For each={rows()}>
          {(view) => (
            <li>
              <BookRow books={props} role={view} name={bookLabels[view.role]} link={link} />
            </li>
          )}
        </For>
      </ul>
    </details>
  );
}

function fallbackView(role: StripeRoleKey): StripeRoleView {
  return { role, required: false, state: "missing", accountId: null, code: null, problem: null };
}

/** One kind of Stripe money: its name, the account it goes into as a link, and its menu. Changing it puts the choice
 * in the account's place with Save and Cancel; an account that is gone asks there at once, with a new one chosen. */
function BookRow(props: {
  books: StripeBooksProps;
  role: StripeRoleView | undefined;
  name: string;
  link: Link;
  extra?: readonly RowAction[];
  figures?: JSX.Element;
}): JSX.Element {
  const key = () => props.role?.role ?? "stripe.balance";
  const [changing, setChanging] = createSignal(false);
  const [picked, setPicked] = createSignal<string | null>(null);
  // A saved answer closes the choice; a refused one keeps it open beside its error.
  createEffect(
    on(
      () => props.role?.accountId,
      () => {
        setChanging(false);
        setPicked(null);
      },
      { defer: true },
    ),
  );
  const asking = () => props.role?.removed === true && props.books.onChangeAccount !== undefined;
  const open = () => changing() || asking();
  const current = () => props.role?.accountId ?? null;
  const value = () => picked() ?? (asking() ? STRIPE_NEW_ACCOUNT : (current() ?? ""));
  const label = (id: string) => props.books.accounts.find((a) => a.value === id)?.label ?? null;
  const options = (): SelectItem[] => [
    { value: STRIPE_NEW_ACCOUNT, label: words.newAccount(newAccountNames[key()]) },
    ...props.books.accounts.filter(
      (account) =>
        (STRIPE_ROLE_KINDS[key()].includes(account.kind) && !account.closed) ||
        account.value === current(),
    ),
  ];
  const actions = (): readonly RowAction[] => [
    ...(props.extra ?? []),
    ...(props.books.onChangeAccount && !open()
      ? [{ id: "change", label: words.changeAccount, onSelect: () => setChanging(true) }]
      : []),
  ];
  const saving = () => props.books.saving === key();
  return (
    <div class="rt-bankacct-row" data-choosing={open() ? "" : undefined}>
      <div class="rt-bankacct-account">
        <strong>{props.name}</strong>
      </div>
      <Show
        when={open()}
        fallback={
          <>
            <div class="rt-bankacct-books">
              <Show
                when={current()}
                fallback={<span class="rt-bankacct-waiting">{words.madeWhenNeeded}</span>}
              >
                {(id) => {
                  // Account names are the owner's own text: isolated, so a name in another script keeps its order.
                  const text = <bdi>{label(id()) ?? props.role?.code ?? id()}</bdi>;
                  return props.books.accountHref
                    ? props.link(props.books.accountHref(id()), text)
                    : text;
                }}
              </Show>
            </div>
            {props.figures ?? (
              <>
                <div class="rt-bankacct-review" />
                <div class="rt-bankacct-balance" />
              </>
            )}
          </>
        }
      >
        <div class="rt-bankacct-books">
          <span class="rt-bankacct-pick-label" aria-hidden="true">
            {bankWords.columns.books}
          </span>
          <div class="rt-bankacct-pick" data-quiet={asking() ? undefined : ""}>
            <Show when={asking()}>
              <span class="rt-cell" data-tone="attention" aria-hidden="true" />
            </Show>
            <SelectField
              class="rt-bankacct-select"
              label={words.choiceLabel(props.name)}
              hideLabel
              placeholder={words.chooseAccount}
              items={options()}
              value={value()}
              error={props.books.errors?.[key()]}
              disabled={saving()}
              onChange={setPicked}
            />
            <Button
              size="sm"
              label={words.save}
              pendingLabel={words.saving}
              pending={saving()}
              disabled={value() === ""}
              onClick={() => {
                const chosen = value();
                if (chosen === current()) setChanging(false);
                else props.books.onChangeAccount?.(key(), chosen);
              }}
            />
            <Show when={changing() && !asking()}>
              <Button
                size="sm"
                variant="secondary"
                label={words.cancel}
                disabled={saving()}
                onClick={() => {
                  setChanging(false);
                  setPicked(null);
                }}
              />
            </Show>
            <Show when={asking()}>
              <p class="rt-bankacct-hint">{words.removed}</p>
            </Show>
          </div>
        </div>
      </Show>
      <div class="rt-bankacct-menu">
        <Show when={actions().length > 0}>
          <RowMenu
            id={`rt-stripe-book-${key().replace(/\./g, "-")}`}
            label={words.rowActions(props.name)}
            actions={actions()}
          />
        </Show>
      </div>
    </div>
  );
}
