import { For, type JSX, Show } from "solid-js";
import { RowMenu } from "../accounting/row-menu";
import type { RowAction } from "../accounting-types";
import { Button, buttonAttrs } from "../button";
import { DateValue } from "../date-value";
import { formatDate, formatFiguresInText, formatMoney } from "../format";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Pager } from "../pager";
import { PageSkeleton } from "../skeleton";
import type { StripeListState, StripePayoutView } from "./types";
import { words } from "./words";

/** One thing the block says needs the person, with the one thing to do about it. */
export interface StripeAttention {
  readonly text: string;
  readonly action?:
    | { readonly label: string; readonly onSelect: () => void; readonly pending?: boolean }
    | undefined;
}

/** The Stripe account and its payouts, in the ledger language (docs/reference/design-language.md), as a bank is on
 * Bank accounts: one rule over the block, a mark, the business name, when it was last synced, and a row for each
 * payout with its date, where it stands and its amount. Nothing is marked on a payout that is in the books and
 * matched to its deposit; a payout that needs the person has an orange cell and says why, and a block that needs
 * the person turns its rule orange and says what, with the button. */
export function StripeAccount(props: {
  /** The Stripe account's identifier, kept for callers that pass it; never shown raw in the header. */
  accountId: string | null;
  /** The connected Stripe account's business/dashboard name (e.g. "Acme Goods"); falls back to "Stripe". */
  accountName?: string | null | undefined;
  /** First day being imported (YYYY-MM-DD), shown subtly beneath the account name. */
  syncFrom?: string | null | undefined;
  /** True while a sync is running; shows a clean importing state instead of "No payouts yet." on first sync. */
  reading?: boolean | undefined;
  /** A plain fact that is not the usual one: "Test mode", "Disconnected". */
  note?: string | undefined;
  /** When it was last synced, in words ("Updated today at 6:27 PM"), or that it is syncing now. */
  dateline?: string | null | undefined;
  /** What needs the person, most pressing first. */
  attention?: readonly StripeAttention[] | undefined;
  /** What is going on while a reading runs here, for a screen reader and the eye: "6 payouts booked so far…". */
  progress?: string | null | undefined;
  /** Optional account actions inside the sheet header when not rendered in the page header. */
  actions?: readonly RowAction[] | undefined;
  /** Where the payouts are listed. Given, the block is the connection alone (Settings): the account, when it
   * was read and what needs the person, and one button to the payouts in place of the list. */
  payoutsHref?: string | undefined;
  rows: readonly StripePayoutView[];
  count: number;
  page: number;
  pageSize: number;
  state?: StripeListState | undefined;
  /** The books' currency, for the heading of the amount column. */
  currency: string;
  inboxHref: string;
  /** Optional deep-link builder for an individual payout's Match deposit link. */
  payoutHref?: ((row: StripePayoutView) => string) | undefined;
  onPageChange: (page: number) => void;
  onRetry?: (() => void) | undefined;
  busy?: boolean | undefined;
  /** How a link is drawn (the application's router). */
  renderLink?: ((href: string, children: JSX.Element) => JSX.Element) | undefined;
}): JSX.Element {
  const link = (href: string, children: JSX.Element) =>
    props.renderLink ? props.renderLink(href, children) : <UiLink href={href}>{children}</UiLink>;
  const attention = () => props.attention ?? [];
  const heading = () => props.accountName?.trim() || words.accountFallback;
  const hrefFor = (row: StripePayoutView) => props.payoutHref?.(row) ?? props.inboxHref;
  return (
    <section
      class="rt-stripeacct"
      aria-labelledby="rt-stripeacct-title"
      data-attention={attention().length > 0 ? "" : undefined}
    >
      <header class="rt-stripeacct-head">
        <span class="rt-stripeacct-mark" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
            <path d="M7.34 5.95c0-.58.48-.8 1.27-.8 1.13 0 2.57.34 3.7.96V2.62C11.07 2.13 9.85 1.94 8.6 1.94 5.58 1.94 3.57 3.52 3.57 6.15c0 4.1 5.65 3.45 5.65 5.22 0 .68-.6.9-1.43.9-1.24 0-2.82-.51-4.08-1.2v3.54c1.39.6 2.8.85 4.08.85 3.1 0 5.23-1.53 5.23-4.2 0-4.43-5.68-3.64-5.68-5.31z" />
          </svg>
        </span>
        <div class="rt-stripeacct-name">
          <div class="rt-stripeacct-title-row">
            <h2 id="rt-stripeacct-title">
              <bdi>{heading()}</bdi>
            </h2>
            <Show when={props.note}>
              <span class="rt-stripeacct-note">{props.note}</span>
            </Show>
          </div>
          <Show when={props.syncFrom}>
            {(from) => <p class="rt-stripeacct-sub">{words.importingSince(formatDate(from()))}</p>}
          </Show>
        </div>
        <div class="rt-stripeacct-meta">
          <Show when={props.dateline}>
            <span class="rt-stripeacct-dateline">{props.dateline}</span>
          </Show>
          <Show when={props.count > 0 && !props.reading}>
            <span class="rt-stripeacct-count">{words.payoutCount(props.count)}</span>
          </Show>
        </div>
        <Show when={(props.actions?.length ?? 0) > 0}>
          <RowMenu
            id="rt-stripeacct-actions"
            label={words.actionsLabel}
            actions={[...(props.actions ?? [])]}
          />
        </Show>
      </header>
      <For each={attention()}>
        {(item) => (
          <div class="rt-stripeacct-attention" role="status">
            <span class="rt-cell" data-tone="attention" aria-hidden="true" />
            <p>
              <bdi>{formatFiguresInText(item.text)}</bdi>
            </p>
            <Show when={item.action}>
              {(action) => (
                <Button
                  size="sm"
                  label={action().label}
                  pending={action().pending ?? false}
                  disabled={(props.busy ?? false) && !action().pending}
                  onClick={() => action().onSelect()}
                />
              )}
            </Show>
          </div>
        )}
      </For>
      <Show when={props.progress}>
        <p class="rt-stripeacct-progress" role="status">
          {props.progress}
        </p>
      </Show>
      <Show when={props.payoutsHref}>
        {(href) => (
          <div class="rt-stripeacct-foot">
            <UiLink {...buttonAttrs({ variant: "secondary" })} href={href()}>
              {words.viewPayouts}
            </UiLink>
          </div>
        )}
      </Show>
      <Show
        when={
          props.payoutsHref === undefined && props.state !== "loading" && props.state !== "error"
        }
        fallback={
          props.payoutsHref !== undefined ? null : props.state === "error" ? (
            <div class="rt-stripeacct-attention" role="alert">
              <span class="rt-cell" data-tone="problem" aria-hidden="true" />
              <p>{words.payoutsFailed}</p>
              <Show when={props.onRetry}>
                <Button
                  size="sm"
                  variant="secondary"
                  label={words.tryAgain}
                  onClick={() => props.onRetry?.()}
                />
              </Show>
            </div>
          ) : (
            <PageSkeleton shape="table" label={words.payoutsLoading} />
          )
        }
      >
        <Show
          when={props.rows.length > 0}
          fallback={
            <Show
              when={props.reading}
              fallback={<p class="rt-stripeacct-empty">{words.payoutsEmpty}</p>}
            >
              <div class="rt-stripeacct-syncing" role="status">
                <span>
                  {props.syncFrom
                    ? words.importingFrom(formatDate(props.syncFrom))
                    : words.importingGeneric}
                </span>
                <span class="rt-stripeacct-cells" aria-hidden="true">
                  <span class="rt-stripeacct-pcell" data-on="" />
                  <span class="rt-stripeacct-pcell" data-on="" />
                  <span class="rt-stripeacct-pcell" data-on="" />
                  <span class="rt-stripeacct-pcell" />
                  <span class="rt-stripeacct-pcell" />
                </span>
              </div>
            </Show>
          }
        >
          <div class="rt-stripeacct-labels" aria-hidden="true">
            <span>{words.payoutColumns.arrives}</span>
            <span>{words.payoutColumns.status}</span>
            <span>{words.payoutColumns.amount(props.currency)}</span>
          </div>
          <ul class="rt-stripeacct-rows" aria-label={words.payoutCaption}>
            <For each={props.rows}>
              {(row) => (
                <li data-booking={row.booking} data-deposit={row.deposit}>
                  <div class="rt-stripeacct-date">
                    <DateValue value={row.arrivalOn} />
                  </div>
                  <div class="rt-stripeacct-status">
                    <PayoutStatus row={row} href={hrefFor(row)} link={link} />
                  </div>
                  <div class="rt-stripeacct-amount">
                    <Money value={row.amount} />
                    <Show when={row.currency.toUpperCase() !== props.currency.toUpperCase()}>
                      <span class="rt-stripeacct-currency">{row.currency.toUpperCase()}</span>
                    </Show>
                  </div>
                </li>
              )}
            </For>
          </ul>
          <Show when={props.count > props.pageSize}>
            <Pager
              count={props.count}
              page={props.page}
              pageSize={props.pageSize}
              onPageChange={props.onPageChange}
            />
          </Show>
        </Show>
      </Show>
    </section>
  );
}

