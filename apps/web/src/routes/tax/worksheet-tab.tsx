import type { ApplicationInputs } from "@rastrata/application/client-contracts";
import {
  SAID_BY_THE_CHECKS,
  TaxWorksheetView,
  taxLineOptions,
  taxLinesToSave,
  taxWords,
  type TaxFormChoice,
  type TaxFormId,
  type TaxLineChoiceView,
  type TaxLinesChoice,
  PageSkeleton,
} from "@rastrata/ui";
import { type Accessor, createMemo, createSignal, Show } from "solid-js";
import { ApplicationRequestError, type BrowserApplicationClient } from "../../application-client";
import { createKeyedLoader, createLoader } from "../../loader";
import {
  activityHref,
  defaultTaxState,
  type MealsPercent,
  type TaxToolbar,
  taxBackHref,
} from "./controller";
import { createCsvExports, provideToolbar } from "./exports";
import { failureText, TaxFailure } from "./failure";

/** The browser keeps one retained write for this key: the tax lines saved from the worksheet. */
const TAX_LINES_WORKFLOW = "tax:lines";

type WorksheetKey = ApplicationInputs["taxWorksheet.get"];

const sameKey = (left: WorksheetKey | undefined, right: WorksheetKey | undefined) =>
  JSON.stringify(left) === JSON.stringify(right);

/** Schedule C's line for business meals, the only line the meals share changes. */
const MEALS_LINE = "24b";

/** The worksheet for the year: your books totalled by the tax line each account is tagged with. The form and
 * the meals percentage are chosen here and kept in the address; the figures stay where they are while they are
 * read again. Nothing on it decides what is deductible or what is owed. */
