import { createUniqueId, Show } from "solid-js";
import { Button } from "../button";
import { CopyValue } from "../kit/details";
import { exactTime, relativeTime, sizeText } from "./format";
import { words } from "./words";
import type { ExportView, SafetyClock } from "./types";

/** The open export: what it is in one sentence, the button, and the last export with where it is. How to check
 * an export or rebuild a book from one is in Help, with restoring: it works on files, off the service. */
export function ExportSection(props: {
  exports: readonly ExportView[];
  clock: SafetyClock;
  busy: boolean;
  running: boolean;
  onExport: () => void;
}) {
  const prefix = createUniqueId();
  const last = () => props.exports[0];
  return (
    <section class="rt-safe-export" aria-labelledby={`${prefix}-title`}>
      <div class="rt-safe-export-head">
        <div>
          <h2 id={`${prefix}-title`}>{words.exportTitle}</h2>
          <p>{words.exportIntro}</p>
        </div>
        <Button
          label={words.exportNow}
          variant="secondary"
          pending={props.running}
          pendingLabel={words.exporting}
          disabled={props.busy && !props.running}
          onClick={props.onExport}
        />
      </div>
      <Show when={last()}>
        {(item) => (
          <dl class="rt-facts">
            <div class="rt-fact" data-action="">
              <dt>{words.lastExport}</dt>
              <dd>
                <span>{exactTime(props.clock, item().createdAt)}</span>
                <small>
                  {words.exportMade(
                    relativeTime(props.clock, item().createdAt),
                    item().counts.journals,
                    item().counts.accounts,
                    sizeText(item().bytes),
                  )}
                </small>
                <bdi class="rt-safe-path">{item().location}</bdi>
              </dd>
              <dd class="rt-fact-action">
                <CopyValue value={item().location} label="folder" />
              </dd>
            </div>
          </dl>
        )}
      </Show>
    </section>
  );
}
