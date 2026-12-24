import { describe, expect, test } from "bun:test";
import { backupHealth } from "../src/safety/health";
import { scheduleItems, withSchedule } from "../src/safety/schedule";
import type { SafetyStatusView, SettingsView } from "../src/safety/types";
import { checkLine, words } from "../src/safety/words";

// The Backups screen does not know which kind of book a check is replaying, so what it says about how
// long a check takes has to be true of both: a book made with the chain-head state commitment (every book
// made since 2026-10-07) replays in about a second for every thousand entries, and a book made before it in
// a time that grows with the square of the book. The service's own estimate, which does know, says what is
// left. These pin the copy so that neither kind is promised the other's time.
describe("what the Backups screen says about the time a check takes", () => {
  test("the note on a running check names the usual time and the slower kind of book", () => {
    expect(words.jobReplayNote).toContain("a second for every thousand entries");
    expect(words.jobReplayNote).toContain("earlier version");
  });

  test("it promises no time that is only true of one kind of book, and no shape that is only true of one", () => {
    for (const text of [words.jobReplayNote, words.backUpNowHint]) {
      expect(text).not.toMatch(/22 seconds|minutes at several thousand|at the end|square/i);
    }
  });

  test("the estimate of what is left is called an estimate", () => {
    expect(words.jobRemaining("12 s")).toBe("about 12 s left (an estimate)");
  });
});

// A check's own message names the machinery (a SHA-256, a manifest, a chain hash, outcome and revision
// numbers, the backup's file name). None of it is shown, folded or not (rulings, 2026-11-28): each check
// is one plain line, and an unknown check is said plainly too.
describe("what a check of a backup says", () => {
  test("each check is one plain line, never the service's message", () => {
    const line = checkLine({
      code: "file_sha256",
      status: "passed",
      message: "The file is 16.5 MB and its SHA-256 matches the manifest.",
    });
    expect(line).toBe("The file is whole. Nothing has changed it since it was made.");
    expect(
      checkLine({
        code: "ledger_replay",
        status: "passed",
        message: "Replayed 1204 commands (1203 journals) in 41.2 s.",
      }),
    ).toBe("Every entry is there, in order.");
  });

  test("a failure says what it means", () => {
    expect(
      checkLine({
        code: "file_sha256",
        status: "failed",
        message: "The file does not match its manifest (same size, different SHA-256).",
      }),
    ).toBe("The file changed after it was made. This backup is damaged.");
    expect(
      checkLine({
        code: "restore_copy",
        status: "failed",
        message:
          "There is not enough free space for a working copy: 17 MB needed, 2 MB free in /x.",
      }),
    ).toBe("There is not enough free disk space to test it. Free some space and try again.");
  });

  test("a check with no words of its own is said plainly, never by its code or message", () => {
    const line = checkLine({ code: "brand_new", status: "failed", message: "chain hash a1b2…" });
    expect(line).toBe("This check failed.");
  });

  test("no line names the machinery", () => {
    for (const code of [
      "file_present",
      "file_sha256",
      "integrity",
      "ledger_stored",
      "working_copy",
      "restore_copy",
      "ledger_replay",
      "ledger_head",
      "kernel_chain",
      "trial_balance",
    ])
      for (const status of ["passed", "failed", "skipped"] as const)
        expect(checkLine({ code, status, message: "" })).not.toMatch(
          /SHA|manifest|hash|revision|outcome|SQLite|ledger|replay|journal/i,
        );
  });
});

// Backups run in the background, so the Backups screen says that they do and asks for something only when
// something is actually wrong (rulings, 2026-12-10). These pin when it asks and when it does not.
const clock = { now: new Date("2026-10-03T18:30:00.000Z"), locale: "en-US", timeZone: "UTC" };
const settings: SettingsView = {
  enabled: true,
  intervalHours: 24,
  onShutdown: true,
  verifyAfterBackup: true,
  keepDaily: 7,
  keepWeekly: 4,
  keepMonthly: 12,
  warnAfterHours: 48,
};
const checked = {
  verifiedAt: "2026-10-03T15:31:00.000Z",
  passed: true,
  durationMs: 43_100,
  replayMs: 41_200,
  checks: [],
};
const backup = {
  id: "20261003T151500Z-00001204-a1b2c3d4",
  createdAt: "2026-10-03T15:15:00.000Z",
  reason: "scheduled" as const,
  fileName: "20261003T151500Z-00001204-a1b2c3d4.sqlite",
  bytes: 17_300_000,
  head: { sequence: "1204", bookRevision: "1204", chainHash: "a".repeat(64) },
  fileState: "present" as const,
  verification: checked,
};
const status = (overrides: Partial<SafetyStatusView> = {}): SafetyStatusView => ({
  directory: "/Users/j-smith/books/backups",
  settings,
  automatic: {
    enabled: true,
    scheduler: "active",
    lastRunAt: "2026-10-03T15:15:00.000Z",
    lastRunOk: true,
    lastError: null,
    nextRunAt: "2026-10-04T15:15:00.000Z",
  },
  activeJob: null,
  liveHead: backup.head,
  latest: backup,
  latestVerified: backup,
  lastDrill: null,
  changesSinceLatest: 3,
  backupCount: 1,
  warnings: [],
  ...overrides,
});

