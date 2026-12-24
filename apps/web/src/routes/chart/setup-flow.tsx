import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import {
  type BuiltChart,
  Button,
  type ChartAccount,
  type ChartRole,
  localToday,
  newKey,
  Notice,
  PageSkeleton,
  SetupWizard,
  type TaxFormChoice,
} from "@rastrata/ui";
import { createSignal, onMount, Show } from "solid-js";
import { ApplicationRequestError, BrowserApplicationClient } from "../../application-client";
import { currentAccount } from "../../boot";
import { capabilities } from "../../capabilities";
import { createLoader } from "../../loader";
import { openWorkspace } from "../../new-book";
import {
  announceBook,
  PendingSetup,
  pendingSetup,
  prefetchSetupChoices,
  syncPending,
} from "./setup-pending";

export { announceBook, PendingSetup, prefetchSetupChoices };

type TemplateDetail = ApplicationOutputs["templates.get"];

const ROLES: readonly string[] = ["asset", "liability", "equity", "income", "expense"];

const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : "The request could not be completed.";

/** The wire chart as the editor holds it: rows with a key, and only the types this screen edits. */
function toChart(detail: TemplateDetail): BuiltChart {
  const accounts: ChartAccount[] = detail.accounts.map((account) => {
    if (!ROLES.includes(account.role))
      throw new Error(`The chart has an account type (${account.role}) this screen cannot edit.`);
    return {
      key: newKey(),
      code: account.code,
      name: account.name,
      role: account.role as ChartRole,
      tags: {
        ...(account.tags.cashFlowClass ? { cashFlowClass: account.tags.cashFlowClass } : {}),
        ...(account.tags.taxLine ? { taxLine: account.tags.taxLine } : {}),
        ...(account.tags.roleKey ? { roleKey: account.tags.roleKey } : {}),
        ...(account.tags.kind ? { kind: account.tags.kind } : {}),
      },
      ...(account.note ? { note: account.note } : {}),
    };
  });
  const taxForms: TaxFormChoice[] = detail.taxForms.map((form) => ({
    id: form.id,
    name: form.name,
    taxYear: form.taxYear,
    status: form.status,
    lines: form.lines.map((line) => ({
      id: line.id,
      number: line.number,
      label: line.label,
      part: line.part,
      roles: line.roles,
      ...(line.note ? { note: line.note } : {}),
    })),
  }));
  return {
    accounts,
    taxForms,
    taxYear: detail.taxYear,
    notes: detail.notes,
    disclaimer: detail.disclaimer,
  };
}

/**
 * The first screen of a new book. It reads the templates from the application, lets the person
 * answer the wizard, and sends `book.setup` as one retained write: a lost reply leaves the exact
 * request saved (see `PendingSetup`), and the wizard steps aside until it is resumed.
 */
export function SetupFlow(props: { onCreated: () => unknown }) {
  const client = new BrowserApplicationClient(window.localStorage);
  // Held in plain signals (see loader.ts): reading the choices never suspends the page.
  const catalog = createLoader(prefetchSetupChoices);
  // On a service with accounts the workspace was just named, usually after the business: the business name
  // starts as that, and is changed here when it differs.
  const workspaceName = createLoader(async (): Promise<string | null> => {
    const account = currentAccount();
    const id = openWorkspace();
    if (!capabilities().accounts || !account || !id) return null;
    const list = await account.workspaces();
    return list.ok ? (list.value.find((item) => item.id === id)?.name ?? null) : null;
  });
  const [busy, setBusy] = createSignal(false);
  const [problem, setProblem] = createSignal("");
  const [failure, setFailure] = createSignal("");
  onMount(() => setProblem(syncPending(client)));

  async function create(document: Parameters<typeof client.write<"book.setup">>[1]): Promise<void> {
    if (busy()) return;
    setFailure("");
    setProblem("");
    setBusy(true);
    try {
      await client.write("book.setup", document, "setup");
      announceBook();
      await props.onCreated();
    } catch (cause) {
      // Another window or an earlier attempt already created a book: show the book, not a stale form.
      if (
        cause instanceof ApplicationRequestError &&
        cause.code === "book_configuration_conflict"
      ) {
        setProblem(cause.message);
        announceBook();
        await props.onCreated();
      } else setFailure(messageOf(cause));
    } finally {
      setProblem((current) => syncPending(client) || current);
      setBusy(false);
    }
  }

  return (
    <div class="setup-flow">
      <Show when={problem() && !pendingSetup()}>
        <Notice title="Setup needs attention" tone="error" role="alert">
          {problem()}
        </Notice>
      </Show>
      <Show when={!pendingSetup()}>
        {/* The wizard opens at once: its first step needs none of the choices, and the step that offers them waits. */}
        <Show when={catalog.error() !== undefined}>
          <Notice title="The setup choices could not be loaded" tone="error" role="alert">
            <p>{messageOf(catalog.error())}</p>
            <Button variant="secondary" label="Try again" onClick={() => void catalog.reload()} />
          </Notice>
        </Show>
        <Show when={!workspaceName.loading()} fallback={<PageSkeleton label="Opening setup…" />}>
          <SetupWizard
            headingLevel={1}
            initial={workspaceName.value() ? { name: workspaceName.value() as string } : {}}
            loading={catalog.value() === undefined}
            templates={(catalog.value()?.templates ?? []).map((template) => ({
              id: template.id,
              name: template.name,
            }))}
            addOns={catalog.value()?.addOns ?? []}
            taxYears={catalog.value()?.taxYears ?? []}
            defaultYear={Number(localToday().slice(0, 4))}
            loadChart={async (request) =>
              toChart(
                await client.read("templates.get", {
                  templateId: request.templateId,
                  basis: request.basis,
                  taxYear: request.taxYear,
                  addOns: [...request.addOns],
                }),
              )
            }
            onCreate={create}
            creating={busy()}
            error={failure()}
          />
        </Show>
      </Show>
    </div>
  );
}
