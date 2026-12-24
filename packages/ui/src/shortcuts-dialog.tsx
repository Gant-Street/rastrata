import { For, type JSX } from "solid-js";
import { Dialog } from "./dialog";

export interface ShortcutGroup {
  readonly heading: string;
  readonly items: readonly (readonly [string, string])[];
}

export interface ShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Platform modifier label ("⌘" on Mac, "Ctrl+" elsewhere). */
  mod?: string | undefined;
  /** Optional custom groups; defaults to the application's global and workspace shortcuts. */
  groups?: readonly ShortcutGroup[] | undefined;
}

const defaultGroups = (mod: string): readonly ShortcutGroup[] => [
  {
    heading: "Everywhere",
    items: [
      [`${mod}K`, "Search pages, accounts, and transactions"],
      ["/", "Focus the search box on the current page"],
      ["?", "Show keyboard shortcuts"],
      ["Escape", "Close a dialog or clear the selection"],
    ],
  },
  {
    heading: "For review",
    items: [
      ["j, k or arrows", "Move between transactions"],
      ["Enter", "Open the selected transaction"],
      ["x or Space", "Select or unselect a transaction"],
      ["a", "Accept suggestion"],
      ["c", "Choose a category"],
      ["e", "Exclude with a reason"],
    ],
  },
  {
    heading: "Reconcile",
    items: [
      ["j, k or arrows", "Move between transactions"],
      ["x or Space", "Clear or unclear a transaction"],
      ["Shift + arrow", "Extend cleared state across adjacent transactions"],
      ["PageUp / PageDown", "Jump ten transactions"],
      ["Home / End", "Jump to first or last transaction"],
      ["Enter in Find", "Clear the one match, or move to the first of several"],
    ],
  },
  {
    heading: "Rules",
    items: [["Alt + Up / Down", "Reorder the focused rule"]],
  },
  {
    heading: "Journal entries",
    items: [[`${mod}S`, "Save draft"]],
  },
];

/** Global keyboard shortcuts reference, opened with `?` from anywhere in the app or from Search. */
export function ShortcutsDialog(props: ShortcutsDialogProps): JSX.Element {
  const mod = () => props.mod ?? "⌘";
  const groups = () => props.groups ?? defaultGroups(mod());
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Keyboard shortcuts"
      closeLabel="Close keyboard shortcuts"
      class="rt-shortcuts-dialog"
    >
      <div class="rt-shortcuts-groups">
        <For each={groups()}>
          {(group) => (
            <section class="rt-shortcuts-group">
              <h3 class="rt-shortcuts-heading">{group.heading}</h3>
              <dl class="rt-shortcuts-list">
                <For each={group.items}>
                  {([keys, label]) => (
                    <div class="rt-shortcuts-row">
                      <dt>
                        <kbd class="rt-shortcuts-kbd">{keys}</kbd>
                      </dt>
                      <dd>{label}</dd>
                    </div>
                  )}
                </For>
              </dl>
            </section>
          )}
        </For>
      </div>
    </Dialog>
  );
}
