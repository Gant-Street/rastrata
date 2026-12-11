import { For, Show } from "solid-js";
import { Button } from "../button";
import { formatBytes, formatCount, formatFiguresInText } from "../format";
import { Notice } from "../notice";
import type { PlainProblem } from "../problem-words";
import { type ExportAction, ExportMenu } from "../reports/export-menu";
import type { TaxPackView } from "./types";
import { words } from "./words";
import { scrollEdges } from "../scroll-edges";

/** What a zip the service built holds: each file, what it is and how big, and how final the books it was
 * built from are. Shown after a download, so a person can see what they are about to send. */
export function TaxPackFiles(props: { pack: TaxPackView; stale?: boolean | undefined }) {
  const name = () => `${props.pack.folder}.zip`;
  return (
    <div class="rt-tax-pack-built" data-stale={props.stale ? "" : undefined}>
      <p class="rt-tax-pack-facts" data-facts="">
        {words.exportFilesTitle(name())}: {words.packBuilt(formatCount(props.pack.files.length))}
      </p>
      <section
        class="rt-table-scroll"
        tabindex={0}
        aria-label={words.tableScroll(name())}
        ref={scrollEdges}
      >
        <table class="rt-table rt-tax-files">
          <thead>
            <tr>
              <th scope="col">{words.packFileColumn}</th>
              <th scope="col">{words.packWhatColumn}</th>
              <th scope="col" class="rt-number rt-tax-filecolumn">
                {words.packSizeColumn}
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={props.pack.files}>
              {(file) => (
                <tr>
                  <th scope="row">
                    <span class="rt-tax-path">{file.path}</span>
                  </th>
                  <td>
                    {file.description}{" "}
                    {/* On a phone the size sits under the description, so the two columns that matter
                        have the room. */}
                    <span class="rt-tax-filemeta">{formatBytes(file.bytes)}</span>
                  </td>
                  <td class="rt-number rt-tax-filecolumn">{formatBytes(file.bytes)}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </section>
      <Show when={props.pack.close}>
        {(close) => (
          <section class="rt-tax-final" data-state={close().state} data-facts="">
            <h3>{words.packFinalTitle}</h3>
            <p>{formatFiguresInText(close().statement)}</p>
          </section>
        )}
      </Show>
    </div>
  );
}

/** Export for the CPA: one obvious way out. The CPA packet (statements, the tax worksheet, the 1099s, the
 * sales tax, the full ledger, the reconciliations and the adjusting-entries template, in one zip built
 * from one version of the books) is the one main button, and downloads in one press. The narrower packs
 * and the empty template are in a quiet menu beside it. Nothing is saved until the person asks; a failure
 * is said, never swallowed, and the last zip's contents stay listed under it. The page's own title and
 * sentence say what the packet is, so this has no heading of its own. */
export function TaxExportPanel(props: {
  /** The CPA packet is being built. */
  building?: boolean | undefined;
  onDownloadCpa: () => void;
  /** The other exports: the year-end summary pack, the accountant's workpapers, the empty template. */
  others: readonly ExportAction[];
  /** One of the other exports is being built. */
  busy?: boolean | undefined;
  /** Said politely after a download ("Saved rastrata-cpa-2026.zip."). */
  message?: string | undefined;
  /** What went wrong, in the app's words; `raw` is the service's own text for a code with no words. */
  failure?: string | PlainProblem | undefined;
  /** The failure is about the year: a way to choose another one. */
  onChooseYear?: (() => void) | undefined;
  /** The zip last downloaded, listed under the buttons. */
  pack?: TaxPackView | null | undefined;
  /** The books have moved since that zip was built. */
  stale?: boolean | undefined;
}) {
  return (
    <section class="rt-tax-pack" aria-label={words.pageExport}>
      <div class="rt-tax-pack-actions">
        <Button
          variant="primary"
          label={words.cpaPacketDownload}
          pending={props.building ?? false}
          pendingLabel={words.cpaPacketBuilding}
          onClick={props.onDownloadCpa}
        />
        <ExportMenu
          label={words.otherExports}
          actions={props.others}
          disabled={(props.busy ?? false) || (props.building ?? false)}
        />
      </div>
      <Show when={props.message}>
        <p class="rt-hint" role="status" aria-live="polite">
          {props.message}
        </p>
      </Show>
      <Show when={props.failure}>
        {(failure) => {
          const problem = (): PlainProblem => {
            const said = failure();
            return typeof said === "string" ? { text: said } : said;
          };
          return (
            <Show
              when={props.onChooseYear !== undefined}
              fallback={<Notice title={problem().text} tone="problem" role="alert" />}
            >
              <Notice title={problem().text} tone="problem" role="alert">
                <Show when={props.onChooseYear}>
                  <p class="rt-tax-state-actions">
                    <Button
                      variant="secondary"
                      label={words.chooseAnotherYear}
                      onClick={() => props.onChooseYear?.()}
                    />
                  </p>
                </Show>
              </Notice>
            </Show>
          );
        }}
      </Show>
      <Show when={props.pack}>
        {(built) => (
          <>
            <Show when={props.stale}>
              <Notice title={words.packStale} tone="attention" role="status" />
            </Show>
            <TaxPackFiles pack={built()} stale={props.stale} />
          </>
        )}
      </Show>
    </section>
  );
}
