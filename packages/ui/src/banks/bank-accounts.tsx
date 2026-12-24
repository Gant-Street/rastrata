import { createSignal, For, type JSX, Show } from "solid-js";
import { RowMenu } from "../accounting/row-menu";
import type { RowAction } from "../accounting-types";
import { Button } from "../button";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { PageHeader } from "../page-header";
import { SelectField, type SelectItem } from "../select-field";
import { StripeMark } from "../stripe/mark";
import { bankWords as words } from "./words";

/** One account of a connected bank. */
export interface BankAccountLine {
  readonly id: string;
  /** As the bank names it: "Checking". */
  readonly name: string;
  /** The last digits the bank gives, or null. */
  readonly ending: string | null;
  /** A plain fact about it that is not the usual one ("Disconnected"). */
  readonly note?: string | undefined;
  /** Why nothing is coming in from it, and what to do instead; said on the account, since the others of its bank may work. */
  readonly problem?: string | undefined;
  /** The account in the books its transactions go into, and that account's page; null while it waits for an answer. */
  readonly ledger: { readonly label: string; readonly href: string } | null;
  /** What the "In your books" cell says when there is no account and nothing is asked ("Not read"); "Waiting for
   * your answer" when absent. */
  readonly unplaced?: string | undefined;
  /** How many of its transactions wait in For review, and where they are listed; null when that is not known. */
  readonly review: { readonly count: number; readonly href: string } | null;
  /** What the books hold in it, a decimal; null when there is nothing to say yet. */
  readonly balance: string | null;
  /** What the bank says it holds now, when that differs from the books, with who says it ("Bank says"). */
  readonly reported?: { readonly label: string; readonly amount: string } | null | undefined;
  /** A plain line under the figure where there is no other one to give: Stripe's "Waiting for payout". */
  readonly balanceNote?: string | undefined;
  /** Where it goes, asked only when the books already hold an account this could be. The answer the evidence gives is
   * chosen already (`suggested`); with none, nothing is. */
  readonly choose?: BankAccountChoice | undefined;
  /** What can be done to it, for a person who may: change where it goes, disconnect. */
  readonly actions: readonly RowAction[];
}

/** Which account in the books a connected account is: the accounts it could be, a new one named as the bank names it,
 * and the one the evidence points to. */
export interface BankAccountChoice {
  readonly options: readonly SelectItem[];
  /** The value chosen when the row is first drawn; "" for none. */
  readonly suggested: string;
  /** A word under the choice (the day it starts, or that it is disconnected); null for none. */
  readonly hint?: ((value: string) => string | null) | undefined;
  /** Why the last answer was refused, in words; shown under the choice. */
  readonly error?: string | undefined;
  readonly onSave: (value: string) => void;
}

/** A bank, with the accounts connected at it. Connected Stripe is one too, with its own mark and one row, Stripe
 * balance, so that every place money comes from is in one list. */
export interface BankGroup {
  readonly institution: string;
  /** Whose mark the square shows: a bank shows its first letter, and Stripe its own mark. */
  readonly mark?: "stripe" | undefined;
  /** When it last brought anything, in words ("Updated today 9:41 AM"); null before the first. */
  readonly dateline: string | null;
  /** Something about the bank that is not the person's to do (an owner has to sign in to it again), said in grey. */
  readonly note?: string | undefined;
  /** What needs the person at this bank (it wants them to sign in again), with its one action. */
  readonly attention?:
    | {
        readonly text: string;
        readonly action?: { readonly label: string; readonly onSelect: () => void } | undefined;
      }
    | undefined;
  /** Trigger an immediate refresh for this bank; absent when not allowed or already disconnected. */
  readonly onSync?: (() => void) | undefined;
  readonly syncing?: boolean | undefined;
  readonly accounts: readonly BankAccountLine[];
}