export function WorksheetTab(props: {
  client: BrowserApplicationClient;
  year: Accessor<number | undefined>;
  form: Accessor<TaxFormId | null>;
  meals: Accessor<MealsPercent>;
  /** Where the worksheet's downloads go: the Export menu in the row of choices. */
  onToolbar?: ((toolbar: TaxToolbar | null) => void) | undefined;
  /** Tax lines were saved: the checks are read again. */
  onChanged?: (() => void) | undefined;
}) {
  const key = createMemo<WorksheetKey | undefined>(
    () => {
      const taxYear = props.year();
      if (taxYear === undefined) return undefined;
      const form = props.form();
      return {
        taxYear,
        ...(form ? { form } : {}),
        // The percentage belongs to Schedule C's line 24b; the other forms do not use it.
        ...(form === null || form === "scheduleC" ? { mealsPercent: props.meals() } : {}),
      };
    },
    undefined,
    { equals: sameKey },
  );
  const worksheet = createKeyedLoader(
    key,
    (input) => props.client.read("taxWorksheet.get", input),
    { peek: (input) => props.client.peek?.("taxWorksheet.get", input) },
  );
  // ---- Tax lines chosen here ----
  // The lines of the worksheet's year, for the choices; and whether this person may save them.
  const lines = createKeyedLoader(
    () => worksheet.value()?.taxYear,
    (taxYear) => props.client.read("taxLines.list", { taxYear }),
    { peek: (taxYear) => props.client.peek?.("taxLines.list", { taxYear }) },
  );
  const book = createLoader(() => props.client.read("book.get", {}), {
    peek: () => props.client.peek?.("book.get", {}),
  });
  const canSave = () => book.value()?.permissions?.includes("configure") === true;
  /** The lines of the worksheet's own forms, as the chart offers them. */
  const forms = createMemo((): TaxFormChoice[] => {
    const own = new Set(worksheet.value()?.forms.map((form) => form.id) ?? []);
    return (lines.value()?.forms ?? [])
      .filter((form) => own.has(form.id))
      .map((form) => ({
        id: form.id,
        name: form.name,
        taxYear: form.taxYear,
        status: form.status,
        lines: form.lines.map((line) => ({
          id: line.id,
          number: line.number,
          label: line.label,
          part: line.part,
          roles: line.roles,
        })),
      }));
  });
  const [saving, setSaving] = createSignal(false);
  const [saveError, setSaveError] = createSignal<string>();
  const [uncertain, setUncertain] = createSignal(false);
  const [saved, setSaved] = createSignal<string>();
  async function saveLines(choices: readonly TaxLineChoiceView[]) {
    const data = worksheet.value();
    if (!data || saving() || choices.length === 0) return;
    setSaving(true);
    setSaveError(undefined);
    setUncertain(false);
    setSaved(undefined);
    try {
      // A save whose reply was lost is finished first, under its own identity: never sent twice.
      const result = props.client.pending(TAX_LINES_WORKFLOW)
        ? ((await props.client.resume(TAX_LINES_WORKFLOW)).data as { changed: number })
        : await props.client.write(
            "accounts.setTaxLines",
            { lines: taxLinesToSave(choices, data.unmapped) },
            TAX_LINES_WORKFLOW,
          );
      setSaved(taxWords.savedLines(result.changed));
      await worksheet.reload();
      props.onChanged?.();
    } catch (cause) {
      if (cause instanceof ApplicationRequestError && cause.uncertain) setUncertain(true);
      else setSaveError(failureText(cause, taxWords.saveLinesFailed));
    } finally {
      setSaving(false);
    }
  }
  const taxLines = (): TaxLinesChoice | undefined =>
    canSave() && forms().length > 0
      ? {
          options: (role) => taxLineOptions(forms(), role),
          onSave: (choices) => void saveLines(choices),
          pending: saving(),
          error: saveError(),
          uncertain: uncertain(),
          saved: saved(),
        }
      : undefined;

  /** This worksheet as it stands (its year, form and meals), so an account's activity leads back here. */
  const back = () =>
    taxBackHref({
      ...defaultTaxState(),
      tab: "worksheet",
      year: props.year() ?? null,
      form: props.form(),
      meals: props.meals(),
    });
  const csv = createCsvExports((file: "worksheet" | "accounts" | "postings") => {
    const input = key();
    return input ? props.client.read("taxWorksheet.export", { ...input, file }) : undefined;
  });
  provideToolbar(props.onToolbar, () =>
    worksheet.value()
      ? {
          busy: csv.exporting() !== null,
          sources: worksheet.value()?.form.sources,
          meals: worksheet
            .value()
            ?.parts.some((part) =>
              part.lines.some((line) => line.number === MEALS_LINE && line.accounts.length > 0),
            ),
          exports: [
            {
              id: "worksheet",
              label: taxWords.exportWorksheet,
              onSelect: () => void csv.download("worksheet"),
            },
            {
              id: "accounts",
              label: taxWords.exportAccounts,
              onSelect: () => void csv.download("accounts"),
            },
            {
              id: "postings",
              label: taxWords.exportPostings,
              onSelect: () => void csv.download("postings"),
            },
          ],
        }
      : null,
  );

  return (
    <div class="rt-tax-section">
      <Show when={csv.message()}>
        <p class="rt-hint" role="status" aria-live="polite">
          {csv.message()}
        </p>
      </Show>
      <Show
        when={worksheet.error() === undefined}
        fallback={<TaxFailure error={worksheet.error()} retry={() => void worksheet.reload()} />}
      >
        <Show
          when={worksheet.value()}
          fallback={<PageSkeleton shape="table" label={taxWords.loading} />}
        >
          {(data) => (
            <TaxWorksheetView
              worksheet={data()}
              busy={worksheet.loading()}
              omitWarnings={SAID_BY_THE_CHECKS}
              fixHref="/accounts"
              taxLines={taxLines()}
              activityHref={(account) =>
                activityHref({
                  accountId: account.accountId,
                  asOf: data().to,
                  reportFrom: data().from,
                  population: data().ledgerPopulationHash,
                  from: account.from,
                  to: account.to,
                  back: back(),
                })
              }
              unmappedActivityHref={(account) =>
                activityHref({
                  accountId: account.accountId,
                  asOf: data().to,
                  reportFrom: data().from,
                  population: data().ledgerPopulationHash,
                  from: account.from,
                  to: account.to,
                  back: back(),
                })
              }
            />
          )}
        </Show>
      </Show>
    </div>
  );
}
