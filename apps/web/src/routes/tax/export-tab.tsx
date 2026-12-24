import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import {
  Button,
  TaxAdjustmentsImport,
  TaxExportPanel,
  taxWords,
  zipFiles,
  type PlainProblem,
  type TaxFormId,
  type TaxPackView,
} from "@rastrata/ui";
import { type Accessor, createSignal } from "solid-js";
import { ApplicationRequestError, type BrowserApplicationClient } from "../../application-client";
import {
  ADJUSTMENTS_TEMPLATE,
  MAX_ADJUSTMENT_BYTES,
  MAX_ADJUSTMENT_CHARACTERS,
  type MealsPercent,
} from "./controller";
import { saveBytes, saveCsv } from "./download";
import { failureText, taxProblem } from "./failure";

type Preview = ApplicationOutputs["taxAdjustments.preview"];
type Imported = ApplicationOutputs["taxAdjustments.import"];

const IMPORT_WORKFLOW = "tax:adjustments";

/** Export for the CPA, and their adjusting entries coming back.
 *
 * Going out, one obvious path: the CPA packet (the year's statements, the tax worksheet, the 1099 list,
 * the sales tax summary, the full ledger, the reconciliations and the empty adjusting-entries template, in
 * one zip) downloads in one press. The narrower year-end summary pack, the accountant's workpapers and the
 * empty template are in a quiet menu beside it, each also one press. A zip is built by the service from
 * one version of the books and saved on this machine; what it held is listed under the buttons, and shown
 * as stale when the books move on. A failure is said, never swallowed.
 *
 * Coming back: an import only saves drafts for the owner to review: nothing is posted. The file is read
 * here as text, shown as a preview with every problem and its row, and imported only when the person
 * presses the button. A write whose reply was lost is uncertain, never repeated silently. */
