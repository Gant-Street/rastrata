import type { ApplicationInputs } from "@rastrata/application/client-contracts";
import {
  AccountRegister,
  type AccountRegisterRow,
  Button,
  buttonAttrs,
  catchallWords,
  chartMessages,
  chartWords,
  DateRangeField,
  type DateRangeValue,
  defaultRange,
  DetailsList,
  formatCount,
  formatDate,
  formatDateRange,
  formatMoney,
  formatTaxLineId,
  isUsableRange,
  isWatchKey,
  isZeroMoney,
  kindOfAccount,
  listAccountLabel,
  localToday,
  normalBalance,
  Notice,
  PageHeader,
  PageSkeleton,
  presetOf,
  ReconcileHistory,
  type ReconciliationRow,
  ReportBusy,
  RowMenu,
  type RowAction,
  Tabs,
  type TransactionDrawerPreview,
  useToast,
} from "@rastrata/ui";
import { createEffect, createMemo, createSignal, type JSX, onMount, Show } from "solid-js";
import { AppLink, useGoTo } from "../app-link";
import { BrowserApplicationClient } from "../application-client";
import { clear as clearHeld } from "../held";
import { createKeyedLoader, createLoader } from "../loader";
import { openedForDisplay } from "./account-opened";
import { createAccountEditing } from "./accounting/account-editing";
import { AppTransactionDrawer } from "./accounting/transaction-drawer";
import { loadTaxLines, peekTaxLines, taxLineNames } from "./accounting/tax-lines";
import { watchOffered } from "./accounting/watch";
import { bankingSummary } from "./ingest/summary";
import { StartReconciliation } from "./reconcile/start";
import { Failure } from "./reports/failure";

const RECONCILE_ID = "account-reconcile";
const EDIT_ID = "account-edit";
const REOPEN_ID = "account-reopen";
const MORE_ID = "account-more";

/** The page's own words: the names of its three views, and the menu of what changes the account. */
const views = {
  label: "Account",
  transactions: "Transactions",
  reconciliations: "Reconciliations",
  details: "Details",
  more: (name: string) => `More actions for ${name}`,
  exportCsv: "Export CSV",
} as const;

/** Where the way back may lead, and what it says: only the Reports screen ("Back to report") or Tax time ("Back
 * to tax"), each as a path with a query. An address is data, so anything else (another site, a path that starts
 * with `//` or holds a backslash, whitespace or a fragment) is ignored. */
