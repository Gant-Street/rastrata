import {
  AgentCliDialog,
  AgentConnectedList,
  AgentDisconnectDialog,
  AgentMcpCard,
  AgentTerminalCard,
  agentDisconnectId,
  agentWords,
  Button,
  connectCommand,
  Notice,
  PageHeader,
  PageSkeleton,
} from "@rastrata/ui";
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from "solid-js";
import type { Account } from "../../account";
import {
  type AgentChoiceId,
  AgentKeysController,
  type AgentKeysState,
  type AgentKeysView,
} from "../../agent-keys-controller";
import { currentAccount, START_PATH } from "../../boot";
import { SITE } from "../../links";
import { returnAfterSignIn } from "../../return-after-sign-in";
import { peekView, putView } from "../../view-cache";
import { keysWords as words } from "./keys-words";
import { AgentAccessPage } from "./page";

const PATH = "/settings/agent";
/** What the person had chosen when they were sent to sign in again: on the way back the command is asked for with it, so that they do not press the button twice. For this
 * tab only, and taken out as it is read. */
const RESUME_KEY = "rastrata:agents:resume";
/** How often the page asks whether the code on the screen was used. */
const CHECK_EVERY_MS = 3000;

function takeResume(): AgentChoiceId | undefined {
  try {
    const kept = window.sessionStorage.getItem(RESUME_KEY);
    window.sessionStorage.removeItem(RESUME_KEY);
    return kept === "draft" || kept === "read-only" || kept === "auto" ? kept : undefined;
  } catch {
    return undefined;
  }
}

/** Settings, Agents: on a hosted workspace, follows mature incumbent conventions (Midday, Linear,
 * Stripe, GitHub): connected agents table first when populated, then a block for each kind of agent named
 * for the tool a person uses: Claude or ChatGPT (the connector address), and a terminal agent (a button that
 * opens the one-time command dialog). */
export function AgentsPage() {
  const account = currentAccount();
  return (
    <Show when={account} fallback={<AgentAccessPage />}>
      {(present) => {
        const resumed = takeResume();
        const cached = resumed ? undefined : peekView<AgentKeysView>("settings:agent-keys");
        const controller = new AgentKeysController({
          account: present(),
          choice: resumed,
          ...(cached ? { initial: cached } : {}),
        });
        return (
          <KeysBody controller={controller} account={present()} resume={resumed !== undefined} />
        );
      }}
    </Show>
  );
}

function KeysBody(props: {
  readonly controller: AgentKeysController;
  readonly account: Account;
  readonly resume: boolean;
}) {
  const [state, setState] = createSignal<AgentKeysState>(props.controller.state);
  const [cliOpen, setCliOpen] = createSignal(props.resume);

  onCleanup(
    props.controller.subscribe((next) => {
      setState(next);
      if (next.step === "ready") {
        putView<AgentKeysView>("settings:agent-keys", {
          ...next.view,
          code: null,
          getting: false,
          problem: null,
          needsSignIn: false,
          ranOut: false,
          connected: null,
          disconnecting: null,
          disconnectPending: false,
          disconnectFailed: false,
          removing: null,
          removeFailed: null,
          announcement: "",
        });
      }
    }),
  );

  onMount(() => {
    void props.controller.load().then(() => {
      if (props.resume) {
        setCliOpen(true);
        void props.controller.getCommand();
      }
    });
  });

  const view = createMemo<AgentKeysView | null>(() => {
    const current = state();
    return current.step === "ready" ? current.view : null;
  });
  const problem = () => {
    const current = state();
    return current.step === "problem" ? current.message : null;
  };

  // While a code is on the screen: poll whether the CLI exchanged it so the dialog confirms and
  // the Connected table updates live with no reload.
  createEffect(
    on(
      () => view()?.code ?? null,
      (code) => {
        if (code === null) return;
        const timer = window.setInterval(() => void props.controller.check(), CHECK_EVERY_MS);
        onCleanup(() => window.clearInterval(timer));
      },
    ),
  );

  return (
    <section class="rt-stack rt-agent-page" aria-labelledby="agent-access-title">
      <PageHeader
        titleId="agent-access-title"
        title={agentWords.title}
        description={agentWords.intro}
      />
      <Show when={state().step === "loading"}>
        <PageSkeleton shape="table" label={words.loading} />
      </Show>
      <Show when={problem()}>
        {(message) => (
          <Notice title={words.failed} tone="problem" role="alert">
            <p>{message()}</p>
            <Button
              variant="secondary"
              label={agentWords.retry}
              onClick={() => void props.controller.load()}
            />
          </Notice>
        )}
      </Show>
      <Show when={view()}>
        {(ready) => (
          <Ready
            view={ready()}
            controller={props.controller}
            account={props.account}
            cliOpen={cliOpen()}
            onCliOpenChange={setCliOpen}
          />
        )}
      </Show>
    </section>
  );
}

