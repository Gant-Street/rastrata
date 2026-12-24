import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { BalanceSheetView, TrialBalanceView } from "../../src";
import { accounts, coreReports, hrefs, manyAccounts, stripeBook } from "./fixtures";
import { Frame } from "./frame";

function Sheet(props: {
  compare?: boolean;
  broken?: boolean;
  showZero?: boolean;
  /** Stripe connected (see `stripeBook`): what Stripe's own account holds and what is on its way to the bank. */
  stripe?: { stripe?: string; onTheWay?: string; onTheWayEarlier?: string };
}) {
  const data = () => {
    const report = coreReports({
      compare: props.compare ?? false,
      ...(props.stripe ? { accounts: stripeBook(props.stripe) } : {}),
    });
    // A balance sheet that does not balance can only come from a fault; the page must say so.
    return props.broken
      ? { ...report, balanceSheet: { ...report.balanceSheet, assets: "39300.01" } }
      : report;
  };
  return (
    <Frame>
      <BalanceSheetView
        data={data()}
        hrefs={hrefs}
        bookName="Harbor Studio"
        showZero={props.showZero ?? false}
        onReload={() => {}}
      />
    </Frame>
  );
}

function Trial(props: { many?: boolean; compare?: boolean }) {
  return (
    <Frame>
      <TrialBalanceView
        data={coreReports({
          compare: props.compare ?? false,
          ...(props.many ? { accounts: [...accounts, ...manyAccounts(250)] } : {}),
        })}
        hrefs={hrefs}
        bookName="Harbor Studio"
        showZero
      />
    </Frame>
  );
}

export default {
  title: "Lanes/Reports/Balance sheet",
  component: Sheet,
  parameters: { layout: "fullscreen", controls: { disable: true } },
} satisfies Meta<typeof Sheet>;

type Story = StoryObj<typeof Sheet>;

/** As of one date, with the earnings of earlier fiscal years carried forward by computation, and the
 * accounting equation shown rather than assumed. */
export const Default: Story = { render: () => <Sheet /> };

/** The same date against six months earlier, each column with its own links. */
export const WithComparison: Story = { render: () => <Sheet compare /> };

/** Every account, including those with no balance. */
export const WithEmptyAccounts: Story = { render: () => <Sheet showZero /> };

/** Stripe connected, with a payout on its way to the bank: the payouts on the way are listed under Stripe, indented
 * as a sub-account is on Accounts. The books keep the two accounts, each line keeps its own figure and opens its own
 * transactions, and every total is what it was. Stripe's own account is 0.00 between payouts, and is shown so the
 * line under it is never alone. */
export const WithStripe: Story = { render: () => <Sheet stripe={{}} /> };

/** The same against six months earlier, when 430.00 was on its way. */
export const WithStripeCompared: Story = { render: () => <Sheet compare stripe={{}} /> };

/** Stripe holding money of its own as well as a payout on the way. */
export const WithStripeHoldingMoney: Story = {
  render: () => <Sheet stripe={{ stripe: "320.00" }} />,
};

/** Nothing on the way and nothing in Stripe: neither line shows, as any account with nothing in it, until empty
 * accounts are asked for; then both show, the payouts still under Stripe. */
export const WithStripeNothingOnTheWay: Story = {
  render: () => <Sheet showZero stripe={{ onTheWay: "0.00", onTheWayEarlier: "0.00" }} />,
};

/** If the figures ever disagree the page says so plainly and tells the reader not to rely on it. */
export const DoesNotBalance: Story = { render: () => <Sheet broken /> };

export const TrialBalance: StoryObj<typeof Trial> = {
  render: () => <Trial />,
};

export const TrialBalanceManyAccounts: StoryObj<typeof Trial> = {
  render: () => <Trial many />,
};
