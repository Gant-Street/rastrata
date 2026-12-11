import { createSignal, For, type JSX, Show } from "solid-js";
import type { RowAction } from "../accounting-types";
import { BankBlock, type BankAccountLine, type BankGroup, ConnectedReview } from "../banks";
import { Button, buttonAttrs } from "../button";
import { DateField } from "../date-field";
import { Dialog, DialogClose } from "../dialog";
import { formatMoneyAbsolute, isNegativeMoney } from "../format";
import { UiLink } from "../kit/link";
import { Notice } from "../notice";
import { SelectField } from "../select-field";
import { PageSkeleton } from "../skeleton";
import {
  type BankfeedOffers,
  type BankfeedOverlap,
  bankfeedChoices,
  bankfeedHint,
  waitingAccounts,
} from "./choices";
import type { BankfeedAccountView, BankfeedChartOption, BankfeedListState } from "./types";
import { words } from "./words";

/** The accounts SimpleFIN Bridge lists, drawn as Banks and cards draws a connected bank (banks/bank-accounts.tsx), so
 * that the page a person runs themselves looks and works like the hosted one: a block for each bank, a row for each
 * account with where it goes in the books, what waits for review and what the books hold, and the change of a row at
 * its end. An account that is not read yet asks one thing in its "In your books" cell, with the evidence's answer
 * chosen already (an account the books hold, or a new one named as the bank names it) and the day it starts. Nothing is
 * read until the owner saves that answer; an account they skip is listed and asks nothing more. */

const bankOf = (account: BankfeedAccountView): string => account.bank?.trim() || words.unnamedBank;

/** The most pressing thing a bank's block says, with its one button: an account that could not be read, an overlap
 * with statement files, a balance the books do not explain, then what the service said after a link. */
function attentionOf(
  accounts: readonly BankfeedAccountView[],
  overlaps: Readonly<Record<string, BankfeedOverlap>>,
  notes: Readonly<Record<string, readonly string[]>>,
  onStart: (account: BankfeedAccountView, startOn: string) => void,
): BankGroup["attention"] {
  const failed = accounts.find((account) => account.link?.lastError);
  if (failed) return { text: failed.link?.lastError ?? "" };
  for (const account of accounts) {
    const overlap = overlaps[account.id];
    if (overlap && account.link)
      return {
        text: words.overlap(account.name, overlap.through),
        action: {
          label: words.startAfter(overlap.startOn),
          onSelect: () => onStart(account, overlap.startOn),
        },
      };
  }
  for (const account of accounts) {
    const difference = account.link?.feedBalance?.difference;
    if (difference && difference !== "0.00")
      return {
        text: (isNegativeMoney(difference) ? words.moreInRastrata : words.moreAtBank)(
          formatMoneyAbsolute(difference),
          account.name,
        ),
      };
  }
  const said = accounts.flatMap((account) => notes[account.id] ?? []);
  return said[0] ? { text: said[0] } : undefined;
}

