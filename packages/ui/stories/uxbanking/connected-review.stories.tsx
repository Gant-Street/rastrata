import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { ConnectedReview, type ReviewAccount, bankWords as words, UiProvider } from "../../src";

/** The review after a bank is connected, as the application shows it. A story sends nothing: Save and Later do nothing.
 * The people and accounts are made up. */
const cardOptions = (ending: string) => [
  { value: "new", label: words.newAccount(`J. SMITH ${ending}`) },
  { value: "acc_united", label: "2000  United Club Business 5134" },
  { value: "acc_owner", label: "2010  J. SMITH" },
  { value: "acc_ramp", label: "2020  Ramp Card" },
  { value: "skip", label: words.skip },
];
const hint =
  (suggested: string, day: string) =>
  (value: string): string | null =>
    value === "skip"
      ? "It will be disconnected."
      : value !== "" && value === suggested
        ? `From ${day}`
        : null;

const byDigits: ReviewAccount = {
  id: "fca_5",
  institution: "Chase",
  name: "J. SMITH",
  ending: "5134",
  options: cardOptions("5134"),
  suggested: "acc_united",
  hint: hint("acc_united", "Nov 12, 2026"),
};
const byName: ReviewAccount = {
  id: "fca_6",
  institution: "Chase",
  name: "J. SMITH",
  ending: "3441",
  options: cardOptions("3441"),
  suggested: "acc_owner",
  hint: hint("acc_owner", "Nov 25, 2026"),
};
const unknown: ReviewAccount = {
  id: "fca_7",
  institution: "Chase",
  name: "Business Checking",
  ending: "8812",
  options: [
    { value: "new", label: words.newAccount("Business Checking 8812") },
    { value: "acc_checking", label: "1000  Checking Account 0730" },
    { value: "skip", label: words.skip },
  ],
  suggested: "",
  hint: hint("", ""),
};

function Harness(props: { accounts: readonly ReviewAccount[] }) {
  return (
    <UiProvider locale="en-US">
      <div class="rt-theme" style={{ "min-height": "40rem" }}>
        <ConnectedReview
          accounts={props.accounts}
          onSave={() => undefined}
          onLater={() => undefined}
        />
      </div>
    </UiProvider>
  );
}

const meta = {
  title: "Lanes/UxBanking/ConnectedReview",
  component: Harness,
} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Back from the bank's window with two cards: each with its place in the books chosen from the evidence, and why. */
export const TwoCards: Story = { args: { accounts: [byDigits, byName] } };
/** One the evidence says nothing about waits for the person's choice; Save still saves the others. */
export const OneUnknown: Story = { args: { accounts: [byDigits, unknown] } };
/** One account. */
export const One: Story = { args: { accounts: [byDigits] } };
