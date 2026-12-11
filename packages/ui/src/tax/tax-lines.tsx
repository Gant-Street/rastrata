import { createSignal, createUniqueId, For, type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Notice } from "../notice";
import { SelectField } from "../select-field";
import type { TaxLineChoiceView, TaxLineOptionView, TaxUnmappedView } from "./types";
import { words } from "./words";

/** The accounts whose activity has no line on this form, and a line for each, chosen in place. While any account
 * needs one, the worksheet's totals would be zeros that only mean "not set up", so this block stands where the
 * totals stand, under an orange rule: how many accounts need a line, a short list with the line its name suggests
 * already chosen for each (an account nothing suggests waits for the person), and one button that saves them all.
 * A line is only ever saved because a person pressed Save; the book suggests, it never assigns.
 *
 * Without `onSave` (an application that does not save from here yet) the list is shown with a way to the chart of
 * accounts instead. The words say what the worksheet shows, never what to file. */
export function TaxLineChooser(props: {
  accounts: readonly TaxUnmappedView[];
  /** The lines of this form an account of the role may take. */
  options?: ((role: string) => readonly TaxLineOptionView[]) | undefined;
  onSave?: ((choices: readonly TaxLineChoiceView[]) => void) | undefined;
  pending?: boolean | undefined;
  /** Why the lines could not be saved. */
  error?: string | undefined;
  /** The reply to the save was lost: whether they saved is not known until it is sent again. */
  uncertain?: boolean | undefined;
  /** Where tax lines are chosen otherwise: the chart of accounts. */
  fixHref?: string | undefined;
  renderLink?: ((href: string, children: JSX.Element) => JSX.Element) | undefined;
}) {
  const titleId = createUniqueId();
  // What the person picked, by account; an account they have not touched keeps the suggested line.
  const [picked, setPicked] = createSignal<Readonly<Record<string, string>>>({});
  const lineOf = (account: TaxUnmappedView): string =>
    picked()[account.accountId] ?? account.suggestedLine ?? "";
  const choices = (): TaxLineChoiceView[] =>
    props.accounts
      .map((account) => ({ accountId: account.accountId, taxLine: lineOf(account) }))
      .filter((choice) => choice.taxLine !== "");
  const editable = () => props.onSave !== undefined && props.options !== undefined;
  const link = (href: string, children: JSX.Element) =>
    props.renderLink ? (
      props.renderLink(href, children)
    ) : (
      <UiLink {...buttonAttrs({ variant: "secondary" })} href={href}>
        {children}
      </UiLink>
    );
  return (
    <section class="rt-tax-needs" aria-labelledby={titleId} data-attention="">
      <h2 id={titleId}>{words.needsLineTitle(props.accounts.length)}</h2>
      <p>{words.needsLineLead}</p>
      <table class="rt-table rt-tax-needs-table">
        <caption class="rt-sr-only">{words.needsLineTitle(props.accounts.length)}</caption>
        <thead>
          <tr>
            <th scope="col">{words.unmappedColumnAccount}</th>
            <th scope="col" class="rt-number">
              {words.unmappedColumnAmount}
            </th>
            <Show when={editable()}>
              <th scope="col">{words.needsLineColumn}</th>
            </Show>
          </tr>
        </thead>
        <tbody>
          <For each={props.accounts}>
            {(account) => (
              <tr>
                <th scope="row">
                  <span class="rt-code">{account.code}</span> <bdi>{account.name}</bdi>
                </th>
                <td class="rt-number">
                  <Money value={account.amount} />
                </td>
                <Show when={editable()}>
                  <td class="rt-tax-needs-line">
                    <SelectField
                      label={words.lineFor(account.code, account.name)}
                      hideLabel
                      placeholder={words.choosePlaceholder}
                      value={lineOf(account)}
                      disabled={props.pending === true}
                      items={props.options?.(account.role) ?? []}
                      onChange={(value) =>
                        setPicked((current) => ({ ...current, [account.accountId]: value }))
                      }
                    />
                  </td>
                </Show>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Show when={props.uncertain}>
        <Notice title={words.saveLinesUncertain} tone="review" role="alert">
          {words.saveLinesAgain}
        </Notice>
      </Show>
      <Show when={!props.uncertain && props.error}>
        <Notice title={words.saveLinesFailed} tone="error" role="alert">
          {props.error}
        </Notice>
      </Show>
      <div class="rt-tax-needs-actions">
        <Show
          when={editable()}
          fallback={
            <Show when={props.fixHref}>{(href) => link(href(), words.chooseTaxLines)}</Show>
          }
        >
          <Button
            label={words.saveLines(choices().length)}
            pendingLabel={words.savingLines}
            pending={props.pending === true}
            disabled={choices().length === 0}
            onClick={() => props.onSave?.(choices())}
          />
        </Show>
      </div>
    </section>
  );
}
