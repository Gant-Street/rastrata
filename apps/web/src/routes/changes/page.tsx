import { ChangesWorkspace, type TransactionDrawerPreview } from "@rastrata/ui";
import { localToday } from "@rastrata/ui/format";
import { createSignal, onMount } from "solid-js";
import { BrowserApplicationClient } from "../../application-client";
import { AppTransactionDrawer } from "../accounting/transaction-drawer";
import { createChangesController, hrefFor } from "./controller";

/** Changes. The route only creates the controller and hands its data and actions to the workspace; every
 * decision about what the screen says is in the components and the controller. A change to a journal entry opens
 * the entry in the transaction sheet over the list, so reading what changed stays on this page. */
export function ChangesPage() {
  const client = new BrowserApplicationClient(window.localStorage);
  const page = createChangesController(client, localToday());
  let heading: HTMLHeadingElement | undefined;
  onMount(() => heading?.focus());

  const [opened, setOpened] = createSignal<{
    id: string;
    preview: TransactionDrawerPreview;
  } | null>(null);
  let trigger: HTMLElement | null = null;
  /** What the change already says of its entry, drawn on the sheet's first frame. */
  const openEntry = (journalId: string, summary: string, element: HTMLElement | null) => {
    trigger = element;
    const entry = page
      .list()
      ?.changes.find((change) => change.entry?.journalId === journalId)?.entry;
    setOpened({
      id: journalId,
      preview: entry
        ? {
            id: journalId,
            entryNumber: String(entry.number),
            date: entry.date,
            description: entry.description,
            amount: entry.amount,
          }
        : { id: journalId, description: summary },
    });
  };

  return (
    <section aria-labelledby="changes-title">
      <ChangesWorkspace
        load={page.load()}
        busy={page.busy()}
        list={page.list()}
        failure={page.failure()}
        state={page.state()}
        today={page.today}
        look={page.look()}
        titleRef={(element) => {
          heading = element;
        }}
        onChange={page.change}
        onClear={page.clear}
        onRetry={page.readAgain}
        onReload={page.readAgain}
        onLook={() => void page.markLooked()}
        hrefFor={hrefFor}
        onOpenEntry={openEntry}
      />
      <AppTransactionDrawer
        client={client}
        journalId={opened()?.id ?? null}
        preview={opened()?.preview}
        returnFocus={() => (trigger?.isConnected ? trigger : (heading ?? null))}
        onClose={() => setOpened(null)}
        // A reversal posted from the sheet is a change of its own: the list is read again.
        onChanged={() => page.readAgain()}
      />
    </section>
  );
}
