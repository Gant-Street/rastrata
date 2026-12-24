import { createMemo, createUniqueId, For, Show } from "solid-js";
import { FieldError } from "../field";
import { AccountPicker } from "../kit/account-picker";
import { Button } from "../button";
import { Plus, X } from "../icons";
import { TextField } from "../text-field";
import { checkSplit, partFault, type SplitPart, splitSaid } from "./split-check";
import type { AccountOption } from "./types";
import { words } from "./words";
import { formatMoney, moneyToCents } from "../format";

export { checkSplit, partFault, type SplitCheck, type SplitPart, splitSaid } from "./split-check";

/** Divide one line between accounts. The remaining amount is shown to the cent as the parts change,
 * and "Create draft entry" is possible only when it is exactly 0.00. Nothing is said to be wrong before
 * it is typed: an amount that cannot be read is marked on its own field, and a part with no amount yet
 * offers to take what is left. */
export function SplitEditor(props: {
  /** The line's amount without a sign, "100.00". */
  total: string;
  accounts: readonly AccountOption[];
  parts: readonly SplitPart[];
  onChange: (parts: readonly SplitPart[]) => void;
  disabled?: boolean;
  /** Add a category from a part's list ("New category…"): the host opens its form with what was typed, and
   * calls `chosen` with the new account's id once it is saved, which that part then holds. */
  onCreate?: ((typed: string, chosen: (accountId: string) => void) => void) | undefined;
  /** The host already shows "Split" over the editor (the pane's own heading): the legend is then for
   * assistive technology only, so the word is not shown twice. */
  hideLegend?: boolean | undefined;
}) {
  const check = createMemo(() => checkSplit(props.total, props.parts));
  const said = createMemo(() => splitSaid(props.total, props.parts));
  /** What is left to assign, when it is more than nothing and every amount typed can be read: what a
   * part with no amount can take. */
  const rest = () =>
    moneyToCents(check().left) > 0n &&
    props.parts.some((part) => part.amount.trim() !== "") &&
    props.parts.every((part) => partFault(part.amount) === undefined)
      ? check().left
      : undefined;
  const uid = createUniqueId();
  const faultId = (index: number) => `${uid}-fault-${index}`;
  const set = (index: number, patch: Partial<SplitPart>) =>
    props.onChange(props.parts.map((part, at) => (at === index ? { ...part, ...patch } : part)));
  return (
    <fieldset
      class="rt-inbox-split"
      disabled={props.disabled ?? false}
      data-removable={props.parts.length > 2 ? "" : undefined}
    >
      <legend class={props.hideLegend ? "rt-sr-only" : undefined}>{words.splitTitle}</legend>
      <p class="rt-inbox-split-total">
        <span>{words.lineTotal}</span>
        <strong class="rt-inbox-amount">{formatMoney(props.total)}</strong>
      </p>
      {/* One row of headings over the parts; each part's own fields are named for assistive technology. */}
      <div class="rt-inbox-split-head" aria-hidden="true">
        <span>{words.category}</span>
        <span>{words.amount}</span>
      </div>
      <ol class="rt-inbox-split-parts">
        <For each={props.parts}>
          {(part, index) => (
            <li class="rt-inbox-split-part">
              <AccountPicker
                hideLabel
                label={words.splitAccount(index() + 1)}
                accounts={props.accounts}
                value={part.accountId}
                onChange={(id) => set(index(), { accountId: id })}
                createLabel={words.newCategory}
                noMatchLabel={words.noCategoryCalled}
                onCreate={
                  props.onCreate
                    ? (typed) => props.onCreate?.(typed, (id) => set(index(), { accountId: id }))
                    : undefined
                }
              />
              <TextField
                hideLabel
                label={words.splitAmount(index() + 1)}
                inputmode="decimal"
                autocomplete="off"
                placeholder="0.00"
                class="rt-inbox-split-amount"
                value={part.amount}
                aria-invalid={partFault(part.amount) ? true : undefined}
                aria-describedby={partFault(part.amount) ? faultId(index()) : undefined}
                onInput={(event) => set(index(), { amount: event.currentTarget.value })}
              />
              <Show when={props.parts.length > 2}>
                <Button
                  variant="quiet"
                  size="sm"
                  iconOnly
                  label={words.removePart(index() + 1)}
                  icon={<X aria-hidden="true" />}
                  onClick={() => props.onChange(props.parts.filter((_, at) => at !== index()))}
                />
              </Show>
              <Show when={partFault(part.amount)}>
                {(fault) => (
                  <div class="rt-inbox-split-fault">
                    <FieldError id={faultId(index())}>{fault()}</FieldError>
                  </div>
                )}
              </Show>
              <Show when={part.amount.trim() === "" ? rest() : undefined}>
                {(left) => (
                  <Button
                    class="rt-inbox-split-rest"
                    variant="quiet"
                    size="sm"
                    label={words.splitRest}
                    aria-label={words.splitRestFor(index() + 1, formatMoney(left()))}
                    onClick={() => set(index(), { amount: left() })}
                  />
                )}
              </Show>
            </li>
          )}
        </For>
      </ol>
      <div class="rt-inbox-split-foot">
        <Button
          variant="secondary"
          size="sm"
          label={words.addPart}
          icon={<Plus aria-hidden="true" />}
          disabled={props.parts.length >= 20}
          onClick={() => props.onChange([...props.parts, { accountId: "", amount: "" }])}
        />
        <p class="rt-inbox-split-left" role="status" data-balanced={check().ok ? "" : undefined}>
          <span>{words.leftToAssign}</span>{" "}
          <strong class="rt-inbox-amount">{formatMoney(check().left)}</strong>
          <span class="rt-sr-only">{check().ok ? words.splitBalanced : (said() ?? "")}</span>
        </p>
      </div>
      <Show when={said()}>
        {(message) => <p class="rt-hint rt-inbox-split-message">{message()}</p>}
      </Show>
    </fieldset>
  );
}