export const safeBack = (
  value: string | null,
): { readonly href: string; readonly label: string } | undefined => {
  if (value === null || value.includes("\\")) return undefined;
  if (/^\/reports(\?[^#\s]*)?$/.test(value)) return { href: value, label: "report" };
  if (/^\/tax(\?[^#\s]*)?$/.test(value)) return { href: value, label: "tax" };
  return undefined;
};

/** A day as the address carries it. */
const isDay = (value: string | null): value is string =>
  value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** A reversal's narration names the entry it reverses by the ledger's identifier; the sheet's first frame says
 * "Reversal:" as the register does, until the entry is read and names it by its number. */
const readableNarration = (narration: string): string =>
  narration.replace(/^Reversal of ([^\s:]+):/, "Reversal:");

/** Save text as a file through the browser, as UTF-8 with a byte order mark so a spreadsheet reads
 * accented names correctly. The service's file has none; this is only for the download. */
function saveFile(filename: string, mediaType: string, content: string): void {
  const blob = new Blob(["﻿", content], { type: mediaType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One account's page: its transactions with a running balance. It opens from two places. An account's name
 * on Accounts (or its tile on Home) leads here for the book as it stands, in a range the person chooses (this
 * fiscal year to date to start with): a bank or card account says what the books hold, what the bank says and
 * how many transactions wait, has Import a statement and Reconcile in its head, and reads its amounts as
 * Spent and Received. What changes the account is in its head too: Edit, and a menu with the same lines as a
 * file, its tags and watching it at month end. The page has three views: the transactions, the account's
 * reconciliations (an account that holds or owes money) and its details (code, type, tax line, cash flow,
 * when it opened). Every balance is in the account's normal sign. An amount on a report leads here with the
 * report's own
 * dates and population, so the lines add up to the figure that was clicked: the range is fixed to the
 * report's, the way back is the report, and what the lines were read from is under Report details at the
 * foot. If the book moved since the report was read, the service says so and the page offers the report
 * again. */
export function LedgerPage() {
  const w = chartWords.register;
  const toast = useToast();
  const source = new URLSearchParams(window.location.search);
  const accountId = source.get("accountId") ?? "";
  const pinnedPopulation = source.get("population") ?? "";
  const pinnedAsOf = source.get("asOf") ?? "";
  const reportFrom = source.get("reportFrom") ?? "";
  const revision = source.get("revision") ?? "";
  const back = safeBack(source.get("back"));
  const goTo = useGoTo();
  const client = new BrowserApplicationClient(window.localStorage);
  const pinned = pinnedPopulation !== "" && pinnedAsOf !== "";

  // Without an account there is nothing to read: the page only says where to choose one.
  const calendar = createLoader(
    async () => (accountId ? client.read("periods.list", {}) : undefined),
    { peek: () => (accountId ? client.peek("periods.list", {}) : undefined) },
  );
  const chart = createLoader(
    async () => (accountId ? client.read("accounts.list", {}) : undefined),
    { peek: () => (accountId ? client.peek("accounts.list", {}) : undefined) },
  );
  const fiscal = () => {
    const list = calendar.value();
    return list
      ? {
          years: list.calendar.fiscalYears.map(({ startsOn, endsOn }) => ({ startsOn, endsOn })),
          today: localToday(),
        }
      : undefined;
  };
  // A register opened from an address with a range (a reload, Back, a shared link) opens on that range.
  const addressFrom = source.get("from");
  const addressTo = source.get("to");
  const addressRange =
    isDay(addressFrom) && isDay(addressTo) && addressFrom <= addressTo
      ? { from: addressFrom, to: addressTo }
      : undefined;
  const [chosen, setChosen] = createSignal<DateRangeValue | undefined>(
    pinned
      ? {
          preset: "custom",
          from: source.get("from") ?? "",
          to: source.get("to") ?? pinnedAsOf,
        }
      : addressRange
        ? { preset: "custom", ...addressRange }
        : undefined,
  );
  /** The range is still the one the address named, not one chosen on the page since. */
  const [fromAddress, setFromAddress] = createSignal(!pinned && addressRange !== undefined);
  const range = (): DateRangeValue | undefined => {
    const own = chosen();
    const book = fiscal();
    // A range read from the address says which period it is once the calendar is known.
    if (own && fromAddress() && book) return { ...own, preset: presetOf(own, book) };
    if (own) return own;
    return book ? defaultRange(book) : undefined;
  };
  // The address follows a range the person chose, so a reload, Back or a shared link opens it again. A report's
  // lines keep the report's address as it is.
  createEffect(() => {
    const own = chosen();
    if (pinned || !own || own.preset === "all") return;
    if (window.location.pathname !== "/ledger") return;
    const query = new URLSearchParams(window.location.search);
    if (query.get("from") === own.from && query.get("to") === own.to) return;
    query.set("from", own.from);
    query.set("to", own.to);
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}?${query.toString()}${window.location.hash}`,
    );
  });
  const usable = () => {
    const value = range();
    const book = fiscal();
    if (!value) return false;
    return pinned || (book !== undefined && isUsableRange(value, book));
  };
  const [page, setPage] = createSignal(1);
  // The population the first page was read under, so the next pages are the same book.
  const [held, setHeld] = createSignal("");
  const key = createMemo(() => {
    const value = range();
    if (!accountId || !value || !usable()) return undefined;
    return `${value.from}|${value.to}|${page()}`;
  });
  const activityInput = (): ApplicationInputs["activity.get"] | undefined => {
    const value = range();
    if (!accountId || !value) return undefined;
    const hash = pinned ? pinnedPopulation : page() > 1 ? held() : "";
    return {
      accountId,
      asOf: pinned ? pinnedAsOf : value.to,
      from: value.from,
      to: value.to,
      page: page(),
      ...(hash ? { populationHash: hash } : {}),
      ...(pinned && reportFrom ? { reportFrom } : {}),
      ...(pinned && revision ? { revision } : {}),
    };
  };
  // A loader, not a resource: turning the page keeps the table, the pager and the focus in place while the
  // next page is read.
  const activity = createKeyedLoader(
    key,
    async () => {
      const input = activityInput() as ApplicationInputs["activity.get"];
      const read = await client.read("activity.get", input);
      if (!pinned && page() === 1) setHeld(read.populationHash);
      return read;
    },
    {
      peek: () => {
        const input = activityInput();
        return input ? client.peek("activity.get", input) : undefined;
      },
    },
  );
  const changeRange = (next: DateRangeValue) => {
    setHeld("");
    setPage(1);
    setFromAddress(false);
    setChosen(next);
  };

  // A transaction opens in the sheet beside the register: the range, the page and the scroll stay as they are.
  const [opened, setOpened] = createSignal<{
    id: string;
    preview: TransactionDrawerPreview;
  } | null>(null);
  let trigger: HTMLElement | null = null;
  const openEntry = (journalId: string, line: AccountRegisterRow, element: HTMLElement | null) => {
    trigger = element;
    const amount = isZeroMoney(line.debit) ? line.credit : line.debit;
    setOpened({
      id: journalId,
      preview: {
        id: journalId,
        entryNumber: line.postingSequence,
        date: line.date,
        description: readableNarration(line.narration),
        ...(line.name ? { name: line.name } : {}),
        amount,
        currency: activity.value()?.currency,
      },
    });
  };
  /** The row that opened the sheet, or the same transaction's row drawn again after a read, or the title. */
  const sheetFocus = (): HTMLElement | null => {
    if (trigger?.isConnected) return trigger;
    const id = opened()?.id;
    const again = [...document.querySelectorAll<HTMLElement>("[data-entry-id]")].find(
      (element) => element.dataset.entryId === id,
    );
    return again ?? document.getElementById("ledger-title");
  };
  const entryHref = (journalId: string) => {
    if (!pinned) return `/journal/${encodeURIComponent(journalId)}`;
    const query = new URLSearchParams({ asOf: pinnedAsOf, population: pinnedPopulation });
    if (reportFrom) query.set("reportFrom", reportFrom);
    if (revision) query.set("revision", revision);
    return `/journal/${encodeURIComponent(journalId)}?${query.toString()}`;
  };
  const account = () => chart.value()?.accounts.find((item) => item.id === accountId);
  /** The account's name; opened from a report, its code and name as the row that was pressed says them. */
  const title = () => {
    const name = activity.value()?.account.name ?? account()?.name;
    if (!name) return w.back;
    const code = account()?.code;
    return pinned && code ? `${code} ${name}` : name;
  };
  /** What the account is, in the chart's words: a bank account, a card, or its type. An account Accounts lists
   * under banks and cards (it has a tile there) is one here too, whatever its tags say, so the two screens agree. */
  const kind = () => {
    const found = account();
    if (!found) return undefined;
    const listed = tile()?.kind;
    if (listed === "bank" || listed === "card") return listed;
    return kindOfAccount({
      role: found.role,
      tags: { cashFlowClass: found.tags?.cashFlowClass, kind: found.tags?.kind },
    });
  };
  const kindName = () => {
    const named = kind();
    return named ? (chartMessages.accounts.types[named] ?? named) : "";
  };
  /** A bank or card account: its amounts are money out and money in, and it is reconciled and imported into. */
  const isMoney = () => kind() === "bank" || kind() === "card";
  /** Any account that holds or owes money has reconciliations to show. */
  const balanceSheet = () => account()?.role === "asset" || account()?.role === "liability";
  // What the bank says and what waits come from the summary the whole application shares.
  const banking = bankingSummary();
  onMount(() => {
    if (accountId && !pinned) void banking.reload(30_000);
  });
  const tile = () =>
    banking.tiles().find((item) => item.kind !== "stripe" && item.accountId === accountId);
  /** Transactions waiting to be reviewed for this bank or card account. */
  const waiting = () => tile()?.toReview ?? 0;
  /** The line under a bank or card account's name: what the books hold and what the bank says when that is
   * another figure. When an open account has transactions waiting, the header carries the action button to
   * review them directly rather than repeating a passive count here. */
  const description = (): JSX.Element | undefined => {
    const found = account();
    if (pinned || !found || !isMoney()) return undefined;
    const isCard = kind() === "card";
    const shown = (value: string) => normalBalance(value, isCard ? "liability" : "asset");
    const bookDisplay = shown(found.balance);
    const cardOwed = isCard && !isZeroMoney(bookDisplay) && !bookDisplay.startsWith("-");
    const saidRaw = tile()?.statementBalance;
    const saidDisplay =
      saidRaw !== undefined && saidRaw !== found.balance ? shown(saidRaw) : undefined;
    const when = tile()?.statementAsOf;
    const pending = waiting();
    return (
      <span class="rt-bank-row-line">
        <span>
          {cardOwed ? w.owedInBooks(formatMoney(bookDisplay)) : w.inBooks(formatMoney(bookDisplay))}
        </span>
        <Show when={saidDisplay}>
          {(said) => (
            <span>
              {(isCard ? w.cardSays : w.bankSays)(
                formatMoney(said()),
                when ? formatDate(when) : null,
              )}
            </span>
          )}
        </Show>
        <Show when={pending > 0 && Boolean(found.closedOn)}>
          <span class="rt-bank-row-waiting">{w.toReview(formatCount(pending))}</span>
        </Show>
      </span>
    );
  };

  /** The view of the account: its transactions to start with. */
  type AccountView = "transactions" | "reconciliations" | "details";
  const [tab, setTab] = createSignal<AccountView>("transactions");

  // Reconcile opens its small form over the page.
  const [reconciling, setReconciling] = createSignal(false);
  const [historyPage, setHistoryPage] = createSignal(1);
  const reconciliations = createKeyedLoader(
    () =>
      accountId && !pinned && balanceSheet() && tab() === "reconciliations"
        ? historyPage()
        : undefined,
    (current) => client.read("reconcile.list", { accountId, page: current }),
    { peek: (current) => client.peek("reconcile.list", { accountId, page: current }) },
  );
  const historyRows = createMemo((): ReconciliationRow[] =>
    (reconciliations.value()?.items ?? []).map((item) => ({
      id: item.id,
      href: `/reconcile/${item.id}`,
      account: listAccountLabel(item.account.name, item.account.code),
      statementDate: item.statementDate,
      statementBalance: item.statementBalance,
      lineCount: item.lineCount,
      status: item.status,
      on: item.completedAt ?? item.createdAt,
    })),
  );

  const [wantTaxLines, setWantTaxLines] = createSignal(false);
  const taxLines = createKeyedLoader(
    () =>
      accountId && !pinned && (tab() === "details" || wantTaxLines()) ? "taxLines" : undefined,
    () => loadTaxLines(client),
    { peek: () => peekTaxLines(client) },
  );
  // Renaming or closing the account, watching it and editing its tags are done here, on its own page.
  const editing = createAccountEditing({
    client,
    chart: () => chart.value() ?? (chart.error() !== undefined ? null : undefined),
    reload: async () => {
      await chart.reload();
      await activity.reload();
    },
    taxLines: taxLines.value,
    periods: calendar.value,
  });
  /** The account as the editing dialogs take one. */
  const view = () => editing.views().find((item) => item.id === accountId);
  const details = () => {
    const found = account();
    if (!found) return [];
    const taxLine = found.tags?.taxLine;
    const cashFlow = found.tags?.cashFlowClass;
    return [
      { label: w.detailCode, value: found.code },
      { label: w.detailType, value: kindName() },
      ...(taxLine
        ? [
            {
              label: w.detailTaxLine,
              value: taxLineNames(taxLines.value()).get(taxLine) ?? formatTaxLineId(taxLine),
            },
          ]
        : []),
      ...(cashFlow
        ? [
            {
              label: w.detailCashFlow,
              value: chartMessages.accounts.classes[cashFlow] ?? cashFlow,
            },
          ]
        : []),
      {
        label: w.detailOpened,
        value: formatDate(openedForDisplay(found.openedOn, calendar.value()?.calendar.booksBegan)),
      },
      ...(found.closedOn ? [{ label: w.detailClosed, value: formatDate(found.closedOn) }] : []),
      ...(isWatchKey(found.tags?.roleKey)
        ? [{ label: w.detailMonthEnd, value: catchallWords.watch.note }]
        : []),
    ];
  };

  /** The menu in the head: the same lines as a file, the account's tax line or cash flow section, and watching it
   * at month end. Focus
   * comes back to the menu's button when what an item opened is closed. */
  const more = (): RowAction[] => {
    const current = view();
    const offer = current ? watchOffered(current) : undefined;
    return [
      {
        id: "export",
        label: exporting() ? w.exporting : views.exportCsv,
        onSelect: () => void exportFile(),
      },
      ...(current
        ? [
            {
              id: "tags",
              label: chartWords.tagsFor(current.role),
              onSelect: () => {
                setWantTaxLines(true);
                editing.editTags(current, MORE_ID);
              },
            },
          ]
        : []),
      ...(current && offer
        ? [
            {
              id: "watch",
              label:
                offer === "watch" ? catchallWords.watch.action : catchallWords.watch.stopAction,
              onSelect: () => editing.watchAccount(current, MORE_ID),
            },
          ]
        : []),
    ];
  };

  const [exporting, setExporting] = createSignal(false);
  const exportFile = async () => {
    const value = range();
    if (!value || exporting()) return;
    setExporting(true);
    try {
      const file = await client.read("reports.export", {
        statement: "general-ledger",
        asOf: pinned ? pinnedAsOf : value.to,
        from: value.from,
        accountId,
        ...(pinned && revision ? { revision } : {}),
      });
      saveFile(file.filename, file.mediaType, file.content);
      toast.show({ message: w.exported(file.filename) });
    } catch {
      // The app's own words: the service's sentence is never shown (ruling of 2026-11-28).
      toast.show({ message: w.exportFailed, tone: "problem" });
    } finally {
      setExporting(false);
    }
  };

  /** The transactions: the range (or the report's dates) and the register. */
  const transactionsView = (
    <div class="rt-account-transactions">
      <Show
        when={pinned}
        fallback={
          <Show when={fiscal()}>
            {(book) => (
              <div class="rt-register-range">
                <DateRangeField
                  compact
                  label={w.range}
                  value={range() as DateRangeValue}
                  calendar={book()}
                  onChange={changeRange}
                />
              </div>
            )}
          </Show>
        }
      >
        <p class="rt-hint">{formatDateRange(range()?.from ?? "", range()?.to ?? "")}</p>
      </Show>
      <Show
        when={activity.error() === undefined}
        fallback={
          <Failure
            error={activity.error()}
            retry={() => void activity.reload()}
            staleRetry={() => {
              // The server said the book moved on elsewhere: drop stale held answers so the report
              // or register reads the current book instead of showing cached figures.
              clearHeld();
              // A report's lines are the report's: when the book has moved on, the report is read again.
              if (pinned) goTo(back?.href ?? "/reports");
              // A register's pages are one book: read it again from the first page.
              else {
                setHeld("");
                setPage(1);
              }
            }}
          />
        }
      >
        <Show when={activity.value()} fallback={<PageSkeleton shape="table" label={w.loading} />}>
          {(data) => (
            <ReportBusy busy={activity.loading()}>
              <AccountRegister
                data={data()}
                entryHref={entryHref}
                onOpenEntry={openEntry}
                onPage={setPage}
                columns={isMoney() ? "money" : "ledger"}
                role={account()?.role}
              />
            </ReportBusy>
          )}
        </Show>
      </Show>
    </div>
  );
  /** The account's reconciliations, for an account that holds or owes money. */
  const reconciliationsView = (
    <div class="rt-account-view">
      <ReconcileHistory
        untitled
        rows={historyRows()}
        count={reconciliations.value()?.count ?? 0}
        page={historyPage()}
        pageSize={reconciliations.value()?.pageSize ?? 25}
        state={
          reconciliations.error() !== undefined
            ? "error"
            : reconciliations.value() === undefined
              ? "loading"
              : "ready"
        }
        busy={reconciliations.loading() && reconciliations.value() !== undefined}
        onPageChange={setHistoryPage}
        onRetry={() => void reconciliations.reload()}
      />
      {/* A bank or card account has Reconcile in the page's head; any other account that holds or owes
          money has it here. */}
      <Show when={!isMoney() && !account()?.closedOn}>
        <p class="rt-account-view-actions">
          <Button
            id={RECONCILE_ID}
            variant="secondary"
            size="sm"
            label={w.reconcile}
            onClick={() => setReconciling(true)}
          />
        </p>
      </Show>
    </div>
  );
  /** What the account is: its code, type, tax line, cash flow and when it opened. */
  const detailsView = (
    <div class="rt-sheet rt-account-details">
      <DetailsList items={details()} />
    </div>
  );
  const viewItems = createMemo(() => [
    { value: "transactions", label: views.transactions, content: transactionsView },
    ...(balanceSheet()
      ? [{ value: "reconciliations", label: views.reconciliations, content: reconciliationsView }]
      : []),
    { value: "details", label: views.details, content: detailsView },
  ]);

  return (
    <section class="app-activity rt-acct-page" aria-labelledby="ledger-title">
      <PageHeader
        titleId="ledger-title"
        title={title()}
        description={description()}
        {...(back ? { back } : {})}
        actions={
          <Show
            when={!pinned}
            fallback={
              // Opened from a report: the lines behind its figure, and the same lines as a file.
              <Show when={accountId && activity.value()}>
                <Button
                  variant="secondary"
                  label={exporting() ? w.exporting : w.export}
                  pending={exporting()}
                  onClick={() => void exportFile()}
                />
              </Show>
            }
          >
            <Show when={view()}>
              {(current) => (
                <>
                  <Show
                    when={!current().closedOn}
                    fallback={
                      <Button
                        id={REOPEN_ID}
                        variant="secondary"
                        label={chartWords.actions.reopen}
                        onClick={() => editing.reopenAccount(current(), REOPEN_ID)}
                      />
                    }
                  >
                    <Button
                      id={EDIT_ID}
                      variant="secondary"
                      label={chartWords.actions.edit}
                      onClick={() => editing.editAccount(current(), EDIT_ID)}
                    />
                  </Show>
                  <RowMenu id={MORE_ID} label={views.more(current().name)} actions={more()} />
                </>
              )}
            </Show>
            <Show when={isMoney() && !account()?.closedOn}>
              <AppLink
                {...buttonAttrs({ variant: "secondary" })}
                href={`/import?account=${encodeURIComponent(accountId)}`}
              >
                {w.importStatement}
              </AppLink>
              <Button
                id={RECONCILE_ID}
                variant={waiting() > 0 ? "secondary" : "primary"}
                label={w.reconcile}
                onClick={() => setReconciling(true)}
              />
              <Show when={waiting() > 0}>
                <AppLink
                  {...buttonAttrs({ variant: "primary" })}
                  href={`/inbox?account=${encodeURIComponent(accountId)}`}
                >
                  {w.reviewPending(waiting(), formatCount(waiting()))}
                </AppLink>
              </Show>
            </Show>
          </Show>
        }
      />
      <Show when={!pinned && accountId}>
        <editing.Notices />
      </Show>
      <Show
        when={accountId}
        fallback={
          <Notice title={w.chooseTitle}>
            <p>{w.chooseBody}</p>
            <AppLink href="/accounts">{w.chartLink}</AppLink>
          </Notice>
        }
      >
        {/* A report's lines are the page; the account's own page has its views. */}
        <Show when={!pinned} fallback={transactionsView}>
          <Tabs
            label={views.label}
            value={tab()}
            onChange={(value) => setTab(value as AccountView)}
            items={viewItems()}
          />
        </Show>
      </Show>
      <Show when={!pinned}>
        <editing.Dialogs />
      </Show>
      <AppTransactionDrawer
        client={client}
        journalId={opened()?.id ?? null}
        preview={opened()?.preview}
        revision={pinned && revision ? revision : undefined}
        returnFocus={sheetFocus}
        onClose={() => setOpened(null)}
        onChanged={async () => {
          // The register is read again where it is: the same range and page.
          await Promise.all([activity.reload(), ...(pinned ? [] : [chart.reload()])]);
        }}
      />
      <StartReconciliation
        open={reconciling()}
        account={accountId || undefined}
        onClose={() => {
          setReconciling(false);
          document.getElementById(RECONCILE_ID)?.focus();
        }}
      />
    </section>
  );
}
