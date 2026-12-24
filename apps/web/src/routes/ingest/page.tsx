import { InboxWorkspace, inboxWords, localToday, undoWords, useToast } from "@rastrata/ui";
import { createMemo, createSignal, onMount } from "solid-js";
import { AppLink } from "../../app-link";
import { acceptMode, bookSettingsNow } from "../../book-settings";
import { capabilities } from "../../capabilities";
import { createKeyedLoader, createLoader } from "../../loader";
import { createPickerNewAccount } from "../accounting/picker-new-account";
import { undoMessage } from "../entries/undo";
import { loadEvidenceFile } from "../evidence";
import { uploadEvidence } from "../statements/upload";
import { createInbox, type RecordedResult } from "./controller";
import { accountChoicesOf, bankingSummary } from "./summary";
import { VIEW_HREFS } from "./view";

/** Transactions, the view that waits for review: bank transactions from statements and connected
 * accounts, each with its category and Accept on its row. The page is wiring: the controller owns the
 * data and the work, and the workspace owns how it looks. The accounts the list can be narrowed to come
 * from the same banking summary Home's tiles read. */
export function InboxPage() {
  const toast = useToast();
  // Said once an action has gone through, with the way back: Undo reverses what was posted (a linked
  // entry, so the books keep the whole story), takes a match's link back, returns what was only saved as
  // a draft, and brings back what was set aside. Each result takes the place of the last, as a mail app's
  // does, so the newest Undo is always in sight and never waits behind older results.
  const said = (result: RecordedResult) =>
    toast.show({
      id: "inbox-result",
      message:
        result.kind === "posted"
          ? inboxWords.results.posted(result.count)
          : result.kind === "matched"
            ? inboxWords.results.matched(result.count)
            : result.kind === "excluded"
              ? inboxWords.results.excluded(result.count)
              : inboxWords.results.saved(result.count),
      action: {
        label: undoWords.action,
        onSelect: () =>
          result.kind === "excluded"
            ? inbox.actions.restore({ kind: "items", ids: result.ids }, inboxWords.restoredDefault)
            : void takeBack(result.ids, result.kind === "saved"),
      },
    });
  const inbox = createInbox({
    acceptMode,
    settingsNow: () => bookSettingsNow().then(() => undefined),
    onDone: said,
  });
  /** Undo from the toast, a row or the pane: what came of it is a toast too, in the books' own words. */
  async function takeBack(ids: readonly string[], saved: boolean) {
    const summary = await inbox.undo(ids, saved);
    if (summary) toast.show(undoMessage(summary));
  }
  // The book's currency, which the figure columns say in their headings. Held from when the app opened.
  const book = createLoader(() => inbox.client.read("book.get", {}), {
    peek: () => inbox.client.peek("book.get", {}),
  });
  const currency = () => book.value()?.setup?.currency ?? undefined;
  // The book's fiscal calendar, for the periods of the date filter (as All transactions has them).
  const periods = createLoader(() => inbox.client.read("reports.calendar", {}), {
    peek: () => inbox.client.peek("reports.calendar", {}),
  });
  const calendar = () => {
    const read = periods.value();
    return read
      ? {
          years: read.fiscalYears.map(({ startsOn, endsOn }) => ({ startsOn, endsOn })),
          today: localToday(),
        }
      : undefined;
  };
  const banking = bankingSummary();
  // Show what is known at once; only refresh the full 6-RPC banking summary when it is over 30s
  // old (every write reloads it immediately via `rastrata:write`), so visiting Transactions never
  // triggers redundant reconcile/bankfeed/stripe/balanceChecks requests alongside `inbox.list`.
  onMount(() => void banking.reload(30_000));
  const accountChoices = createMemo(() => accountChoicesOf(banking.tiles()));
  // Connecting Stripe is offered on a deposit that looks like a Stripe payout while the book says Stripe payouts come
  // in and Stripe is not connected (`inbox.summary`'s connectStripe), to a person who may connect it. Not now is kept
  // with the business (`book.update`), so neither this screen nor an agent offers it again; it goes at once.
  const [declinedStripe, setDeclinedStripe] = createSignal(false);
  const stripeNudge = () =>
    capabilities().stripeApp &&
    banking.connectStripe() !== null &&
    !declinedStripe() &&
    newAccount.mayMake()
      ? {
          href: "/settings/stripe",
          onNotNow: () => {
            setDeclinedStripe(true);
            void inbox.client
              .write("book.update", { suggestStripe: false }, "stripe-suggestion")
              .then(
                () => banking.reload(),
                () => setDeclinedStripe(false),
              );
          },
        }
      : undefined;
  // A category, or the account a connected account goes to, can be added from its field with the Chart of
  // accounts' own New account form; the account it adds is chosen there.
  const newAccount = createPickerNewAccount({
    client: inbox.client,
    tagsWorkflow: "inbox:account-tags",
    reload: inbox.reloadAccounts,
  });
  // A connected account not in the books yet starts, as on Banks and cards, on the cutover date, else the day
  // the books start. Read only while there is one to place.
  const placing = createMemo(() =>
    inbox.sources().some((source) => source.ledgerAccountId == null) ? true : undefined,
  );
  const firstDay = createKeyedLoader(placing, async () => {
    const [cutover, book] = await Promise.all([
      inbox.client.read("cutover.get", {}).catch(() => null),
      inbox.client.read("book.get", {}).catch(() => null),
    ]);
    const setup = book?.setup;
    const month = String(setup?.fiscalYearStartMonth ?? 1).padStart(2, "0");
    return (
      cutover?.cutover?.cutoverDate ??
      (setup ? (setup.booksStartOn ?? `${setup.fiscalYear}-${month}-01`) : undefined)
    );
  });
  return (
    <InboxWorkspace
      state={inbox.state()}
      refreshing={inbox.refreshing()}
      counts={inbox.counts()}
      tab={inbox.tab()}
      onTab={inbox.setTab}
      filters={inbox.filters()}
      onFilters={inbox.setFilters}
      calendar={calendar()}
      accountChoices={accountChoices()}
      sources={inbox.sources()}
      accounts={inbox.accounts()}
      items={inbox.items()}
      pending={inbox.pending()}
      matching={inbox.matching()}
      suggestions={inbox.suggestions()}
      mode={inbox.mode()}
      page={inbox.page()}
      pageSize={inbox.pageSize}
      onPage={inbox.setPage}
      activeId={inbox.activeId()}
      onActive={inbox.setActive}
      pinned={inbox.pinned()}
      selected={inbox.selected()}
      allMatching={inbox.allMatching()}
      onToggle={inbox.toggle}
      onSelectMatching={inbox.selectMatching}
      onClearSelection={inbox.clearSelection}
      detail={inbox.detail()}
      onRetryDetail={inbox.retryDetail}
      actions={inbox.actions}
      onFindMatches={inbox.findMatches}
      currency={currency()}
      onUndo={(ids) => void takeBack(ids, false)}
      onUploadEvidence={(file) => uploadEvidence(file, inbox.client.bookId)}
      onLoadEvidence={loadEvidenceFile}
      busy={inbox.busy()}
      progress={inbox.progress()}
      note={inbox.note()}
      onDismissNote={inbox.dismissNote}
      onShowFailed={inbox.showFailed}
      showingFailed={inbox.showingFailed()}
      uncertain={inbox.uncertain()}
      onResume={inbox.resume}
      onSaveSource={inbox.saveSource}
      firstDay={firstDay.value()}
      onNewAccount={newAccount.mayMake() ? newAccount.open : undefined}
      newAccountForm={<newAccount.Drawer />}
      stripeNudge={stripeNudge()}
      onRetry={inbox.retry}
      // The view that is another page ("All") opens the way every page of the application does.
      renderViewLink={(view, extras) => (
        <AppLink href={view.href} class={extras.class}>
          {extras.children}
        </AppLink>
      )}
      links={{
        entry: (journalId) => `/journal/${encodeURIComponent(journalId)}`,
        reconciliation: (id) => `/reconcile/${encodeURIComponent(id)}`,
        item: (itemId) => `/inbox?item=${encodeURIComponent(itemId)}`,
        rule: (ruleId) => `/rules/${encodeURIComponent(ruleId)}`,
        payee: (payeeId) => `/reports/payees?payee=${encodeURIComponent(payeeId)}`,
        newRule: (itemId) => `/rules/new?item=${encodeURIComponent(itemId)}`,
        importHref: "/import",
        rulesHref: "/rules",
        views: VIEW_HREFS,
        // A service that cannot keep a bank connection offers none.
        ...(capabilities().connections
          ? { connectHref: "/settings/bankfeed" }
          : capabilities().banks
            ? { connectHref: "/settings/banks" }
            : {}),
      }}
    />
  );
}
