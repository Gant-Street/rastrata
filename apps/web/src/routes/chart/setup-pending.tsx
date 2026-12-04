import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import { Button, Notice } from "@rastrata/ui";
import { createSignal, onMount, Show } from "solid-js";
import { BrowserApplicationClient, type PendingRequest } from "../../application-client";

const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : "The request could not be completed.";

/** The retained `book.setup` request, if a reply was lost. Shared by the notice at the top of Home
 * (which must show even when the book already exists, because the write may have succeeded) and the
 * wizard (which steps aside while one is waiting). */
const [pendingSetup, setPendingSetup] = createSignal<PendingRequest | null>(null);

export { pendingSetup };

/** Read the retained request into the shared signal. Returns why it could not be read, or "". */
export function syncPending(client: BrowserApplicationClient): string {
  try {
    setPendingSetup(client.pending("setup"));
    return "";
  } catch (cause) {
    return messageOf(cause);
  }
}

/** Tells the shell that a book now exists, so its header (only the wordmark before there is one) can show
 * the business name. The wizard creates the book without a navigation, so nothing else would. */
export function announceBook(): void {
  try {
    window.dispatchEvent(new CustomEvent("rastrata:book-created"));
  } catch {
    // Nothing is listening, which only means the header reads the book again on its own schedule.
  }
}

/**
 * A setup request whose reply was lost. The write may have succeeded, so this shows whether or not
 * a book exists, and the only way forward is to resume the exact request, never to send another.
 */
export function PendingSetup(props: { onResolved: () => unknown }) {
  const client = new BrowserApplicationClient(window.localStorage);
  const [busy, setBusy] = createSignal(false);
  const [problem, setProblem] = createSignal("");
  onMount(() => setProblem(syncPending(client)));

  async function resume(): Promise<void> {
    if (busy()) return;
    setBusy(true);
    setProblem("");
    try {
      await client.resume("setup");
      announceBook();
      await props.onResolved();
    } catch (cause) {
      setProblem(messageOf(cause));
    } finally {
      setProblem((current) => syncPending(client) || current);
      setBusy(false);
    }
  }

  return (
    <>
      <Show when={problem() && !pendingSetup()}>
        <Notice title="Setup needs attention" tone="error" role="alert">
          {problem()}
        </Notice>
      </Show>
      <Show when={pendingSetup()}>
        <Notice title="Previous setup needs confirmation" tone="review" role="status">
          <p>
            We could not confirm whether your book setup finished. Check its status before making
            another change.
          </p>
          <Button
            variant="secondary"
            label="Check status"
            disabled={busy()}
            onClick={() => void resume()}
          />
        </Notice>
      </Show>
    </>
  );
}

/** The setup choices (the types of business, the add-ons, the tax years), read once per page load. They are the same for
 * every book, so Home asks for them while it opens the book (`prefetchSetupChoices`) and a new book's first screen does
 * not wait for them; a read that failed is asked again. */
let early: Promise<ApplicationOutputs["templates.list"]> | undefined;
export function prefetchSetupChoices(): Promise<ApplicationOutputs["templates.list"]> {
  if (!early) {
    const asked = new BrowserApplicationClient(window.localStorage).read("templates.list", {});
    early = asked;
    asked.catch(() => {
      if (early === asked) early = undefined;
    });
  }
  return early;
}
