import { type AccountKind, NewAccountDrawer, type TaxFormChoice } from "@rastrata/ui";
import { createMemo, createSignal, type JSX, Show } from "solid-js";
import type { Role } from "../../account";
import type { BrowserApplicationClient } from "../../application-client";
import { createKeyedLoader } from "../../loader";
import { currentRole, may } from "../../role";
import { workspaceReadOnly } from "../../standing";
import { createAccountDrawers } from "./account-drawers";
import { loadTaxLines, type TaxLines } from "./tax-lines";

/** What a field asks for when a person adds an account from it: the form opens with this name and kind, and
 * `chosen` is called with the new account's id once it is saved, so the field holds it. */
export interface PickerAccountRequest {
  readonly name: string;
  readonly kind: AccountKind;
  readonly chosen: (accountId: string) => void;
}

const toTaxForms = (lines: TaxLines | null | undefined): TaxFormChoice[] =>
  (lines?.forms ?? []).map((form) => ({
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

/** "New account" from an account field (a category on Transactions, Change account): the Chart of accounts' own
 * New account form, opened with what was typed and the likely type, and the account it adds chosen in the field
 * it came from. The chart and the tax lines are read only once the form is first opened. Adding an account
 * needs `configure`: `mayMake` says whether to offer it (a role not yet known is offered it; the service answers
 * for itself). `reload` reads the screen's own list of accounts again, before the new one is chosen in it. */
export function createPickerNewAccount(options: {
  client: BrowserApplicationClient;
  /** Where the tags of an account added here are retained (one name per screen). */
  tagsWorkflow: string;
  reload?: (() => Promise<unknown>) | undefined;
}) {
  const { client } = options;
  const [role, setRole] = createSignal<Role | null>(null);
  void currentRole().then(setRole);
  const mayMake = () => may(role(), "configure") && !workspaceReadOnly();

  const [asked, setAsked] = createSignal(false);
  const chart = createKeyedLoader(
    () => (asked() ? true : undefined),
    () => client.read("accounts.list", {}),
    { peek: () => client.peek("accounts.list", {}) },
  );
  const taxLines = createKeyedLoader(
    () => (asked() ? true : undefined),
    () => loadTaxLines(client),
  );
  const taxForms = createMemo(() => toTaxForms(taxLines.value()));

  let chosen: ((accountId: string) => void) | undefined;
  let opener: Element | null = null;
  let tagError = "";
  const drawers = createAccountDrawers({
    chart: chart.value,
    taxForms,
    reload: async () => {
      await Promise.all([chart.reload(), options.reload?.()]);
    },
    saveTags: async (accountId, change) => {
      try {
        await client.write(
          "accounts.setTags",
          { accountId, effectiveOn: change.effectiveOn, tags: change.tags },
          options.tagsWorkflow,
        );
        return true;
      } catch (cause) {
        tagError = cause instanceof Error ? cause.message : "";
        return false;
      }
    },
    tagError: () => tagError,
    created: (account) => {
      const pick = chosen;
      chosen = undefined;
      pick?.(account.id);
    },
  });

  function open(request: PickerAccountRequest) {
    // The field is focused when it asks (its list closes first): focus goes back to it.
    opener = document.activeElement;
    chosen = request.chosen;
    setAsked(true);
    drawers.openNew(opener?.id ?? "", { name: request.name, kind: request.kind });
  }

  function cancel() {
    drawers.cancel();
    // While the request is being sent the form stays open, and the field still waits for the account.
    if (drawers.mode() !== "create") chosen = undefined;
  }

  /** The form, while it is open. */
  function Drawer(): JSX.Element {
    return (
      <Show when={drawers.mode() === "create"}>
        <NewAccountDrawer
          open
          values={drawers.values()}
          onChange={drawers.change}
          accounts={chart.value()?.accounts ?? []}
          taxLines={drawers.taxChoices}
          suggestedCode={drawers.suggested()}
          stage={drawers.stage()}
          warnings={drawers.warnings()}
          problems={drawers.problems()}
          error={drawers.error()}
          uncertain={drawers.pending() !== null}
          onResume={() => void drawers.resume()}
          onSubmit={() => void drawers.submitNew()}
          onConfirm={() => void drawers.confirm()}
          onCancel={cancel}
          returnFocus={() => (opener instanceof HTMLElement && opener.isConnected ? opener : null)}
        />
      </Show>
    );
  }

  return { mayMake, open, Drawer };
}
