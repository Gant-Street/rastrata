import {
  browserKeeps,
  ExportMenu,
  NoTaxWorksheet,
  PageHeader,
  PageSkeleton,
  SALES_PERIODS,
  SectionTabs,
  Segment,
  salesFiguresAreZero,
  TaxReadiness,
  TaxYearBar,
  taxWords,
  type NavTab,
  type TaxFormId,
} from "@rastrata/ui";
import { createEffect, createMemo, createSignal, type JSX, Show } from "solid-js";
import { AppLink } from "../../app-link";
import { BrowserApplicationClient } from "../../application-client";
import { createKeyedLoader } from "../../loader";
import {
  defaultTaxState,
  type MealsPercent,
  parseTaxState,
  serializeTaxState,
  TAX_TABS,
  type TaxScreenState,
  type TaxTab,
  type TaxToolbar,
} from "./controller";
import { ExportTab } from "./export-tab";
import { describeFailure, TaxFailure } from "./failure";
import { TaxFormChoices } from "./form-choices";
import { SalesTab } from "./sales-tab";
import { VendorsTab } from "./vendors-tab";
import { WorksheetTab } from "./worksheet-tab";
import { keepChoices, TAX_CHOICES } from "../reports/last-choices";

/** Each tool is a page of its own, opened from the list of reports and named as the list names it. */
const PAGE_TITLE: Record<TaxTab, string> = {
  worksheet: taxWords.pageWorksheet,
  vendors: taxWords.pageVendors,
  sales: taxWords.pageSales,
  export: taxWords.pageExport,
};

const TAB_LABEL: Record<TaxTab, string> = {
  worksheet: taxWords.tabWorksheet,
  vendors: taxWords.tabVendors,
  sales: taxWords.tabSales,
  export: taxWords.tabExport,
};

/** The Tax screen: four tools in the order a person gets a year ready (the worksheet, the 1099 vendors,
 * sales tax, and the export for the CPA), one row of choices over them (the year and the tool's own
 * choices on the left, its one Export menu on the right), and one line that says whether the year is
 * ready, with the checklist a press away. Rastrata books and reports. It gives no tax advice and files
 * nothing; each tool says what it is in one sentence, and the how-tos (Help) hold the rest. Everything is
 * read with plain signals, so a read never takes the page or the focus away; the year, the tab and the
 * options live in the address. */
