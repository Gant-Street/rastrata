import type { ApplicationInputs } from "@rastrata/application/client-contracts";
import { PageSkeleton, TaxSalesView, taxWords, type TaxSalesPeriodKind } from "@rastrata/ui";
import { type Accessor, createMemo, Show } from "solid-js";
import type { BrowserApplicationClient } from "../../application-client";
import { createKeyedLoader } from "../../loader";
import { activityHref, defaultTaxState, type TaxToolbar, taxBackHref } from "./controller";
import { createCsvExports, provideToolbar } from "./exports";
import { TaxFailure } from "./failure";

type SalesKey = ApplicationInputs["taxSales.get"];

/** The sales tax account: what your books recorded as collected and as paid or returned, by month, quarter
 * or the whole year, beside what Stripe reported on the payouts booked in the same period. The periods are
 * chosen in the row of choices, and the downloads are in its Export menu. Rastrata does not know your rates
 * or filing dates; it never says what is owed. */
export function SalesTab(props: {
  client: BrowserApplicationClient;
  year: Accessor<number | undefined>;
  period: Accessor<TaxSalesPeriodKind>;
  omitWarnings?: Accessor<readonly string[]> | undefined;
  /** Where the summary's downloads and the periods go: the row of choices. */
  onToolbar?: ((toolbar: TaxToolbar | null) => void) | undefined;
}) {
  const key = createMemo<SalesKey | undefined>(
    () => {
      const taxYear = props.year();
      return taxYear === undefined ? undefined : { taxYear, period: props.period() };
    },
    undefined,
    { equals: (left, right) => JSON.stringify(left) === JSON.stringify(right) },
  );
  const sales = createKeyedLoader(key, (input) => props.client.read("taxSales.get", input), {
    peek: (input) => props.client.peek?.("taxSales.get", input),
  });
  const csv = createCsvExports((file: "summary" | "postings") => {
    const input = key();
    return input ? props.client.read("taxSales.export", { ...input, file }) : undefined;
  });
  // With no sales tax account there is nothing to read by period and nothing to download.
  provideToolbar(props.onToolbar, () =>
    (sales.value()?.accounts.length ?? 0) > 0
      ? {
          busy: csv.exporting() !== null,
          periods: true,
          exports: [
            {
              id: "summary",
              label: taxWords.exportSales,
              onSelect: () => void csv.download("summary"),
            },
            {
              id: "postings",
              label: taxWords.exportSalesPostings,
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
        when={sales.error() === undefined}
        fallback={<TaxFailure error={sales.error()} retry={() => void sales.reload()} />}
      >
        <Show
          when={sales.value()}
          fallback={<PageSkeleton shape="table" label={taxWords.loading} />}
        >
          {(data) => (
            <TaxSalesView
              data={data()}
              busy={sales.loading()}
              omitWarnings={props.omitWarnings?.()}
              accountsHref="/accounts"
              activityHref={(accountId, from, to) =>
                activityHref({
                  accountId,
                  asOf: data().to,
                  reportFrom: data().from,
                  population: data().ledgerPopulationHash,
                  from,
                  to,
                  back: taxBackHref({
                    ...defaultTaxState(),
                    tab: "sales",
                    year: props.year() ?? null,
                    period: props.period(),
                  }),
                })
              }
            />
          )}
        </Show>
      </Show>
    </div>
  );
}
