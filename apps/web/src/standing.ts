import { createSignal } from "solid-js";
import type { WorkspaceSummary } from "./account";

/** Dispatched on `window` when checkout finishes or billing standing changes so the shell reloads the banner immediately. */
export const BILLING_UPDATED_EVENT = "rastrata:billing-updated";
/** Dispatched on `window` when the active workspace is renamed so the header switcher updates immediately. */
export const WORKSPACE_RENAMED_EVENT = "rastrata:workspace-renamed";

const [standing, setStanding] = createSignal<WorkspaceSummary | null>(null);
const [readOnlyOverride, setReadOnlyOverride] = createSignal<boolean | null>(null);

/** Current active workspace summary (including billing standing on hosted installs), or null. */
export const workspaceStanding = (): WorkspaceSummary | null => standing();

/** Set by the shell from `/auth/workspaces/:id` or the token boot bundle. */
export const setWorkspaceStanding = (value: WorkspaceSummary | null): void => {
  setStanding(value);
  setReadOnlyOverride(null);
};

/** Whether the active workspace's owning account is currently in read-only billing state. */
export const workspaceReadOnly = (): boolean =>
  readOnlyOverride() ?? standing()?.billing?.readOnly === true;

/** Set directly in tests or by the shell when only the read-only flag is updated. */
export const setWorkspaceReadOnly = (value: boolean): void => {
  setReadOnlyOverride(value);
};