export function BankfeedAccounts(props: {
  state: BankfeedListState;
  accounts: readonly BankfeedAccountView[];
  chart: readonly BankfeedChartOption[];
  bookCurrency: string;
  /** The account being saved or stopped right now. */
  busy: string | null;
  refreshing: boolean;
  /** A refused answer, by account, in the service's words. */
  errors: Readonly<Record<string, string>>;
  /** What the service said to know after a link, by account. */
  notes: Readonly<Record<string, readonly string[]>>;
  /** Statement files that already cover an account's first days, by account. */
  overlaps?: Readonly<Record<string, BankfeedOverlap>> | undefined;
  /** What the pickers offer besides the books' accounts; nothing more when absent. */
  offers?: BankfeedOffers | undefined;
  /** Without a connection there is nothing to list or refresh. */
  connected: boolean;
  /** Ask SimpleFIN Bridge for its accounts again. */
  onRefresh: () => void;
  /** Read the list again after it could not be loaded; asks for the accounts again when absent. */
  onRetry?: (() => void) | undefined;
  /** Save where an account goes: an account in the books, `BANKFEED_NEW_ACCOUNT` or `BANKFEED_SKIP`, and the first day
   * ("" for the book's own default). */
  onLink: (accountId: string, ledgerAccountId: string, startOn: string) => void;
  onUnlink: (accountId: string) => void;
  /** How a link is drawn (the application's router). */
  renderLink?: ((href: string, children: JSX.Element, label?: string) => JSX.Element) | undefined;
}) {
  const [changing, setChanging] = createSignal<BankfeedAccountView | null>(null);
  const [stopping, setStopping] = createSignal<BankfeedAccountView | null>(null);
  const [reopened, setReopened] = createSignal<ReadonlySet<string>>(new Set());
  const link = (href: string, children: JSX.Element, label?: string) =>
    props.renderLink ? (
      props.renderLink(href, children, label)
    ) : (
      <UiLink href={href} aria-label={label}>
        {children}
      </UiLink>
    );

  const save = (account: BankfeedAccountView, value: string, startOn: string) =>
    props.onLink(account.id, value, startOn);

  const lineOf = (account: BankfeedAccountView): BankAccountLine => {
    const base = { id: account.id, name: account.name, ending: null };
    const linked = account.link;
    if (linked) {
      const actions: RowAction[] = [
        ...(account.state === "linked"
          ? [{ id: "change", label: words.changeAccount, onSelect: () => setChanging(account) }]
          : []),
        { id: "stop", label: words.stopReading, onSelect: () => setStopping(account) },
      ];
      return {
        ...base,
        ...(account.state === "gone" ? { note: words.gone } : {}),
        ledger: linked.ledgerAccount
          ? {
              label: linked.ledgerAccount,
              href: `/ledger?accountId=${encodeURIComponent(linked.ledgerAccountId)}`,
            }
          : null,
        unplaced: words.linkedToUnknown,
        review: account.review ?? null,
        balance: account.bookBalance ?? null,
        actions,
      };
    }
    if (account.state === "unsupported" || account.state === "gone")
      return {
        ...base,
        ...(account.state === "gone" ? { note: words.gone } : {}),
        ledger: null,
        unplaced: account.state === "gone" ? words.notRead : words.cannotRead,
        review: null,
        balance: null,
        actions: [],
      };
    if (account.skipped && !reopened().has(account.id))
      return {
        ...base,
        ledger: null,
        unplaced: words.notRead,
        review: null,
        balance: null,
        actions: [
          {
            id: "start",
            label: words.startReading,
            onSelect: () => setReopened(new Set([...reopened(), account.id])),
          },
        ],
      };
    return {
      ...base,
      ledger: null,
      review: null,
      balance: null,
      choose: {
        options: bankfeedChoices(account, props.chart, props.offers ?? {}),
        suggested: account.skipped ? "" : (account.suggested ?? ""),
        hint: (value) => bankfeedHint(account, value),
        error: props.errors[account.id],
        onSave: (value) =>
          save(account, value, value === account.suggested ? (account.startsOn ?? "") : ""),
      },
      actions: [],
    };
  };

  const groups = (): BankGroup[] => {
    const byBank = new Map<string, BankfeedAccountView[]>();
    for (const account of props.accounts)
      byBank.set(bankOf(account), [...(byBank.get(bankOf(account)) ?? []), account]);
    return [...byBank].map(([institution, accounts]) => {
      const last = accounts
        .map((account) => account.link?.lastSyncAt ?? null)
        .filter((at): at is string => at !== null)
        .sort()
        .at(-1);
      // Waiting is said only while nothing has come in yet: not beside transactions that wait for review.
      const reading =
        accounts.some((account) => account.state === "linked") &&
        !accounts.some((account) => (account.review?.count ?? 0) > 0);
      return {
        institution,
        dateline: last ? words.updated(last) : reading ? words.waiting : null,
        attention: attentionOf(accounts, props.overlaps ?? {}, props.notes, (account, startOn) =>
          save(account, account.link?.ledgerAccountId ?? "", startOn),
        ),
        accounts: accounts.map(lineOf),
      };
    });
  };

  return (
    <Show
      when={props.state === "ready"}
      fallback={
        props.state === "error" ? (
          <Notice title={words.accountsFailed} tone="error" role="alert">
            <Button
              variant="secondary"
              label={words.tryAgain}
              onClick={() => (props.onRetry ?? props.onRefresh)()}
            />
          </Notice>
        ) : (
          <PageSkeleton shape="table" label={words.accountsLoading} />
        )
      }
    >
      <Show when={props.connected || props.accounts.length > 0}>
        <Show
          when={props.accounts.length > 0}
          fallback={
            <section class="rt-bankacct-empty" aria-label={words.accountsTitle}>
              <p class="rt-bankacct-empty-lead">{words.accountsNone}</p>
              <Button
                variant="secondary"
                label={words.checkAgain}
                pendingLabel={words.checkingAccounts}
                pending={props.refreshing}
                onClick={props.onRefresh}
              />
            </section>
          }
        >
          <div class="rt-bankfeed-banks">
            <For each={groups()}>
              {(group) => (
                <BankBlock
                  group={group}
                  currency={props.bookCurrency}
                  busy={props.busy !== null}
                  link={link}
                />
              )}
            </For>
          </div>
        </Show>
      </Show>

      <Show when={changing()}>
        {(account) => (
          <ChangeDialog
            account={account()}
            chart={props.chart}
            newAccount={props.offers?.newAccount ?? false}
            busy={props.busy === account().id}
            onClose={() => setChanging(null)}
            onSave={(value, startOn) => {
              save(account(), value, startOn);
              setChanging(null);
            }}
          />
        )}
      </Show>
      <Show when={stopping()}>
        {(account) => (
          <Dialog
            open={true}
            role="alertdialog"
            title={words.stopTitle(account().name)}
            description={words.stopBody}
            onOpenChange={(open) => {
              if (!open) setStopping(null);
            }}
            footer={
              <>
                <DialogClose {...buttonAttrs({ variant: "secondary" })}>
                  {words.stopKeep}
                </DialogClose>
                <Button
                  variant="danger"
                  label={words.stopReading}
                  pendingLabel={words.stopping}
                  pending={props.busy === account().id}
                  onClick={() => {
                    props.onUnlink(account().id);
                    setStopping(null);
                  }}
                />
              </>
            }
          />
        )}
      </Show>
    </Show>
  );
}

