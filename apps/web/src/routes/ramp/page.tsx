import {
  Button,
  buttonAttrs,
  DateField,
  Dialog,
  DialogClose,
  Notice,
  PageHeader,
  PageSkeleton,
  RAMP_NEW_ACCOUNT,
  RampAccount,
  type RampAccountOption,
  RowMenu,
  rampSuggestion,
  rampWords,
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
import { createBankAccount } from "../accounting/create-bank-account";
import { bankingSummary } from "../ingest/summary";

const returnedWith = (): string | null => new URL(window.location.href).searchParams.get("connect");

/** Settings -> Ramp: one-click Build with Ramp OAuth connection, where Ramp's cards go in the books (the card account
 * the books hold chosen already, or a new "Ramp card" made when they hold none; saved only when the person presses
 * Save), what waits for review, on-demand sync, start-date editing, and two-step disconnect. */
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
  // What waits for review in the card account, as Banks and cards shows it.
  const banking = bankingSummary();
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
    void banking.reload(30_000);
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

  const openLiabilities = createMemo(() =>
    (chart.value()?.accounts ?? []).filter((a) => a.role === "liability" && a.closedOn === null),
  );
  /** The accounts the chart marks as cards (and the one Ramp goes into now, whatever it is). */
  const cardOptions = createMemo<readonly RampAccountOption[]>(() => {
    const boundId = currentBinding()?.ledgerAccountId;
    return openLiabilities()
      .filter((a) => a.tags?.kind === "card" || a.id === boundId)
      .map((a) => ({ id: a.id, label: a.name }));
  });
  /** The picker's accounts: the cards, or every open liability when the chart marks none as a card. */
  const liabilityOptions = createMemo<readonly RampAccountOption[]>(() =>
    cardOptions().length > 0
      ? cardOptions()
      : openLiabilities().map((a) => ({ id: a.id, label: a.name })),
  );
  /** The answer chosen before the owner is asked: from the card accounts, or, when the chart marks none as a card, the
   * one account named for Ramp; a new "Ramp card" when there is neither. */
  const suggested = createMemo(() =>
    rampSuggestion(
      cardOptions().length > 0
        ? cardOptions()
        : liabilityOptions().filter((option) => /\bramp\b/i.test(option.label)),
      true,
    ),
  );
  /** What the books hold for the bound account: what waits for review, and where. */
  const review = createMemo(() => {
    const id = currentBinding()?.ledgerAccountId;
    const tile = id ? banking.tiles().find((item) => item.accountId === id) : undefined;
    return id && tile
      ? { count: tile.toReview, href: `/inbox?account=${encodeURIComponent(id)}` }
      : null;
  });

  const hasAccount = () => {
    const stage = view()?.stage;
    return stage === "connected" || stage === "stopped";
  };

  const canConfigure = () => {
    const role = ready()?.role;
    return role === "owner" || role === "admin";
  };

  /** Save where Ramp's cards go. The choice `RAMP_NEW_ACCOUNT` makes the card account "Ramp card" first. */
  async function saveAccountBinding(choice: string, startOn?: string) {
    const key = view()?.accountKey;
    if (!key) return;
    setSaveError(null);
    setSaving(true);
    try {
      let ledgerAccountId = choice;
      if (choice === RAMP_NEW_ACCOUNT) {
        const list = chart.value();
        if (!list) throw new Error("Your accounts could not be read. Try again in a moment.");
        const made = await createBankAccount(
          client,
          list,
          { name: rampWords.newAccountName, kind: "card" },
          "ramp:create",
        );
        ledgerAccountId = made.account.id;
        await chart.reload();
      }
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
        "ramp:configure",
      );
      forgetHeld();
      await pluginStatus.reload();
      if (view()?.stage === "connected" && controller) {
        await controller.readNow();
      }
      void banking.reload();
    } catch (cause) {
      setSaveError(
        cause instanceof ApplicationRequestError || (cause instanceof Error && cause.message !== "")
          ? cause.message
          : "The card account could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveStartDate() {
    const next = draftStart().trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) {
      setStartError("Enter a valid date.");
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
    if (current?.env === "sandbox") return "Test mode";
    return undefined;
  };

  const attention = (): string | null => {
    const err = ready()?.error;
    if (err) return err;
    // Where the cards go is asked in its own place, with its own orange square; this is for anything else.
    return view()?.problem ?? null;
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
                  : "An owner can connect this business to Ramp."}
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
            ledgerHref={(() => {
              const id = currentBinding()?.ledgerAccountId;
              return id ? `/ledger?accountId=${encodeURIComponent(id)}` : undefined;
            })()}
            accountOptions={liabilityOptions()}
            newAccountName={rampWords.newAccountName}
            suggested={suggested()}
            canConfigure={canConfigure() && view()?.stage === "connected"}
            saving={saving()}
            saveError={saveError()}
            onSaveAccount={(id) => void saveAccountBinding(id)}
            review={review()}
            renderLink={(href, children, attrs) => (
              <AppLink {...attrs} href={href}>
                {children}
              </AppLink>
            )}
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
          description="Rastrata will disconnect from Ramp and stop importing new charges. Transactions and receipts already in your books stay."
          onOpenChange={(open) => {
            if (!open) controller?.keepReading();
          }}
          footer={
            <>
              <DialogClose {...buttonAttrs({ variant: "secondary" })}>Cancel</DialogClose>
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
