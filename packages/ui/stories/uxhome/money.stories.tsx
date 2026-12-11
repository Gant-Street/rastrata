import type { JSX } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { type MoneyMonthView, MoneyInOut, UiProvider } from "../../src";
import { allZero, aLoss, beforeBooks, bigNumbers, oneNotRead, sixMonths } from "./fixtures";

function Frame(props: { children: JSX.Element; width?: string | undefined }) {
  return (
    <UiProvider locale="en-US">
      <div class="rt-theme" style={{ "max-width": props.width ?? "34rem", padding: "1rem" }}>
        <div class="rt-today">{props.children}</div>
      </div>
    </UiProvider>
  );
}

function Money(props: {
  months: readonly MoneyMonthView[];
  state?: "loading" | "ready" | "error";
  cash?: boolean;
  any?: boolean;
  width?: string;
}) {
  return (
    <Frame width={props.width}>
      <MoneyInOut
        months={props.months}
        state={props.state ?? "ready"}
        cash={props.cash ?? true}
        currency="USD"
        any={props.any ?? true}
        onRetry={() => undefined}
      />
    </Frame>
  );
}

const meta = {
  title: "Lanes/UXHome/Money in and out",
  component: Money,
  parameters: {
    layout: "fullscreen",
    a11y: { test: "error" },
    docs: {
      description: {
        component:
          "Six months of money in (solid bars) and money out (hatched bars), square, on a grid cut in four. Each month is a button: pointing at it, focusing it (the arrows move between months) or tapping it opens one card above it with the month's in, out and net, and the other months step back. The line under the chart is the net of the months drawn, a loss said as a loss, and never changes while a person looks. A month that could not be read is a dashed outline marked Not read; the months before the books began are shaded and labelled. The same figures are a table for a screen reader.",
      },
    },
  },
} satisfies Meta<typeof Money>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SixMonths: Story = { args: { months: sixMonths } };

/** An accrual book says income and expenses, because those are not money. */
export const AccrualBook: Story = { args: { months: sixMonths, cash: false } };

/** Months before the books began are not drawn as zero: they are one shaded run, labelled once. */
export const BooksBeganRecently: Story = { args: { months: beforeBooks } };

/** A month whose read failed is a dashed outline marked "Not read", and the line under the chart is left
 * out, because a total without that month would disagree with the bars. */
export const OneMonthCouldNotBeRead: Story = { args: { months: oneNotRead } };

/** Nothing recorded in six months is one sentence, not an empty plot. (Home leaves the section out.) */
export const NothingRecorded: Story = { args: { months: allZero, any: false } };

export const Reading: Story = { args: { months: [], state: "loading" } };

export const Failed: Story = { args: { months: [], state: "error" } };

/** More went out than came in over the six months: the line under the chart says "Net loss" and the
 * amount, never a negative profit. */
export const ALossSoFar: Story = { args: { months: aLoss } };

/** Seven-figure months keep the scale short ("8M"), inside the card, and the line under the chart on
 * one line. */
export const BigNumbers: Story = { args: { months: bigNumbers } };

/** A phone: the six pairs of bars still fit, with room for the scale. */
export const AtPhoneWidth: Story = { args: { months: sixMonths, width: "22rem" } };
