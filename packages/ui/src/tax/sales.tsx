import { For, type JSX, Show } from "solid-js";
import { buttonAttrs } from "../button";
import { formatDate, formatDateRange, formatMonth, moneyDifference } from "../format";
import { EmptyState } from "../kit";
import { UiLink } from "../kit/link";
import { Money } from "../money";
import { Notice } from "../notice";
import { ReportBusy } from "../reports/report-state";
import type { SegmentOption } from "../segment";
import { isWholeSalesPeriod, salesPeriodLabel } from "./logic";
import type { TaxSalesData, TaxSalesPeriodKind } from "./types";
import { SAID_BY_THE_CHECKS, TaxWarnings } from "./warnings";
import { words } from "./words";
import { scrollEdges } from "../scroll-edges";

/** The periods a sales tax year is read by: the segmented control in the row of choices. */
export const SALES_PERIODS: readonly SegmentOption<TaxSalesPeriodKind>[] = [
  { value: "month", label: words.periodMonth },
  { value: "quarter", label: words.periodQuarter },
  { value: "year", label: words.periodYear },
];

/** The sales tax account's year: what the books recorded as collected and as paid or returned, period by
 * period, with the balance, beside what Stripe reported on the payouts booked in the same period. It
 * never says what is owed. The periods are chosen in the row of choices above it and the downloads are in
 * its Export menu. What Rastrata does not know (rates, which sales are taxable, where to file, when a
 * return is due) and how the figures are read are in the files it downloads and in Help. A book with no
 * sales tax account says so, with the way to tag one. */
