import {
  Button,
  buttonAttrs,
  DateField,
  Dialog,
  DialogClose,
  Notice,
  PageHeader,
  PageSkeleton,
  RampAccount,
  type RampAccountOption,
  RowMenu,
} from "@rastrata/ui";
import { formatInstant } from "@rastrata/ui/format";
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from "solid-js";
import { AppLink } from "../../app-link";
import { ApplicationRequestError, BrowserApplicationClient } from "../../application-client";
import { currentAccount } from "../../boot";
import { clear as forgetHeld } from "../../held";
import { createLoader } from "../../loader";
import {
  RampAppController,
  type RampAppNotice,
  type RampAppState,
  rampNoticeOf,
} from "../../ramp-app-controller";
import { peekView, putView } from "../../view-cache";

const returnedWith = (): string | null => new URL(window.location.href).searchParams.get("connect");

/** Settings -> Ramp: one-click Build with Ramp OAuth connection, card liability account binding,
 * on-demand sync, start-date editing, and two-step disconnect. */
export function RampPage() {
  const client = new BrowserApplicationClient(window.localStorage);
  const account = currentAccount();
  let heading: HTMLHeadingElement | undefined;

  type ReadyRampState = Extract<RampAppState, { step: "ready" }>;
  const cachedRamp = peekView<ReadyRampState>("settings:ramp-app");
  const controller = account
    ? new RampAppController({
        control: account,
        go: (address) => window.location.assign(address),
        ...(cachedRamp ? { initial: cachedRamp } : {}),
      })
    : null;

  const [state, setState] = createSignal<RampAppState>(
    controller ? controller.state : { step: "problem", message: "Ramp is not available here." },
  );
  if (controller) {
    onCleanup(
      controller.subscribe((next) => {
        setState(next);
        if (next.step === "ready") {
          putView<ReadyRampState>("settings:ramp-app", {
            step: "ready",
            role: next.role,
            view: next.view,
            busy: null,
            stopping: false,
          });
        }
      }),
    );
  }

  const [told, setTold] = createSignal<RampAppNotice | null>(rampNoticeOf(returnedWith()));
  const chart = createLoader(() => client.read("accounts.list", {}), {
    peek: () => client.peek("accounts.list", {}),
  });
  const pluginStatus = createLoader(
    async () => {
      try {
        return await client.read("plugins.status", { pluginId: "ramp" });
      } catch {
        return null;
      }
    },
    { peek: () => client.peek("plugins.status", { pluginId: "ramp" }) },
  );

  const [saving, setSaving] = createSignal(false);
  const [saveError, setSaveError] = createSignal<string | null>(null);
  const [editingStart, setEditingStart] = createSignal(false);
  const [draftStart, setDraftStart] = createSignal("");
  const [startError, setStartError] = createSignal<string | undefined>(undefined);

  onMount(() => {
    heading?.focus();
    if (returnedWith() !== null) {
      const address = new URL(window.location.href);
      address.searchParams.delete("connect");
      window.history.replaceState(window.history.state, "", address.toString());
    }
    void controller?.load();
  });

  const ready = () => {
    const current = state();
    return current.step === "ready" ? current : null;
  };
  const view = () => ready()?.view ?? null;
  const reading = () => view()?.reading === true || ready()?.busy === "readNow";

  createEffect(
    on(
      () => view()?.reading === true,
      (isReading, was) => {
        if (was === true && !isReading) {
          forgetHeld();
          void pluginStatus.reload();
        }
        if (!isReading || !controller) return;
        const timer = setTimeout(() => void controller.load(), 3000);
        onCleanup(() => clearTimeout(timer));
      },
    ),
  );

  const currentBinding = createMemo(() => {
    const key = view()?.accountKey;
    const map = pluginStatus.value()?.accountMap ?? [];
    if (!key) return map[0] ?? null;
    return map.find((entry) => entry.accountKey === key) ?? null;
  });

  const liabilityOptions = createMemo<readonly RampAccountOption[]>(() => {
    const open = (chart.value()?.accounts ?? []).filter(
      (a) => a.role === "liability" && a.closedOn === null,
    );
    const boundId = currentBinding()?.ledgerAccountId;
    const cards = open.filter((a) => a.tags?.kind === "card" || a.id === boundId);
    const chosen = cards.length > 0 ? cards : open;
    return chosen.map((a) => ({ id: a.id, label: a.name }));
  });

  const hasAccount = () => {
    const stage = view()?.stage;
    return stage === "connected" || stage === "stopped";
  };

  const canConfigure = () => {
    const role = ready()?.role;
    return role === "owner" || role === "admin";
  };

  async function saveAccountBinding(ledgerAccountId: string, startOn?: string) {
    const key = view()?.accountKey;
    if (!key) return;
    setSaveError(null);
    setSaving(true);
    try {
      const existing = pluginStatus.value()?.accountMap ?? [];
      const preserved = existing.filter((entry) => entry.accountKey !== key);
      const effectiveStart = startOn ?? currentBinding()?.startOn ?? undefined;
      await client.write(
        "plugins.configure",
        {
          pluginId: "ramp",
          accountMap: [
            ...preserved,
            {
              accountKey: key,
              ledgerAccountId,
              ...(effectiveStart ? { startOn: effectiveStart } : {}),
            },
          ],
        },
        `ramp:configure:${Date.now()}`,
      );
      forgetHeld();
      await pluginStatus.reload();
      if (view()?.stage === "connected" && controller) {
        await controller.readNow();
      }
    } catch (cause) {
      setSaveError(
        cause instanceof ApplicationRequestError
          ? cause.message
          : "Could not save the card account.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveStartDate() {
    const next = draftStart().trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) {
      setStartError("Enter a date as YYYY-MM-DD.");
      return;
    }
    const ledgerId = currentBinding()?.ledgerAccountId;
    if (!ledgerId) {
      setStartError("Choose a card account first.");
      return;
    }
    setStartError(undefined);
    await saveAccountBinding(ledgerId, next);
    if (!saveError()) setEditingStart(false);
  }

  const dateline = (): string | null => {
    if (reading()) return "Syncing now…";
    const at = view()?.syncedAt ?? null;
    if (at === null) return null;
    return `${view()?.stage === "stopped" ? "Last updated" : "Updated"} ${formatInstant(at)}`;
  };

  const note = (): string | undefined => {
    const current = view();
    if (current?.stage === "stopped") return "Disconnected";
    if (current?.env === "sandbox") return "Sandbox";
    return undefined;
  };

  const attention = (): string | null => {
    const err = ready()?.error;
    if (err) return err;
    const current = view();
    if (current?.stage === "connected" && !currentBinding()?.ledgerAccountId) {
      return "Choose a credit card account below so Ramp transactions know where to book.";
    }
    return current?.problem ?? null;
  };

  const connectButton = () => (
    <Button
      label="Connect Ramp"
      pendingLabel="Opening Ramp…"
      pending={ready()?.busy === "connect"}
      disabled={(ready()?.busy ?? null) !== null}
      onClick={() => {
        setTold(null);
        void controller?.connect();
      }}
    />
  );

  const headerAction = () => {
    const current = view();
    const busy = ready()?.busy ?? null;
    if (hasAccount() && current?.stage === "connected") {
      const actions: { id: string; label: string; onSelect: () => void }[] = [];
      if (canConfigure() && currentBinding()?.ledgerAccountId) {
        actions.push({
          id: "change-start",
          label: "Change start date",
          onSelect: () => {
            setDraftStart(currentBinding()?.startOn ?? "");
            setStartError(undefined);
            setEditingStart(true);
          },
        });
      }
      if (current.canDisconnect) {
        actions.push({
          id: "disconnect",
          label: "Disconnect",
          onSelect: () => controller?.askToStop(),
        });
      }
      return (
        <div class="rt-ramp-head-actions">
          <Show when={current.canReadNow}>
            <Button
              variant="secondary"
              label="Sync now"
              pendingLabel="Syncing…"
              pending={reading()}
              disabled={reading() || busy !== null}
              onClick={() => {
                setTold(null);
                void controller?.readNow();
              }}
            />
          </Show>
          <Show when={actions.length > 0}>
            <RowMenu id="rt-ramp-page-actions" label="Ramp actions" actions={actions} />
          </Show>
        </div>
      );
    }
    return (
      <Show when={hasAccount() && current?.stage !== "connected" && current?.canConnect}>
        {connectButton()}
      </Show>
    );
  };

  return (
    <section class="rt-ramp-page" aria-labelledby="ramp-title">
      <PageHeader
        titleId="ramp-title"
        titleRef={(el) => {
          heading = el;
        }}
        title="Ramp"
        description={
          view()?.stage === "connected"
            ? "Cleared corporate card charges, memos, and receipts sync automatically with read-only access."
            : undefined
        }
        actions={headerAction()}
      />

      <Show when={told()}>
        {(notice) => (
          <Notice
            title={notice().text}
            tone={notice().tone === "problem" ? "problem" : "info"}
            role={notice().tone === "problem" ? "alert" : "status"}
          />
        )}
      </Show>

      <Show when={state().step === "problem"}>
        <Notice title="Ramp is unavailable" tone="problem" role="alert">
          <p>
            {(() => {
              const current = state();
              return current.step === "problem" ? current.message : "";
            })()}
          </p>
        </Notice>
      </Show>

      <Show
        when={state().step !== "loading"}
        fallback={<PageSkeleton shape="statement" label="Checking Ramp connection…" />}
      >
        <Show when={!hasAccount() && state().step === "ready"}>
          <div class="rt-ramp-empty">
            <p class="rt-ramp-empty-lead">
              {view()?.stage === "unavailable"
                ? "Connecting Ramp is not available on this service yet."
                : view()?.canConnect
                  ? "Import cleared Ramp card transactions, cardholder memos, and receipts automatically with read-only access."
                  : "An owner can connect this workspace to Ramp."}
            </p>
            <Show when={view()?.canConnect}>{connectButton()}</Show>
          </div>
        </Show>

        <Show when={hasAccount()}>
          <RampAccount
            businessName={view()?.businessName}
            note={note()}
            startOn={currentBinding()?.startOn ?? null}
            dateline={dateline()}
            attention={attention()}
            ledgerAccountId={currentBinding()?.ledgerAccountId ?? null}
            accountOptions={liabilityOptions()}
            canConfigure={canConfigure() && view()?.stage === "connected"}
            saving={saving()}
            saveError={saveError()}
            onSaveAccount={(id) => void saveAccountBinding(id)}
            inboxHref="/inbox"
            renderLink={(href, children) => <AppLink href={href}>{children}</AppLink>}
          />
        </Show>
      </Show>

      <Show when={editingStart()}>
        <Dialog
          open={true}
          title="Change start date"
          onOpenChange={(open) => {
            if (!open && !saving()) setEditingStart(false);
          }}
          footer={
            <>
              <DialogClose {...buttonAttrs({ variant: "secondary" })}>Cancel</DialogClose>
              <Button
                label="Save"
                pendingLabel="Saving…"
                pending={saving()}
                onClick={() => void saveStartDate()}
              />
            </>
          }
        >
          <div class="rt-ramp-start-dialog">
            <DateField
              id="ramp-change-start-date"
              label="Import transactions from"
              hint="Transactions settled on or after this date are imported automatically."
              error={startError()}
              value={draftStart()}
              onChange={(value) => {
                setDraftStart(value);
                setStartError(undefined);
              }}
            />
          </div>
        </Dialog>
      </Show>

      <Show when={ready()?.stopping}>
        <Dialog
          open={true}
          role="alertdialog"
          title="Disconnect Ramp?"
          description="Rastrata will revoke its read-only Ramp access token and stop importing new charges. Transactions and receipts already in your books stay."
          onOpenChange={(open) => {
            if (!open) controller?.keepReading();
          }}
          footer={
            <>
              <DialogClose {...buttonAttrs({ variant: "secondary" })}>Keep syncing</DialogClose>
              <Button
                variant="danger"
                label="Disconnect"
                pending={ready()?.busy === "disconnect"}
                onClick={() => {
                  setTold(null);
                  void controller?.stop();
                }}
              />
            </>
          }
        />
      </Show>
    </section>
  );
}