function Ready(props: {
  readonly view: AgentKeysView;
  readonly controller: AgentKeysController;
  readonly account: Account;
  readonly cliOpen: boolean;
  readonly onCliOpenChange: (open: boolean) => void;
}) {
  const signInAgain = async () => {
    try {
      window.sessionStorage.setItem(RESUME_KEY, props.view.choice);
    } catch {
      // They press the button once more when they are back.
    }
    returnAfterSignIn(PATH);
    await props.account.signOut();
    window.location.assign(START_PATH);
  };
  return (
    <>
      <span class="rt-sr-only" role="status">
        {props.view.announcement}
      </span>
      <AgentConnectedList
        rows={props.view.rows}
        disconnecting={props.view.disconnectPending ? props.view.disconnecting?.id : undefined}
        onDisconnect={(row) => props.controller.askDisconnect(row)}
        onRemove={(row) => void props.controller.remove(row)}
        removing={props.view.removing ?? undefined}
        removeFailed={props.view.removeFailed ?? undefined}
        changesHref={
          props.view.canSeeChanges && props.view.rows.length > 0 ? "/changes?who=agent" : undefined
        }
      />
      <AgentMcpCard url={`${window.location.origin}/mcp`} />
      <AgentTerminalCard
        onConnect={() => {
          props.controller.resetConnect();
          props.onCliOpenChange(true);
        }}
      />
      <AgentCliDialog
        open={props.cliOpen}
        onOpenChange={props.onCliOpenChange}
        choices={props.view.choices}
        choice={props.view.choice}
        onChoice={(choice) => props.controller.choose(choice)}
        command={
          props.view.code ? connectCommand(props.view.code.code, window.location.origin) : null
        }
        onGetCommand={props.view.needsSignIn ? undefined : () => void props.controller.getCommand()}
        pending={props.view.getting}
        problem={props.view.problem ?? undefined}
        once
        installHref={`${SITE}/install/#command-line`}
        ranOut={props.view.ranOut}
        connected={props.view.connected ?? undefined}
      >
        <Show when={props.view.needsSignIn}>
          <Notice title={words.signInAgain} tone="review" role="alert">
            <p>{words.signInAgainBody}</p>
            <Button
              variant="primary"
              label={words.signInAgainButton}
              onClick={() => void signInAgain()}
            />
          </Notice>
        </Show>
      </AgentCliDialog>
      <AgentDisconnectDialog
        agent={props.view.disconnecting}
        // A key is good for one short-lived token after the next; the last one it took lives five minutes
        // (AGENT_TOKEN_TTL_SECONDS in the application package).
        stopsWithinMinutes={5}
        pending={props.view.disconnectPending}
        failed={props.view.disconnectFailed}
        onConfirm={() => void props.controller.disconnect()}
        onCancel={() => {
          const row = props.view.disconnecting;
          props.controller.cancelDisconnect();
          if (row) document.getElementById(agentDisconnectId(row.id))?.focus();
        }}
      />
    </>
  );
}