export function ExportTab(props: {
  client: BrowserApplicationClient;
  year: Accessor<number | undefined>;
  /** The form and the meals the worksheet in the packs is built from: the worksheet's own choices. */
  form: Accessor<TaxFormId | null>;
  meals: Accessor<MealsPercent>;
  /** The revision of the books as the page last read them. */
  bookRevision: Accessor<string | undefined>;
  /** A download refused for its year: open the year's field. */
  onChooseYear?: (() => void) | undefined;
}) {
  // ---- What goes out -----------------------------------------------------------------------------
  const [building, setBuilding] = createSignal<"cpa" | "pack" | "accountant" | null>(null);
  const [last, setLast] = createSignal<TaxPackView | null>(null);
  const [failure, setFailure] = createSignal<PlainProblem | undefined>();
  // The books do not cover the year asked for: the way forward is another year.
  const [yearRefused, setYearRefused] = createSignal(false);
  const [message, setMessage] = createSignal("");
  const stale = () => {
    const built = last();
    if (!built) return false;
    const revision = props.bookRevision();
    return (
      built.taxYear !== props.year() || (revision !== undefined && revision !== built.bookRevision)
    );
  };

  /** The worksheet's choices, for the packs that carry it. */
  const worksheetInput = (taxYear: number) => {
    const form = props.form();
    return {
      taxYear,
      ...(form ? { form } : {}),
      ...(form === null || form === "scheduleC" ? { mealsPercent: props.meals() } : {}),
    };
  };

  function saveZip(built: TaxPackView) {
    const bytes = zipFiles(
      built.folder,
      built.files.map((file) => ({ path: file.path, content: file.content })),
    );
    return saveBytes(`${built.folder}.zip`, "application/zip", bytes);
  }

  /** Build one zip and save it, in one press. */
  async function download(kind: "cpa" | "pack" | "accountant") {
    const taxYear = props.year();
    if (taxYear === undefined || building() !== null) return;
    setBuilding(kind);
    setFailure(undefined);
    setYearRefused(false);
    setMessage("");
    try {
      const built: TaxPackView =
        kind === "cpa"
          ? await props.client.read("taxCpaPacket.build", worksheetInput(taxYear))
          : kind === "pack"
            ? await props.client.read("taxPack.build", worksheetInput(taxYear))
            : await props.client.read("taxAccountant.build", { taxYear });
      setMessage(taxWords.packSaved(saveZip(built)));
      setLast(built);
    } catch (cause) {
      setFailure(
        taxProblem(cause, kind === "cpa" ? taxWords.cpaPacketFailed : taxWords.packFailed),
      );
      setYearRefused(
        cause instanceof ApplicationRequestError &&
          (cause.code === "calendar_not_configured" || cause.code === "tax_year_unsupported"),
      );
    } finally {
      setBuilding(null);
    }
  }

  function downloadTemplate() {
    setFailure(undefined);
    setYearRefused(false);
    setMessage(
      taxWords.packSaved(
        saveCsv("adjusting-entries-template.csv", "text/csv; charset=utf-8", ADJUSTMENTS_TEMPLATE),
      ),
    );
  }

  // ---- The adjusting entries coming back ---------------------------------------------------------
  const [phase, setPhase] = createSignal<
    "idle" | "checking" | "checked" | "importing" | "imported" | "failed"
  >("idle");
  const [file, setFile] = createSignal<{ name: string; size: number; text: string } | null>(null);
  const [preview, setPreview] = createSignal<Preview | null>(null);
  const [imported, setImported] = createSignal<Imported | null>(null);
  const [problem, setProblem] = createSignal<string | undefined>();
  // A write whose reply was lost is uncertain, never repeated silently and never shown as done: the request
  // the browser kept is resumed on purpose.
  const retained = () => {
    try {
      return props.client.pending(IMPORT_WORKFLOW) !== null;
    } catch {
      return false;
    }
  };
  const [uncertain, setUncertain] = createSignal(retained());

  /** Read the file and ask the service what importing it would do. Nothing is saved. */
  async function choose(chosen: File) {
    setProblem(undefined);
    setImported(null);
    setPreview(null);
    if (chosen.size > MAX_ADJUSTMENT_BYTES) {
      setFile({ name: chosen.name, size: chosen.size, text: "" });
      setProblem(taxWords.fileTooLarge);
      setPhase("failed");
      return;
    }
    setPhase("checking");
    let text: string;
    try {
      text = await chosen.text();
    } catch {
      setFile({ name: chosen.name, size: chosen.size, text: "" });
      setProblem(taxWords.fileUnreadable);
      setPhase("failed");
      return;
    }
    setFile({ name: chosen.name, size: chosen.size, text });
    if (text.length > MAX_ADJUSTMENT_CHARACTERS) {
      setProblem(taxWords.fileTooLarge);
      setPhase("failed");
      return;
    }
    await check(text, chosen.name);
  }

  async function check(text: string, name: string) {
    setPhase("checking");
    try {
      setPreview(await props.client.read("taxAdjustments.preview", { csv: text, fileName: name }));
      setPhase("checked");
    } catch (cause) {
      setProblem(failureText(cause, taxWords.fileUnreadable));
      setPhase("failed");
    }
  }

  async function importFile() {
    const chosen = file();
    const shown = preview();
    if (!chosen || !shown) return;
    setProblem(undefined);
    setPhase("importing");
    try {
      const done = await props.client.write(
        "taxAdjustments.import",
        { csv: chosen.text, fileName: chosen.name, previewHash: shown.previewHash },
        IMPORT_WORKFLOW,
      );
      setImported(done);
      setUncertain(false);
      setPhase("imported");
    } catch (cause) {
      if (cause instanceof ApplicationRequestError && cause.code === "adjustment_preview_changed") {
        setProblem(taxWords.importStale);
        await check(chosen.text, chosen.name);
        return;
      }
      if (cause instanceof ApplicationRequestError && cause.uncertain) {
        setUncertain(true);
        setProblem(undefined);
      } else {
        setUncertain(retained());
        setProblem(failureText(cause, taxWords.importFailed));
      }
      setPhase(file() && preview() ? "checked" : "idle");
    }
  }

  /** Send the request the browser kept, exactly as it was. */
  async function resume() {
    setProblem(undefined);
    setPhase("importing");
    try {
      const done = await props.client.resume(IMPORT_WORKFLOW);
      if (done.name === "taxAdjustments.import") {
        setImported(done.data);
        setUncertain(false);
        setPhase("imported");
      }
    } catch (cause) {
      const stillPending = retained();
      setUncertain(stillPending);
      setProblem(stillPending ? undefined : failureText(cause, taxWords.importFailed));
      setPhase(file() && preview() ? "checked" : "idle");
    }
  }

  return (
    <div class="rt-tax-export">
      <TaxExportPanel
        building={building() === "cpa"}
        busy={building() !== null}
        onDownloadCpa={() => void download("cpa")}
        others={[
          {
            id: "pack",
            label: taxWords.exportYearEnd,
            onSelect: () => void download("pack"),
          },
          {
            id: "accountant",
            label: taxWords.exportAccountant,
            onSelect: () => void download("accountant"),
          },
          { id: "template", label: taxWords.exportTemplate, onSelect: downloadTemplate },
        ]}
        message={building() !== null && building() !== "cpa" ? taxWords.exporting : message()}
        failure={failure()}
        onChooseYear={yearRefused() ? props.onChooseYear : undefined}
        pack={last()}
        stale={stale()}
      />
      <section class="rt-tax-pack" aria-labelledby="tax-bring-title">
        <h2 id="tax-bring-title">{taxWords.accountantBringTitle}</h2>
        <TaxAdjustmentsImport
          state={phase()}
          {...(file() ? { fileName: file()?.name, fileSize: file()?.size } : {})}
          preview={preview()}
          imported={imported()}
          {...(problem() ? { error: problem() } : {})}
          journalHref="/journal?status=Draft"
          uncertain={uncertain()}
          onResume={() => void resume()}
          onFile={(chosen) => void choose(chosen)}
          onImport={() => void importFile()}
          extra={
            <Button
              variant="quiet"
              label={taxWords.fileSample}
              disabled={phase() === "checking" || phase() === "importing"}
              onClick={downloadTemplate}
            />
          }
        />
      </section>
    </div>
  );
}
