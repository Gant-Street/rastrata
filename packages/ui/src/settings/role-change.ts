import { settingsWords } from "./words";

/** A member's role in a workspace (the control plane's names; the page shows its own words for them). */
export type MemberRole = "owner" | "admin" | "accountant" | "member";

/** One change of role, as the page knows it: whose, from what, to what. */
export interface RoleChange {
  /** How the page names the person: their email address. */
  readonly who: string;
  /** The person changing it is changing their own. */
  readonly you: boolean;
  readonly from: MemberRole;
  readonly to: MemberRole;
}

/** What the page asks before a change, in plain words; null when the change happens as it is picked. */
export interface RoleQuestion {
  readonly title: string;
  readonly body: string;
  readonly confirm: string;
  /** Giving up your own access is said like leaving; making an owner is not a loss. */
  readonly variant: "primary" | "danger";
}

const RANK: Readonly<Record<MemberRole, number>> = { owner: 3, admin: 2, accountant: 1, member: 0 };

/**
 * Whether a role change is asked about first, and what the question says. Two changes are asked about, as
 * GitHub, Google Workspace and QuickBooks ask: making someone an owner (they can then change anyone's access,
 * yours too) and lowering your own role (you may not be able to undo it). Every other change happens the moment
 * it is picked, and can be changed back the same way.
 */
export function roleChangeQuestion(change: RoleChange): RoleQuestion | null {
  const w = settingsWords.members;
  if (change.from === change.to) return null;
  if (change.you && RANK[change.to] < RANK[change.from])
    return {
      title: w.lowerYoursTitle(change.to),
      body: w.lowerYoursBody(change.to),
      confirm: w.lowerYoursConfirm,
      variant: "danger",
    };
  if (change.to === "owner" && !change.you)
    return {
      title: w.makeOwnerTitle(change.who),
      body: w.makeOwnerBody,
      confirm: w.makeOwnerConfirm,
      variant: "primary",
    };
  return null;
}
