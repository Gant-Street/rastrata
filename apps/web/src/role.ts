/** The person's role in the open workspace, and what a role may do: read once from the control plane, so
 * a screen can leave out what is not theirs to do (a member is not offered the owner's setup steps) and
 * skip a read the service would refuse. The service still decides every request for itself. */
import { ROLE_PERMISSIONS } from "@rastrata/application/member";
import type { Role } from "./account";
import { currentAccount } from "./boot";
import { capabilities } from "./capabilities";
import { openWorkspace } from "./new-book";

let cached: { readonly workspace: string; readonly role: Promise<Role | null> } | undefined;
let settled: { readonly workspace: string; readonly role: Role | null } | undefined;

/** The role in the open workspace; "owner" on a service with no accounts (one person's own install); null
 * when the workspaces could not be read, which a page takes as "not known", never as "may not". */
export function currentRole(): Promise<Role | null> {
  const account = currentAccount();
  const workspace = openWorkspace();
  if (!capabilities().accounts || !account || !workspace) return Promise.resolve("owner");
  const known = account.knownWorkspace(workspace)?.role;
  if (known) {
    settled = { workspace, role: known };
    return Promise.resolve(known);
  }
  if (cached?.workspace !== workspace) {
    const role = account.workspaces().then(
      (list) => (list.ok ? (list.value.find((item) => item.id === workspace)?.role ?? null) : null),
      () => null,
    );
    cached = { workspace, role };
    void role.then((resolved) => {
      if (cached?.workspace === workspace) settled = { workspace, role: resolved };
    });
  }
  return cached.role;
}

/** Synchronously reads the known role for the open workspace (falling back to `fallback`, such as
 * `book.get`'s `member.role`, before `currentRole()` has settled). */
export function peekRole(fallback?: Role | null): Role | null {
  const account = currentAccount();
  const workspace = openWorkspace();
  if (!capabilities().accounts || !account || !workspace) return "owner";
  const known = account.knownWorkspace(workspace)?.role;
  if (known) return known;
  if (settled?.workspace === workspace) return settled.role;
  return fallback ?? null;
}

/** Whether a role holds a permission. A role that is not known is not refused anything here: the service
 * answers for itself. */
export function may(role: Role | null | undefined, permission: string): boolean {
  if (role === null || role === undefined) return true;
  return (ROLE_PERMISSIONS[role] as readonly string[]).includes(permission);
}
