import { BookFacts, Button, Notice, PageHeader, PageSkeleton, settingsWords } from "@rastrata/ui";
import { Show } from "solid-js";
import { BrowserApplicationClient } from "../../application-client";
import { currentAccount } from "../../boot";
import { createLoader } from "../../loader";
import { workspaceReadOnly } from "../../standing";
import { BusinessSettings } from "../entries/business-settings";
import { WorkspaceBlocks } from "./workspace";

const words = settingsWords.business;

/** Settings, Business: who the business is. Its name and its legal details are one card with one Save (the
 * page QuickBooks calls Company and Xero calls Organisation details), and on a service with accounts the
 * export of the books and the danger zone are at the foot. How the books are kept is the next page,
 * Accounting. */
export function BusinessPage() {
  const client = new BrowserApplicationClient(window.localStorage);
  const book = createLoader(() => client.read("book.get", {}), {
    peek: () => client.peek("book.get", {}),
  });
  return (
    <section aria-labelledby="business-title">
      <PageHeader titleId="business-title" title={words.title} />
      <Show
        when={book.value()}
        fallback={
          <Show
            when={book.error() !== undefined}
            fallback={<PageSkeleton shape="form" label={words.loading} />}
          >
            <Notice title={words.failed} tone="error" role="alert">
              <Button variant="secondary" label={words.retry} onClick={() => void book.reload()} />
            </Notice>
          </Show>
        }
      >
        {(context) => (
          <Show
            when={context().setup}
            fallback={
              <Notice title={words.none} tone="info">
                <p>{words.noneBody}</p>
              </Notice>
            }
          >
            {(setup) => (
              // Changing these needs `configure`: a person without it (an accountant, a member) is shown the
              // name and told who changes it, and not a form that would be refused.
              <Show
                when={context().permissions.includes("configure") && !workspaceReadOnly()}
                fallback={
                  <>
                    <Notice
                      title={workspaceReadOnly() ? words.readOnlyUnpaidTitle : words.readOnly}
                      tone={workspaceReadOnly() ? "calm" : "info"}
                    >
                      <p>{workspaceReadOnly() ? words.readOnlyUnpaid : words.readOnlyBody}</p>
                    </Notice>
                    <BookFacts
                      label={words.title}
                      facts={[{ label: words.name, value: setup().name }]}
                    />
                  </>
                }
              >
                <BusinessSettings part="business" />
              </Show>
            )}
          </Show>
        )}
      </Show>
      <Show when={currentAccount()}>{(account) => <WorkspaceBlocks account={account()} />}</Show>
    </section>
  );
}