export function TaxSalesView(props: {
  data: TaxSalesData;
  busy?: boolean | undefined;
  /** A link to the account's activity for a period's dates. */
  activityHref?: ((accountId: string, from: string, to: string) => string) | undefined;
  accountsHref?: string | undefined;
  renderLink?: ((href: string, children: JSX.Element) => JSX.Element) | undefined;
  /** Warning codes already surfaced above this view (so each finding is stated once). */
  omitWarnings?: readonly string[] | undefined;
}) {
  const link = (href: string, children: JSX.Element) =>
    props.renderLink ? (
      props.renderLink(href, children)
    ) : (
      <UiLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href={href}>
        {children}
      </UiLink>
    );
  const first = () => props.data.accounts[0];
  /** Only an account whose name says sales tax could be the one: any other liability (unearned revenue, a
   * loan) never holds it, so it is not offered. */
  const likely = () => props.data.candidates.filter((candidate) => candidate.suggested);
  /** Where Stripe and the account differ, the first such period opens in the account, to see its entries. */
  const differingAction = () => {
    const account = first();
    const period = props.data.periods.find((each) => each.stripeDifference !== "0.00");
    if (!account || !period || !props.activityHref || props.data.accounts.length !== 1)
      return undefined;
    return link(
      props.activityHref(account.accountId, period.from, period.to),
      words.salesOpenPeriod(salesPeriodLabel(period, formatMonth, formatDate)),
    );
  };
  const showStripe = () => props.data.stripe.read && props.data.stripe.payouts > 0;
  const omitted = () => props.omitWarnings ?? SAID_BY_THE_CHECKS;
  const taxNotReportedAlreadyShown = () =>
    omitted().includes("stripe_tax_not_reported") ||
    props.data.warnings.some((warning) => warning.code === "stripe_tax_not_reported");
  return (
    <ReportBusy busy={props.busy ?? false}>
      <div class="rt-tax-sales">
        <TaxWarnings
          warnings={props.data.warnings}
          omit={omitted()}
          actions={{ stripe_differs: differingAction() }}
        />
        <Show
          when={props.data.accounts.length > 0}
          fallback={
            <div class="rt-tax-noaccount">
              <EmptyState
                mark="tax-folder"
                title={words.salesNoAccountTitle}
                headingLevel={2}
                action={
                  props.accountsHref
                    ? link(props.accountsHref, words.chooseSalesAccount)
                    : undefined
                }
              >
                {words.salesNoAccount}
              </EmptyState>
              <Show when={likely().length > 0}>
                <h3>{words.salesCandidates}</h3>
                <ul class="rt-tax-candidates">
                  <For each={likely()}>
                    {(candidate) => (
                      <li>
                        <span class="rt-code">{candidate.code}</span> {candidate.name}
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </div>
          }
        >
          <p class="rt-hint rt-tax-salesaccount" data-facts="">
            {words.salesAccounts}:{" "}
            <For each={props.data.accounts}>
              {(account, index) => (
                <>
                  <Show when={index() > 0}>, </Show>
                  <Show
                    when={props.activityHref}
                    fallback={
                      <>
                        <span class="rt-code">{account.code}</span> {account.name}
                      </>
                    }
                  >
                    <UiLink
                      href={
                        props.activityHref?.(account.accountId, props.data.from, props.data.to) ??
                        ""
                      }
                    >
                      <span class="rt-code">{account.code}</span> {account.name}
                    </UiLink>
                  </Show>
                </>
              )}
            </For>
          </p>
          <section
            class="rt-table-scroll"
            tabindex={0}
            aria-label={words.tableScroll(words.salesTitle)}
            ref={scrollEdges}
          >
            <table class="rt-table rt-statement rt-tax-salestable" data-pinned="">
              <caption class="rt-sr-only">
                {words.salesTitle}: {formatDateRange(props.data.from, props.data.to)}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{words.salesColumnPeriod}</th>
                  <th scope="col" class="rt-number rt-tax-closing-phone">
                    {words.salesColumnClosing}
                  </th>
                  <th scope="col" class="rt-number">
                    {words.salesColumnOpening}
                  </th>
                  <th scope="col" class="rt-number">
                    {words.salesColumnCollected}
                  </th>
                  <th scope="col" class="rt-number">
                    {words.salesColumnRemitted}
                  </th>
                  <th scope="col" class="rt-number rt-tax-closing-wide">
                    {words.salesColumnClosing}
                  </th>
                  <Show when={showStripe()}>
                    <th scope="col" class="rt-number">
                      {words.salesColumnStripeBooked}
                    </th>
                    <th scope="col" class="rt-number">
                      {words.salesColumnStripeReported}
                    </th>
                    <th scope="col" class="rt-number">
                      {words.salesColumnDifference}
                    </th>
                  </Show>
                </tr>
              </thead>
              <tbody>
                <For each={props.data.periods}>
                  {(period) => (
                    <tr data-differs={period.stripeDifference !== "0.00" ? "" : undefined}>
                      <th scope="row">
                        <Show
                          when={props.activityHref && props.data.accounts.length === 1 && first()}
                          fallback={salesPeriodLabel(period, formatMonth, formatDate)}
                        >
                          <UiLink
                            href={
                              props.activityHref?.(
                                first()?.accountId ?? "",
                                period.from,
                                period.to,
                              ) ?? ""
                            }
                          >
                            {salesPeriodLabel(period, formatMonth, formatDate)}
                            <span class="rt-sr-only">
                              , {words.salesActivity(first()?.code ?? "", first()?.name ?? "")}
                            </span>
                          </UiLink>
                        </Show>
                        <Show when={!isWholeSalesPeriod(period)}>
                          <small>{formatDateRange(period.from, period.to)}</small>
                        </Show>
                      </th>
                      <td class="rt-number rt-tax-closing-phone">
                        <Money value={period.closing} />
                      </td>
                      <td class="rt-number">
                        <Money value={period.opening} />
                      </td>
                      <td class="rt-number">
                        <Money value={period.collected} />
                      </td>
                      <td class="rt-number">
                        <Money value={period.remitted} />
                      </td>
                      <td class="rt-number rt-tax-closing-wide">
                        <Money value={period.closing} />
                      </td>
                      <Show when={showStripe()}>
                        <td class="rt-number">
                          <Money value={period.stripeBooked} />
                        </td>
                        <td class="rt-number">
                          <Money value={period.stripeReported} />
                        </td>
                        <td class="rt-number">
                          <Money value={period.stripeDifference} />
                        </td>
                      </Show>
                    </tr>
                  )}
                </For>
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{words.salesTotalRow}</th>
                  <td class="rt-number rt-tax-closing-phone">
                    <Money value={props.data.closing} />
                  </td>
                  <td class="rt-number">
                    <Money value={props.data.opening} />
                  </td>
                  <td class="rt-number">
                    <Money value={props.data.collected} />
                  </td>
                  <td class="rt-number">
                    <Money value={props.data.remitted} />
                  </td>
                  <td class="rt-number rt-tax-closing-wide">
                    <Money value={props.data.closing} />
                  </td>
                  <Show when={showStripe()}>
                    <td class="rt-number">
                      <Money value={props.data.stripe.booked} />
                    </td>
                    <td class="rt-number">
                      <Money value={props.data.stripe.reported} />
                    </td>
                    <td class="rt-number">
                      <Money
                        value={differenceOf(props.data.stripe.booked, props.data.stripe.reported)}
                      />
                    </td>
                  </Show>
                </tr>
              </tfoot>
            </table>
          </section>
          <Show when={props.data.stripe.read && props.data.stripe.payouts > 0}>
            <p class="rt-hint" data-facts="">
              {words.salesStripeSummary(props.data.stripe.payouts)}
            </p>
          </Show>
          <Show when={!props.data.stripe.read}>
            <Notice title={words.salesStripeNotRead} tone="review" role="status" />
          </Show>
          <Show when={(props.data.stripe.taxNotReported ?? 0) > 0 && !taxNotReportedAlreadyShown()}>
            <p class="rt-hint" data-facts="">
              {words.salesStripeTaxNotReported(props.data.stripe.taxNotReported ?? 0)}
            </p>
          </Show>
        </Show>
      </div>
    </ReportBusy>
  );
}

const differenceOf = (left: string, right: string): string => moneyDifference(left, [right]);
