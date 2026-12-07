import type { BookSetup } from "@rastrata/application/client-contracts";
import {
  type BookFact,
  BookFacts,
  businessWords,
  Button,
  buttonAttrs,
  type CalendarPeriod,
  closedThrough,
  monthName,
  Notice,
  PageHeader,
  PageSkeleton,
  settingsWords,
} from "@rastrata/ui";
import { formatDate } from "@rastrata/ui/format";
import { createMemo, For, Show } from "solid-js";
import { AppLink } from "../../app-link";
import { BrowserApplicationClient } from "../../application-client";
import { createLoader } from "../../loader";
import { workspaceReadOnly } from "../../standing";
import { toPeriod } from "../calendar/convert";
import { BusinessSettings } from "../entries/business-settings";
import { createYearStart } from "./year-start";

const words = settingsWords.accounting;

/** The day the books began: the day the setup names, else the first day of the first fiscal year (a
 * book made before the setup could say). The calendar may begin earlier. */
function booksBeganOf(setup: BookSetup): string {
  const month = String(setup.fiscalYearStartMonth ?? 1).padStart(2, "0");
  return setup.booksStartOn ?? `${setup.fiscalYear}-${month}-01`;
}

/** How the books are kept, as rows: what was decided when they were made. A book's periods are months
 * unless it was made to close by the quarter, and only then is that said. */
export function factsOf(setup: BookSetup): BookFact[] {
  return [
    { label: words.fiscalYear, value: monthName(setup.fiscalYearStartMonth ?? 1) },
    { label: words.method, value: setup.basis === "cash" ? words.cash : words.accrual },
    { label: words.currency, value: setup.currency },
    { label: words.booksBegan, value: formatDate(booksBeganOf(setup)) },
    ...(setup.periodModel === "quarterly"
      ? [{ label: words.periods, value: words.quarterly }]
      : []),
  ];
}

/** Settings, Accounting: how the books are kept. First what was decided when they were made (the fiscal
 * year carries its Change button at the end of its row until the first entry). Then how far they are closed,
 * with the way to the page that closes them: QuickBooks, Xero, FreshBooks and Sage keep the closing or lock
 * date in their settings, and the work of closing is a page of its own wherever a product has one. Then one
 * card for how the books read, what accepting a suggestion does, and the policies an agent and an accountant
 * work to. */
export function AccountingPage() {
  const client = new BrowserApplicationClient(window.localStorage);
  const book = createLoader(() => client.read("book.get", {}), {
    peek: () => client.peek("book.get", {}),
  });
  // The calendar says how far the books are closed, and whether the fiscal year can still be changed.
  const calendar = createLoader(() => client.read("periods.list", {}), {
    peek: () => client.peek("periods.list", {}),
  });
  const mayChange = () =>
    Boolean(book.value()?.permissions.includes("configure")) && !workspaceReadOnly();
  const yearStart = createYearStart({
    client,
    month: () => book.value()?.setup?.fiscalYearStartMonth ?? 1,
    onChanged: () => {
      void book.reload();
      void calendar.reload();
    },
  });
  const through = createMemo(() => {
    const list = calendar.value();
    if (!list) return undefined;
    const periods = list.periods
      .map((period) => toPeriod(list, period.id))
      .filter((period): period is CalendarPeriod => period !== undefined);
    return closedThrough(periods).through;
  });
  const facts = (setup: BookSetup): BookFact[] => {
    const [fiscalYear, ...rest] = factsOf(setup);
    const changeable = mayChange() && calendar.value()?.calendar.canChangeYearStart === true;
    return [
      ...(fiscalYear
        ? [
            {
              ...fiscalYear,
              ...(changeable ? { action: yearStart.action } : {}),
              ...(changeable && yearStart.hasNote() ? { note: yearStart.note } : {}),
            },
          ]
        : []),
      ...rest,
    ];
  };
  /** How far the books are closed, in words; nothing until the calendar is read. */
  const closedLine = () => {
    const closed = through();
    return closed === undefined
      ? ""
      : closed === null
        ? words.notClosed
        : words.closedThrough(formatDate(closed));
  };
  return (
    <section aria-labelledby="accounting-title">
      <PageHeader titleId="accounting-title" title={words.title} />
      <Show
        when={book.value()}
        fallback={
          <Show
            when={book.error() !== undefined}
            fallback={<PageSkeleton shape="form" label={settingsWords.business.loading} />}
          >
            <Notice title={settingsWords.business.failed} tone="error" role="alert">
              <Button
                variant="secondary"
                label={settingsWords.business.retry}
                onClick={() => void book.reload()}
              />
            </Notice>
          </Show>
        }
      >
        {(context) => (
          <Show
            when={context().setup}
            fallback={
              <Notice title={settingsWords.business.none} tone="info">
                <p>{settingsWords.business.noneBody}</p>
              </Notice>
            }
          >
            {(setup) => (
              <>
                <BookFacts
                  label={words.facts}
                  title={words.facts}
                  hint={words.factsHint}
                  facts={facts(setup())}
                />
                {/* How far the books are closed is a fact of the books; closing them is a task with a page
                    of its own, opened from here (and brought by Home when a month is ready). */}
                <section class="rt-settings-block" aria-labelledby="accounting-closing">
                  <div class="rt-settings-head">
                    <h2 id="accounting-closing" class="rt-settings-label">
                      {words.closing}
                    </h2>
                  </div>
                  <div class="rt-settings-row-action">
                    <div class="rt-settings-row-copy">
                      <Show
                        when={closedLine()}
                        fallback={
                          <span class="rt-hint" aria-busy="true">
                            &nbsp;
                          </span>
                        }
                      >
                        {(line) => <p>{line()}</p>}
                      </Show>
                    </div>
                    <div class="rt-settings-row-cta">
                      <AppLink {...buttonAttrs({ variant: "secondary" })} href="/periods">
                        {words.close}
                      </AppLink>
                    </div>
                  </div>
                </section>
                <Show
                  when={mayChange()}
                  fallback={
                    // A person who cannot change them still reads the policies the books are kept to.
                    <Show when={(context().settings?.policies?.length ?? 0) > 0}>
                      <section class="rt-settings-block" aria-labelledby="accounting-policies">
                        <div class="rt-settings-head">
                          <h2 id="accounting-policies" class="rt-settings-label">
                            {businessWords.policiesSummary}
                          </h2>
                        </div>
                        <ul class="rt-business-policies-list" data-facts="">
                          <For each={context().settings?.policies ?? []}>
                            {(policy) => (
                              <li>
                                <bdi dir="auto">{policy}</bdi>
                              </li>
                            )}
                          </For>
                        </ul>
                      </section>
                    </Show>
                  }
                >
                  <BusinessSettings part="accounting" />
                </Show>
              </>
            )}
          </Show>
        )}
      </Show>
    </section>
  );
}