/** Bank accounts, in the ledger language (docs/reference/design-language.md). One job: see which bank accounts feed
 * the books, and connect another. Each bank is a block under one rule: its mark and name, then a row for each
 * account with where it goes in the books, what waits for review and what the books hold. A bank that needs the
 * person turns its rule orange and says so, with the button. Nothing is marked while it works.
 *
 * Connecting asks nothing: the page's host adds the accounts to the books. A row asks one yes-or-no only when the
 * books already hold an account it could be. The two ways to bring transactions in are the page's two buttons. */
export function BankAccounts(props: {
  groups: readonly BankGroup[];
  /** The books' currency, for the heading of the balance column ("USD"). */
  currency: string;
  /** Connect a bank; absent for a person who may not. */
  onConnect?: (() => void) | undefined;
  /** Bring in a statement file instead; absent where that is not offered. */
  onImport?: (() => void) | undefined;
  busy?: boolean | undefined;
  /** What the page says before any bank, in place of its usual sentence (the service cannot connect one just now). */
  emptyText?: string | undefined;
  /** How a link is drawn (the application's router). */
  renderLink?: ((href: string, children: JSX.Element, label?: string) => JSX.Element) | undefined;
  titleId?: string | undefined;
}): JSX.Element {
  const link = (href: string, children: JSX.Element, label?: string) =>
    props.renderLink ? (
      props.renderLink(href, children, label)
    ) : (
      <UiLink href={href} aria-label={label}>
        {children}
      </UiLink>
    );
  const empty = () => props.groups.length === 0;
  const buttons = () => (
    <div class="rt-bankacct-buttons">
      <Show when={props.onImport}>
        {(bring) => (
          <Button
            variant="secondary"
            label={words.importStatement}
            disabled={props.busy ?? false}
            onClick={() => bring()()}
          />
        )}
      </Show>
      <Show when={props.onConnect}>
        {(connect) => (
          <Button
            label={words.connect}
            disabled={props.busy ?? false}
            onClick={() => connect()()}
          />
        )}
      </Show>
    </div>
  );
  return (
    <div class="rt-banks">
      <PageHeader
        {...(props.titleId ? { titleId: props.titleId } : {})}
        title={words.title}
        description={empty() ? undefined : words.lead}
        actions={<Show when={!empty()}>{buttons()}</Show>}
      />
      <Show when={empty()}>
        <div class="rt-bankacct-empty">
          <p class="rt-bankacct-empty-lead">
            {props.emptyText ?? (props.onConnect ? words.empty : words.emptyMember)}
          </p>
          {buttons()}
        </div>
      </Show>
      <For each={props.groups}>
        {(group) => (
          <BankBlock group={group} currency={props.currency} busy={props.busy} link={link} />
        )}
      </For>
    </div>
  );
}

/** One bank: an elevated sheet under one rule, its mark, name and dateline, then a row for each account with where it
 * goes in the books, what waits for review and what the books hold. A bank that needs the person turns its rule
 * orange and says so, with its one button. Banks and cards draws one for each bank, and so does the bank connection
 * of a Rastrata a person runs themselves, so that the two look and work the same. */
