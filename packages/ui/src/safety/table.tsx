import { Popover } from "@ark-ui/solid/popover";
import { createSignal, createUniqueId, For, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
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

/**
 * The backups, newest first. Each row says how it was made, how big it is, how far the ledger had got
 * and whether it has been checked, with what was checked one click away in a popover (a failed check is
 * said in red on its button). A row's actions are real buttons that name their backup. Money is not shown here; sizes
 * and positions are tabular. On a phone each backup stacks: its date as the title, How, Size and Check as
 * label and value, and its buttons under them, so nothing is off to the side.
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
                <th scope="col">{words.colActions}</th>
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
                    <td data-heading={words.colWhy}>{words.reasonLabel(backup.reason)}</td>
                    <td class="amount" data-heading={words.colSize}>
                      {sizeText(backup.bytes)}
                    </td>
                    <td data-heading={words.colCheck}>
                      <CheckCell backup={backup} clock={props.clock} />
                    </td>
                    <td class="rt-safe-col-actions">
                      <div class="rt-safe-row-actions">
                        <Button
                          label={words.check}
                          size="sm"
                          variant="secondary"
                          disabled={props.busy === true || backup.fileState === "missing"}
                          aria-label={words.verifyRow(relativeTime(props.clock, backup.createdAt))}
                          onClick={() => props.onVerify?.(backup.id)}
                        />
                        <Button
                          label={words.testRestore}
                          size="sm"
                          variant="secondary"
                          disabled={props.busy === true || backup.fileState === "missing"}
                          aria-label={words.drillRow(relativeTime(props.clock, backup.createdAt))}
                          onClick={() => props.onDrill?.(backup.id)}
                        />
                      </div>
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
