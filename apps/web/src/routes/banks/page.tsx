import {
  BankAccounts,
  type BankAccountLine,
  type BankGroup,
  bankWords,
  Button,
  buttonAttrs,
  ConnectedReview,
  DateField,
  DateValue,
  Dialog,
  DialogClose,
  Notice,
  PageHeader,
  PageSkeleton,
  SelectField,
} from "@rastrata/ui";
import { formatDate, formatFiguresInText, formatInstant } from "@rastrata/ui/format";
import {
  type Accessor,
  createMemo,
  createEffect,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
} from "solid-js";
import type { Account } from "../../account";
import { AppLink, useGoTo } from "../../app-link";
import { BrowserApplicationClient } from "../../application-client";
import {
  type BankRow,
  type BanksController as Controller,
  BanksController,
  type BanksState,
  type BanksView,
  type BookCalls,
  NEW_ACCOUNT,
  SKIP,
} from "../../banks-controller";
import { currentAccount } from "../../boot";
import { capabilities } from "../../capabilities";
import { clear as forgetHeld } from "../../held";
import { createLoader } from "../../loader";
import { peekView, putView } from "../../view-cache";
import { createBankAccount } from "../accounting/create-bank-account";
import { bankingSummary } from "../ingest/summary";
import { type StripeApp, useStripeApp } from "../stripe/app";
import { stripeBankGroup } from "../stripe/bank-group";
import { banksWords as words } from "./words";

/** The book's side of the page: the reads and writes of the application. A write is kept in the browser until the service has answered it, so that a reply that is lost can be resumed. */
function bookCalls(client: BrowserApplicationClient): BookCalls {
  return {
    status: (fresh) => client.read("banks.status", {}, fresh ? { fresh: true } : {}),
    chart: async () => (await client.read("accounts.list", {})).accounts,
    book: (input) => client.write("banks.book", input, `banks:book:${input.account}`),
    unbook: (account) => client.write("banks.unbook", { account }, `banks:unbook:${account}`),
    // The account the bank names is made the normal way (a prepared plan, its commit, its tags) before the booking.
    createAccount: async (input) => {
      const made = await createBankAccount(
        client,
        await client.read("accounts.list", {}),
        input,
        `banks:create:${input.account}`,
      );
      return { id: made.account.id, warnings: made.warnings };
    },
  };
}

/** Bank accounts: which bank accounts feed the books, and the two ways to bring transactions in. A bank that is
 * connected asks nothing it need not: an account the books hold nothing like is added to them, one connected again
 * carries on where it was, and a copy of one that is already connected is dropped (the controller's `settle`). Where
 * the books already hold an account it could be, the person comes back from the bank's window to one review of
 * every such account, each with the evidence's answer chosen and the first day it starts; Later leaves the question
 * on its row. The look and the rules are docs/reference/design-language.md. It exists only where the service can
 * connect a bank; a page opened by its address elsewhere says so. */
export function BanksPage() {
  const account = currentAccount();
  return (
    <section aria-labelledby="banks-title">
      <Show
        when={account}
        fallback={
          <>
            <PageHeader titleId="banks-title" title={bankWords.title} />
            <Notice title={words.notHere} tone="info">
              <p>{words.notHereBody}</p>
            </Notice>
          </>
        }
      >
        {(present) => {
          const client = new BrowserApplicationClient(window.localStorage);
          const cached = peekView<BanksView>("settings:banks");
          // Made once: the page talks to the one controller it listens to.
          const controller = new BanksController({
            control: present(),
            book: bookCalls(client),
            go: (path) => window.location.assign(path),
            ...(cached ? { initial: cached } : {}),
          });
          return <BanksBody controller={controller} client={client} account={present()} />;
        }}
      </Show>
    </section>
  );
}

