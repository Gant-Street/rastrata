import {
  Button,
  buttonAttrs,
  Dialog,
  DialogClose,
  Notice,
  PageHeader,
  PageSkeleton,
  SelectField,
  Status,
} from "@rastrata/ui";
import { TextField } from "@rastrata/ui/text-field";
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  Index,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import type { Role } from "../../account";
import { currentAccount, START_PATH } from "../../boot";
import {
  MembersController,
  type MembersState,
  type MembersView,
  type MemberRow,
  ROLE_ALLOWS,
  ROLE_LABEL,
} from "../../members-controller";
import { peekView, putView } from "../../view-cache";
import { membersWords as words } from "./members-words";

/** Settings, Members (Linear / Stripe / Vercel / Midday convention): PageHeader primary CTA `Invite member`
 * opening a modal dialog, clean tabular ledger for active members, and `Pending invitations` table only when
 * invitations exist. */
export function MembersPage() {
  const account = currentAccount();
  return (
    <Show
      when={account}
      fallback={
        <section aria-labelledby="members-title">
          <PageHeader titleId="members-title" title={words.title} description={words.description} />
          <Notice title={words.notHere} tone="info">
            <p>{words.notHereBody}</p>
          </Notice>
        </section>
      }
    >
      {(present) => {
        const cached = peekView<MembersView>("settings:members");
        const controller = new MembersController({
          account: present(),
          go: (path) => window.location.assign(path),
          forget: () => present().select(null),
          startPath: START_PATH,
          ...(cached ? { initial: cached } : {}),
        });
        return <MembersBody controller={controller} />;
      }}
    </Show>
  );
}

const roleItems = (roles: readonly Role[]) =>
  roles.map((role) => ({ value: role, label: ROLE_LABEL[role] }));

function MembersBody(props: { readonly controller: MembersController }) {
  const [state, setState] = createSignal<MembersState>(props.controller.state);
  const [inviteOpen, setInviteOpen] = createSignal(false);
  const unsubscribe = props.controller.subscribe((next) => {
    setState(next);
    if (next.step === "ready") {
      const { error: _error, notice: _notice, ...clean } = next.view;
      putView("settings:members", clean);
    }
  });
  onCleanup(unsubscribe);
  onMount(() => void props.controller.load());
  const step = createMemo(() => state().step);
  const view = createMemo<MembersView | null>(() => {
    const current = state();
    return current.step === "ready" ? current.view : null;
  });
  const problem = () => {
    const current = state();
    return current.step === "problem" ? current.message : null;
  };
  const canInvite = () => (view()?.inviteAs.length ?? 0) > 0;

  // Someone who is being put into the books: look again every few seconds.
  createEffect(() => {
    if (!view()?.waiting) return;
    const timer = setTimeout(() => void props.controller.refresh(), 3000);
    onCleanup(() => clearTimeout(timer));
  });

  return (
    <section aria-labelledby="members-title">
      <PageHeader
        titleId="members-title"
        title={words.title}
        description={words.description}
        actions={
          <Show when={canInvite()}>
            <Button
              type="button"
              variant="primary"
              label={words.invite}
              onClick={() => {
                props.controller.clearError();
                setInviteOpen(true);
              }}
            />
          </Show>
        }
      />
      <Show when={step() === "loading"}>
        <PageSkeleton shape="table" label={words.loading} />
      </Show>
      <Show when={step() === "left"}>
        <p role="status">{words.left}</p>
      </Show>
      <Show when={problem()}>
        {(message) => (
          <Notice title={words.failed} tone="problem" role="alert">
            <p>{message()}</p>
            <Button
              variant="secondary"
              label={words.retry}
              onClick={() => void props.controller.load()}
            />
          </Notice>
        )}
      </Show>
      <Show when={view()}>
        {(ready) => (
          <Ready
            view={ready}
            controller={props.controller}
            inviteOpen={inviteOpen}
            setInviteOpen={setInviteOpen}
          />
        )}
      </Show>
    </section>
  );
}

