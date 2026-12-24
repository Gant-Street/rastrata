import { createMemo, For, type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { normalBalance } from "../chart/chart-logic";
import { formatCount, formatDate, isZeroMoney } from "../format";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Notice } from "../notice";
import { PageSkeleton } from "../skeleton";
import { AccountMark } from "./account-mark";
import { groupBankTilesByType } from "./bank-order";
import type { BankTileData, BankTileLinks } from "./bank-tile-types";
import { tileWords as words } from "./tile-words";

export interface BankRowsProps {
  tiles: readonly BankTileData[];
  /** The rows are being read, were read, or could not be. Never shows a figure it has not read. */
  state?: "ready" | "loading" | "error";
  links: BankTileLinks;
  /** Kept for the pages that pass it. A row no longer has a Reconcile button: the row opens the account's
   * register, which has it. */
  onReconcile?: ((tile: BankTileData) => void) | undefined;
  onRetry?: () => void;
  /** The last read failed after an earlier one worked: the figures stay, and say they may be old. */
  stale?: boolean;
  /** The accessible name of the list. */
  label?: string;
}

/** The id a row's Reconcile button had, kept for the pages that still look for it (they find nothing now). */
export const bankReconcileId = (accountId: string): string => `rt-bank-reconcile-${accountId}`;

/** The bank, card and Stripe accounts as rows of the Accounts page, grouped by type (`Cash and
 * banks`, `Credit cards`, `Payments`) with right-aligned group subtotals. Each row shows the
 * account's Swiss Polarity mark, name (the link to its register, where it is reconciled), what the bank
 * says and `N to review`, and the balance in the books at the right edge, in the same column as the
 * chart's balances below. On a phone a row is the name with the balance, then what the bank says in grey
 * with `N to review` at the right. Every open bank and card account is listed here so Accounts remains
 * the complete directory. */
export function BankRows(props: BankRowsProps): JSX.Element {
  const state = () => props.state ?? "ready";
  const groups = createMemo(() => groupBankTilesByType(props.tiles));
  const showGroupHeads = () => groups().length > 1;
  return (
    <section
      class="rt-bank-rows"
      aria-label={props.label ?? words.sectionLabel}
      aria-busy={state() === "loading" ? true : undefined}
    >
      <Show
        when={state() === "ready"}
        fallback={
          <Show
            when={state() === "error"}
            fallback={<PageSkeleton shape="table" label={words.loading} />}
          >
            <Notice title={words.failedTitle} tone="error" role="alert">
              <p>{words.failedBody}</p>
              <Show when={props.onRetry}>
                <Button
                  variant="secondary"
                  size="sm"
                  label={words.retry}
                  onClick={() => props.onRetry?.()}
                />
              </Show>
            </Notice>
          </Show>
        }
      >
        <For each={groups()}>
          {(group) => (
            <div class="rt-bank-group" data-group={group.id}>
              <Show when={showGroupHeads()}>
                <div class="rt-bank-group-head">
                  <span class="rt-bank-group-label">
                    {words.groups[group.id]}{" "}
                    <span class="rt-bank-group-count">({formatCount(group.tiles.length)})</span>
                  </span>
                  <Show when={group.total !== null}>
                    <span class="rt-bank-group-total">
                      <Money value={group.total as string} />
                    </span>
                  </Show>
                </div>
              </Show>
              <ul class="rt-bank-row-list">
                <For each={group.tiles}>
                  {(tile) => <BankRow tile={tile} links={props.links} />}
                </For>
              </ul>
            </div>
          )}
        </For>
        <Show when={props.stale}>
          <p class="rt-bank-tiles-stale" role="status">
            {words.stale}
            <Show when={props.onRetry}>
              {" "}
              <button type="button" class="rt-bank-tiles-retry" onClick={() => props.onRetry?.()}>
                {words.retry}
              </button>
            </Show>
          </p>
        </Show>
      </Show>
    </section>
  );
}

/** Who said the other figure, in one word on a phone: "Bank 21,004.15 as of Mar 20, 2026". */
const shortWords = {
  bank: "Bank",
  card: "Card",
  stripe: "Stripe",
  statement: "Statement",
  reconciled: "Reconciled",
} as const;

