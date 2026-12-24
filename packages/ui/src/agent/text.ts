import { formatAge, formatDate } from "../format";
import { EXPIRING_SOON_DAYS } from "./summary";
import type {
  AgentChoice,
  AgentChoiceId,
  AgentConnectedRow,
  AgentTokenRow,
  TokenPermission,
} from "./types";
import { permissionWords, words } from "./words";

/** The three choices, in the order the page offers them: Auto (full access) first as the default. */
export const AGENT_CHOICES: readonly AgentChoice[] = [
  { id: "auto", permissions: ["read", "draft", "post", "configure", "correct", "close"] },
  { id: "draft", permissions: ["read", "draft"] },
  { id: "read-only", permissions: ["read"] },
];

/** The choices a person may give: those whose every permission they hold themselves. */
export function choicesFor(grantable: readonly TokenPermission[]): readonly AgentChoice[] {
  return AGENT_CHOICES.filter((choice) =>
    choice.permissions.every((permission) => grantable.includes(permission)),
  );
}

/** `Read, Draft, Post`: names, never codes, in the order a person thinks of them. */
export function permissionList(permissions: readonly TokenPermission[]): string {
  return permissions.map((permission) => permissionWords[permission].name).join(", ");
}

const choiceOf = (permissions: readonly TokenPermission[]): AgentChoice | undefined => {
  const held = [...permissions].sort().join(",");
  return AGENT_CHOICES.find((item) => [...item.permissions].sort().join(",") === held);
};

/** What a set of permissions is called: always a mode name, the choice it is ("Prepare"), or "Custom" for a
 * set made another way (the command line, the API). */
export function accessName(permissions: readonly TokenPermission[]): string {
  const choice = choiceOf(permissions);
  return choice ? words.choices[choice.id].name : words.customAccess;
}

/** For a "Custom" set, what it holds by name ("Read, Draft, Post"), said under the mode; nothing for a mode. */
export function accessDetail(permissions: readonly TokenPermission[]): string | undefined {
  return choiceOf(permissions) ? undefined : permissionList(permissions);
}

/** The command a person runs. A workspace at the service's own address needs only the code; any other
 * (a copy for trying things out) names its address, since the command line would not find it. */
export function connectCommand(code: string, origin?: string | undefined): string {
  return origin === undefined || origin === "https://app.rastrata.com"
    ? `rastrata connect ${code}`
    : `rastrata connect ${code} --endpoint ${origin}`;
}

/** The command on a computer that runs the service itself: no code, since its owner is the one asking. */
export const localConnectCommand = (choice: AgentChoiceId): string =>
  choice === "auto" ? "rastrata connect" : `rastrata connect --preset ${choice}`;

/** The rows of the list from the tokens of a book: those that work, and those that ran out in the last
 * thirty days (so that an agent that stopped is explained). One a person revoked is their own doing. */
export function connectedRows(
  tokens: readonly AgentTokenRow[],
  now: Date,
  owner?: (token: AgentTokenRow) => string | undefined,
): readonly AgentConnectedRow[] {
  const recent = now.getTime() - 30 * 86_400_000;
  return tokens
    .filter(
      (token) =>
        token.status === "active" ||
        (token.status === "expired" && Date.parse(token.expiresAt) >= recent),
    )
    .map((token) => ({
      id: token.id,
      name: token.label,
      permissions: token.permissions,
      status: token.status === "active" ? ("active" as const) : ("expired" as const),
      expiresAt: token.expiresAt,
      lastUsedAt: token.lastUsedAt,
      owner: owner?.(token),
    }));
}

/** When an agent was last used: how long ago, or "Never". */
export function lastUsedText(row: AgentConnectedRow, now: Date): string {
  return row.lastUsedAt ? words.used(formatAge(row.lastUsedAt, now)) : words.notUsed;
}

/** Whether what ends it is a year without use: a connector that works, until its last few days, when the day is said. */
export function endsUnused(row: AgentConnectedRow, now: Date): boolean {
  return row.renews === true && row.status === "active" && !expiresSoon(row, now);
}

/** When it stops working, or stopped: the day, in its own column. */
export function expiresText(row: AgentConnectedRow, now: Date): string {
  return endsUnused(row, now) ? words.expiresUnused : formatDate(row.expiresAt);
}

/** Whether it stops working within the next few days, so that the date is said with the attention mark. */
export function expiresSoon(row: AgentConnectedRow, now: Date): boolean {
  return (
    row.status === "active" &&
    Date.parse(row.expiresAt) - now.getTime() <= EXPIRING_SOON_DAYS * 86_400_000
  );
}

/** Compact single-line summary for narrow screens or assistive labels. */
export function connectedLine(row: AgentConnectedRow, now: Date): string {
  const parts = [
    accessName(row.permissions),
    lastUsedText(row, now),
    endsUnused(row, now)
      ? words.expiresUnusedLine
      : `${row.status === "active" ? words.colExpires : words.colEnded} ${expiresText(row, now)}`,
  ];
  if (row.owner) parts.push(row.owner);
  return parts.join(", ");
}
