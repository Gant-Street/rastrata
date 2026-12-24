/** Short-lived in-memory view cache for control-plane Settings screens (Team, Billing, Bank accounts,
 * Stripe, Ramp, Agents, Workspace) so switching Settings tabs paints the last-known view on Frame 0
 * while each controller refreshes quietly behind it. Keyed by `authorizationScope()`, never written to
 * disk, and wiped on sign-out or test reset (`held.ts`). */
import { authorizationScope } from "./ambient.ts";

const views = new Map<string, unknown>();

const scopedKey = (name: string): string => `${authorizationScope()}\n${name}`;

export function peekView<T>(name: string): T | undefined {
  return views.get(scopedKey(name)) as T | undefined;
}

export function putView<T>(name: string, value: T): void {
  views.set(scopedKey(name), value);
}

export function clearViews(): void {
  views.clear();
}
