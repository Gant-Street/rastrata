import { createMemo, For, type JSX, Show } from "solid-js";
import { Button, buttonAttrs, type ButtonVariant } from "../button";
import { DateValue } from "../date-value";
import { Dialog } from "../dialog";
import { listAccountLabel, transactionName } from "../entries/display";
import { isZeroMoney, moneySum } from "../format";
import { UiLink } from "../kit/link";
import { useUi } from "../locale";
import { Money } from "../money";
import { Notice, Status } from "../notice";
import { PageSkeleton } from "../skeleton";
import { accountingWords } from "./words";
import { scrollEdges } from "../scroll-edges";
import { EntryHistory, EntryMadeBy, type EntryMakersView } from "./entry-history";

// The look of this sheet is in ./transaction-drawer.css, bundled through ../styles.css. Until that sheet is listed
// there, the drawer is drawn by the kit's own side sheet (`rt-inspector`), table and notice, and reads whole.

/** One line of an entry: an account and the side it is on. A side with no amount is `null`, an empty string or
 * zero, and its cell is left blank. The shape of `journal.get`'s lines fits as it is. */
export type TransactionDrawerLine = {
  readonly id: string;
  /** The account's name. */
  readonly name?: string | undefined;
  /** What the account is called when it has no name of its own (`journal.get` calls it `account`). */
  readonly account?: string | undefined;
  readonly code?: string | undefined;
  /** What this line is for, when it was given a description of its own; a line without one is the entry's. */
  readonly description?: string | undefined;
  readonly debit: string | null;
  readonly credit: string | null;
};

/** What the row that was clicked already holds, so the sheet draws on the first frame. Everything but the id is
 * optional: a list that knows the lines passes them, one that knows only the amount passes that. */
export type TransactionDrawerPreview = {
  readonly id: string;
  /** The entry's number (its posting sequence, "341"); drawn as "No. 341". */
  readonly entryNumber?: string | undefined;
  readonly date?: string | undefined;
  readonly description?: string | undefined;
  /** The name the books give the entry when its description does not name it in words (see `RegisterEntry`). */
  readonly name?: string | undefined;
  readonly amount?: string | undefined;
  readonly currency?: string | undefined;
  /** A state that is not the normal one ("Reversed", "Reversal"). "Posted" is the normal state and is not drawn. */
  readonly status?: string | undefined;
  readonly lines?: readonly TransactionDrawerLine[] | undefined;
};

/** A reversal and the entry it reverses, as `journal.get` links them. */
export type TransactionDrawerCorrection = {
  readonly kind?: string | undefined;
  readonly originalJournalId: string;
  readonly correctionJournalId: string;
  readonly originalPostingSequence?: string | undefined;
  readonly correctionPostingSequence?: string | undefined;
};

/** The entry as `journal.get` reads it (its result fits as it is), with who posted it and its history when the
 * books recorded them. */
export type TransactionDrawerEntry = EntryMakersView & {
  readonly id: string;
  readonly postingSequence: string;
  readonly date: string;
  /** What the entry says, already in plain words (a reversal names the entry it reverses by its number). */
  readonly narration: string;
  /** What a person reads for it when the books name it in words and its narration does not: a Stripe payout
   * written down by Stripe's id. */
  readonly name?: string | undefined;
  readonly currency: string;
  readonly correction: TransactionDrawerCorrection | null;
  readonly lines: readonly TransactionDrawerLine[];
};

/** Something that can be done to the entry (Reverse, Change account), as a button at the foot of the sheet. */
export type TransactionDrawerAction = {
  /** Also the button's `data-action`, so a dialog the action opens can give focus back to it. */
  readonly id: string;
  readonly label: string;
  readonly onSelect: () => void;
  readonly variant?: ButtonVariant | undefined;
  readonly disabled?: boolean | undefined;
};

/** The attributes a link drawn as a button takes; a host passes them to its own link (one that goes through the
 * router, so opening the full page is instant). */
export type TransactionDrawerLink = ReturnType<typeof buttonAttrs> & {
  readonly href: string;
  readonly children: JSX.Element;
};

export type TransactionDrawerProps = {
  readonly open: boolean;
  readonly onClose: () => void;
  /** Where focus goes when the sheet closes: the row that opened it. */
  readonly returnFocus?: (() => HTMLElement | null) | undefined;
  readonly preview?: TransactionDrawerPreview | undefined;
  readonly entry?: TransactionDrawerEntry | undefined;
  /** The entry is being read. With a preview the sheet draws from it and waits only below the lines. */
  readonly loading?: boolean | undefined;
  /** The entry could not be read: what went wrong, in a sentence. */
  readonly error?: string | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly actions?: readonly TransactionDrawerAction[] | undefined;
  /** The entry's own page, for a link to share or to work at full width. */
  readonly detailHref?: string | undefined;
  readonly renderLink?: ((link: TransactionDrawerLink) => JSX.Element) | undefined;
  /** Opens a linked entry (the reversal of this one, or the one it reverses) in this same sheet. */
  readonly onOpenEntry?: ((journalId: string) => void) | undefined;
  /** Notes and receipts (an `EntryNotes`), drawn once the entry is read. */
  readonly notes?: JSX.Element | undefined;
  /** What else belongs to the sheet and lives as long as it does (the reversal's dialog). */
  readonly children?: JSX.Element | undefined;
};

