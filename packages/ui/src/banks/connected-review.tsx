import { createSignal, For, type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { Dialog, DialogClose } from "../dialog";
import { SelectField, type SelectItem } from "../select-field";
import { bankWords as words } from "./words";

/** One account a bank has just brought, waiting for its place in the books. */
export interface ReviewAccount {
  readonly id: string;
  readonly institution: string;
  /** As the bank names it. */
  readonly name: string;
  /** The last digits the bank gives, or null. */
  readonly ending: string | null;
  /** Where it can go: a new account named as the bank names it, the accounts in the books it could be, and not at all. */
  readonly options: readonly SelectItem[];
  /** The answer the evidence gives, chosen already; "" for none. */
  readonly suggested: string;
  /** A word under the choice (the day it starts, or that it is disconnected); null for none. */
  readonly hint: (value: string) => string | null;
}

/** The review after a bank is connected, as accounting products do it: every account the bank brought, each with its
 * place in the books chosen already where the evidence says which, and one Save. Later leaves the questions on the
 * page's rows. The look is docs/reference/design-language.md. */
export function ConnectedReview(props: {
  accounts: readonly ReviewAccount[];
  busy?: boolean | undefined;
  onSave: (choices: readonly { readonly account: string; readonly choice: string }[]) => void;
  onLater: () => void;
}): JSX.Element {
  const [choices, setChoices] = createSignal<Readonly<Record<string, string>>>(
    Object.fromEntries(props.accounts.map((account) => [account.id, account.suggested])),
  );
  const chosen = (id: string) => choices()[id] ?? "";
  const ready = () => props.accounts.some((account) => chosen(account.id) !== "");
  const one = () => props.accounts.length === 1;
  return (
    <Dialog
      open={true}
      class="rt-bankreview-dialog"
      title={one() ? words.review.titleOne : words.review.title}
      onOpenChange={(open) => {
        if (!open) props.onLater();
      }}
      footer={
        <>
          <DialogClose {...buttonAttrs({ variant: "secondary" })}>{words.review.later}</DialogClose>
          <Button
            label={words.review.save}
            pending={props.busy ?? false}
            disabled={!ready()}
            onClick={() =>
              props.onSave(
                props.accounts.map((account) => ({
                  account: account.id,
                  choice: chosen(account.id),
                })),
              )
            }
          />
        </>
      }
    >
      <ul class="rt-bankreview">
        <For each={props.accounts}>
          {(account) => {
            const named = `${account.institution} ${account.name}${account.ending ? ` ${account.ending}` : ""}`;
            const hint = () => account.hint(chosen(account.id));
            return (
              <li class="rt-bankreview-item">
                <p class="rt-bankreview-name">
                  <span class="rt-bankreview-bank">{account.institution}</span>
                  <strong>{account.name}</strong>
                  <Show when={account.ending}>
                    <span class="rt-bankacct-ending">
                      <span class="rt-sr-only">{words.ending} </span>
                      {account.ending}
                    </span>
                  </Show>
                </p>
                <SelectField
                  label={words.choiceLabel(named)}
                  hideLabel
                  placeholder={words.choicePlaceholder}
                  items={account.options}
                  value={chosen(account.id)}
                  onChange={(value) => setChoices({ ...choices(), [account.id]: value })}
                />
                <Show when={hint()}>{(text) => <p class="rt-bankreview-hint">{text()}</p>}</Show>
              </li>
            );
          }}
        </For>
      </ul>
    </Dialog>
  );
}
