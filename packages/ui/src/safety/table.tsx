import { Popover } from "@ark-ui/solid/popover";
import { createSignal, createUniqueId, For, Show } from "solid-js";
import { RowMenu } from "../accounting/row-menu";
import { Button, buttonAttrs } from "../button";
import { Ellipsis } from "../icons";
import { FloatingPortal } from "../portal";
import { CheckList } from "./checks";
import { exactTime, relativeTime, sizeText } from "./format";
import { words } from "./words";
import type { BackupView, SafetyClock } from "./types";
import { scrollEdges } from "../scroll-edges";

/** Newest backups shown before "show all": a person looks at the last few, and a long history is
 * one button away. */
const PREVIEW = 10;

/** Whether the backup passed its last check and when, as a small button: what was checked opens beside it
 * in a popover, so the table stays one line a backup. */
function CheckCell(props: { backup: BackupView; clock: SafetyClock }) {
  const verification = () => props.backup.verification;
  return (
    <Show
      when={props.backup.fileState === "present"}
      fallback={<span data-state="missing">{words.checkLine.missing}</span>}
    >
      <Show when={verification()} fallback={<span>{words.checkLine.never}</span>}>
        {(found) => (
          <Popover.Root
            lazyMount
            unmountOnExit
            positioning={{ strategy: "fixed", placement: "bottom-start", gutter: 6, flip: true }}
          >
            <Popover.Trigger
              {...buttonAttrs({ variant: "quiet", size: "sm" })}
              class="rt-button rt-safe-check-trigger"
              data-failed={found().passed ? undefined : ""}
            >
              {found().passed ? words.checkLine.passed : words.checkLine.failed},{" "}
              {relativeTime(props.clock, found().verifiedAt)}
            </Popover.Trigger>
            <FloatingPortal>
              <Popover.Positioner>
                <Popover.Content class="rt-popup rt-help rt-safe-check-popover rt-theme">
                  <Popover.Title class="rt-help-title">{words.checksTitle}</Popover.Title>
                  <CheckList checks={found().checks} />
                </Popover.Content>
              </Popover.Positioner>
            </FloatingPortal>
          </Popover.Root>
        )}
      </Show>
    </Show>
  );
}

/** What can be done with one backup, behind the ⋯ at the end of its row: check it, or test a restore from it. While a
 * job runs the button waits; a backup whose file is missing has nothing to do. */
function RowActions(props: {
  backup: BackupView;
  clock: SafetyClock;
  busy: boolean;
  onVerify?: ((id: string) => void) | undefined;
  onDrill?: ((id: string) => void) | undefined;
}) {
  const label = () => words.rowActions(relativeTime(props.clock, props.backup.createdAt));
  return (
    <Show when={props.backup.fileState !== "missing"}>
      <Show
        when={!props.busy}
        fallback={
          <button
            type="button"
            {...buttonAttrs({ variant: "quiet", size: "sm", iconOnly: true })}
            aria-label={label()}
            disabled
          >
            <Ellipsis aria-hidden="true" />
          </button>
        }
      >
        <RowMenu
          id={`rt-safe-actions-${props.backup.id}`}
          label={label()}
          actions={[
            {
              id: "verify",
              label: words.checkBackup,
              onSelect: () => props.onVerify?.(props.backup.id),
            },
            {
              id: "drill",
              label: words.testRestore,
              onSelect: () => props.onDrill?.(props.backup.id),
            },
          ]}
        />
      </Show>
    </Show>
  );
}

/**
 * The backups, newest first. Each row says how it was made, how big it is, how far the ledger had got
 * and whether it has been checked, with what was checked one click away in a popover (a failed check is
 * said in red on its button). A row's actions are in a menu at its end whose button names the backup. Money is not
 * shown here; sizes are tabular. On a phone each backup is two rows that pair up, as a bank lists its activity: the
 * date with the size at the right, then how and how long ago in grey with the check at the right.
 */
export function BackupTable(props: {
  /** Its own heading; off where the list sits in a fold that already names it. */
  heading?: boolean | undefined;
  backups: readonly BackupView[];
  unrecorded?: readonly string[];
  clock: SafetyClock;
  /** A job is running: the row actions wait. */
  busy?: boolean;
  onVerify?: (id: string) => void;
  onDrill?: (id: string) => void;
}) {
  const titleId = createUniqueId();
  const [all, setAll] = createSignal(false);
  const shown = () => (all() ? props.backups : props.backups.slice(0, PREVIEW));
  return (
    <section
      class="rt-safe-list"
      {...(props.heading === false
        ? { "aria-label": words.listTitle }
        : { "aria-labelledby": titleId })}
    >
      <Show when={props.heading !== false}>
        <h2 id={titleId}>{words.listTitle}</h2>
      </Show>
      <Show when={props.backups.length > 0} fallback={<p class="rt-hint">{words.listEmpty}</p>}>
        <section
          class="rt-table-scroll"
          aria-label={words.scrollLabel}
          // The region scrolls sideways on a narrow screen, so a keyboard user must be able to focus it.
          tabindex="0"
          ref={scrollEdges}
        >
          <table class="rt-table rt-safe-table">
            <caption class="rt-sr-only">{words.caption}</caption>
            <thead>
              <tr>
                <th scope="col">{words.colMade}</th>
                <th scope="col">{words.colWhy}</th>
                <th scope="col" class="amount">
                  {words.colSize}
                </th>
                <th scope="col">{words.colCheck}</th>
                <th scope="col" class="rt-safe-col-actions">
                  <span class="rt-sr-only">{words.colActions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={shown()}>
                {(backup) => (
                  <tr data-state={backup.fileState}>
                    <th scope="row">
                      <span>{exactTime(props.clock, backup.createdAt)}</span>
                      <small>{relativeTime(props.clock, backup.createdAt)}</small>
                    </th>
                    <td class="rt-safe-col-why">
                      {words.reasonLabel(backup.reason)}
                      {/* On a phone how long ago it was made joins how it was made, in one grey line. */}
                      <span class="rt-safe-age">
                        {words.separator}
                        {relativeTime(props.clock, backup.createdAt)}
                      </span>
                    </td>
                    <td class="amount rt-safe-col-size">{sizeText(backup.bytes)}</td>
                    <td class="rt-safe-col-check">
                      <CheckCell backup={backup} clock={props.clock} />
                    </td>
                    <td class="rt-safe-col-actions">
                      <RowActions
                        backup={backup}
                        clock={props.clock}
                        busy={props.busy === true}
                        onVerify={props.onVerify}
                        onDrill={props.onDrill}
                      />
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </section>
        <Show when={props.backups.length > PREVIEW}>
          <Button
            label={all() ? words.showFewer : words.showAll(props.backups.length)}
            variant="quiet"
            aria-expanded={all()}
            onClick={() => setAll(!all())}
          />
        </Show>
      </Show>
      <Show when={(props.unrecorded?.length ?? 0) > 0}>
        <div class="rt-safe-unrecorded">
          <h3>{words.unrecordedTitle}</h3>
          <p class="rt-hint">{words.unrecordedBody}</p>
          <ul>
            <For each={props.unrecorded ?? []}>
              {(name) => (
                <li>
                  <bdi class="rt-safe-path">{name}</bdi>
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
    </section>
  );
}
