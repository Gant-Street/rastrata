import { Button, buttonAttrs, Dialog, DialogClose, Notice } from "@rastrata/ui";
import { TextField } from "@rastrata/ui/text-field";
import { createMemo, createSignal, onCleanup, Show } from "solid-js";
import type { WorkspaceSummary } from "../../account";
import { ambientFetch } from "../../ambient";
import { BrowserApplicationClient } from "../../application-client";
import { type currentAccount, START_PATH } from "../../boot";
import { saveFile } from "../../download";
import { createLoader } from "../../loader";
import { peekView, putView } from "../../view-cache";
import {
  DeleteController,
  type DeleteState,
  ExportController,
  type ExportState,
  sameName,
} from "../../workspace-controller";
import { workspaceWords as words } from "./workspace-words";

type Account = NonNullable<ReturnType<typeof currentAccount>>;

/** The workspace that is open, for what its two blocks need of it: its name, and what this person may do. It
 * is kept between pages, so the block is drawn at once on the second visit. */
function openWorkspace(account: Account) {
  return createLoader(
    async () => {
      const id = account.scope();
      if (id === null) throw new Error("No business is open.");
      const answer = await account.workspace(id);
      if (!answer.ok) throw new Error(answer.message);
      putView("settings:workspace", answer.value.workspace);
      return answer.value.workspace;
    },
    { peek: () => peekView<WorkspaceSummary>("settings:workspace") },
  );
}

/** "We could not load your business", with the way to load it again. */
function Unread(props: { readonly error: unknown; readonly onRetry: () => void }) {
  return (
    <Notice title={words.failed} tone="problem" role="alert">
      <p>{props.error instanceof Error ? props.error.message : ""}</p>
      <Button variant="secondary" label={words.retry} onClick={props.onRetry} />
    </Notice>
  );
}

/** The foot of Settings, Business, on a service with accounts: the books as one file to keep, then the
 * danger zone (where Notion and Midday keep the two, and where GitHub, Vercel and Linear keep the second).
 * An owner or an administrator exports and only an owner deletes; a person who can do neither is shown
 * neither, since a block that says "only an owner can" is of no use to them. Nothing is drawn until the
 * workspace is read: the page above is already there. */
export function WorkspaceBlocks(props: { readonly account: Account }) {
  const workspace = openWorkspace(props.account);
  return (
    <Show
      when={workspace.value()}
      fallback={
        <Show when={workspace.error() !== undefined}>
          <Unread error={workspace.error()} onRetry={() => void workspace.reload()} />
        </Show>
      }
    >
      {(current) => (
        <>
          <Show when={current().role === "owner" || current().role === "admin"}>
            <Export />
          </Show>
          <Show when={current().role === "owner"}>
            <Delete
              account={props.account}
              workspace={{ id: current().id, name: current().name }}
            />
          </Show>
        </>
      )}
    </Show>
  );
}

function Export() {
  const controller = new ExportController({
    client: new BrowserApplicationClient(window.localStorage),
    fetcher: (path) => ambientFetch(path),
    save: saveFile,
  });
  const [state, setState] = createSignal<ExportState>(controller.state);
  const unsubscribe = controller.subscribe(setState);
  onCleanup(unsubscribe);
  const busy = createMemo(() => ["making", "fetching"].includes(state().step));
  const line = createMemo(() => {
    const current = state();
    if (current.step === "making")
      return current.stage === null
        ? words.exportMaking
        : words.exportStage(current.stage, current.percent);
    if (current.step === "fetching") return words.exportFetching;
    if (current.step === "done") return words.exportDone(current.name);
    return "";
  });
  const failure = createMemo(() => {
    const current = state();
    return current.step === "failed" ? current.message : null;
  });
  return (
    <section class="rt-settings-block" aria-labelledby="workspace-export">
      <div class="rt-settings-head">
        <h2 id="workspace-export" class="rt-settings-label">
          {words.exportEyebrow}
        </h2>
      </div>
      <div class="rt-settings-row-action">
        <div class="rt-settings-row-copy">
          <p>{words.exportBody}</p>
        </div>
        <div class="rt-settings-row-cta">
          <Button
            variant="secondary"
            label={state().step === "done" ? words.exportAgain : words.exportAction}
            pending={busy()}
            pendingLabel={words.exportMaking}
            onClick={() => void controller.run()}
          />
        </div>
      </div>
      <Show when={failure()}>
        {(message) => <Notice title={message()} tone="problem" role="alert" />}
      </Show>
      <Show when={line()}>
        {(text) => (
          <p class="rt-settings-foot-meta" role="status" style={{ "margin-top": "0.75rem" }}>
            {text()}
          </p>
        )}
      </Show>
    </section>
  );
}

function Delete(props: {
  readonly account: Account;
  readonly workspace: { readonly id: string; readonly name: string };
}) {
  const controller = new DeleteController({
    account: props.account,
    workspace: props.workspace,
    forget: () => props.account.select(null),
    go: (path) => window.location.assign(path),
    leaveFor: `${START_PATH}?choose=1`,
  });
  const [state, setState] = createSignal<DeleteState>(controller.state);
  const unsubscribe = controller.subscribe(setState);
  onCleanup(unsubscribe);
  const [open, setOpen] = createSignal(false);
  const [typed, setTyped] = createSignal("");
  const busy = createMemo(() => ["deleting", "done"].includes(state().step));
  const failure = createMemo(() => {
    const current = state();
    return current.step === "failed" ? current.message : null;
  });
  const formId = "workspace-delete-form";
  return (
    <section class="rt-settings-block" data-tone="danger" aria-labelledby="workspace-delete">
      <div class="rt-settings-head">
        <h2 id="workspace-delete" class="rt-settings-label">
          {words.dangerEyebrow}
        </h2>
      </div>
      <div class="rt-settings-row-action">
        <div class="rt-settings-row-copy">
          <p class="rt-settings-row-title">{words.deleteTitle}</p>
          <p>{words.deleteBody}</p>
        </div>
        <div class="rt-settings-row-cta">
          <Button
            type="button"
            variant="danger"
            label={words.deleteOpen}
            onClick={() => {
              setTyped("");
              setOpen(true);
            }}
          />
        </div>
      </div>
      <Show when={open()}>
        <Dialog
          open={true}
          role="alertdialog"
          title={words.deleteDialogTitle}
          description={words.deleteBody}
          onOpenChange={(next) => {
            if (!next && !busy()) setOpen(false);
          }}
          footer={
            <>
              <DialogClose {...buttonAttrs({ variant: "secondary" })} disabled={busy()}>
                {words.deleteCancel}
              </DialogClose>
              <Button
                type="submit"
                form={formId}
                variant="danger"
                label={words.deleteAction}
                pending={busy()}
                pendingLabel={words.deleting}
                disabled={!sameName(typed(), props.workspace.name)}
              />
            </>
          }
        >
          <form
            id={formId}
            class="workspace-delete"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void controller.run(typed());
            }}
          >
            <Show when={failure()}>
              {(message) => <Notice title={message()} tone="problem" role="alert" />}
            </Show>
            <TextField
              label={words.deleteLabel(props.workspace.name)}
              name="confirm"
              autocomplete="off"
              value={typed()}
              onInput={(event) => setTyped(event.currentTarget.value)}
            />
          </form>
        </Dialog>
      </Show>
    </section>
  );
}
