import { createUniqueId, Show } from "solid-js";
import { Button } from "../button";
import { Details } from "../kit/details";
import { UiLink } from "../kit/link";
import { PageHeader } from "../page-header";
import { ExportSection } from "./export-section";
import { backupHealth } from "./health";
import { BackupJobProgress } from "./job";
import { BackupResult } from "./result";
import { BackupSettingsForm, type SettingsFormState } from "./settings-form";
import { BackupSummary, type SummaryState } from "./summary";
import { BackupTable } from "./table";
import { words } from "./words";
import type {
  BackupView,
  ExportView,
  JobKind,
  JobResultView,
  JobView,
  SafetyClock,
  SafetyStatusView,
  SettingsView,
} from "./types";

export interface BackupsWorkspaceProps {
  state: SummaryState;
  status?: SafetyStatusView | undefined;
  backups: readonly BackupView[];
  unrecorded: readonly string[];
  exports: readonly ExportView[];
  clock: SafetyClock;
  /** The job in progress: one this page started, or one the service reports. */
  job: JobView | null;
  jobSource: "here" | "elsewhere";
  /** Which job this page is waiting on, for its button. */
  running: JobKind | null;
  /** The connection dropped while waiting; the job's outcome is not known. */
  uncertain: boolean;
  result: JobResultView | null;
  ownerAccess: boolean;
  settingsState: SettingsFormState;
  /** Where Help says how to restore a backup and check or rebuild from an export; no button without it. */
  restoreHref?: string | undefined;
  onRetry: () => void;
  onBackUp: () => void;
  onVerify: (backupId?: string) => void;
  onDrill: (backupId?: string) => void;
  onExport: () => void;
  onReconnect: () => void;
  onDismissResult: () => void;
  onSaveSettings: (values: SettingsView) => void;
}

/** The whole Backups and export screen, from data and callbacks. The route loads the data and wires the
 * callbacks; nothing here talks to the service, so every state of the screen is a story.
 *
 * What a person needs, as Time Machine gives it: whether the books are safe right now (the last backup, and that
 * it passed its check), when the next one runs, where backups go, Back up now, and export. Backups run in the
 * background, so the page says that they do and asks for something only when something is wrong. The list of
 * backups and the schedule are folded under it, and how to restore is in Help. */
export function BackupsWorkspace(props: BackupsWorkspaceProps) {
  const busy = () => props.job !== null || props.running !== null;
  const hint = createUniqueId();
  const label = () =>
    props.status ? backupHealth(props.status, props.clock).backUpLabel : words.backUpNow;
  // The list opens by itself when the newest backup failed its check or is missing, so the person sees which.
  const listOpen = () =>
    props.status?.latest?.fileState === "missing" ||
    props.status?.latest?.verification?.passed === false;
  return (
    <div class="rt-safe-workspace">
      <PageHeader
        titleId="backups-title"
        title={words.title}
        actions={
          <Show when={props.state === "ready" && props.status}>
            <Button
              label={label()}
              pending={props.running === "backup"}
              pendingLabel={words.backingUp}
              disabled={busy() && props.running !== "backup"}
              aria-describedby={hint}
              onClick={props.onBackUp}
            />
            <span id={hint} class="rt-sr-only">
              {words.backUpNowHint}
            </span>
          </Show>
        }
      />
      <BackupSummary
        state={props.state}
        status={props.status}
        clock={props.clock}
        busy={busy()}
        checking={props.running === "verify"}
        onRetry={props.onRetry}
        onVerify={() => props.onVerify()}
      />
      <Show when={props.state === "ready" && props.status}>
        {(status) => (
          <>
            <Show when={props.job}>
              {(job) => (
                <BackupJobProgress
                  job={job()}
                  elsewhere={props.jobSource === "elsewhere"}
                  uncertain={props.uncertain}
                  onReconnect={props.onReconnect}
                />
              )}
            </Show>
            <Show when={!props.job && props.result}>
              {(result) => (
                <BackupResult
                  result={result()}
                  clock={props.clock}
                  onDismiss={props.onDismissResult}
                />
              )}
            </Show>
            <ExportSection
              exports={props.exports}
              clock={props.clock}
              busy={busy()}
              running={props.running === "export"}
              onExport={props.onExport}
            />
            <section class="rt-safe-more" aria-label={words.moreLabel}>
              <Show when={props.backups.length > 0}>
                <Details
                  summary={words.listCount(props.backups.length)}
                  defaultOpen={listOpen()}
                  flush
                >
                  <BackupTable
                    heading={false}
                    backups={props.backups}
                    unrecorded={props.unrecorded}
                    clock={props.clock}
                    busy={busy()}
                    onVerify={(id) => props.onVerify(id)}
                    onDrill={(id) => props.onDrill(id)}
                  />
                </Details>
              </Show>
              <Details summary={words.settingsTitle}>
                <BackupSettingsForm
                  settings={status().settings}
                  ownerAccess={props.ownerAccess}
                  state={props.settingsState}
                  onSave={props.onSaveSettings}
                />
              </Details>
              <Show when={props.restoreHref}>
                {(href) => (
                  <div class="rt-safe-more-foot">
                    <UiLink href={href()}>{words.restoreHelp}</UiLink>
                  </div>
                )}
              </Show>
            </section>
          </>
        )}
      </Show>
    </div>
  );
}