function Ready(props: {
  readonly view: Accessor<MembersView>;
  readonly controller: MembersController;
  readonly inviteOpen: Accessor<boolean>;
  readonly setInviteOpen: (open: boolean) => void;
}) {
  const view = props.view;
  const [asking, setAsking] = createSignal<MemberRow | null>(null);
  const [busy, setBusy] = createSignal(false);

  async function act(work: () => Promise<unknown>) {
    if (busy()) return;
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Show when={!props.inviteOpen() && view().error}>
        {(message) => <Notice title={message()} tone="problem" role="alert" />}
      </Show>
      <Show when={!view().error && view().notice}>
        {(message) => <Notice title={message()} tone="calm" role="status" />}
      </Show>

      <section class="rt-settings-block" aria-labelledby="members-people">
        <div class="rt-settings-head">
          <h2 id="members-people" class="rt-settings-label">
            {words.people}
          </h2>
        </div>
        <table class="rt-settings-table" aria-label={words.peopleCaption(view().workspace.name)}>
          <thead>
            <tr>
              <th scope="col">{words.colMember}</th>
              <th scope="col">{words.colRole}</th>
              <th scope="col" class="rt-settings-col-action">
                <span class="rt-sr-only">{words.colActions}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <Index each={view().members}>
              {(row) => (
                <tr>
                  <td class="rt-settings-cell-primary">
                    <span class="rt-settings-lead">
                      <span class="rt-settings-mark" aria-hidden="true">
                        {row().email.trim().charAt(0).toUpperCase() || "M"}
                      </span>
                      <span class="rt-settings-lead-text">
                        <bdi class="rt-settings-lead-name">{row().email}</bdi>
                        <Show when={row().you}>
                          <span class="rt-settings-lead-meta">{words.you}</span>
                        </Show>
                        <Show when={!row().ready}>
                          <Status tone="calm">{words.joining}</Status>
                        </Show>
                      </span>
                    </span>
                  </td>
                  <td class="rt-settings-cell-secondary members-role">
                    <Show
                      when={row().roles.length > 0}
                      fallback={<span>{ROLE_LABEL[row().role]}</span>}
                    >
                      <SelectField
                        label={words.roleOf(row().email)}
                        hideLabel
                        items={roleItems(row().roles)}
                        value={row().role}
                        disabled={busy()}
                        onChange={(role) =>
                          void act(() => props.controller.setRole(row().userId, role as Role))
                        }
                      />
                    </Show>
                  </td>
                  <td class="rt-settings-cell-action">
                    <Show when={row().canRemove}>
                      <Button
                        variant="secondary"
                        size="sm"
                        label={row().you ? words.leave : words.remove}
                        aria-label={row().you ? words.leave : words.removeNamed(row().email)}
                        disabled={busy()}
                        onClick={() => setAsking(row())}
                      />
                    </Show>
                  </td>
                </tr>
              )}
            </Index>
          </tbody>
        </table>
        <Show when={view().soleOwner && view().members.length > 1}>
          <p class="rt-settings-foot-meta" style={{ "margin-top": "0.75rem" }}>
            {words.soleOwner}
          </p>
        </Show>
      </section>

      <Show when={view().invitations.length > 0}>
        <section class="rt-settings-block" aria-labelledby="members-waiting">
          <div class="rt-settings-head">
            <h2 id="members-waiting" class="rt-settings-label">
              {words.waiting}
            </h2>
          </div>
          <table class="rt-settings-table" aria-label={words.waitingCaption}>
            <thead>
              <tr>
                <th scope="col">{words.colEmail}</th>
                <th scope="col">{words.colRole}</th>
                <th scope="col">{words.colExpires}</th>
                <th scope="col" class="rt-settings-col-action">
                  <span class="rt-sr-only">{words.colActions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <Index each={view().invitations}>
                {(invitation) => (
                  <tr>
                    <td class="rt-settings-cell-primary">
                      <span class="rt-settings-lead">
                        <span class="rt-settings-mark" aria-hidden="true">
                          {invitation().email.trim().charAt(0).toUpperCase() || "I"}
                        </span>
                        <bdi class="rt-settings-lead-name">{invitation().email}</bdi>
                      </span>
                    </td>
                    <td class="rt-settings-cell-secondary">{ROLE_LABEL[invitation().role]}</td>
                    <td class="rt-settings-cell-meta">{words.expiresAt(invitation().expiresAt)}</td>
                    <td class="rt-settings-cell-action">
                      <Button
                        variant="secondary"
                        size="sm"
                        label={words.revoke}
                        aria-label={words.revokeNamed(invitation().email)}
                        disabled={busy()}
                        onClick={() => void act(() => props.controller.revoke(invitation().id))}
                      />
                    </td>
                  </tr>
                )}
              </Index>
            </tbody>
          </table>
        </section>
      </Show>

      <Show when={props.inviteOpen() && view().inviteAs.length > 0}>
        <InviteDialog
          view={view}
          busy={busy}
          controller={props.controller}
          act={act}
          onClose={() => {
            props.controller.clearError();
            props.setInviteOpen(false);
          }}
        />
      </Show>

      <Show when={asking()}>
        {(row) => (
          <Dialog
            open={true}
            role="alertdialog"
            title={row().you ? words.leaveTitle : words.removeTitle(row().email)}
            description={row().you ? words.leaveBody(view().workspace.name) : words.removeBody}
            onOpenChange={(open) => {
              if (!open) setAsking(null);
            }}
            footer={
              <>
                <DialogClose {...buttonAttrs({ variant: "secondary" })}>{words.keep}</DialogClose>
                <Button
                  variant="danger"
                  label={row().you ? words.leave : words.remove}
                  pending={busy()}
                  onClick={() =>
                    void act(async () => {
                      await props.controller.remove(row().userId);
                      setAsking(null);
                    })
                  }
                />
              </>
            }
          />
        )}
      </Show>
    </>
  );
}

function InviteDialog(props: {
  readonly view: Accessor<MembersView>;
  readonly busy: Accessor<boolean>;
  readonly controller: MembersController;
  readonly act: (work: () => Promise<unknown>) => Promise<void>;
  readonly onClose: () => void;
}) {
  const [email, setEmail] = createSignal("");
  const [role, setRole] = createSignal<Exclude<Role, "owner">>("member");
  const allowed = () => props.view().inviteAs;
  const chosen = () => (allowed().includes(role()) ? role() : (allowed()[0] ?? "member"));
  const formId = "members-invite-form";
  return (
    <Dialog
      open={true}
      title={words.invite}
      description={words.inviteBody}
      onOpenChange={(open) => {
        if (!open && !props.busy()) props.onClose();
      }}
      footer={
        <>
          <DialogClose {...buttonAttrs({ variant: "secondary" })} disabled={props.busy()}>
            {words.keep}
          </DialogClose>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            label={words.sendInvitation}
            pending={props.busy()}
            pendingLabel={words.sending}
          />
        </>
      }
    >
      <form
        id={formId}
        class="rt-stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void props.act(async () => {
            if (await props.controller.invite(email(), chosen())) {
              setEmail("");
              props.onClose();
            }
          });
        }}
      >
        <Show when={props.view().error}>
          {(message) => <Notice title={message()} tone="problem" role="alert" />}
        </Show>
        <TextField
          label={words.emailLabel}
          type="email"
          name="email"
          autocomplete="off"
          value={email()}
          onInput={(event) => setEmail(event.currentTarget.value)}
        />
        <SelectField
          label={words.roleLabel}
          items={roleItems(allowed())}
          value={chosen()}
          hint={ROLE_ALLOWS[chosen()]}
          onChange={(value) => setRole(value as Exclude<Role, "owner">)}
        />
      </form>
    </Dialog>
  );
}
