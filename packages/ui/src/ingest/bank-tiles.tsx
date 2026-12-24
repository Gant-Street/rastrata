import { createMemo, For, type JSX, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { Button, buttonAttrs } from "../button";
import { normalBalance } from "../chart/chart-logic";
import { formatCount, isZeroMoney } from "../format";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Notice } from "../notice";
import { PageSkeleton } from "../skeleton";
import { AccountMark, StripeMark } from "./account-mark";
import { sortBankTilesByType, wideTileColumns } from "./bank-order";
import type { BankTileData, BankTileLinks } from "./bank-tile-types";
import { tileWords as words } from "./tile-words";

export type { BankTileData, BankTileLinks };
export { StripeMark };

export interface BankTileBandProps {
  tiles: readonly BankTileData[];
  /** The band is being read, was read, or could not be. Never shows a figure it has not read. */
  state?: "ready" | "loading" | "error";
  links: BankTileLinks;
  onRetry?: () => void;
  /** The last read failed after an earlier one worked: the figures stay, and say they may be old. */
  stale?: boolean;
  /** The level of each account's name, under the page's own headings. */
  headingLevel?: 2 | 3 | 4;
  /** The accessible name of the band. */
  label?: string;
}

/** The band of bank, card and Stripe accounts, sorted by type: one cell for each, divided by rules
 * (a band, not boxes). A cell is the account's Swiss Polarity mark, name, balance in the books,
 * optional context line, and `N to review` on its own line. The cell is the link to the account
 * and carries no button; what to do about an account is said once, in "Needs you". */
export function BankTileBand(props: BankTileBandProps): JSX.Element {
  const state = () => props.state ?? "ready";
  const sorted = createMemo(() => sortBankTilesByType(props.tiles));
  return (
    <section
      class="rt-bank-tiles"
      aria-label={props.label ?? words.sectionLabel}
      aria-busy={state() === "loading" ? true : undefined}
    >
      <Show
        when={state() === "ready"}
        fallback={
          <Show
            when={state() === "error"}
            fallback={<PageSkeleton shape="tiles" label={words.loading} />}
          >
            <div class="rt-bank-tiles-state">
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
            </div>
          </Show>
        }
      >
        <ul
          class="rt-bank-tile-list"
          style={{
            "--rt-bank-wide": wideTileColumns(sorted().length),
            "--rt-bank-mid": Math.min(2, sorted().length),
          }}
        >
          <For each={sorted()}>
            {(tile) => (
              <li class="rt-bank-tile-item">
                <BankTile tile={tile} links={props.links} level={props.headingLevel ?? 3} />
              </li>
            )}
          </For>
        </ul>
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

function BankTile(props: {
  tile: BankTileData;
  links: BankTileLinks;
  level: 2 | 3 | 4;
}): JSX.Element {
  const tile = () => props.tile;
  const card = () => tile().kind === "card";
  /** Stripe, with nothing connected yet: the tile says so and its one link is the way in. */
  const idle = () => tile().connection?.state === "not_connected";
  /** Stripe has a working key and its accounts are not chosen yet: the next step, and the tile's link. */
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
  /** What the bank (or Stripe) says now, when it is not what the books hold. The same figure twice would
   * say nothing, and a figure from the past (a statement's, or the last reconciliation's) is not what the
   * bank says now: beside today's balance it reads as a difference that is not there, so a glance does not
   * show it (the Accounts page says it with its day). */
  const reported = () => {
    const said = tile().statementBalance;
    const now = (tile().statementSource ?? "feed") === "feed";
    return now && said !== undefined && said !== tile().bookBalance ? shown(said) : undefined;
  };
  return (
    <article
      class="rt-bank-tile"
      data-kind={tile().kind}
      data-attention={tile().toReview > 0 || problem() ? "" : undefined}
      data-idle={idle() ? "" : undefined}
    >
      <div class="rt-bank-tile-head">
        <AccountMark tile={tile()} class="rt-bank-tile-mark" />
        <Dynamic component={`h${props.level}`} class="rt-bank-tile-name">
          <Show when={!idle() && !setup()} fallback={<bdi>{tile().name}</bdi>}>
            <UiLink class="rt-bank-tile-open" href={props.links.open(tile())}>
              <bdi>{tile().name}</bdi>
            </UiLink>
          </Show>
        </Dynamic>
      </div>

      <Show
        when={!idle()}
        fallback={
          <p class="rt-bank-tile-balance" data-quiet="">
            {words.notConnected}
          </p>
        }
      >
        <Show when={displayBalance() !== null}>
          <p
            class="rt-bank-tile-balance"
            data-zero={isZeroMoney(displayBalance() as string) ? "" : undefined}
          >
            <Money value={displayBalance() as string} />
          </p>
        </Show>
      </Show>

      <Show when={idle() || setup()}>
        <p class="rt-bank-tile-line" data-connect="">
          <UiLink
            {...buttonAttrs({ variant: "secondary", size: "sm" })}
            href={props.links.connect(tile())}
          >
            {idle() ? words.connectStripe : words.finishStripeSetup}
          </UiLink>
        </p>
      </Show>
      <Show when={problem()}>
        <p class="rt-bank-tile-line" data-problem="">
          {tile().connection?.problem ?? words.connectionAttention}
        </p>
      </Show>
      <Show
        when={
          !idle() &&
          !setup() &&
          (reported() !== undefined || tile().waitingForPayout || cardOwed() || tile().toReview > 0)
        }
      >
        <p class="rt-bank-tile-line">
          <Show when={reported()}>
            {(said) => (
              <span class="rt-bank-tile-said">
                {tile().kind === "stripe"
                  ? words.stripeSays
                  : tile().kind === "card"
                    ? words.cardSays
                    : words.bankSays}{" "}
                <Money value={said()} />
              </span>
            )}
          </Show>
          <Show when={reported() === undefined && tile().waitingForPayout}>
            <span class="rt-bank-tile-said">{words.waitingForPayout}</span>
          </Show>
          <Show when={reported() === undefined && !tile().waitingForPayout && cardOwed()}>
            <span class="rt-bank-tile-said">{words.balanceOwed}</span>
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
            <span class="rt-bank-tile-waiting">{words.toReview(formatCount(tile().toReview))}</span>
          </Show>
        </p>
      </Show>
    </article>
  );
}
