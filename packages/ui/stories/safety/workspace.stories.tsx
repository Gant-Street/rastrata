import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { BackupsWorkspace, type BackupsWorkspaceProps, UiProvider } from "../../src";
import {
  automaticFailed,
  backup,
  checkedLong,
  clock,
  drillFailed,
  exportsList,
  manual,
  manyBackups,
  missing,
  neverBackedUp,
  neverChecked,
  newest,
  passedChecks,
  replayJob,
  sameDisk,
  settings,
  staleWarning,
  status,
  uncheckedNewest,
  verificationFailed,
  yesterday,
} from "./fixtures";

const none = () => {};

const base: BackupsWorkspaceProps = {
  state: "ready",
  status: status({ warnings: [sameDisk] }),
  backups: [newest, yesterday, manual, missing, neverChecked],
  unrecorded: [],
  exports: exportsList,
  clock,
  job: null,
  jobSource: "here",
  running: null,
  uncertain: false,
  result: null,
  ownerAccess: true,
  settingsState: "idle",
  restoreHref: "#how-to-restore",
  onRetry: none,
  onBackUp: none,
  onVerify: none,
  onDrill: none,
  onExport: none,
  onReconnect: none,
  onDismissResult: none,
  onSaveSettings: none,
};

const Frame = (props: { children: import("solid-js").JSX.Element; locale?: string }) => (
  <UiProvider {...(props.locale ? { locale: props.locale } : {})}>
    <div class="rt-theme">{props.children}</div>
  </UiProvider>
);