describe("whether the Backups screen asks for anything", () => {
  test("backed up and checked: it says so, says that backups run by themselves, and asks for nothing", () => {
    const health = backupHealth(status(), clock);
    expect(health.tone).toBe("ok");
    expect(health.headline).toBe("Your books are backed up");
    expect(health.schedule).toBe("Rastrata backs up your books every day and checks each backup.");
    expect(health.lines).toEqual([]);
    expect(health.last?.check).toBe("It passed its check.");
    expect(health.next).toBe("in about 21 hours");
    expect(health.backUpLabel).toBe("Back up now");
  });

  test("a restore never tested and a first backup on its way ask for nothing", () => {
    const first = backupHealth(
      status({
        latest: null,
        latestVerified: null,
        warnings: [{ code: "never_backed_up", tone: "error", message: "" }],
      }),
      clock,
    );
    expect(first.tone).toBe("ok");
    expect(first.headline).toBe("Your first backup runs soon");
    expect(first.lines).toEqual([]);
    expect(backupHealth(status({ lastDrill: null }), clock).lines).toEqual([]);
  });

  test("with nothing to make one, a book never backed up is asked to make its first", () => {
    const off = backupHealth(
      status({
        settings: { ...settings, enabled: false },
        automatic: { ...status().automatic, enabled: false, scheduler: "off" },
        latest: null,
        latestVerified: null,
      }),
      clock,
    );
    expect(off.tone).toBe("attention");
    expect(off.headline).toBe("Your books have not been backed up yet");
    expect(off.backUpLabel).toBe("Make your first backup");
  });

  test("a schedule that is not running says what to do and promises nothing", () => {
    const health = backupHealth(
      status({ automatic: { ...status().automatic, scheduler: "not_running" } }),
      clock,
    );
    expect(health.tone).toBe("attention");
    expect(health.schedule).toBeUndefined();
    expect(health.next).toBeUndefined();
    expect(health.lines.map((line) => line.text)).toEqual([
      "Automatic backups are off until you restart Rastrata.",
    ]);
  });

  test("failures are red, the worst first, in the screen's words and never the service's", () => {
    const failed = { ...backup, verification: { ...checked, passed: false } };
    const health = backupHealth(
      status({
        latest: failed,
        automatic: {
          ...status().automatic,
          lastRunOk: false,
          lastRunAt: "2026-10-03T16:30:00.000Z",
          lastError:
            "There is not enough free space in /Volumes/Backup for a backup: about 17.3 MB is needed and 2.0 MB is free.",
        },
        warnings: [
          {
            code: "verification_failed",
            tone: "error",
            message: "The newest backup (2026…) failed",
          },
        ],
      }),
      clock,
    );
    expect(health.tone).toBe("problem");
    expect(health.headline).toBe("Your books are not safely backed up");
    expect(health.lines.map((line) => line.text)).toEqual([
      "The backup made Oct 3, 2026, 3:15 PM failed its check. Make a new backup.",
      "The last automatic backup 2 hours ago did not finish. The backup drive needs about 17.3 MB and has 2.0 MB free. Free some space, then back up again.",
    ]);
    for (const line of health.lines) expect(line.text).not.toMatch(/\/Volumes|2026…|SHA|manifest/);
  });

  test("checks that stopped running are asked about; checks a person turned off are not", () => {
    const stale = {
      latestVerified: {
        ...backup,
        verification: { ...checked, verifiedAt: "2026-09-30T15:40:00.000Z" },
      },
      warnings: [{ code: "stale_verification", tone: "review" as const, message: "" }],
    };
    const asked = backupHealth(status(stale), clock);
    expect(asked.tone).toBe("attention");
    expect(asked.lines).toEqual([
      {
        id: "stale",
        tone: "attention",
        text: "The last check of your backups was 3 days ago.",
        action: "verify",
      },
    ]);
    const chosen = backupHealth(
      status({ ...stale, settings: { ...settings, verifyAfterBackup: false } }),
      clock,
    );
    expect(chosen.tone).toBe("ok");
    expect(chosen.schedule).toBe("Rastrata backs up your books every day.");
  });
});

describe("the backup schedule", () => {
  test("the choices are every hour, day or week and off, with a schedule set elsewhere kept", () => {
    expect(scheduleItems(settings).map((item) => item.label)).toEqual([
      "Every hour",
      "Every day",
      "Every week",
      "Off",
    ]);
    expect(scheduleItems({ ...settings, intervalHours: 6 }).map((item) => item.label)).toEqual([
      "Every hour",
      "Every 6 hours",
      "Every day",
      "Every week",
      "Off",
    ]);
  });

  test("a schedule changes only the schedule, and keeps the warning past the next backup", () => {
    expect(withSchedule(settings, "off")).toEqual({ ...settings, enabled: false });
    expect(withSchedule(settings, "168")).toEqual({
      ...settings,
      intervalHours: 168,
      warnAfterHours: 336,
    });
    expect(withSchedule({ ...settings, enabled: false }, "24")).toEqual(settings);
  });
});
