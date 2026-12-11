import { createSignal, type JSX } from "solid-js";
import {
  type InboxAccountOption,
  kindFacts,
  NewAccountDrawer,
  type NewAccountRequest,
  type NewAccountValues,
  suggestCode,
} from "../../src";

const HEADINGS: Readonly<Record<string, string>> = {
  asset: "Assets",
  liability: "Liabilities",
  equity: "Equity",
  income: "Income",
  expense: "Expenses",
};

/** The host's side of "New category…" and "New account" in a story: the Chart of accounts' own New account
 * form, opened with the name and the type the field asked for. Adding puts the account in the list the story
 * shows and chooses it in the field it came from; nothing is stored. */
export function createNewAccountDemo(initial: readonly InboxAccountOption[]) {
  const [accounts, setAccounts] = createSignal<readonly InboxAccountOption[]>(initial);
  const [open, setOpen] = createSignal(false);
  const [values, setValues] = createSignal<NewAccountValues>({
    name: "",
    kind: "expense",
    code: "",
    parentId: "",
    effectiveOn: "2026-11-20",
    cashFlowClass: "",
    taxLine: "",
    roleKey: "",
  });
  const [typed, setTyped] = createSignal(false);
  let chosen: ((accountId: string) => void) | undefined;
  let opener: Element | null = null;
  const rows = () =>
    accounts().map((account) => ({
      id: account.value,
      code: account.code ?? "",
      name: account.label,
      role: account.role ?? "",
    }));

  const request = (asked: NewAccountRequest) => {
    opener = document.activeElement;
    chosen = asked.chosen;
    setTyped(false);
    setValues((previous) => ({
      ...previous,
      name: asked.name,
      kind: asked.kind,
      code: suggestCode(rows(), asked.kind),
    }));
    setOpen(true);
  };

  const add = () => {
    const added = values();
    const role = kindFacts(added.kind).role;
    const id = `new-${added.code}`;
    setAccounts((list) => [
      ...list,
      {
        value: id,
        label: added.name.trim(),
        code: added.code.trim(),
        group: HEADINGS[role] ?? "Accounts",
        role,
      },
    ]);
    setOpen(false);
    const pick = chosen;
    chosen = undefined;
    pick?.(id);
  };

  function Drawer(): JSX.Element {
    return (
      <NewAccountDrawer
        open={open()}
        values={values()}
        onChange={(patch) =>
          setValues((previous) => {
            const next = { ...previous, ...patch };
            if (patch.code !== undefined) setTyped(true);
            if (patch.kind !== undefined && !typed()) next.code = suggestCode(rows(), patch.kind);
            return next;
          })
        }
        accounts={rows()}
        taxLines={() => []}
        suggestedCode={suggestCode(rows(), values().kind)}
        stage="compose"
        warnings={[]}
        problems={[]}
        onSubmit={add}
        onConfirm={add}
        onCancel={() => {
          chosen = undefined;
          setOpen(false);
        }}
        returnFocus={() => (opener instanceof HTMLElement && opener.isConnected ? opener : null)}
      />
    );
  }

  return { accounts, request, Drawer };
}
