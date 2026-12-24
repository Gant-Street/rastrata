import { countText } from "./format";
import type { CheckView, JobKind } from "./types";

/** How often, as a person says it: "every day", "every 6 hours", "every week". */
export function every(hours: number): string {
  if (hours === 1) return "every hour";
  if (hours === 24) return "every day";
  if (hours === 168) return "every week";
  if (hours % 24 === 0) return `every ${hours / 24} days`;
  return `every ${hours} hours`;
}

const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** Every word the Backups and export screen owns, in one place. Plain and specific: whether the books are safe
 * now, and what to do only when something is wrong. Backups run in the background, so the page says that they
 * do and asks for nothing else (rulings, 2026-12-10). No sentence here comes from the service: a warning is
 * said in these words, by its kind. */
export const words = {
  title: "Backups and export",

  // The status
  headlineOk: "Your books are backed up",
  headlineFirst: "Your first backup runs soon",
  headlineNever: "Your books have not been backed up yet",
  headlineError: "Your books are not safely backed up",
  /** What runs by itself, said once. */
  scheduleOn: (hours: number, checks: boolean) =>
    `Rastrata backs up your books ${every(hours)}${checks ? " and checks each backup" : ""}.`,
  scheduleOff: "Automatic backups are off, so Rastrata backs up only when you ask.",
  notRunning: "Automatic backups are off until you restart Rastrata.",
  lastBackup: "Last backup",
  nextBackup: "Next backup",
  folder: "Backups go to",
  none: "None yet",
  checkedOk: "It passed its check.",
  checkedFailed: "It failed its check.",
  checkedNot: "It has not been checked yet.",
  fileMissing: "Its file is missing.",
  sameDisk:
    "Your backups are on the same disk as your books. Copy the backup folder to another drive.",
  /** The problems, each said in one or two sentences with what to do. */
  missingNewest: "The newest backup is missing from the backup folder. Make a new backup.",
  failedCheck: (when: string) => `The backup made ${when} failed its check. Make a new backup.`,
  automaticFailed: (when: string | null) =>
    `The last automatic backup${when ? ` ${when}` : ""} did not finish.`,
  noSpace: (needed: string, free: string) =>
    `The backup drive needs about ${needed} and has ${free} free. Free some space, then back up again.`,
  backUpAgain: "Back up again now.",
  drillFailed:
    "The last restore test failed, so a backup may not rebuild your books. Make a new backup, then test a restore again.",
  ahead:
    "Your newest backup is newer than your books, so your books may have been replaced by an older copy. Check both before you rely on either.",
  stale: (when: string) => `The last check of your backups was ${when}.`,
  checkNow: "Check now",
  checking: "Checking…",
  statusLoading: "Checking your backups…",
  statusFailed: "We could not load your backups",
  statusFailedBody: "Your books have not been changed. Try again.",
  retry: "Try again",
  unavailable: "Backups are not available here",
  unavailableBody: "This copy of Rastrata cannot make backups or exports.",
  needsBook: "Set up a book first",
  needsBookBody: "There is nothing to back up until a book is set up.",

  // The page's button
  backUpNow: "Back up now",
  backUpFirst: "Make your first backup",
  backingUp: "Backing up…",
  backUpNowHint: "Copies your whole book. You can keep working while it runs.",

  // A running job
  jobTitle: (kind: JobKind) =>
    ({
      backup: "Backing up",
      verify: "Checking a backup",
      drill: "Testing a restore",
      export: "Exporting your books",
    })[kind],
  jobStays: "Your books stay usable while this runs.",
  jobReplayNote:
    "A check reads every entry in your books, so it takes longer for a bigger book: about a second for every thousand entries, and longer for a book made by an earlier version of Rastrata.",
  jobProgress: (done: number, total: number) => `${countText(done)} of ${countText(total)}`,
  jobElapsed: (time: string) => `${time} so far`,
  jobRemaining: (time: string) => `about ${time} left (an estimate)`,
  jobStarting: "Starting…",
  jobUncertain:
    "The connection dropped, so the result is not known yet. The job may still be running. Reconnect to ask again; nothing is started twice.",
  reconnect: "Reconnect",
  jobFailed: "It did not finish",
  jobFailedNoSpace: (needed: string, free: string) =>
    `The backup drive needs about ${needed} and has ${free} free. Free some space, then try again.`,
  jobFailedOther: "Your books have not been changed. Try again.",
  jobFromElsewhere: "This was started outside this page. Your books stay usable while it runs.",

  // Results
  resultBackup: "Backup made",
  resultVerifyPassed: "The backup passed its check",
  resultVerifyFailed: "The backup failed its check. Make a new backup.",
  resultDrillPassed: "The restore test passed",
  resultDrillPassedBody: "The backup rebuilds the same books.",
  resultDrillFailed: "The restore test failed. Make a new backup, then test a restore again.",
  resultExport: "Export made",
  resultExportBody: (folder: string) => `It is in ${folder}.`,
  checksTitle: "What was checked",
  checkPassed: "Passed",
  checkFailed: "Failed",
  checkSkipped: "Skipped",
  checkTook: (time: string) => `The check took ${time}.`,
  dismiss: "Dismiss",

  // The list
  listTitle: "Your backups",
  listCount: (count: number) => `Your backups (${countText(count)})`,
  listEmpty: "No backups yet",
  caption: "Backups, newest first",
  scrollLabel: "Backups, scroll sideways on a narrow screen",
  colMade: "Made",
  colWhy: "How",
  colSize: "Size",
  colCheck: "Check",
  colActions: "Actions",
  reasonLabel: (reason: "manual" | "scheduled" | "startup" | "shutdown") =>
    ({
      manual: "By you",
      scheduled: "Automatic",
      startup: "At start-up",
      shutdown: "At shutdown",
    })[reason],
  checkLine: {
    never: "Not checked",
    passed: "Passed",
    failed: "Failed",
    missing: "File missing",
  },
  testRestore: "Test restore",
  /** The menu at the end of a backup's row, and its first item. */
  rowActions: (when: string) => `Actions for the backup made ${when}`,
  checkBackup: "Check backup",
  /** Between how a backup was made and how long ago, on a phone: "Automatic, 3 hours ago". */
  separator: ", ",
  unrecordedTitle: "Files in the backup folder that are not backups",
  unrecordedBody:
    "Rastrata will not use or restore these. Leave them alone or remove them yourself.",
  showAll: (count: number) => `Show all ${count} backups`,
  showFewer: "Show fewer",

  // Settings
  settingsTitle: "Backup settings",
  schedule: "Back up automatically",
  scheduleChoice: (hours: number) => capital(every(hours)),
  scheduleNever: "Off",
  settingsOwnerOnly: "Only the owner of these books can change this.",
  save: "Save",
  saving: "Saving…",
  saved: "Saved.",
  saveFailed: "Your backup settings were not saved. Try again.",

  // Export
  exportTitle: "Export your books",
  exportIntro:
    "An export is a copy of your books as ordinary files that you or an accountant can open without Rastrata.",
  exportNow: "Export my books",
  exporting: "Exporting…",
  lastExport: "Last export",
  exportMade: (when: string, journals: number, accounts: number, size: string) =>
    `Made ${when}, with ${countText(journals)} ${journals === 1 ? "entry" : "entries"} and ${countText(accounts)} account${accounts === 1 ? "" : "s"} in ${size}.`,

  // Restoring
  restoreHelp: "How to restore",
  moreLabel: "Your backups and their settings",
} as const;