/** Change where a linked account goes, and from which day: Banks and cards' dialog, word for word. */
function ChangeDialog(props: {
  account: BankfeedAccountView;
  chart: readonly BankfeedChartOption[];
  newAccount: boolean;
  busy: boolean;
  onClose: () => void;
  onSave: (value: string, startOn: string) => void;
}) {
  const [value, setValue] = createSignal(props.account.link?.ledgerAccountId ?? "");
  const [startOn, setStartOn] = createSignal(props.account.link?.startOn ?? "");
  return (
    <Dialog
      open={true}
      title={words.change.title(props.account.name)}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      footer={
        <>
          <DialogClose {...buttonAttrs({ variant: "secondary" })}>
            {words.change.cancel}
          </DialogClose>
          <Button
            label={words.change.save}
            pending={props.busy}
            disabled={value() === ""}
            onClick={() => props.onSave(value(), startOn())}
          />
        </>
      }
    >
      <div class="rt-bankfeed-change">
        <SelectField
          label={words.change.account}
          items={bankfeedChoices(props.account, props.chart, { newAccount: props.newAccount })}
          value={value()}
          onChange={setValue}
        />
        <DateField label={words.change.from} value={startOn()} onChange={setStartOn} />
      </div>
    </Dialog>
  );
}

/** The review after the bank is connected, as Banks and cards does it: every account SimpleFIN Bridge brought, each
 * with its place in the books chosen already and the day it starts, and one Save. Later leaves the questions on the
 * rows. */
export function BankfeedReview(props: {
  accounts: readonly BankfeedAccountView[];
  chart: readonly BankfeedChartOption[];
  /** What the pickers offer besides the books' accounts; nothing more when absent. */
  offers?: BankfeedOffers | undefined;
  busy?: boolean | undefined;
  onSave: (choices: readonly { readonly account: string; readonly choice: string }[]) => void;
  onLater: () => void;
}): JSX.Element {
  // The review shows the accounts as they were when it opened.
  const asked = waitingAccounts(props.accounts);
  return (
    <ConnectedReview
      accounts={asked.map((account) => ({
        id: account.id,
        institution: bankOf(account),
        name: account.name,
        ending: null,
        options: bankfeedChoices(account, props.chart, props.offers ?? {}),
        suggested: account.suggested ?? "",
        hint: (value: string) => bankfeedHint(account, value),
      }))}
      busy={props.busy}
      onSave={props.onSave}
      onLater={props.onLater}
    />
  );
}
