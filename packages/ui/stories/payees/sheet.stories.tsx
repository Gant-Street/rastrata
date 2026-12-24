import { createSignal, Show } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { userEvent, within } from "storybook/test";
import {
  Button,
  PayeeSheet,
  type PayeeDetailData,
  payeesWords,
  type PayeeSubject,
} from "../../src";
import {
  ambiguousDetail,
  amazon,
  bottleClearedDetail,
  bottleDetail,
  bottleNoCategoryDetail,
  byHandDetail,
  chart,
  emptyDetail,
  laptopDetail,
  longDetail,
  LONG_WORD,
  stripeDetail,
  unnamedDetail,
} from "./fixtures";
import { Frame } from "./frame";

const noop = () => undefined;

/** How the payee's category answers in a story: it saves at once (the default), it is on its way, the
 * service refuses it, or the chart could not be read. */
type CategoryState = "ready" | "saving" | "refused" | "chartFailed";

function Demo(props: {
  subject: PayeeSubject;
  detail: PayeeDetailData | undefined;
  loading?: boolean;
  failure?: string;
  category?: CategoryState;
}) {
  const [open, setOpen] = createSignal(true);
  // The page shows a new category at once and saves it behind; here it is only kept.
  const [detail, setDetail] = createSignal(props.detail);
  const [refused, setRefused] = createSignal(props.category === "refused");
  const choose = (accountId: string | null) => {
    setRefused(false);
    const current = detail();
    if (current?.payee)
      setDetail({ ...current, payee: { ...current.payee, categoryAccountId: accountId } });
  };
  return (
    <Frame>
      <Button label="Open the sheet" onClick={() => setOpen(true)} />
      <Show when={open()}>
        <PayeeSheet
          subject={props.subject}
          detail={detail()}
          category={{
            accounts: props.category === "chartFailed" ? [] : chart,
            state: props.category === "chartFailed" ? "error" : "ready",
            saving: props.category === "saving",
            failure: refused() ? payeesWords.categoryFailed : undefined,
            onChange: choose,
            onRetry: noop,
          }}
          loading={props.loading}
          failure={props.failure}
          onRetry={noop}
          onPage={noop}
          entryHref={(id) => `/journal/${id}`}
          onChange={noop}
          onName={noop}
          taxHref="/tax?tab=vendors"
          scheduleHref={(id) => `/schedules?schedule=${id}`}
          onClose={() => setOpen(false)}
        />
      </Show>
    </Frame>
  );
}

const meta = {
  title: "Lanes/Payees/Transactions of a row",
  parameters: { layout: "padded", controls: { disable: true } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** A payee: the words that find it, what was recorded, its earlier versions, and a page of its transactions,
 * each leading to its entry. */
export const Payee: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_stripe", label: "Stripe" }}
      detail={stripeDetail}
    />
  ),
};

/** A payee's history, opened: when, who, and what each change was. */
export const PayeeHistory: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_stripe", label: "Stripe" }}
      detail={stripeDetail}
    />
  ),
  async play() {
    const history = await within(document.body).findByRole("button", { name: "History" });
    await userEvent.click(history);
    history.scrollIntoView({ block: "start" });
  },
};

/** A 1099 vendor is a payee: the sheet says so and leads to the vendors. */
export const PayeeThatIsAVendor: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_stripe", label: "Stripe" }}
      detail={{
        ...stripeDetail,
        payee: stripeDetail.payee ? { ...stripeDetail.payee, hasTaxDetails: true } : null,
      }}
    />
  ),
};

/** A payee with a category: its transactions waiting for review are suggested it, unless a rule says
 * otherwise. Clear takes it away. */
export const PayeeWithACategory: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_bottle", label: "Blue Bottle Coffee" }}
      detail={bottleDetail}
    />
  ),
};

/** Choosing a payee's category: the chart, as the category of a transaction offers it. */
export const ChoosingACategory: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_bottle", label: "Blue Bottle Coffee" }}
      detail={bottleNoCategoryDetail}
    />
  ),
  async play() {
    const box = await within(document.body).findByRole("combobox", { name: "Category" });
    await userEvent.click(box);
  },
};

/** A category on its way to the service: the field waits for it. */
export const CategorySaving: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_bottle", label: "Blue Bottle Coffee" }}
      detail={bottleDetail}
      category="saving"
    />
  ),
};

/** A category the service did not save: the field shows the category as it was, and says so beside it. */
export const CategoryNotSaved: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_bottle", label: "Blue Bottle Coffee" }}
      detail={bottleDetail}
      category="refused"
    />
  ),
};

/** The chart could not be read, so there is nothing to choose from yet. */
export const CategoryChartNotRead: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_bottle", label: "Blue Bottle Coffee" }}
      detail={bottleNoCategoryDetail}
      category="chartFailed"
    />
  ),
};

/** Setting and clearing a category are changes like any other, with who and when. */
export const CategoryInTheHistory: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_bottle", label: "Blue Bottle Coffee" }}
      detail={bottleClearedDetail}
    />
  ),
  async play() {
    const history = await within(document.body).findByRole("button", { name: "History" });
    await userEvent.click(history);
    history.scrollIntoView({ block: "start" });
  },
};

/** A text nobody has named, with a button to name a payee from it. */
export const NotNamedYet: Story = {
  render: () => (
    <Demo
      subject={{
        kind: "unnamed",
        key: "sq blue bottle coffee #",
        label: "SQ *BLUE BOTTLE COFFEE 1234",
        suggestedWords: "blue bottle coffee",
      }}
      detail={unnamedDetail}
    />
  ),
};

/** A text two payees match equally: each can be changed from here. */
export const MatchedByTwoPayees: Story = {
  render: () => (
    <Demo
      subject={{
        kind: "ambiguous",
        key: "amazon mktplace amzn",
        label: "AMAZON MKTPLACE AMZN",
        payees: amazon.payees,
      }}
      detail={ambiguousDetail}
    />
  ),
};

/** What a schedule posted, called by the schedule's name and leading to it. Nothing here asks for a payee. */
export const MadeByYourBooks: Story = {
  render: () => (
    <Demo
      subject={{ kind: "made_by_books", scheduleId: "sch_laptop", label: "Laptop" }}
      detail={laptopDetail}
    />
  ),
};

export const EnteredByHand: Story = {
  render: () => (
    <Demo
      subject={{ kind: "no_payee", why: "by_hand", label: "Entered by hand" }}
      detail={byHandDetail}
    />
  ),
};

export const Loading: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_stripe", label: "Stripe" }}
      detail={undefined}
      loading
    />
  ),
};

export const Failed: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_stripe", label: "Stripe" }}
      detail={undefined}
      failure="The service could not be reached."
    />
  ),
};

export const NoTransactions: Story = {
  render: () => (
    <Demo
      subject={{ kind: "payee", payeeId: "pay_stripe", label: "Stripe" }}
      detail={emptyDetail}
    />
  ),
};

/** Text with no spaces, a long account name and markup in a bank's text: shown as text, wrapped. */
export const LongText: Story = {
  render: () => (
    <Demo
      subject={{ kind: "unnamed", key: "long", label: LONG_WORD, suggestedWords: "" }}
      detail={longDetail}
    />
  ),
};
