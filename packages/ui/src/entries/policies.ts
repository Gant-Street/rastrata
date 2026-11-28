import { cleanEntryText } from "./quick-entry";
import { businessWords as words } from "./words";

export const MAX_POLICIES = 25;
export const MAX_POLICY_LINE = 400;
export const MAX_POLICIES_TOTAL = 4_000;

export function normalizePolicyLines(lines: readonly string[] | undefined): string[] {
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const raw of lines ?? []) {
    const line = cleanEntryText(raw, MAX_POLICY_LINE);
    if (line === "" || seen.has(line)) continue;
    seen.add(line);
    cleaned.push(line);
  }
  return cleaned;
}

export function samePolicies(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): boolean {
  const a = normalizePolicyLines(left);
  const b = normalizePolicyLines(right);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function policiesFromText(text: string): string[] {
  return normalizePolicyLines(text.replace(/\r\n?/g, "\n").split("\n"));
}

export function policiesProblem(text: string): string | undefined {
  const rawLines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "");
  const deduped = [...new Set(rawLines)];
  if (deduped.length > MAX_POLICIES) return words.policiesTooMany;
  if (deduped.some((line) => line.length > MAX_POLICY_LINE)) return words.policiesLineTooLong;
  const total = deduped.reduce((sum, line) => sum + line.length, 0);
  if (total > MAX_POLICIES_TOTAL) return words.policiesTooLong;
  return undefined;
}
