/** State machine for the hosted Ramp OAuth screen (`/settings/ramp`), mirroring
 * `stripe-app-controller.ts`: zero DOM dependencies, role-checked actions, polling while syncing,
 * and plain-language status notices. */
import type { RampAppConnections, Result, Role, WorkspaceSummary } from "./account.ts";

export interface RampAppControl {
  scope(): string | null;
  knownWorkspace?(id: string): WorkspaceSummary | undefined;
  workspace(id: string): Promise<Result<{ workspace: WorkspaceSummary }>>;
  rampAppConnection(workspace: string): Promise<Result<RampAppConnections>>;
  rampAppStart(workspace: string): Promise<Result<{ url: string }>>;
  rampAppDisconnect(workspace: string): Promise<Result<unknown>>;
  rampAppReadNow(workspace: string): Promise<Result<unknown>>;
}

export type RampAppBusy = "connect" | "readNow" | "disconnect" | null;

export interface RampAppView {
  readonly stage: "unavailable" | "none" | "connected" | "stopped";
  readonly businessId: string | null;
  readonly businessName: string | null;
  readonly accountKey: string | null;
  readonly env: "production" | "sandbox";
  readonly connectedAt: string | null;
  readonly syncedAt: string | null;
  readonly reading: boolean;
  readonly problem: string | null;
  readonly needsAccount: boolean;
  readonly canConnect: boolean;
  readonly canReadNow: boolean;
  readonly canDisconnect: boolean;
}

export interface RampAppNotice {
  readonly tone: "info" | "problem";
  readonly text: string;
}

const MAY_CONNECT: ReadonlySet<Role> = new Set(["owner"]);
const MAY_READ: ReadonlySet<Role> = new Set(["owner", "admin"]);

export function rampProblemText(code: string | null): string | null {
  if (!code) return null;
  switch (code) {
    case "ramp_not_configured":
      return "Choose a credit card account below so Ramp transactions know where to book.";
    case "ramp_reauth_required":
      return "Ramp access expired or was revoked. Connect Ramp again to resume syncing.";
    case "workspace_read_only":
      return "These books are read-only until a subscription starts.";
    case "plugin_disabled":
      return "Ramp syncing is paused in plugin settings.";
    case "ramp_rate_limited":
      return "Ramp asked Rastrata to slow down. It will try again automatically.";
    default:
      return "Ramp could not be read. Rastrata will try again automatically.";
  }
}

export const RAMP_BACK_NOTICES: Readonly<Record<string, RampAppNotice>> = {
  connected: { tone: "info", text: "Ramp is connected." },
  cancelled: { tone: "info", text: "Ramp was not connected." },
  expired: {
    tone: "problem",
    text: "The Ramp connection timed out. Press Connect Ramp to try again.",
  },
  other_account: {
    tone: "problem",
    text: "These books already read a different Ramp business. Add a separate business for another company.",
  },
  other_mode: {
    tone: "problem",
    text: "These books hold the other Ramp environment (sandbox vs live). Add a separate business.",
  },
  signin: { tone: "problem", text: "Sign in to connect Ramp." },
  unavailable: { tone: "problem", text: "Connecting Ramp is not available yet." },
  failed: { tone: "problem", text: "Ramp could not be connected. Nothing was changed." },
};

export function rampNoticeOf(outcome: string | null): RampAppNotice | null {
  if (!outcome) return null;
  return RAMP_BACK_NOTICES[outcome] ?? null;
}

export function rampViewOf(role: Role, standing: RampAppConnections | null): RampAppView {
  const mayConnect = MAY_CONNECT.has(role);
  const none: RampAppView = {
    stage: "none",
    businessId: null,
    businessName: null,
    accountKey: null,
    env: "production",
    connectedAt: null,
    syncedAt: null,
    reading: false,
    problem: null,
    needsAccount: false,
    canConnect: false,
    canReadNow: false,
    canDisconnect: false,
  };
  if (standing === null) return none;
  if (!standing.available && standing.connection === null) return { ...none, stage: "unavailable" };
  const conn = standing.connection;
  if (conn === null) return { ...none, canConnect: mayConnect && standing.available };
  const problem = rampProblemText(conn.problem);
  if (conn.state === "disconnected") {
    return {
      ...none,
      stage: "stopped",
      businessId: conn.businessId,
      businessName: conn.businessName,
      accountKey: conn.accountKey,
      env: conn.env,
      connectedAt: conn.connectedAt,
      syncedAt: conn.syncedAt,
      problem,
      canConnect: mayConnect && standing.available,
    };
  }
  return {
    stage: "connected",
    businessId: conn.businessId,
    businessName: conn.businessName,
    accountKey: conn.accountKey,
    env: conn.env,
    connectedAt: conn.connectedAt,
    syncedAt: conn.syncedAt,
    reading: conn.reading,
    problem,
    needsAccount: conn.problem === "ramp_not_configured",
    canConnect: false,
    canReadNow: MAY_READ.has(role),
    canDisconnect: mayConnect,
  };
}

