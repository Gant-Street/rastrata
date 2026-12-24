import { createUniqueId, type JSX, Show } from "solid-js";
import { Button } from "../button";
import { AccountPicker, type AccountOption } from "../kit";
import { words } from "./words";

/** What the page gives the sheet so a payee's category can be set where the payee is: the chart, as every
 * category picker offers it, and the one call that saves the choice. */
export interface PayeeCategoryControl {
  /** The chart's accounts, as the category pickers of For review offer them. */
  readonly accounts: readonly AccountOption[];
  /** The accounts are still being read, or could not be. */
  readonly state?: "ready" | "loading" | "error" | undefined;
  /** A change is on its way to the service. */
  readonly saving?: boolean | undefined;
  /** Why the last change was not saved, in words; the field shows the category as it was. */
  readonly failure?: string | undefined;
  /** Set the category (an account's id) or clear it (null). The screen shows the choice at once and saves it. */
  readonly onChange: (accountId: string | null) => void;
  /** Read the accounts again, after a failed read. */
  readonly onRetry?: (() => void) | undefined;
  /** What was saved, in one sentence, said to a screen reader from inside the sheet: the page's own status
   * line is behind the sheet while it is open. */
  readonly announcement?: string | undefined;
}

/** A payee's category: an account picker like the category field of a transaction, its name over it with
 * Clear at the end of that line once one is set (as Split sits over a transaction's category), and one
 * sentence on what it does. Choosing saves; nothing else is asked. A rule still decides a transaction it
 * matches, and nothing posted or drafted moves. */
export function PayeeCategory(props: {
  /** The chosen account's id, or null when the payee has none. */
  value: string | null;
  control: PayeeCategoryControl;
}): JSX.Element {
  const pickerId = createUniqueId();
  const choose = (id: string) => {
    const next = id === "" ? null : id;
    if (next !== props.value) props.control.onChange(next);
  };
  return (
    <div class="rt-payees-category">
      <div class="rt-payees-category-head">
        {/* The picker carries the name for assistive technology; this is the name a person sees, and a
            click on it goes to the box as a label's would. */}
        <span
          class="rt-payees-category-label"
          aria-hidden="true"
          onClick={() => document.getElementById(pickerId)?.focus()}
        >
          {words.sheetCategory}
        </span>
        <Show when={props.value !== null}>
          <Button
            variant="quiet"
            size="sm"
            label={words.categoryClear}
            disabled={props.control.saving ?? false}
            onClick={() => props.control.onChange(null)}
          />
        </Show>
      </div>
      <AccountPicker
        id={pickerId}
        hideLabel
        label={words.sheetCategory}
        placeholder={words.chooseCategory}
        accounts={props.control.accounts}
        value={props.value ?? ""}
        state={props.control.state}
        disabled={props.control.saving ?? false}
        error={props.control.failure}
        onChange={choose}
        onRetry={props.control.onRetry}
      />
      <p class="rt-hint">{words.sheetCategoryHint}</p>
      <p class="rt-sr-only" role="status" aria-live="polite">
        {props.control.announcement ?? ""}
      </p>
    </div>
  );
}