function BanksBody(props: {
  readonly controller: Controller;
  readonly client: BrowserApplicationClient;
  readonly account: Account;
}) {
  const [state, setState] = createSignal<BanksState>(props.controller.state);
  // Connected Stripe is listed with the banks: the connection is read here as Settings, Stripe reads it, so that its
  // block says when it was read and can be synced as a bank is.
  const banking = bankingSummary();
  const stripeApp: StripeApp | null = capabilities().stripeApp
    ? useStripeApp({
        account: props.account,
        link: () => {
          const linked = banking.stripe()?.status.link;
          return linked
            ? { accountId: linked.accountId, livemode: linked.livemode, since: linked.since }
            : null;
        },
        onChanged: () => {
          // A reading booked payouts behind the page's own requests: what the page holds is let go and read again.
          forgetHeld();
          void banking.reload();
        },
      })
    : null;
  const unsubscribe = props.controller.subscribe((next) => {
    setState(next);
    if (next.step === "ready") {
      const { error: _error, notice: _notice, ...clean } = next.view;
      putView("settings:banks", clean);
    }
  });
  onCleanup(unsubscribe);
  // Back from the bank's window (`?connected`): the review of what it brought opens once the page is read.
  const [reviewing, setReviewing] = createSignal(false);
  // The page is read, and then whatever was just connected and needs no answer is put in the books.
  onMount(() => {
    const url = new URL(window.location.href);
    const back = url.searchParams.has("connected");
    if (back) {
      url.searchParams.delete("connected");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
    void props.controller
      .load()
      .then(() => props.controller.settle())
      .then(() => setReviewing(back));
  });
  const view = createMemo<BanksView | null>(() => {
    const current = state();
    return current.step === "ready" ? current.view : null;
  });
  const problem = () => {
    const current = state();
    return current.step === "problem" ? current.message : null;
  };

  // An account that is booked and has had nothing yet is waiting for the bank's first answer: look again every few seconds.
  createEffect(() => {
    const waiting = view()?.rows.some(
      (row) => row.state === "active" && row.booking !== null && row.lastReceivedAt === null,
    );
    if (!waiting) return;
    const timer = setTimeout(() => void props.controller.refresh(), 4000);
    onCleanup(() => clearTimeout(timer));
  });

  return (
    <>
      <Show when={state().step === "loading"}>
        <PageHeader titleId="banks-title" title={bankWords.title} />
        <PageSkeleton shape="table" label={words.loading} />
      </Show>
      <Show when={problem()}>
        {(message) => (
          <>
            <PageHeader titleId="banks-title" title={bankWords.title} />
            <Notice title={words.failed} tone="problem" role="alert">
              <p>{message()}</p>
              <Button
                variant="secondary"
                label={words.retry}
                onClick={() => void props.controller.load()}
              />
            </Notice>
          </>
        )}
      </Show>
      <Show when={view()}>
        {(ready) => (
          <Ready
            view={ready}
            controller={props.controller}
            client={props.client}
            stripeApp={stripeApp}
            reviewing={reviewing()}
            onReviewed={() => setReviewing(false)}
          />
        )}
      </Show>
    </>
  );
}

/** What a connected account can go into: a new account named as the bank names it, then each account in the books it
 * could be. */
function choicesFor(row: BankRow): { value: string; label: string }[] {
  return [{ value: NEW_ACCOUNT, label: bankWords.newAccount(row.newAccount.name) }, ...row.options];
}

/** The answers to "which account in your books is this?": where it can go, and, for a person who may stop the
 * connection, not at all. */
function answersFor(row: BankRow): { value: string; label: string }[] {
  return [
    ...choicesFor(row),
    ...(row.canDisconnect ? [{ value: SKIP, label: bankWords.skip }] : []),
  ];
}

/** A word under an answer: the day it starts (the book's, for the account it suggests), or what skipping does. */
function hintFor(row: BankRow, value: string): string | null {
  if (value === SKIP) return words.skipHint;
  if (value !== "" && value === row.suggested && row.startsOn !== null)
    return words.from(formatDate(row.startsOn));
  return null;
}

/** What is wrong with a working account: how its last reading went, else what the books say is missing from it. One
 * that waits for its place in the books asks its own question, so its sentence is not said twice. */
function problemOf(row: BankRow): string | null {
  if (row.problem !== null) return row.problem;
  return row.booking !== null && row.attention !== null ? formatFiguresInText(row.attention) : null;
}

/** The accounts that wait for a person to say where they go: the ones the books already hold an account like. */
function asked(view: BanksView): BankRow[] {
  return view.rows.filter(
    (row) =>
      row.canBook &&
      !row.carryOn &&
      !row.standby &&
      (row.candidates.length > 0 || row.suggested !== ""),
  );
}

/** The rows of one bank as the page draws them. */
function groupsOf(
  view: BanksView,
  tiles: ReturnType<ReturnType<typeof bankingSummary>["tiles"]>,
  act: {
    readonly answer: (row: BankRow, choice: string) => void;
    readonly change: (row: BankRow) => void;
    readonly disconnect: (row: BankRow) => void;
    readonly reconnect: () => void;
    readonly sync: () => void;
    readonly syncing: boolean;
  },
): BankGroup[] {
  const byBank = new Map<string, BankRow[]>();
  for (const row of view.rows)
    byBank.set(row.institution, [...(byBank.get(row.institution) ?? []), row]);
  return [...byBank].map(([institution, rows]) => {
    const stopped = rows.find((row) => row.state === "inactive");
    const last = rows
      .flatMap((row) => [row.syncedAt, row.lastReceivedAt])
      .filter((at): at is string => at !== null)
      .sort()
      .at(-1);
    // The same bank account connected again while its earlier connection still works is shown once: as that one.
    const accounts: BankAccountLine[] = rows
      .filter((row) => !row.standby)
      .map((row) => {
        const tile = tiles.find((item) => item.accountId === row.ledgerAccountId);
        return {
          id: row.id,
          name: row.name,
          ending: row.ending,
          ...(row.state === "disconnected"
            ? { note: bankWords.disconnected }
            : row.state === "active" && problemOf(row) !== null
              ? { problem: problemOf(row) as string }
              : {}),
          ledger:
            row.booking && row.ledgerAccountId
              ? {
                  label: tile?.name ?? row.booking.account,
                  href: `/ledger?accountId=${encodeURIComponent(row.ledgerAccountId)}`,
                }
              : null,
          review:
            row.ledgerAccountId && tile
              ? {
                  count: tile.toReview,
                  href: `/inbox?account=${encodeURIComponent(row.ledgerAccountId)}`,
                }
              : null,
          balance: tile?.bookBalance ?? null,
          // What the bank says it holds now, under the books' figure, only when the two differ: as the Home tiles say it.
          reported:
            tile &&
            (tile.statementSource ?? "feed") === "feed" &&
            tile.statementBalance !== undefined &&
            tile.statementBalance !== tile.bookBalance
              ? {
                  label: tile.kind === "card" ? bankWords.cardSays : bankWords.bankSays,
                  amount: tile.statementBalance,
                }
              : null,
          ...(row.canBook && !row.carryOn && (row.candidates.length > 0 || row.suggested !== "")
            ? {
                choose: {
                  options: answersFor(row),
                  suggested: row.suggested,
                  hint: (value: string) => hintFor(row, value),
                  onSave: (value: string) => act.answer(row, value),
                },
              }
            : {}),
          actions: [
            ...(row.canUnbook
              ? [{ id: "change", label: bankWords.actions.change, onSelect: () => act.change(row) }]
              : []),
            ...(row.canDisconnect
              ? [
                  {
                    id: "disconnect",
                    label: bankWords.actions.disconnect,
                    onSelect: () => act.disconnect(row),
                  },
                ]
              : []),
          ],
        };
      });
    const canSync =
      (view.role === "owner" || view.role === "admin") &&
      rows.some((row) => row.state === "active" && row.booking !== null);
    return {
      institution,
      dateline: last
        ? (stopped ? bankWords.lastUpdated : bankWords.updated)(formatInstant(last))
        : rows.some((row) => row.booking !== null && row.state === "active") &&
            // Waiting is said only while nothing has come in for any of its accounts, by any way.
            !accounts.some((account) => (account.review?.count ?? 0) > 0) &&
            !rows.some(
              (row) =>
                tiles.find((item) => item.accountId === row.ledgerAccountId)?.imported === true,
            )
          ? bankWords.waiting
          : null,
      ...(canSync ? { onSync: act.sync, syncing: act.syncing } : {}),
      // Only an owner can sign in to the bank again: anyone else is told so in grey, and nothing turns orange for them.
      ...(stopped?.canReconnect
        ? {
            attention: {
              text: bankWords.signInAgain,
              action: { label: bankWords.signIn(institution), onSelect: act.reconnect },
            },
          }
        : stopped
          ? { note: bankWords.ownerSignIn(institution) }
          : {}),
      accounts,
    };
  });
}

function Ready(props: {
  readonly view: Accessor<BanksView>;
  readonly controller: Controller;
  readonly client: BrowserApplicationClient;
  /** Stripe connected with the button, where the service offers it. */
  readonly stripeApp: StripeApp | null;
  /** The person is back from the bank's window: show the review of what it brought. */
  readonly reviewing: boolean;
  readonly onReviewed: () => void;
}) {
  const view = props.view;
  const goTo = useGoTo();
  const [busy, setBusy] = createSignal(false);
  const [syncing, setSyncing] = createSignal(false);
  const [asking, setAsking] = createSignal<BankRow | null>(null);
  const [changing, setChanging] = createSignal<BankRow | null>(null);
  const [choice, setChoice] = createSignal("");
  const [startOn, setStartOn] = createSignal("");
  const banking = bankingSummary();
  onMount(() => void banking.reload(30_000));
  const book = createLoader(() => props.client.read("book.get", {}), {
    peek: () => props.client.peek("book.get", {}),
  });
  const currency = () => book.value()?.setup?.currency ?? "USD";

  async function act(work: () => Promise<unknown>) {
    if (busy()) return;
    setBusy(true);
    try {
      await work();
      await banking.reload(0);
    } finally {
      setBusy(false);
    }
  }
  // Connected Stripe, last, drawn as a bank is.
  const stripe = createMemo(() => {
    const read = banking.stripe();
    const app = props.stripeApp?.ready() ?? null;
    return stripeBankGroup({
      status: read?.status ?? null,
      tile: banking.tiles().find((tile) => tile.kind === "stripe"),
      ledger: read?.ledger ? { id: read.ledger.id, label: read.ledger.name } : null,
      app: props.stripeApp ? (app?.view ?? null) : undefined,
      canAct: view().role === "owner" || view().role === "admin",
      onSync: () => props.stripeApp?.readNow(),
      syncing: app?.busy === "readNow" || app?.view.reading === true,
      when: formatInstant,
      go: goTo,
    });
  });
  const groups = createMemo(() =>
    groupsOf(view(), banking.tiles(), {
      answer: (row, chosen) =>
        void act(() => props.controller.save([{ account: row.id, choice: chosen }])),
      change: (row) => {
        setChoice(row.ledgerAccountId ?? "");
        setStartOn(row.booking?.startOn ?? "");
        setChanging(row);
      },
      disconnect: (row) => setAsking(row),
      reconnect: () => props.controller.connect(),
      sync: () => {
        if (busy()) return;
        setSyncing(true);
        void act(() => props.controller.readNow()).finally(() => setSyncing(false));
      },
      syncing: syncing(),
    }).concat(stripe() ?? []),
  );
  const changeItems = choicesFor;
  // The review shows the accounts as they were when it opened: the page reading itself again every few seconds does not
  // redraw the lists under the person's hand.
  const review = createMemo(() => (props.reviewing ? untrack(() => asked(view())) : []));

  return (
    <>
      <Show when={view().error}>
        {(message) => <Notice title={message()} tone="problem" role="alert" />}
      </Show>
      <Show when={!view().error && view().notice}>
        {(message) => <Notice title={message()} tone="calm" role="status" />}
      </Show>
      <Show when={view().notes.length > 0}>
        <Notice title={words.notes} tone="info">
          <For each={view().notes}>{(note) => <p>{formatFiguresInText(note)}</p>}</For>
        </Notice>
      </Show>

      <BankAccounts
        titleId="banks-title"
        groups={groups()}
        currency={currency()}
        busy={busy()}
        emptyText={view().role === "owner" && !view().canConnect ? words.unavailable : undefined}
        onConnect={
          view().canConnect && !view().atLimit ? () => props.controller.connect() : undefined
        }
        onImport={() => goTo("/import")}
        renderLink={(href, children, label) => (
          <AppLink href={href} {...(label ? { "aria-label": label } : {})}>
            {children}
          </AppLink>
        )}
      />
      <Show when={view().canConnect && view().atLimit}>
        <p>{words.atLimit(view().limit ?? 0)}</p>
      </Show>

      <Show when={view().heldCount > 0}>
        <Notice title={words.heldTitle} tone="info">
          <p>{words.heldBody}</p>
          <ul class="banks-held">
            <For each={view().held}>
              {(item) => (
                <li>
                  <Show when={item.postedOn}>
                    {(on) => (
                      <>
                        <DateValue value={on()} />
                        {": "}
                      </>
                    )}
                  </Show>
                  {item.reason}
                </li>
              )}
            </For>
          </ul>
        </Notice>
      </Show>

      <Show when={review().length > 0 ? review() : null}>
        {(rows) => (
          <ConnectedReview
            accounts={rows().map((row) => ({
              id: row.id,
              institution: row.institution,
              name: row.name,
              ending: row.ending,
              options: answersFor(row),
              suggested: row.suggested,
              hint: (value: string) => hintFor(row, value),
            }))}
            busy={busy()}
            onLater={props.onReviewed}
            onSave={(choices) =>
              void act(async () => {
                await props.controller.save(choices);
                props.onReviewed();
              })
            }
          />
        )}
      </Show>

      <Show when={changing()}>
        {(row) => (
          <Dialog
            open={true}
            title={bankWords.change.title(`${row().institution} ${row().name}`)}
            onOpenChange={(open) => {
              if (!open) setChanging(null);
            }}
            footer={
              <>
                <DialogClose {...buttonAttrs({ variant: "secondary" })}>
                  {bankWords.change.cancel}
                </DialogClose>
                <Button
                  label={bankWords.change.save}
                  pending={busy()}
                  disabled={choice() === ""}
                  onClick={() =>
                    void act(async () => {
                      await props.controller.change(row().id, choice(), startOn());
                      setChanging(null);
                    })
                  }
                />
              </>
            }
          >
            <div class="banks-change">
              <SelectField
                label={bankWords.change.account}
                items={changeItems(row())}
                value={choice()}
                onChange={setChoice}
              />
              <DateField label={bankWords.change.from} value={startOn()} onChange={setStartOn} />
            </div>
          </Dialog>
        )}
      </Show>

      <Show when={asking()}>
        {(row) => (
          <Dialog
            open={true}
            role="alertdialog"
            title={words.disconnectTitle(`${row().institution} ${row().name}`)}
            description={words.disconnectBody}
            onOpenChange={(open) => {
              if (!open) setAsking(null);
            }}
            footer={
              <>
                <DialogClose {...buttonAttrs({ variant: "secondary" })}>{words.keep}</DialogClose>
                <Button
                  variant="danger"
                  label={words.disconnect}
                  pending={busy()}
                  onClick={() =>
                    void act(async () => {
                      await props.controller.disconnect(row().id);
                      setAsking(null);
                    })
                  }
                />
              </>
            }
          />
        )}
      </Show>
    </>
  );
}
