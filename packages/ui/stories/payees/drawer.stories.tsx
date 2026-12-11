import { createSignal, Show } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { userEvent, within } from "storybook/test";
import {
  Button,
  PayeeDrawer,
  type PayeeFormValues,
  type PayeeTestData,
  type PayeeView,
  payeeFormValues,
  payeeNameFormValues,
} from "../../src";
import {
  bottlePayee,
  HASH,
  allPayees,
  LONG_WORD,
  payees,
  payeesWithBottle,
  testAdded,
  testFinds,
  testNothing,
  testRefused,
  testTied,
  vendorPayee,
} from "./fixtures";
import { Frame } from "./frame";

const noop = () => undefined;

function Demo(props: {
  mode: "name" | "edit";
  from?: string;
  /** The payees the person has; naming offers them. */
  payees?: readonly PayeeView[];
  check?: boolean;
  initial: PayeeFormValues;
  test?: PayeeTestData | undefined;
  checking?: boolean;
  checkFailed?: boolean;
  saving?: boolean;
  failure?: string;
  uncertain?: boolean;
  hasTaxDetails?: boolean;
  /** Work out what the typed words find, as the service would, so the story can be tried by hand. */
  live?: boolean;
}) {
  const [open, setOpen] = createSignal(true);
  const [typed, setTyped] = createSignal<PayeeTestData | undefined>(props.test);
  const answer = (value: string, into: PayeeView | undefined): PayeeTestData | undefined => {
    const text = value.trim().toLowerCase();
    if (text === "") return undefined;
    if (text.length < 3) return testRefused;
    if (text.includes("amazon")) return testTied;
    if (!text.includes("blue")) return testNothing;
    return into ? testAdded : testFinds;
  };
  return (
    <Frame>
      <Button label="Open the sheet" onClick={() => setOpen(true)} />
      <Show when={open()}>
        <PayeeDrawer
          mode={props.mode}
          from={props.from}
          payees={props.mode === "name" ? (props.payees ?? payees) : undefined}
          check={props.check}
          initial={props.initial}
          hasTaxDetails={props.hasTaxDetails}
          test={props.live ? typed() : props.test}
          checking={props.checking}
          checkFailed={props.checkFailed}
          onWords={(value, into) => props.live && setTyped(answer(value, into))}
          saving={props.saving}
          failure={props.failure}
          uncertain={props.uncertain}
          onSave={noop}
          onClose={() => setOpen(false)}
        />
      </Show>
    </Frame>
  );
}