export const transactionDrawerWords = {
  close: "Close",
  openFullPage: "Open full page",
  openOtherLabel: (number: string) => `Open ${number}`,
  reversed: "Reversed",
  reversal: "Reversal",
  readingNotes: "Reading notes and receipts…",
};

/** The amount an entry moves: the sum of one side. */
const sideTotal = (lines: readonly TransactionDrawerLine[], side: "debit" | "credit"): string =>
  moneySum(lines.map((line) => line[side] || "0.00"));

const hasAmount = (value: string | null): value is string =>
  value !== null && value !== "" && !isZeroMoney(value);

/** The side sheet of one posted transaction, opened from a list without leaving it. It draws at once from what the
 * row holds and fills in as the entry is read: the title is what the transaction was, the line under it is its
 * number, its date and its amount with who posted it under them, then the debits and credits, then the notes and
 * receipts, then what was done to it and by whom. A bar along the bottom holds its buttons, labeled: Open full page
 * on the left and what can be done to it on the right. Ark keeps focus, Escape and stacking: a receipt or a reversal
 * opened from inside closes alone on Escape. */
export function TransactionDetailDrawer(props: TransactionDrawerProps) {
  const ui = useUi();
  const w = accountingWords.entry;
  const t = transactionDrawerWords;
  const entryNumber = (sequence: string) => ui.messages.register.entryNumber(sequence);
  /** The entry, and never one read for another id than the preview's. */
  const entry = () => {
    const current = props.entry;
    return current && (!props.preview || current.id === props.preview.id) ? current : undefined;
  };
  const description = () => {
    const known = entry();
    const text = known ? known.narration : props.preview?.description;
    const name = known ? known.name : props.preview?.name;
    return text || name ? transactionName(text ?? "", name) : w.titleWhileLoading;
  };
  const sequence = () => entry()?.postingSequence ?? props.preview?.entryNumber;
  const date = () => entry()?.date ?? props.preview?.date;
  const currency = () => entry()?.currency ?? props.preview?.currency;
  const lines = () => entry()?.lines ?? props.preview?.lines;
  const amount = () => {
    const known = lines();
    if (known && known.length > 0) return sideTotal(known, "debit");
    return props.preview?.amount;
  };
  const correction = () => entry()?.correction ?? null;
  /** A state that is not the normal one; a posted entry says nothing, and once the line under the title says
   * which entry reversed it (or which it reverses), "Reversed" is not said twice. */
  const status = () => {
    if (correction()) return undefined;
    const said = props.preview?.status;
    return said && said !== "Posted" ? said : undefined;
  };
  const debitTotal = createMemo(() => sideTotal(lines() ?? [], "debit"));
  const creditTotal = createMemo(() => sideTotal(lines() ?? [], "credit"));
  const failed = () => props.error !== undefined && entry() === undefined;
  const waiting = () => entry() === undefined && !failed();
  const footer = () => (props.actions ?? []).length > 0 || props.detailHref !== undefined;

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      placement="end"
      class="rt-inspector rt-txn-drawer"
      closeLabel={t.close}
      {...(props.returnFocus ? { finalFocusEl: props.returnFocus } : {})}
      title={<bdi>{description()}</bdi>}
      description={
        <span class="rt-txn-meta">
          <Show when={sequence()}>
            {(number) => <span class="rt-txn-number">{entryNumber(number())}</span>}
          </Show>
          <Show when={date()}>{(day) => <DateValue value={day()} />}</Show>
          <Show when={status()}>{(said) => <Status>{said()}</Status>}</Show>
          <Show when={amount()}>
            {(value) => (
              <span class="rt-txn-amount">
                <Money value={value()} />
                <Show when={currency() && currency() !== "USD"}>
                  <span class="rt-txn-currency">
                    <bdi>{currency()}</bdi>
                  </span>
                </Show>
              </span>
            )}
          </Show>
          <Show when={entry()}>
            {(current) => (
              <EntryMadeBy
                class="rt-entry-made-by rt-txn-made-by"
                postedBy={current().postedBy}
                postedAt={current().postedAt}
                approvedBy={current().approvedBy}
                caller={current().caller}
              />
            )}
          </Show>
          {/* The reversal it is part of, in one line under who posted it: "Reversed by No. 219", the number
              opening that entry in this sheet, as the entry's own page links it. */}
          <Show when={correction()}>
            {(link) => {
              const reversedBy = () => link().originalJournalId === entry()?.id;
              const otherId = () =>
                reversedBy() ? link().correctionJournalId : link().originalJournalId;
              const otherNumber = () => {
                const other = reversedBy()
                  ? link().correctionPostingSequence
                  : link().originalPostingSequence;
                return other ? entryNumber(other) : w.otherEntry;
              };
              return (
                <span class="rt-txn-made-by rt-txn-correction">
                  {reversedBy() ? w.reversedBy : w.reversal}{" "}
                  <Show when={props.onOpenEntry} fallback={otherNumber()}>
                    {(open) => (
                      <button
                        type="button"
                        class="rt-txn-correction-link"
                        aria-label={t.openOtherLabel(otherNumber())}
                        onClick={() => open()(otherId())}
                      >
                        {otherNumber()}
                      </button>
                    )}
                  </Show>
                </span>
              );
            }}
          </Show>
        </span>
      }
      footer={
        footer() ? (
          <div class="rt-txn-actions">
            <Show when={props.detailHref}>
              {(href) => (
                <Show
                  when={props.renderLink}
                  fallback={
                    <UiLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href={href()}>
                      {t.openFullPage}
                    </UiLink>
                  }
                >
                  {(render) =>
                    render()({
                      ...buttonAttrs({ variant: "secondary", size: "sm" }),
                      href: href(),
                      children: t.openFullPage,
                    })
                  }
                </Show>
              )}
            </Show>
            <Show when={(props.actions ?? []).length > 0}>
              <span class="rt-txn-actions-end">
                <For each={props.actions ?? []}>
                  {(action) => (
                    <Button
                      data-action={action.id}
                      variant={action.variant ?? "secondary"}
                      size="sm"
                      label={action.label}
                      disabled={action.disabled}
                      onClick={() => action.onSelect()}
                    />
                  )}
                </For>
              </span>
            </Show>
          </div>
        ) : undefined
      }
    >
      <Show when={failed()}>
        <Notice title={w.failedTitle} tone="problem" role="alert">
          <p>{props.error}</p>
          <Show when={props.onRetry}>
            {(retry) => (
              <Button variant="secondary" size="sm" label={w.retry} onClick={() => retry()()} />
            )}
          </Show>
        </Notice>
      </Show>

      <Show
        when={lines() && (lines() ?? []).length > 0}
        fallback={
          <Show when={waiting()}>
            <PageSkeleton shape="statement" label={w.loading} />
          </Show>
        }
      >
        <section
          class="rt-table-scroll rt-txn-lines"
          tabindex={0}
          aria-label={w.linesLabel}
          ref={scrollEdges}
        >
          <table class="rt-table">
            <caption class="rt-sr-only">{w.linesLabel}</caption>
            <thead>
              <tr>
                <th scope="col">{w.columnAccount}</th>
                <th scope="col" class="rt-number">
                  {w.columnDebit}
                </th>
                <th scope="col" class="rt-number">
                  {w.columnCredit}
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={lines()}>
                {(line) => (
                  <tr>
                    <th scope="row">
                      <bdi>
                        {listAccountLabel(
                          line.name ?? line.account ?? "Unavailable account",
                          line.code,
                        )}
                      </bdi>
                      <Show when={line.description?.trim()}>
                        {(said) => (
                          <span class="rt-line-note">
                            <bdi>{said()}</bdi>
                          </span>
                        )}
                      </Show>
                    </th>
                    <td class="rt-number">
                      <Show when={hasAmount(line.debit) ? line.debit : null}>
                        {(value) => <Money value={value()} />}
                      </Show>
                    </td>
                    <td class="rt-number">
                      <Show when={hasAmount(line.credit) ? line.credit : null}>
                        {(value) => <Money value={value()} />}
                      </Show>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{w.total}</th>
                <td class="rt-number">
                  <Money value={debitTotal()} />
                </td>
                <td class="rt-number">
                  <Money value={creditTotal()} />
                </td>
              </tr>
            </tfoot>
          </table>
        </section>
        <Show when={waiting()}>
          <div class="rt-txn-notes-wait">
            <PageSkeleton shape="rows" label={t.readingNotes} />
          </div>
        </Show>
      </Show>

      <Show when={entry()}>{props.notes}</Show>
      <Show when={entry()}>
        {(current) => (
          <EntryHistory
            events={current().history}
            caller={current().caller}
            postedBy={current().postedBy}
            approvedBy={current().approvedBy}
          />
        )}
      </Show>
      {props.children}
    </Dialog>
  );
}