/** Where a payout stands, in the fewest words: nothing marks one that is in the books; the way to match its bank
 * deposit is the cell itself; one that needs the person has the orange cell and says why. */
function PayoutStatus(props: {
  row: StripePayoutView;
  href: string;
  link: (href: string, children: JSX.Element) => JSX.Element;
}): JSX.Element {
  const row = () => props.row;
  const needs = (text: string, href?: string) => (
    <span class="rt-stripeacct-needs">
      <span class="rt-cell" data-tone="attention" aria-hidden="true" />
      {href ? props.link(href, text) : text}
    </span>
  );
  return (
    <Show
      when={row().booking === "booked"}
      fallback={
        <Show
          when={row().booking === "waiting"}
          fallback={
            <>
              {row().booking === "held"
                ? needs(words.payoutHeld, props.href)
                : row().booking === "mismatch"
                  ? needs(words.payoutOff(formatMoney(row().difference ?? "0.00")))
                  : needs(words.payoutNotBooked)}
              <Show when={row().booking !== "held" && row().reason}>
                <span class="rt-stripeacct-reason">
                  <bdi>{formatFiguresInText(row().reason ?? "")}</bdi>
                </span>
              </Show>
            </>
          }
        >
          <span class="rt-stripeacct-quiet">{words.payoutWaiting}</span>
        </Show>
      }
    >
      <Show
        when={row().deposit === "unmatched"}
        fallback={
          <span class="rt-stripeacct-quiet">
            {row().deposit === "reversed" ? words.depositReversed : words.depositMatched}
          </span>
        }
      >
        {props.link(props.href, words.depositInbox)}
      </Show>
    </Show>
  );
}
