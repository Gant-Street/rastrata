import { Checkbox } from "@ark-ui/solid/checkbox";
import { Popover } from "@ark-ui/solid/popover";
import { createMemo, For, type JSX, Show } from "solid-js";
import { buttonAttrs } from "../button";
import { normalBalance } from "../chart/chart-logic";
import { formatCount, isZeroMoney } from "../format";
import { Check, ChevronDown } from "../icons";
import { Money } from "../money";
import { FloatingPortal } from "../portal";
import { AccountMark } from "./account-mark";
import {
  bankTileKey,
  groupBankTilesByType,
  hiddenBankTileCount,
  visibleBankTiles,
} from "./bank-order";
import type { BankTileData } from "./bank-tile-types";
import { tileWords as words } from "./tile-words";

export interface AccountVisibilityMenuProps {
  /** Every open bank, card, and payment account eligible for Home. */
  tiles: readonly BankTileData[];
  /** Account keys (`bankTileKey(tile)`) currently hidden from Home. */
  hiddenKeys: ReadonlySet<string>;
  /** Toggle a single account on (`visible = true`) or off (`visible = false`) on Home. */
  onToggle: (key: string, visible: boolean) => void;
  /** Restore all accounts to visible on Home. */
  onShowAll: () => void;
}

/** Per-account Show/hide popover for Home's Accounts band (Xero / Chase / Fidelity pattern).
 * Built on Ark UI Popover + Checkbox: all open accounts show by default, users check or uncheck
 * individual accounts with instant live updates, at least one account stays visible so Home never
 * empties itself, and a quiet "N hidden" trigger state + one-click "Show all" reset prevent hidden
 * accounts from disappearing silently. */
export function AccountVisibilityMenu(props: AccountVisibilityMenuProps): JSX.Element {
  const groups = createMemo(() => groupBankTilesByType(props.tiles));
  const showGroupHeads = () => groups().length > 1;
  const shownCount = createMemo(() => visibleBankTiles(props.tiles, props.hiddenKeys).length);
  const hiddenCount = createMemo(() => hiddenBankTileCount(props.tiles, props.hiddenKeys));
  const triggerAttrs = () => {
    const attrs = buttonAttrs({ variant: "secondary", size: "sm" });
    return { ...attrs, class: `${attrs.class} rt-acct-vis-trigger` };
  };
  return (
    <Popover.Root
      lazyMount
      unmountOnExit
      positioning={{ strategy: "fixed", placement: "bottom-end", gutter: 6, flip: true }}
    >
      <Popover.Trigger
        {...triggerAttrs()}
        data-active={hiddenCount() > 0 ? "" : undefined}
        aria-label={
          hiddenCount() > 0
            ? words.showHideActiveLabel(formatCount(hiddenCount()))
            : words.showHideLabel
        }
      >
        <span>
          {hiddenCount() > 0 ? words.hiddenCount(formatCount(hiddenCount())) : words.showHide}
        </span>
        <ChevronDown aria-hidden="true" class="rt-acct-vis-chevron" />
      </Popover.Trigger>
      <FloatingPortal>
        <Popover.Positioner>
          <Popover.Content class="rt-popup rt-acct-vis-popover rt-theme">
            <div class="rt-acct-vis-head">
              <Popover.Title class="rt-acct-vis-title">{words.showHideTitle}</Popover.Title>
              <Show when={hiddenCount() > 0}>
                <button
                  type="button"
                  {...buttonAttrs({ variant: "quiet", size: "sm" })}
                  onClick={() => props.onShowAll()}
                >
                  {words.showAll}
                </button>
              </Show>
            </div>
            <div class="rt-acct-vis-body">
              <For each={groups()}>
                {(group) => (
                  <div class="rt-acct-vis-group" data-group={group.id}>
                    <Show when={showGroupHeads()}>
                      <div class="rt-acct-vis-group-head">{words.groups[group.id]}</div>
                    </Show>
                    <For each={group.tiles}>
                      {(tile) => {
                        const key = bankTileKey(tile);
                        const checked = () => hiddenCount() === 0 || !props.hiddenKeys.has(key);
                        const lastVisible = () => checked() && shownCount() <= 1;
                        const balance = () => {
                          if (tile.bookBalance === null) return null;
                          return normalBalance(
                            tile.bookBalance,
                            tile.kind === "card" ? "liability" : "asset",
                          );
                        };
                        return (
                          <Checkbox.Root
                            class="rt-choice rt-acct-vis-row"
                            checked={checked()}
                            disabled={lastVisible()}
                            onCheckedChange={(detail) =>
                              props.onToggle(key, detail.checked === true)
                            }
                          >
                            <Checkbox.HiddenInput />
                            <Checkbox.Control>
                              <Checkbox.Indicator>
                                <Check aria-hidden="true" />
                              </Checkbox.Indicator>
                            </Checkbox.Control>
                            <Checkbox.Label class="rt-acct-vis-label">
                              <AccountMark tile={tile} class="rt-acct-vis-mark" />
                              <span class="rt-acct-vis-name">
                                <bdi>{tile.name}</bdi>
                              </span>
                              <Show when={balance() !== null}>
                                <span
                                  class="rt-acct-vis-balance"
                                  aria-hidden="true"
                                  data-zero={isZeroMoney(balance() as string) ? "" : undefined}
                                >
                                  <Money value={balance() as string} />
                                </span>
                              </Show>
                            </Checkbox.Label>
                          </Checkbox.Root>
                        );
                      }}
                    </For>
                  </div>
                )}
              </For>
            </div>
          </Popover.Content>
        </Popover.Positioner>
      </FloatingPortal>
    </Popover.Root>
  );
}
