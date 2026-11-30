import { For, type JSX, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { Button, buttonAttrs } from "../button";
import { normalBalance } from "../chart/chart-logic";
import { formatCount, isZeroMoney } from "../format";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Notice } from "../notice";
import { PageSkeleton } from "../skeleton";
import type { BankTileData, BankTileLinks } from "./bank-tile-types";
import { tileWords as words } from "./tile-words";

export type { BankTileData, BankTileLinks };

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

/** The band of bank, card and Stripe accounts: one cell for each, divided by rules (a band, not boxes).
 * A cell is the account's name, its balance in the books and one line: what the bank says when that
 * differs, and how many transactions wait. The cell is the link to the account and carries no button;
 * what to do about an account is said once, in "Needs you". Every state of the read is said in words;
 * a band with no account in it draws nothing (the page that holds it leaves it out). */
export function BankTileBand(props: BankTileBandProps): JSX.Element {
  const state = () => props.state ?? "ready";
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
            "--rt-bank-wide": Math.min(4, props.tiles.length),
            "--rt-bank-mid": Math.min(2, props.tiles.length),
          }}
        >
          <For each={props.tiles}>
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

/** Stripe's own mark in an account's square, the same drawing the Stripe account page uses, so a
 * Stripe balance is known at a glance from a bank whose name starts with S. */
export function StripeMark(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
      <path d="M7.34 5.95c0-.58.48-.8 1.27-.8 1.13 0 2.57.34 3.7.96V2.62C11.07 2.13 9.85 1.94 8.6 1.94 5.58 1.94 3.57 3.52 3.57 6.15c0 4.1 5.65 3.45 5.65 5.22 0 .68-.6.9-1.43.9-1.24 0-2.82-.51-4.08-1.2v3.54c1.39.6 2.8.85 4.08.85 3.1 0 5.23-1.53 5.23-4.2 0-4.43-5.68-3.64-5.68-5.31z" />
    </svg>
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
  /** What the bank (or Stripe) last said, when it is not what the books hold. The same figure twice
   * would say nothing. */
  const reported = () => {
    const said = tile().statementBalance;
    return said !== undefined && said !== tile().bookBalance ? shown(said) : undefined;
  };
  const mark = () => {
    if (tile().kind === "stripe") return <StripeMark />;
    return tile().name.trim().charAt(0).toUpperCase() || (card() ? "C" : "B");
  };
  return (
    <article
      class="rt-bank-tile"
      data-kind={tile().kind}
      data-attention={tile().toReview > 0 || problem() ? "" : undefined}
      data-idle={idle() ? "" : undefined}
    >
      <div class="rt-bank-tile-head">
        <span class="rt-bank-tile-mark" aria-hidden="true">
          {mark()}
        </span>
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
          <p class="rt-bank-tile-balance">
            <Money value={displayBalance() as string} />
          </p>
        </Show>
      </Show>

      <Show when={idle() || setup()}>
        <p class="rt-bank-tile-line">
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
          {words.connectionAttention}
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
                {tile().kind === "stripe" ? words.stripeSays : words.bankSays}{" "}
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