export type RampAppState =
  | { readonly step: "loading" }
  | { readonly step: "problem"; readonly message: string }
  | {
      readonly step: "ready";
      readonly role: Role;
      readonly view: RampAppView;
      readonly busy: RampAppBusy;
      readonly stopping: boolean;
      readonly error?: string;
    };

export interface RampAppOptions {
  readonly control: RampAppControl;
  readonly go: (address: string) => void;
  /** Last known ready state for this workspace, so returning to Ramp paints on Frame 0. */
  readonly initial?: Extract<RampAppState, { step: "ready" }>;
}

export class RampAppController {
  #state: RampAppState = { step: "loading" };
  readonly #listeners = new Set<(state: RampAppState) => void>();
  readonly #options: RampAppOptions;

  constructor(options: RampAppOptions) {
    this.#options = options;
    if (options.initial) this.#state = options.initial;
  }

  get state(): RampAppState {
    return this.#state;
  }

  subscribe(listener: (state: RampAppState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #set(state: RampAppState): void {
    this.#state = state;
    for (const listener of this.#listeners) listener(state);
  }

  #ready(): Extract<RampAppState, { step: "ready" }> | null {
    return this.#state.step === "ready" ? this.#state : null;
  }

  async load(): Promise<void> {
    const { control } = this.#options;
    const id = control.scope();
    if (id === null) {
      this.#set({ step: "problem", message: "No business is open." });
      return;
    }
    const knownRole = control.knownWorkspace?.(id)?.role;
    const detailPromise = control.workspace(id);
    const speculativeStanding =
      knownRole && MAY_READ.has(knownRole) ? control.rampAppConnection(id) : null;
    const detail = await detailPromise;
    if (!detail.ok) {
      this.#fail(detail.message);
      return;
    }
    const role = detail.value.workspace.role;
    const standing = MAY_READ.has(role)
      ? await (speculativeStanding ?? control.rampAppConnection(id))
      : null;
    const known = standing?.ok ? standing.value : null;
    if (standing !== null && !standing.ok && this.#ready() === null) {
      this.#fail(standing.message);
      return;
    }
    const before = this.#ready();
    this.#set({
      step: "ready",
      role,
      view: rampViewOf(role, known),
      busy: before?.busy ?? null,
      stopping: before?.stopping ?? false,
      ...(before?.error ? { error: before.error } : {}),
    });
  }

  #fail(message: string): void {
    const ready = this.#ready();
    if (ready) this.#set({ ...ready, error: message });
    else this.#set({ step: "problem", message });
  }

  async #act(
    kind: Exclude<RampAppBusy, null>,
    work: (id: string) => Promise<Result<unknown>>,
    then: () => void = () => {},
  ): Promise<void> {
    const id = this.#options.control.scope();
    const ready = this.#ready();
    if (id === null || ready === null || ready.busy !== null) return;
    const { error: _old, ...clear } = ready;
    this.#set({ ...clear, busy: kind });
    const done = await work(id);
    if (!done.ok) {
      const current = this.#ready() ?? ready;
      this.#set({ ...current, busy: null, error: done.message });
      return;
    }
    then();
    await this.load();
    const after = this.#ready();
    if (after) this.#set({ ...after, busy: null });
  }

  connect(): Promise<void> {
    return this.#act("connect", async (id) => {
      const started = await this.#options.control.rampAppStart(id);
      if (started.ok) this.#options.go(started.value.url);
      return started;
    });
  }

  readNow(): Promise<void> {
    return this.#act("readNow", (id) => this.#options.control.rampAppReadNow(id));
  }

  askToStop(): void {
    const ready = this.#ready();
    if (ready) this.#set({ ...ready, stopping: true });
  }

  keepReading(): void {
    const ready = this.#ready();
    if (ready) this.#set({ ...ready, stopping: false });
  }

  async stop(): Promise<void> {
    await this.#act(
      "disconnect",
      (id) => this.#options.control.rampAppDisconnect(id),
      () => {
        const ready = this.#ready();
        if (ready) this.#set({ ...ready, stopping: false });
      },
    );
  }
}
