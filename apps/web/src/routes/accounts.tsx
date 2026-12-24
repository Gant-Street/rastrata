import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import { sumMoney } from "@rastrata/application/money";
import {
  type AccountView,
  BankRows,
  type BankTileData,
  bankReconcileId,
  Button,
  buttonAttrs,
  ChartGroups,
  type ChartTabId,
  chartCsv,
  chartGroupOf,
  chartMessages,
  chartWords,
  groupAccounts,
  ListSearch,
  Loading,
  Notice,
  PageHeader,
  searchAccounts,
  useToast,
} from "@rastrata/ui";
import { useRouter } from "@tanstack/solid-router";
import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js";
import { AppLink } from "../app-link";
import { ApplicationRequestError, BrowserApplicationClient } from "../application-client";
import { capabilities } from "../capabilities";
import { saveCsvFile } from "../download";
import { createLoader } from "../loader";
import { safeLocalStorage } from "../storage";
import { createAccountEditing } from "./accounting/account-editing";
import { loadTaxLines, peekTaxLines } from "./accounting/tax-lines";
import { bankingSummary, bankTileLinks, connectBankPath } from "./ingest/summary";
import { hasRetainedStart, StartReconciliation } from "./reconcile/start";

type AccountList = ApplicationOutputs["accounts.list"];

const NEW_BUTTON_ID = "new-account";
const TAB_KEY = "rastrata:accounts:tab";
const VALID_TABS: ReadonlySet<string> = new Set([
  "all",
  "asset",
  "liability",
  "equity",
  "income",
  "expense",
  "closed",
]);

/** The Chart of accounts tab chosen during this visit: coming back from an account's register
 * returns to the same tab. Defaults to "all" so every open account is immediately visible. */
function readTab(): ChartTabId {
  try {
    const kept = window.sessionStorage.getItem(TAB_KEY) ?? "";
    return VALID_TABS.has(kept) ? (kept as ChartTabId) : "all";
  } catch {
    return "all";
  }
}

function writeTab(tab: ChartTabId): void {
  try {
    window.sessionStorage.setItem(TAB_KEY, tab);
  } catch {
    // Defaults to "all" on next visit.
  }
}

const client = new BrowserApplicationClient(safeLocalStorage());

/** The chart, or null when no book has been set up yet. */
async function loadAccounts(): Promise<AccountList | null> {
  try {
    return await client.read("accounts.list", {});
  } catch (cause) {
    if (cause instanceof ApplicationRequestError && cause.code === "book_not_configured")
      return null;
    throw cause;
  }
}

/** Accounts: the bank and card accounts first (what the bank says, the balance, Reconcile on the row), then
 * the Chart of accounts folded by kind, each kind with what it adds up to. An open kind lists the accounts
 * that hold something; a name opens the account, where it is edited. "New account" opens a drawer, and
 * "Connect a bank" goes where a bank is connected, where the service can. */
