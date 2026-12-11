import { formatAge, formatBytes, formatCount, formatDuration, formatInstant } from "../format";
import type { BackupView, SafetyClock } from "./types";

/** "just now", "12 minutes ago", "30 hours ago", "3 days ago". */
export const relativeTime = (clock: SafetyClock, iso: string): string => formatAge(iso, clock.now);

/** An instant on the viewer's own clock, "Oct 4, 2026, 1:01 PM": an entry made in the evening is
 * dated that evening. */
export const exactTime = (_clock: SafetyClock, iso: string): string => formatInstant(iso);

/** How long until a moment, as a person says it: "in a few minutes", "in about 21 hours", "in about 3 days".
 * A moment already past is "any minute now": the timer is late, not wrong. */
export function untilTime(clock: SafetyClock, iso: string): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const minutes = Math.round((at - clock.now.getTime()) / 60_000);
  if (minutes < 1) return "any minute now";
  if (minutes < 5) return "in a few minutes";
  if (minutes < 90) return `in about ${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `in about ${hours} hour${hours === 1 ? "" : "s"}`;
  return `in about ${Math.round(hours / 24)} days`;
}

/** 1.8 MiB, 340 KiB, 2.1 GiB. */
export const sizeText = formatBytes;

/** 380 ms, 41 s, 2 min 5 s, 1 h 3 min. */
export const durationText = formatDuration;

/** A duration as a person says it, in whole words: "under a second", "41 seconds", "2 minutes", "1 hour and 3
 * minutes". */
export function spokenDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const unit = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  if (seconds < 1) return "under a second";
  if (seconds < 90) return unit(seconds, "second");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return unit(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? unit(hours, "hour") : `${unit(hours, "hour")} and ${unit(rest, "minute")}`;
}

/** A whole number with thousands separators, in the viewer's locale. */
export const countText = (value: number | string, locale = "en-US"): string =>
  formatCount(typeof value === "string" ? Number(value) : value, locale);

/** What the newest verified backup says about its check, in one line. */
export function verificationLine(clock: SafetyClock, backup: BackupView): string {
  const verification = backup.verification;
  if (!verification) return "Not checked yet";
  const when = relativeTime(clock, verification.verifiedAt);
  return verification.passed ? `Passed, ${when}` : `Failed, ${when}`;
}

/** A percentage for a progress bar, or null when the amount of work is not known. */
export function percent(done: number | null, total: number | null): number | null {
  if (done === null || total === null || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}
