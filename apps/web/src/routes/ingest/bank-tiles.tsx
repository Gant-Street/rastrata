import { AccountVisibilityMenu, BankTileBand, bankTileKey, visibleBankTiles } from "@rastrata/ui";
import { createMemo, onMount, Show } from "solid-js";
import { useHomeAccountVisibility } from "./bank-visibility";
import { bankingSummary, bankTileLinks } from "./summary";

/** The bank tiles on Home, wired: one cell for each open bank, card and Stripe account, sorted by
 * type from the banking summary the whole application shares. Every open account shows by default;
 * when a book has more than one account, the section header offers a per-account Show/hide popover. */
export function BankTiles(props: { heading?: string; headingLevel?: 2 | 3 | 4 }) {
  const summary = bankingSummary();
  const visibility = useHomeAccountVisibility();
  onMount(() => void summary.reload(30_000));
  const allKeys = createMemo(() => summary.tiles().map(bankTileKey));
  const visible = createMemo(() => visibleBankTiles(summary.tiles(), visibility.hiddenKeys()));
  return (
    <>
      <Show when={props.heading}>
        {(title) => (
          <div class="rt-tiles-head">
            <h2 class="rt-home-heading">{title()}</h2>
            <Show when={summary.state() === "ready" && summary.tiles().length > 1}>
              <AccountVisibilityMenu
                tiles={summary.tiles()}
                hiddenKeys={visibility.hiddenKeys()}
                onToggle={(key, shown) => visibility.setAccountVisible(key, shown, allKeys())}
                onShowAll={() => visibility.showAll()}
              />
            </Show>
          </div>
        )}
      </Show>
      <BankTileBand
        tiles={visible()}
        state={summary.state()}
        stale={summary.stale()}
        links={bankTileLinks}
        onRetry={() => void summary.reload()}
        {...(props.headingLevel ? { headingLevel: props.headingLevel } : {})}
      />
    </>
  );
}