function BankRow(props: { tile: BankTileData; links: BankTileLinks }): JSX.Element {
  const tile = () => props.tile;
  const stripe = () => tile().kind === "stripe";
  const card = () => tile().kind === "card";
  const idle = () => tile().connection?.state === "not_connected";
  const setup = () => tile().connection?.state === "setup";
  const problem = () => tile().connection?.state === "attention";
  const shown = (value: string) => normalBalance(value, card() ? "liability" : "asset");
  const displayBalance = () => {
    const raw = tile().bookBalance;
    return raw === null ? null : shown(raw);
  };
  /** A credit card carrying a positive balance owed displays its positive liability figure
   * (matching Chart of accounts → Liabilities) with a quiet "Balance owed" note. */
  const cardOwed = () => {
    const bal = displayBalance();
    return card() && bal !== null && !isZeroMoney(bal) && !bal.startsWith("-");
  };
  /** What the bank (or Stripe) last said, when it is not what the books hold. */
  const reported = () => {
    const said = tile().statementBalance;
    return said !== undefined && said !== tile().bookBalance ? shown(said) : undefined;
  };
  return (
    <li
      class="rt-bank-row"
      data-kind={tile().kind}
      data-idle={idle() ? "" : undefined}
      data-setup={setup() ? "" : undefined}
    >
      <span class="rt-bank-row-name">
        <AccountMark tile={tile()} class="rt-bank-row-mark" />
        <Show when={!idle() && !setup()} fallback={<bdi>{tile().name}</bdi>}>
          <UiLink href={props.links.open(tile())}>
            <bdi>{tile().name}</bdi>
          </UiLink>
        </Show>
      </span>
      <span class="rt-bank-row-line" data-problem={problem() ? "" : undefined}>
        <Show when={idle()}>{words.notConnected}</Show>
        <Show when={problem()}>{tile().connection?.problem ?? words.connectionAttention}</Show>
        <Show when={!idle() && !problem()}>
          <Show when={reported()}>
            {(said) => (
              <span class="rt-bank-row-said rt-bank-row-wide">
                {tile().statementSource === "reconciliation"
                  ? words.reconciledTo
                  : tile().statementSource === "statement"
                    ? words.statementBalance
                    : stripe()
                      ? words.stripeSays
                      : tile().kind === "card"
                        ? words.cardSays
                        : words.bankSays}{" "}
                <Money value={said()} />
                <Show when={tile().statementAsOf}>
                  {(when) => (
                    <>
                      {" "}
                      {(tile().statementSource ?? "feed") === "feed" ? words.asOf : words.on}{" "}
                      {formatDate(when())}
                    </>
                  )}
                </Show>
              </span>
            )}
          </Show>
          {/* On a phone who said the figure is one word ("Bank 21,004.15 as of Mar 20, 2026"), so it fits beside
              what waits for review; it breaks before its day, never inside the figure or the day. */}
          <Show when={reported()}>
            {(said) => (
              <span class="rt-bank-row-said rt-bank-row-narrow">
                <span class="rt-bank-row-chunk">
                  {tile().statementSource === "reconciliation"
                    ? shortWords.reconciled
                    : tile().statementSource === "statement"
                      ? shortWords.statement
                      : stripe()
                        ? shortWords.stripe
                        : tile().kind === "card"
                          ? shortWords.card
                          : shortWords.bank}{" "}
                  <Money value={said()} />
                </span>
                <Show when={tile().statementAsOf}>
                  {(when) => (
                    <>
                      {" "}
                      <span class="rt-bank-row-chunk">
                        {(tile().statementSource ?? "feed") === "feed" ? words.asOf : words.on}{" "}
                        {formatDate(when())}
                      </span>
                    </>
                  )}
                </Show>
              </span>
            )}
          </Show>
          <Show when={reported() === undefined && tile().waitingForPayout}>
            <span class="rt-bank-row-said">{words.waitingForPayout}</span>
          </Show>
          <Show when={reported() === undefined && !tile().waitingForPayout && cardOwed()}>
            <span class="rt-bank-row-said">{words.balanceOwed}</span>
          </Show>
          <Show
            when={
              (reported() !== undefined || tile().waitingForPayout || cardOwed()) &&
              tile().toReview > 0
            }
          >
            <span class="rt-sr-only">, </span>
          </Show>
          <Show when={tile().toReview > 0}>
            <span class="rt-bank-row-waiting rt-bank-row-wide">
              {words.toReview(formatCount(tile().toReview))}
            </span>
          </Show>
        </Show>
      </span>
      {/* On a phone what waits for review sits at the right of the line under the balance. */}
      <Show when={!idle() && !problem() && tile().toReview > 0}>
        <span class="rt-bank-row-waiting rt-bank-row-review">
          {words.toReview(formatCount(tile().toReview))}
        </span>
      </Show>
      <span
        class="rt-bank-row-balance"
        data-zero={
          displayBalance() !== null && isZeroMoney(displayBalance() as string) ? "" : undefined
        }
      >
        <Show when={!idle() && displayBalance() !== null}>
          <Money value={displayBalance() as string} />
        </Show>
      </span>
      <Show when={idle() || setup()}>
        <span class="rt-bank-row-action">
          <UiLink
            {...buttonAttrs({ variant: "secondary", size: "sm" })}
            href={props.links.connect(tile())}
          >
            {idle() ? words.connectStripe : words.finishStripeSetup}
          </UiLink>
        </span>
      </Show>
    </li>
  );
}