export function TaxPage() {
  const client = new BrowserApplicationClient(window.localStorage);
  const [state, setState] = createSignal<TaxScreenState>(
    typeof window === "undefined" ? defaultTaxState() : parseTaxState(window.location.search),
  );
  const update = (patch: Partial<TaxScreenState>) =>
    setState((current) => ({ ...current, ...patch }));
  // What the tool on screen puts in the row of choices: its downloads and, for sales tax, the periods.
  const [toolbar, setToolbar] = createSignal<TaxToolbar | null>(null);

  // The address follows the screen, so a reload, a link and the back button agree with it.
  createEffect(() => {
    const query = serializeTaxState(state());
    // The year and the form are carried to the next tax tool opened from the list of reports.
    keepChoices(TAX_CHOICES, query, ["tab"]);
    // Only while the address is still this page's: it must not write over the next page's.
    if (window.location.pathname !== "/tax") return;
    const next = `${window.location.pathname}${query ? `?${query}` : ""}`;
    if (next !== `${window.location.pathname}${window.location.search}`)
      window.history.replaceState(window.history.state, "", next);
  });

  // The first read: the years that were verified, the year to show (the service chooses when the address
  // names none) and what to look at first.
  const summary = createKeyedLoader(
    createMemo(() => ({ year: state().year }), undefined, {
      equals: (left, right) => left.year === right.year,
    }),
    (input) => client.read("taxSummary.get", input.year === null ? {} : { taxYear: input.year }),
    {
      peek: (input) =>
        client.peek("taxSummary.get", input.year === null ? {} : { taxYear: input.year }),
    },
  );
  // The year the tools read: the one chosen, else the one the service chose.
  const year = () => state().year ?? summary.value()?.taxYear;
  const years = () => summary.value()?.years ?? [];
  const revision = () => summary.value()?.bookRevision;
  // A tab that saves something that changes the checks asks for them again.
  const readChecksAgain = () => void summary.reload();
  // A year the book's calendar does not cover is a state of the books, said plainly. It is not shown as a
  // failed read of the last year: the last year's checks and tabs are not left on screen under it.
  const uncovered = () =>
    summary.error() !== undefined && describeFailure(summary.error()).state === "calendar";
  const chooseAgain = () => update({ year: null });
  // A download refused for its year: the way forward is the year's own field, opened.
  let page: HTMLElement | undefined;
  const chooseYear = () => {
    const field = page?.querySelector<HTMLElement>(".rt-tax-yearbar .rt-select-trigger");
    field?.focus();
    field?.click();
  };

  const tabs = createMemo<readonly NavTab[]>(() =>
    TAX_TABS.map((key) => {
      const query = serializeTaxState({ ...state(), tab: key });
      return {
        path: query ? `/tax?${query}` : "/tax",
        label: TAB_LABEL[key],
        current: state().tab === key ? "page" : undefined,
      };
    }),
  );
  const currentTabHref = () => `/tax?tab=${state().tab}`;
  // The sales tax check is counted only where it changes something: not on its own screen, which says
  // it in full, and nowhere when the account collected, paid and holds nothing (Stripe's charges with no
  // tax figure then change no figure). It stays in the checklist either way.
  const quietChecks = () => {
    const sales = summary.value()?.checks.find((check) => check.key === "sales");
    return state().tab === "sales" || (sales !== undefined && salesFiguresAreZero(sales))
      ? ["sales"]
      : [];
  };
  const switchToTaxHref = (href: string, event: MouseEvent): boolean => {
    if (browserKeeps(event) || !href.startsWith("/tax")) return false;
    const url = new URL(href, window.location.origin);
    if (url.pathname !== "/tax") return false;
    event.preventDefault();
    update({ tab: parseTaxState(url.search).tab });
    return true;
  };

  // A link to another tool of this page changes the tab in place; any other goes through the router.
  const toolLink = (href: string, children: JSX.Element) => (
    <AppLink
      href={href}
      onClick={(event) => {
        switchToTaxHref(href, event);
      }}
    >
      {children}
    </AppLink>
  );
  // A business whose form Rastrata has no worksheet for is told so, unless a form was asked for by name.
  const noWorksheet = () => (state().form === null ? summary.value()?.noWorksheet : undefined);

  // Only the tab on screen has content, so the others are neither read nor laid out.
  // A memo: the tool is drawn again only when it is another tool, never when the year or a choice changes.
  const tool = createMemo(() => state().tab);
  const tabContent = (value: TaxTab) =>
    value === "worksheet" ? (
      <Show
        when={noWorksheet()}
        fallback={
          <WorksheetTab
            client={client}
            year={year}
            form={() => state().form}
            meals={() => state().meals}
            onToolbar={setToolbar}
            onChanged={readChecksAgain}
          />
        }
      >
        {(none) => (
          <NoTaxWorksheet
            form={none().form}
            message={none().message}
            href="/tax?tab=export"
            link={(link) => toolLink(link.href, link.children)}
          />
        )}
      </Show>
    ) : value === "vendors" ? (
      <VendorsTab client={client} year={year} onChanged={readChecksAgain} onToolbar={setToolbar} />
    ) : value === "sales" ? (
      <SalesTab client={client} year={year} period={() => state().period} onToolbar={setToolbar} />
    ) : (
      <ExportTab
        client={client}
        year={year}
        form={() => state().form}
        meals={() => state().meals}
        bookRevision={revision}
        onChooseYear={chooseYear}
      />
    );

  return (
    <section ref={page} class="app-tax" aria-labelledby="tax-title">
      <PageHeader
        titleId="tax-title"
        title={PAGE_TITLE[state().tab]}
        description={taxWords.describe[state().tab]}
      />
      <Show
        when={summary.value()}
        fallback={
          <Show
            when={summary.error() !== undefined}
            fallback={<PageSkeleton shape="table" label={taxWords.loading} />}
          >
            <TaxFailure
              error={summary.error()}
              retry={() => void summary.reload()}
              year={state().year ?? undefined}
              onChooseYear={state().year !== null ? chooseAgain : undefined}
            />
          </Show>
        }
      >
        {(loaded) => (
          <div class="rt-tax-tabs rt-tax-page">
            <SectionTabs
              label={taxWords.tabsLabel}
              tabs={tabs()}
              renderLink={(entry, extras) => (
                <AppLink
                  href={entry.path}
                  class={extras.class}
                  current={entry.current}
                  onClick={(event) => {
                    switchToTaxHref(entry.path, event);
                  }}
                >
                  {extras.children}
                </AppLink>
              )}
            />
            <TaxYearBar
              years={years()}
              year={year() ?? loaded().taxYear}
              disabled={summary.loading()}
              onYear={(next) => update({ year: next })}
              actions={
                <Show when={!uncovered() && (toolbar()?.exports.length ?? 0) > 0}>
                  <ExportMenu
                    label={taxWords.exportMenu}
                    actions={toolbar()?.exports ?? []}
                    disabled={toolbar()?.busy ?? false}
                  />
                </Show>
              }
            >
              <Show when={!uncovered() && state().tab === "worksheet" && !noWorksheet()}>
                <TaxFormChoices
                  form={() => state().form}
                  defaultForm={() => loaded().form?.id}
                  sources={() => toolbar()?.sources ?? loaded().form?.sources ?? []}
                  meals={() => state().meals}
                  mealsUsed={() => toolbar()?.meals ?? false}
                  onForm={(form: TaxFormId) => update({ form })}
                  onMeals={(meals: MealsPercent) => update({ meals })}
                />
              </Show>
              <Show when={!uncovered() && state().tab === "sales" && toolbar()?.periods}>
                <Segment
                  label={taxWords.salesPeriodLabel}
                  value={state().period}
                  options={SALES_PERIODS}
                  onChange={(period) => update({ period })}
                />
              </Show>
            </TaxYearBar>
            <Show when={!uncovered()}>
              <TaxReadiness
                checks={loaded().checks}
                year={year() ?? loaded().taxYear}
                quiet={quietChecks()}
                // The form's draft status is said in the worksheet's caption.
                omitNotes={["draft"]}
                currentHref={currentTabHref()}
                renderLink={toolLink}
                state={
                  summary.error() !== undefined ? "error" : summary.loading() ? "loading" : "ready"
                }
                onRetry={() => void summary.reload()}
              />
            </Show>
            <div class="rt-tax-panel">
              <Show
                when={!uncovered()}
                fallback={
                  <TaxFailure
                    error={summary.error()}
                    year={state().year ?? undefined}
                    onChooseYear={chooseAgain}
                  />
                }
              >
                {tabContent(tool())}
              </Show>
            </div>
          </div>
        )}
      </Show>
    </section>
  );
}