export function AccountsPage() {
  const w = chartWords;
  const toast = useToast();
  const router = useRouter();
  // Every read is held in plain signals (see loader.ts), seeded synchronously from `held` when in
  // memory so returning to Accounts paints whole on Frame 0 with zero blank flash, and reading again
  // after a save never suspends the page or drops focus.
  const chart = createLoader(loadAccounts, { peek: () => client.peek("accounts.list", {}) });
  const taxLines = createLoader(() => loadTaxLines(client), { peek: () => peekTaxLines(client) });
  const calendar = createLoader(() => client.read("periods.list", {}), {
    peek: () => client.peek("periods.list", {}),
  });
  const [query, setQuery] = createSignal("");
  const [appliedQuery, setAppliedQuery] = createSignal("");
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(searchTimer));
  const onQueryInput = (value: string) => {
    setQuery(value);
    clearTimeout(searchTimer);
    // Keep small charts instant while debouncing very large charts (> 200 accounts) so typing stays smooth.
    if (views().length <= 200 || value === "") {
      setAppliedQuery(value);
    } else {
      searchTimer = setTimeout(() => setAppliedQuery(value), 80);
    }
  };
  let searchBox: HTMLInputElement | undefined;
  // The bank, card and Stripe accounts come from the summary the whole application shares.
  const banking = bankingSummary();
  onMount(() => void banking.reload(30_000));
  // Stripe is a row once the book has Stripe in it (the summary's `stripeTile`), or, with Connect Stripe, once the
  // book says Stripe payouts come into a bank account here (`inbox.summary`'s connectStripe). A business with no
  // Stripe, or one that said Not now, is not shown one.
  const bankRows = createMemo((): readonly BankTileData[] => {
    const tiles = banking.tiles();
    if (
      !capabilities().stripeApp ||
      banking.connectStripe() === null ||
      tiles.some((tile) => tile.kind === "stripe")
    )
      return tiles;
    return [
      ...tiles,
      {
        accountId: "",
        code: "",
        name: "Stripe",
        kind: "stripe",
        bookBalance: null,
        toReview: 0,
        imported: false,
        connection: { kind: "stripe", state: "not_connected" },
      },
    ];
  });
  // Reconcile opens its small form over the page; a start whose reply was lost is offered again.
  const [reconciling, setReconciling] = createSignal<{ open: boolean; account: string }>({
    open: hasRetainedStart(),
    account: "",
  });
  // Adding an account, and what is said about a change to one that is waiting or was just saved, is
  // shared with an account's own page, where an account is edited.
  const editing = createAccountEditing({
    client,
    chart: chart.value,
    reload: () => Promise.all([chart.reload(), banking.reload(0)]).then(() => undefined),
    taxLines: taxLines.value,
    periods: calendar.value,
    newButtonId: NEW_BUTTON_ID,
    created: (account) => {
      const kind = chartGroupOf(account.role);
      if (tab() !== "all" && tab() !== kind) selectTab(kind);
    },
  });
  const { views, taxLineText, drawers } = editing;
  const searching = () => appliedQuery().trim() !== "";
  const groups = createMemo(() =>
    groupAccounts(searchAccounts(views(), appliedQuery(), taxLineText)),
  );
  const [tab, setTab] = createSignal<ChartTabId>(readTab());
  const selectTab = (next: ChartTabId) => {
    setTab(next);
    writeTab(next);
  };

  const registerHref = (account: AccountView) =>
    `/ledger?accountId=${encodeURIComponent(account.id)}`;

  const exportChart = () => {
    const accounts = chart.value()?.accounts;
    if (!accounts) return;
    const codes = new Map(accounts.map((account) => [account.id, account.code]));
    const file = chartCsv(
      accounts.map((account) => ({
        code: account.code,
        name: account.name,
        role: account.role,
        parentCode: account.parentId ? (codes.get(account.parentId) ?? account.parentId) : null,
        openedOn: account.openedOn,
        closedOn: account.closedOn,
        balance: account.balance,
        tags: account.tags,
      })),
    );
    saveCsvFile(file.filename, file.mediaType, file.content);
    toast.show({ message: w.exportedCsv(file.filename) });
  };

  // "/" jumps to the search box, as it does in the Transactions list; never while typing or in a dialog.
  onMount(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
      if (!editing.idle()) return;
      event.preventDefault();
      searchBox?.focus();
    };
    document.addEventListener("keydown", onKey);
    onCleanup(() => document.removeEventListener("keydown", onKey));
  });

  // The addresses "+ New" and Search send people to: `?new=1` opens the new-account drawer, `?account=<id>`
  // opens that account's transactions. The query is taken out of the address as it is used.
  const [wantNew, setWantNew] = createSignal(false);
  onMount(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("new") === "1") {
      const url = new URL(window.location.href);
      url.searchParams.delete("new");
      window.history.replaceState(window.history.state, "", url);
      setWantNew(true);
    }
    const account = query.get("account");
    if (account) router.history.replace(`/ledger?accountId=${encodeURIComponent(account)}`);
  });
  createEffect(() => {
    if (!wantNew()) return;
    if (chart.value()) {
      setWantNew(false);
      drawers.openNew(NEW_BUTTON_ID);
    } else if (chart.error() !== undefined || chart.value() === null) {
      setWantNew(false);
    }
  });

  return (
    <section class="app-accounts rt-acct-page" aria-labelledby="accounts-title">
      <PageHeader
        titleId="accounts-title"
        title={w.title}
        actions={
          <>
            <Button
              id={NEW_BUTTON_ID}
              variant={connectBankPath() === null ? "primary" : "secondary"}
              label={w.newAccount}
              disabled={chart.value() === undefined}
              onClick={() => drawers.openNew(NEW_BUTTON_ID)}
            />
            <Show when={connectBankPath()}>
              {(href) => (
                <AppLink {...buttonAttrs({ variant: "primary" })} href={href()}>
                  {w.connectBank}
                </AppLink>
              )}
            </Show>
          </>
        }
      />
      <editing.Notices />
      <Loading
        ready={chart.value() !== undefined || chart.error() !== undefined}
        shape="table"
        label={w.loading}
      >
        <Show
          when={chart.error() === undefined}
          fallback={
            <Notice title={w.failedTitle} tone="problem" role="alert">
              <p>{w.failedBody}</p>
              <Button variant="secondary" label={w.retry} onClick={() => void chart.reload()} />
            </Notice>
          }
        >
          <Show
            when={chart.value()}
            fallback={
              <Notice title={w.noBookTitle}>
                <p>{w.noBookBody}</p>
              </Notice>
            }
          >
            <Show when={banking.state() !== "ready" || bankRows().length > 0}>
              <section
                class="rt-sheet rt-accounts-section"
                data-tone={
                  bankRows().some((tile) => tile.connection?.state === "attention")
                    ? "attention"
                    : undefined
                }
                aria-labelledby="accounts-bank-title"
              >
                <div class="rt-accounts-section-head">
                  <h2 id="accounts-bank-title" class="rt-accounts-section-title">
                    {w.bankAndCards}
                  </h2>
                </div>
                <BankRows
                  label={w.bankAndCards}
                  tiles={bankRows()}
                  state={banking.state()}
                  stale={banking.stale()}
                  links={bankTileLinks}
                  onReconcile={(tile: BankTileData) =>
                    setReconciling({ open: true, account: tile.accountId })
                  }
                  onRetry={() => void banking.reload()}
                />
              </section>
            </Show>
            <section class="rt-sheet rt-accounts-section" aria-labelledby="accounts-chart-title">
              <div class="rt-accounts-section-head">
                <h2 id="accounts-chart-title" class="rt-accounts-section-title">
                  {w.chart}
                </h2>
                <div class="rt-accounts-section-tools">
                  <ListSearch
                    label={chartMessages.accounts.search}
                    placeholder={chartMessages.accounts.search}
                    hint={chartMessages.accounts.searchHint}
                    keyshortcuts="/"
                    value={query()}
                    onInput={onQueryInput}
                    inputRef={(element) => {
                      searchBox = element;
                    }}
                  />
                  <Button variant="secondary" size="sm" label={w.exportCsv} onClick={exportChart} />
                </div>
              </div>
              <Show
                when={groups().length > 0}
                fallback={
                  <Notice title={w.empty.title} role="status">
                    <p>{w.empty.body}</p>
                  </Notice>
                }
              >
                <ChartGroups
                  groups={groups()}
                  total={(group) => sumMoney(group.accounts.map((account) => account.balance))}
                  tab={tab()}
                  onTabChange={selectTab}
                  searching={searching()}
                  accountHref={registerHref}
                />
              </Show>
            </section>
          </Show>
        </Show>
      </Loading>
      <StartReconciliation
        open={reconciling().open}
        account={reconciling().account || undefined}
        onClose={() => {
          const account = reconciling().account;
          setReconciling({ open: false, account: "" });
          if (account) document.getElementById(bankReconcileId(account))?.focus();
        }}
      />
      <editing.Dialogs />
    </section>
  );
}