export function BankBlock(props: {
  group: BankGroup;
  /** The books' currency, for the heading of the balance column ("USD"). */
  currency: string;
  busy?: boolean | undefined;
  /** How a link is drawn (the application's router). */
  link: (href: string, children: JSX.Element, label?: string) => JSX.Element;
}): JSX.Element {
  const busy = () => props.busy ?? false;
  const link = (href: string, children: JSX.Element, label?: string) =>
    props.link(href, children, label);
  return (
    <section
      class="rt-bankacct"
      aria-label={props.group.institution}
      data-attention={props.group.attention ? "" : undefined}
    >
      <header class="rt-bankacct-head">
        <span
          class="rt-bankacct-mark"
          classList={{ "rt-stripe-mark": props.group.mark === "stripe" }}
          aria-hidden="true"
        >
          <Show
            when={props.group.mark === "stripe"}
            fallback={props.group.institution.trim().charAt(0).toUpperCase()}
          >
            <StripeMark />
          </Show>
        </span>
        <div class="rt-bankacct-name">
          <h2>{props.group.institution}</h2>
          <Show when={props.group.attention}>
            {(attention) => (
              <p class="rt-bankacct-attention">
                <span class="rt-cell" data-tone="attention" aria-hidden="true" />
                {attention().text}
              </p>
            )}
          </Show>
          <Show when={!props.group.attention && props.group.note}>
            <p class="rt-bankacct-quiet">{props.group.note}</p>
          </Show>
        </div>
        <Show when={props.group.dateline}>
          <span class="rt-bankacct-dateline">{props.group.dateline}</span>
        </Show>
        <Show when={!props.group.attention?.action ? props.group.onSync : undefined}>
          {(sync) => (
            <Button
              size="sm"
              variant="secondary"
              label={words.syncNow}
              pendingLabel={words.syncing}
              pending={props.group.syncing ?? false}
              disabled={busy()}
              onClick={() => sync()()}
            />
          )}
        </Show>
        <Show when={props.group.attention?.action}>
          {(action) => (
            <Button
              size="sm"
              label={action().label}
              disabled={busy()}
              onClick={() => action().onSelect()}
            />
          )}
        </Show>
      </header>
      <div class="rt-bankacct-labels" aria-hidden="true">
        <span>{words.columns.account}</span>
        <span>{words.columns.books}</span>
        <span>{words.columns.review}</span>
        <span>{words.columns.balance(props.currency)}</span>
        <span />
      </div>
      <ul class="rt-bankacct-rows">
        <For each={props.group.accounts}>
          {(account) => (
            <li>
              <div class="rt-bankacct-row" data-choosing={account.choose ? "" : undefined}>
                <div class="rt-bankacct-account">
                  <strong>{account.name}</strong>
                  <Show when={account.ending}>
                    <span class="rt-bankacct-ending">
                      <span class="rt-sr-only">{words.ending} </span>
                      {account.ending}
                    </span>
                  </Show>
                  <Show when={account.note}>
                    <span class="rt-bankacct-note">{account.note}</span>
                  </Show>
                </div>
                <Show
                  when={account.choose}
                  fallback={
                    <>
                      <div class="rt-bankacct-sub">
                        <div class="rt-bankacct-books">
                          <Show
                            when={account.ledger}
                            fallback={
                              <span class="rt-bankacct-waiting">
                                {account.unplaced ?? words.waitingForAnswer}
                              </span>
                            }
                          >
                            {(ledger) => link(ledger().href, ledger().label)}
                          </Show>
                          <Show when={account.note}>
                            <PhoneExtra>{account.note}</PhoneExtra>
                          </Show>
                          <Show when={account.reported}>
                            {(reported) => (
                              <PhoneExtra>
                                {reported().label} <Money value={reported().amount} />
                              </PhoneExtra>
                            )}
                          </Show>
                          <Show when={!account.reported && account.balanceNote}>
                            <PhoneExtra>{account.balanceNote}</PhoneExtra>
                          </Show>
                        </div>
                        <div class="rt-bankacct-review">
                          <Show when={account.review}>
                            {(review) => (
                              <ReviewCount
                                count={review().count}
                                href={review().href}
                                label={words.toReview(review().count, account.name)}
                                link={link}
                              />
                            )}
                          </Show>
                        </div>
                      </div>
                      <div class="rt-bankacct-balance">
                        <Show when={account.balance}>
                          {(balance) => <Money value={balance()} />}
                        </Show>
                        <Show when={account.reported}>
                          {(reported) => (
                            <span class="rt-bankacct-said">
                              {reported().label} <Money value={reported().amount} />
                            </span>
                          )}
                        </Show>
                        <Show when={!account.reported && account.balanceNote}>
                          <span class="rt-bankacct-said">{account.balanceNote}</span>
                        </Show>
                      </div>
                    </>
                  }
                >
                  {(choose) => (
                    <div class="rt-bankacct-books">
                      <ChooseAccount
                        choose={choose()}
                        named={`${props.group.institution} ${account.name}${account.ending ? ` ${account.ending}` : ""}`}
                        busy={busy()}
                      />
                    </div>
                  )}
                </Show>
                <div class="rt-bankacct-menu">
                  <Show when={account.actions.length > 0}>
                    <RowMenu
                      id={`rt-bankacct-actions-${account.id}`}
                      label={words.actionsFor(fullName(props.group.institution, account.name))}
                      actions={account.actions}
                    />
                  </Show>
                </div>
              </div>
              <Show when={account.problem}>
                <p class="rt-bankacct-attention" data-row>
                  <span class="rt-cell" data-tone="attention" aria-hidden="true" />
                  <span>{account.problem}</span>
                </p>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

/** An account as a person says it: with its bank's name ("Ramp Checking"), unless its own name has it already
 * ("Stripe balance"). */
function fullName(institution: string, name: string): string {
  return name.startsWith(institution) ? name : `${institution} ${name}`;
}

/** What waits for review in an account: the orange cell and the number, as the link to them, said in full to a
 * screen reader. The column's heading says what the number is, so the row does not; with nothing to review a
 * table shows a grey dash, and a phone shows nothing. Banks and cards, Stripe's block and Ramp's draw it the same. */
export function ReviewCount(props: {
  count: number;
  href: string;
  /** The whole sentence a screen reader hears ("9 transactions to review in Checking"). */
  label: string;
  link: (href: string, children: JSX.Element) => JSX.Element;
}): JSX.Element {
  return (
    <Show
      when={props.count > 0}
      fallback={
        <span class="rt-bankacct-none">
          <span aria-hidden="true">—</span>
          <span class="rt-sr-only">{words.nothingToReview}</span>
        </span>
      }
    >
      {props.link(
        props.href,
        <span class="rt-bankacct-count" data-waiting="">
          <span class="rt-cell" data-tone="attention" aria-hidden="true" />
          <span aria-hidden="true">{props.count}</span>
          <span class="rt-sr-only">{props.label}</span>
        </span>,
      )}
    </Show>
  );
}

/** A fact a phone adds to an account's grey line ("Bank says 47,904.12"), where the table has it in its own column. */
function PhoneExtra(props: { children: JSX.Element }): JSX.Element {
  return (
    <span class="rt-bankacct-extra">
      <span class="rt-sr-only">,</span>
      {"\u2003"}
      <span class="rt-bankacct-extra-text">{props.children}</span>
    </span>
  );
}

/** Where an account that waits for an answer goes, in its "In your books" column: the accounts it can go into, the
 * evidence's answer chosen already, and Save at the field's end. The field's name is the account's own, said to a
 * screen reader; the row's name is beside it for everyone else. */
function ChooseAccount(props: {
  choose: BankAccountChoice;
  named: string;
  busy: boolean;
}): JSX.Element {
  const [value, setValue] = createSignal(props.choose.suggested);
  return (
    <div class="rt-bankacct-pick">
      <SelectField
        class="rt-bankacct-select"
        label={words.choiceLabel(props.named)}
        hideLabel
        placeholder={words.choicePlaceholder}
        items={props.choose.options}
        value={value()}
        error={props.choose.error}
        onChange={setValue}
      />
      <div class="rt-bankacct-pick-actions">
        <Button
          size="sm"
          label={words.save}
          disabled={props.busy || value() === ""}
          onClick={() => props.choose.onSave(value())}
        />
      </div>
      <Show when={props.choose.hint?.(value())}>
        {(text) => <p class="rt-bankacct-hint">{text()}</p>}
      </Show>
    </div>
  );
}