/** The two sizes in a "not enough free space" message ("about 17.3 MB is needed and 2.0 MB is free"), so the
 * page can say them in its own words; null when the message is not that one. */
export function spaceNeeded(message: string | null | undefined): {
  readonly needed: string;
  readonly free: string;
} | null {
  if (!message || !/not enough free space/i.test(message)) return null;
  const found = /about ([0-9.,]+ ?[KMGT]?i?B) is needed and ([0-9.,]+ ?[KMGT]?i?B) is free/i.exec(
    message,
  );
  return found?.[1] && found[2] ? { needed: found[1], free: found[2] } : null;
}

/** One plain line for each check of a check or a restore test: what it found, and for a failure what it
 * means. The service's own message (a SHA-256, a manifest, a chain hash, an outcome or revision number, a
 * file name) is never shown, not even folded away (rulings, 2026-11-28): it stays in the command line's
 * output and the job log. */
const checkLines: Readonly<
  Record<string, { readonly passed: string; readonly failed: string; readonly skipped: string }>
> = {
  file_present: {
    passed: "The backup file is in the backup folder.",
    failed: "The backup file is missing from the backup folder.",
    skipped: "The backup file was not looked for.",
  },
  file_sha256: {
    passed: "The file is whole. Nothing has changed it since it was made.",
    failed: "The file changed after it was made. This backup is damaged.",
    skipped: "Whether the file is whole was not checked.",
  },
  integrity: {
    passed: "The database inside it is sound.",
    failed: "The database inside it is damaged.",
    skipped: "The database inside it was not checked.",
  },
  ledger_stored: {
    passed: "It holds every entry it should.",
    failed: "It does not hold the entries it should. It is damaged, or it is from other books.",
    skipped: "The entries inside it were not counted.",
  },
  working_copy: {
    passed: "A copy of it matches the backup.",
    failed: "A copy of it did not match. The disk may be faulty.",
    skipped: "No copy of it was made.",
  },
  restore_copy: {
    passed: "It restores into a temporary folder.",
    failed: "It could not be restored.",
    skipped: "It was not restored.",
  },
  ledger_replay: {
    passed: "Every entry is there, in order.",
    failed: "Some entries in it are damaged.",
    skipped: "The entries inside it were not checked.",
  },
  ledger_head: {
    passed: "It ends with the last entry it should.",
    failed: "It does not end with the last entry it should.",
    skipped: "Its last entry was not checked.",
  },
  kernel_chain: {
    passed: "It is an earlier copy of these books.",
    failed: "It is not an earlier copy of these books. It may be from other books.",
    skipped: "Whether it is a copy of these books was not checked.",
  },
  trial_balance: {
    passed: "Every restored balance matches your books at the time of the backup.",
    failed: "Some restored balances differ from your books.",
    skipped: "The balances were not compared.",
  },
};

const otherCheck = {
  passed: "This check passed.",
  failed: "This check failed.",
  skipped: "This check was not run.",
} as const;

/** Not enough room on the disk is not a damaged backup: the one failure said apart from the others. */
const noSpace = "There is not enough free disk space to test it. Free some space and try again.";

/** What one check found, in one plain line. */
export function checkLine(check: CheckView): string {
  if (
    check.status === "failed" &&
    (check.code === "restore_copy" || check.code === "ledger_replay") &&
    /not enough free space/i.test(check.message)
  )
    return noSpace;
  return (checkLines[check.code] ?? otherCheck)[check.status];
}