const meta = {
  title: "Lanes/Safety/Backups and export",
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const page = (overrides: Partial<BackupsWorkspaceProps>): Story => ({
  render: () => (
    <Frame>
      <BackupsWorkspace {...base} {...overrides} />
    </Frame>
  ),
});

/** Backed up and checked. The block says so, says that backups run by themselves, and asks for nothing: the
 * only other thing it says is that the backups share a disk with the books, beside the folder. */
export const Healthy: Story = page({});

/** The checks that follow each backup have stopped: three days since the last one. One orange line says so, with
 * Check now beside it. */
export const NeedsAttention: Story = page({
  status: status({
    latest: uncheckedNewest,
    latestVerified: checkedLong,
    warnings: [staleWarning, sameDisk],
  }),
  backups: [uncheckedNewest, yesterday, manual, checkedLong],
});

/** The newest backup failed its check and the last automatic backup ran out of space: a red rule, the worst first,
 * each said once with what to do. The list opens by itself so the failed backup is in sight. */
export const NotSafe: Story = page({
  status: status({
    latest: manual,
    latestVerified: yesterday,
    automatic: {
      enabled: true,
      scheduler: "active",
      lastRunAt: "2026-10-03T16:30:00.000Z",
      lastRunOk: false,
      lastError:
        "There is not enough free space in /Volumes/Backup for a backup: about 17.3 MB is needed and 2.0 MB is free.",
      nextRunAt: "2026-10-04T15:15:00.000Z",
    },
    warnings: [verificationFailed, automaticFailed],
  }),
  backups: [manual, yesterday, missing, neverChecked],
});

/** A new book whose first automatic backup is on its way: nothing is wrong, so nothing is asked. */
export const NeverBackedUp: Story = page({
  status: status({
    latest: null,
    latestVerified: null,
    lastDrill: null,
    changesSinceLatest: null,
    backupCount: 0,
    automatic: {
      enabled: true,
      scheduler: "active",
      lastRunAt: null,
      lastRunOk: null,
      lastError: null,
      nextRunAt: "2026-10-03T18:34:00.000Z",
    },
    warnings: [neverBackedUp],
  }),
  backups: [],
  exports: [],
});

/** New: no backup, and automatic backups are off. Nothing will make one, so the rule is orange and the button
 * says Make your first backup. */
export const NeverBackedUpAutomaticOff: Story = page({
  status: status({
    settings: { ...settings, enabled: false },
    latest: null,
    latestVerified: null,
    lastDrill: null,
    changesSinceLatest: null,
    backupCount: 0,
    automatic: {
      enabled: false,
      scheduler: "off",
      lastRunAt: null,
      lastRunOk: null,
      lastError: null,
    },
    warnings: [neverBackedUp],
  }),
  backups: [],
  exports: [],
});

/** New: automatic backups are on but are not running in this copy of Rastrata. One orange line says what to do,
 * and the block does not also promise a schedule that is not running. */
export const AutomaticBackupsStopped: Story = page({
  status: status({
    automatic: {
      enabled: true,
      scheduler: "not_running",
      lastRunAt: "2026-10-03T15:15:00.000Z",
      lastRunOk: true,
      lastError: null,
    },
    warnings: [sameDisk],
  }),
});

export const Loading: Story = page({ state: "loading", status: undefined });
export const ReadFailed: Story = page({ state: "error", status: undefined });
export const Unavailable: Story = page({ state: "unavailable", status: undefined });
export const NoBook: Story = page({ state: "no-book", status: undefined });

/** A replay in progress: the stage, how far, how long, and an estimate called an estimate. The
 * buttons wait and say why. */
export const CheckingARunningVerification: Story = page({
  job: replayJob,
  running: "verify",
  status: status({ activeJob: replayJob }),
});

/** A job the automatic backups started: this page only watches it. */
export const JobFromElsewhere: Story = page({
  job: {
    kind: "backup",
    stage: "Copying the database",
    done: null,
    total: null,
    elapsedMs: 2_000,
    remainingMs: null,
  },
  jobSource: "elsewhere",
});

/** The connection dropped: the screen says the outcome is not known, and offers to ask again. */
export const ConnectionDropped: Story = page({
  job: replayJob,
  running: "verify",
  uncertain: true,
});

export const VerificationPassed: Story = page({
  result: {
    kind: "verify",
    state: "done",
    backupId: newest.id,
    passed: true,
    durationMs: 43_100,
    replayMs: 41_200,
    checks: passedChecks,
  },
});

export const BackupMade: Story = page({
  result: { kind: "backup", state: "done", backup: newest },
});

export const DrillFailed: Story = page({
  result: { kind: "drill", state: "done", drill: drillFailed },
});

export const JobFailed: Story = page({
  result: {
    kind: "backup",
    state: "failed",
    code: "backup_no_space",
    message:
      "There is not enough free space in /Volumes/Backup for a backup: about 17.3 MB is needed and 2.0 MB is free.",
  },
});

/** A long history and files that are not backups. The table keeps its own scroll. */
export const ManyBackups: Story = page({
  status: status({ backupCount: 60, warnings: [] }),
  backups: manyBackups(60),
  unrecorded: ["notes.sqlite", "20260101T000000Z-00000001-00000000.manifest.json"],
});

/** The schedule is shown read-only when this connection is not the owner's: open Backup settings to see why. */
export const NotTheOwner: Story = page({ ownerAccess: false });

export const ArabicLayout: Story = {
  render: () => (
    <Frame locale="ar">
      <BackupsWorkspace {...base} />
    </Frame>
  ),
};

export const LongNames: Story = page({
  status: status({
    directory:
      "/Users/a-founder-with-a-very-long-account-name/Documents/Rastrata Books/Acme Holdings, Inc./backups/book-with-a-long-name",
  }),
  backups: [
    backup("20261003T151500Z-00001204-a1b2c3d4", "2026-10-03T15:15:00.000Z", {
      bytes: 5_400_000_000,
      head: { sequence: "1234567", bookRevision: "1234567", chainHash: "a".repeat(64) },
    }),
  ],
});

/** Open Backup settings to see the schedule saved, or refused in the page's own words. */
export const SettingsSaved: Story = page({ settingsState: "saved" });
export const SettingsFailed: Story = page({ settingsState: "error" });
