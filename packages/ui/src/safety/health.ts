import { exactTime, relativeTime, untilTime } from "./format";
import type { SafetyClock, SafetyStatusView } from "./types";
import { spaceNeeded, words } from "./words";

/** How the status block is drawn: ink when all is well, orange when the person has something to do, red when
 * something failed (docs/reference/design-language.md). */
export type HealthTone = "ok" | "attention" | "problem";

/** One thing that is wrong, in the page's own words, with the one thing to do about it when the page has it. */
export interface HealthLine {
  readonly id: string;
  readonly tone: "attention" | "problem";
  readonly text: string;
  /** Check the newest backup now: the one thing the block itself offers. Making a backup is the page's button. */
  readonly action?: "verify" | undefined;
}

export interface BackupHealth {
  readonly tone: HealthTone;
  readonly headline: string;
  /** What runs by itself, said once; absent when a line already says it. */
  readonly schedule?: string | undefined;
  readonly lines: readonly HealthLine[];
  /** The newest backup as a fact: when, and whether it passed its check. Absent when there is none. */
  readonly last?:
    | { readonly when: string; readonly exact: string; readonly check: string }
    | undefined;
  /** When the next automatic backup runs, while they run. */
  readonly next?: string | undefined;
  /** The page's button: "Make your first backup" only while there is none and nothing will make one. */
  readonly backUpLabel: string;
  /** The backups are on the disk the books are on. */
  readonly sameDisk: boolean;
}

/**
 * Whether the books are safe now, from the service's status, decided in one place so every sentence has a test.
 * Backups run in the background: the block says that they do, and asks for something only when something is
 * actually wrong (rulings, 2026-12-10). A backup not checked yet while the checks run on their own, a restore never
 * tested and a first backup that is on its way are not wrong, and are not asked about. Nothing the service wrote
 * is shown: each warning is said in the page's words, by its kind.
 */
export function backupHealth(status: SafetyStatusView, clock: SafetyClock): BackupHealth {
  const codes = new Set(status.warnings.map((warning) => warning.code));
  const settings = status.settings;
  const latest = status.latest;
  const running = settings.enabled && status.automatic.scheduler === "active";
  const stopped = settings.enabled && status.automatic.scheduler === "not_running";
  const lines: HealthLine[] = [];
  const problem = (id: string, text: string) => lines.push({ id, tone: "problem", text });

  if (latest?.fileState === "missing") problem("missing", words.missingNewest);
  else if (latest?.verification && !latest.verification.passed)
    problem("failed-check", words.failedCheck(exactTime(clock, latest.createdAt)));
  if (status.automatic.lastRunOk === false) {
    const at = status.automatic.lastRunAt;
    const space = spaceNeeded(status.automatic.lastError);
    problem(
      "automatic-failed",
      `${words.automaticFailed(at ? relativeTime(clock, at) : null)} ${
        space ? words.noSpace(space.needed, space.free) : words.backUpAgain
      }`,
    );
  }
  if (status.lastDrill && !status.lastDrill.passed) problem("drill-failed", words.drillFailed);
  if (stopped) lines.push({ id: "not-running", tone: "attention", text: words.notRunning });
  if (codes.has("backup_ahead")) lines.push({ id: "ahead", tone: "attention", text: words.ahead });
  // Checks that run on their own and have not run for longer than the warning allows have stopped: that is wrong.
  // A person who turned the checks off has chosen not to have them, and is not asked.
  const verified = status.latestVerified?.verification;
  if (codes.has("stale_verification") && running && settings.verifyAfterBackup && verified)
    lines.push({
      id: "stale",
      tone: "attention",
      text: words.stale(relativeTime(clock, verified.verifiedAt)),
      action: "verify",
    });
  lines.sort((left, right) => (left.tone === right.tone ? 0 : left.tone === "problem" ? -1 : 1));

  const nothingComing = latest === null && !running;
  const tone: HealthTone = lines.some((line) => line.tone === "problem")
    ? "problem"
    : lines.length > 0 || nothingComing
      ? "attention"
      : "ok";
  const headline =
    latest === null
      ? running
        ? words.headlineFirst
        : words.headlineNever
      : tone === "problem"
        ? words.headlineError
        : words.headlineOk;
  const schedule = stopped
    ? undefined
    : settings.enabled
      ? words.scheduleOn(settings.intervalHours, settings.verifyAfterBackup)
      : words.scheduleOff;
  const check = !latest
    ? ""
    : latest.fileState === "missing"
      ? words.fileMissing
      : latest.verification
        ? latest.verification.passed
          ? words.checkedOk
          : words.checkedFailed
        : words.checkedNot;
  const nextAt = status.automatic.nextRunAt;
  return {
    tone,
    headline,
    schedule,
    lines,
    last: latest
      ? {
          when: relativeTime(clock, latest.createdAt),
          exact: exactTime(clock, latest.createdAt),
          check,
        }
      : undefined,
    next: running && nextAt ? untilTime(clock, nextAt) : undefined,
    backUpLabel: nothingComing ? words.backUpFirst : words.backUpNow,
    sameDisk: codes.has("same_disk"),
  };
}