const meta = {
  title: "Lanes/Payees/Name and change a payee",
  parameters: { layout: "padded", controls: { disable: true } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** Naming a payee out of what the bank wrote: the name and words are offered, and under the words is what
 * they would find, including the transactions that would move from another payee. The name can be typed or
 * picked from the payees the person has. Try other words. */
export const NameFromText: Story = {
  render: () => (
    <Demo
      mode="name"
      from="SQ *BLUE BOTTLE COFFEE 1234"
      initial={payeeNameFormValues("blue bottle coffee")}
      test={testFinds}
      live
    />
  ),
};

/** A check says nobody's name: the sheet asks only who it was to, typed or picked, and sets that payee on
 * the check. No words are asked for. */
export const NameFromBareText: Story = {
  render: () => (
    <Demo
      mode="name"
      from="CHECK 1041"
      check
      initial={payeeNameFormValues("")}
      test={undefined}
      live
    />
  ),
};

/** A check given to a payee the person already has. */
export const CheckToAPayeeYouHave: Story = {
  render: () => (
    <Demo
      mode="name"
      from="CHECK 1041"
      check
      initial={{ ...payeeNameFormValues(""), name: "Dunmore Law" }}
      test={undefined}
    />
  ),
};

/** The bank wrote a payee the person already has in a new way: the sheet opens on that payee, so the words
 * are added to it with one press. Typing another name makes a new payee instead. */
export const OffersAPayeeYouHave: Story = {
  render: () => (
    <Demo
      mode="name"
      from="SQ *BLUE BOTTLE 0412"
      payees={payeesWithBottle}
      initial={payeeNameFormValues("blue bottle", payeesWithBottle)}
      test={testAdded}
      live
    />
  ),
};

/** Typing in the name lists the payees the person has that hold those letters. */
export const PickFromYourPayees: Story = {
  render: () => (
    <Demo
      mode="name"
      from="SQ *BLUE BOTTLE 0412"
      payees={allPayees}
      initial={{ ...payeeNameFormValues("blue bottle"), name: "" }}
      test={testFinds}
      live
    />
  ),
  async play() {
    const name = await within(document.body).findByRole("combobox", { name: "Name" });
    await userEvent.type(name, "blue");
  },
};

/** The words find nothing in these dates. */
export const WordsFindNothing: Story = {
  render: () => (
    <Demo
      mode="name"
      from="CHIPOTLE 2188"
      initial={{ name: "Chipotle", words: "chipotle grill", note: "", retired: false }}
      test={testNothing}
    />
  ),
};

/** The words tie with another payee's, and a longer one would keep some transactions. */
export const WordsTie: Story = {
  render: () => <Demo mode="edit" initial={payeeFormValues(bottlePayee)} test={testTied} />,
};

/** The service would refuse these words, so Save is not offered and the reasons are said. */
export const WordsRefused: Story = {
  render: () => (
    <Demo
      mode="name"
      from="AB 99"
      initial={{ name: "Ab", words: "ab\nstripe", note: "", retired: false }}
      test={testRefused}
    />
  ),
};

/** Changing a payee that is also a 1099 vendor: its name and words are kept the same there. */
export const ChangeA1099Vendor: Story = {
  render: () => (
    <Demo mode="edit" initial={payeeFormValues(vendorPayee)} test={testFinds} hasTaxDetails />
  ),
};

export const Checking: Story = {
  render: () => (
    <Demo
      mode="name"
      from="SQ *BLUE BOTTLE COFFEE 1234"
      initial={payeeNameFormValues("blue bottle coffee")}
      test={undefined}
      checking
    />
  ),
};

export const CheckFailed: Story = {
  render: () => (
    <Demo
      mode="name"
      from="SQ *BLUE BOTTLE COFFEE 1234"
      initial={payeeNameFormValues("blue bottle coffee")}
      test={undefined}
      checkFailed
    />
  ),
};

/** The name typed is a payee the person already has. That is not refused: the words are added to it, and the
 * button says so. */
export const SaveRefused: Story = {
  render: () => (
    <Demo
      mode="name"
      from="SQ *BLUE BOTTLE COFFEE 1234"
      payees={payeesWithBottle}
      initial={payeeNameFormValues("blue bottle coffee")}
      test={testAdded}
    />
  ),
};

/** The service refused the save for a reason of its own: what it said is above the form, and every answer
 * stays. */
export const SaveFailed: Story = {
  render: () => (
    <Demo
      mode="name"
      from="SQ *BLUE BOTTLE COFFEE 1234"
      initial={payeeNameFormValues("blue bottle coffee")}
      test={testFinds}
      failure="The payee could not be saved. Nothing was changed."
    />
  ),
};

/** The reply to a save was lost: it is not known whether it was saved, so the same request is sent again. */
export const SaveUncertain: Story = {
  render: () => (
    <Demo
      mode="name"
      from="SQ *BLUE BOTTLE COFFEE 1234"
      initial={payeeNameFormValues("blue bottle coffee")}
      test={testFinds}
      uncertain
    />
  ),
};

export const Saving: Story = {
  render: () => (
    <Demo
      mode="name"
      from="SQ *BLUE BOTTLE COFFEE 1234"
      initial={payeeNameFormValues("blue bottle coffee")}
      test={testFinds}
      saving
    />
  ),
};

/** A text with no spaces and a long name: both wrap inside the sheet. */
export const LongText: Story = {
  render: () => (
    <Demo
      mode="name"
      from={LONG_WORD}
      initial={{
        name: `${"Extraordinarily Long Business Name ".repeat(3)}Ltd`,
        words: `${"abcdefghij ".repeat(10)}`,
        note: `A note that goes on. ${HASH}`,
        retired: false,
      }}
      test={testFinds}
    />
  ),
};
