import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  BankAccounts,
  type BankAccountLine,
  type BankGroup,
  bankWords as words,
  stripeWords,
  UiProvider,
} from "../../src";
import { tileWords } from "../../src/ingest/tile-words";

/** Bank accounts, as the application shows it. A story sends nothing: its buttons and menus do nothing. */
const actions = [
  { id: "change", label: words.actions.change, onSelect: () => undefined },
  { id: "disconnect", label: words.actions.disconnect, onSelect: () => undefined },
];
const checking: BankAccountLine = {
  id: "fca_1",
  name: "Checking",
  ending: "4417",
  ledger: { label: "Ramp Checking", href: "#account" },
  review: { count: 9, href: "#review" },
  balance: "48210.57",
  // Nine transactions wait for review, so the bank's figure is not yet what the books hold.
  reported: { label: words.bankSays, amount: "47904.12" },
  actions,
};
const reserve: BankAccountLine = {
  id: "fca_2",
  name: "Reserve",
  ending: "4425",
  ledger: { label: "Ramp Reserve", href: "#account" },
  review: { count: 0, href: "#review" },
  balance: "13634.62",
  actions,
};
const ramp: BankGroup = {
  institution: "Ramp",
  dateline: words.updated("today 9:41 AM"),
  accounts: [checking, reserve],
};
const chase: BankGroup = {
  institution: "Chase",
  dateline: words.lastUpdated("Nov 16"),
  attention: {
    text: words.signInAgain,
    action: { label: words.signIn("Chase"), onSelect: () => undefined },
  },
  accounts: [
    {
      id: "fca_3",
      name: "Business Complete Checking",
      ending: "4417",
      ledger: { label: "Business checking", href: "#account" },
      review: { count: 3, href: "#review" },
      balance: "22908.14",
      actions,
    },
  ],
};
const justConnected: BankGroup = {
  institution: "Ramp",
  // Transactions have come in already, so the bank is not said to be waiting for them.
  dateline: null,
  accounts: [
    { ...checking, review: { count: 41, href: "#review" }, balance: null, reported: null },
    {
      ...reserve,
      ledger: null,
      review: null,
      balance: null,
      choose: {
        options: [
          { value: "new", label: words.newAccount("Reserve 4425") },
          { value: "acc_savings", label: "1010  Business savings 4425" },
          { value: "acc_old", label: "1020  Old checking" },
        ],
        suggested: "acc_savings",
        onSave: () => undefined,
      },
    },
  ],
};
/** Two cards the bank names after the cardholder. One carries digits an account in the books has, and is chosen
 * already; nothing tells the other apart, so nothing is chosen for it. */
const cardOptions = (ending: string) => [
  { value: "new", label: words.newAccount(`J. SMITH ${ending}`) },
  { value: "acc_united", label: "2000  Skyline Club Business 6618" },
  { value: "acc_ink", label: "2010  Ink Business" },
  { value: "acc_amex", label: "2030  Amex Business" },
];
const twoCards: BankGroup = {
  institution: "Chase",
  dateline: words.waiting,
  accounts: [
    {
      id: "fca_5",
      name: "J. SMITH",
      ending: "6618",
      ledger: null,
      review: null,
      balance: null,
      actions,
      choose: {
        options: [...cardOptions("6618"), { value: "skip", label: words.skip }],
        suggested: "acc_united",
        hint: (value: string) => (value === "acc_united" ? "From Nov 12, 2026" : null),
        onSave: () => undefined,
      },
    },
    {
      id: "fca_6",
      name: "J. SMITH",
      ending: "5527",
      ledger: null,
      review: null,
      balance: null,
      actions,
      choose: {
        options: [...cardOptions("5527"), { value: "skip", label: words.skip }],
        suggested: "",
        onSave: () => undefined,
      },
    },
  ],
};
/** Connected Stripe, drawn as a bank is: its mark, when it was read, and one row, Stripe balance, with where it is in the
 * books, what waits for review and what Stripe holds. Its menu leads to the payouts and to Settings, Stripe, where its
 * settings are. Every figure is made up. */
const stripeActions = [
  { id: "payouts", label: stripeWords.viewPayouts, onSelect: () => undefined },
  { id: "connection", label: stripeWords.connection, onSelect: () => undefined },
];
const stripeBalance: BankAccountLine = {
  id: "stripe-balance",
  name: stripeWords.balanceRow,
  ending: null,
  ledger: { label: "Stripe", href: "#account" },
  review: { count: 3, href: "#review" },
  // Its sales wait in Stripe until the next payout, and the books agree to the cent: as the Home tile says it.
  balance: "2431.17",
  balanceNote: tileWords.waitingForPayout,
  actions: stripeActions,
};
const stripe: BankGroup = {
  institution: "Stripe",
  mark: "stripe",
  dateline: words.updated("today 9:12 AM"),
  onSync: () => undefined,
  accounts: [stripeBalance],
};
/** An account Stripe books to is no longer in the books: the rule turns orange, and its one button leads to Settings,
 * Stripe, where that is answered. */
const stripeNeedsYou: BankGroup = {
  ...stripe,
  attention: {
    text: stripeWords.removedAttention,
    action: { label: stripeWords.connection, onSelect: () => undefined },
  },
  accounts: [{ ...stripeBalance, review: { count: 0, href: "#review" } }],
};
/** Stripe was disconnected: it stays listed with what it last read, and nothing more is read. */
const stripeStopped: BankGroup = {
  institution: "Stripe",
  mark: "stripe",
  dateline: words.lastUpdated("Nov 16"),
  accounts: [
    {
      ...stripeBalance,
      note: words.disconnected,
      review: { count: 0, href: "#review" },
      balance: "1180.40",
      balanceNote: undefined,
    },
  ],
};
/** An owner may sync each bank and Stripe from its block. */
const syncable = (group: BankGroup): BankGroup => ({ ...group, onSync: () => undefined });

/** What a member sees: only an owner can sign in to a bank, so a bank that needs it is said in grey, as a fact. */
const member = (group: BankGroup): BankGroup => {
  const { attention, ...rest } = group;
  return {
    ...rest,
    ...(attention ? { note: words.ownerSignIn(group.institution) } : {}),
    accounts: group.accounts.map((account) => ({ ...account, actions: [] })),
  };
};

function Harness(props: { groups?: readonly BankGroup[]; member?: boolean; width?: string }) {
  return (
    <UiProvider locale="en-US">
      <div class="rt-theme" style={{ "max-width": props.width ?? "65rem" }}>
        <BankAccounts
          groups={(props.groups ?? []).map((group) => (props.member ? member(group) : group))}
          currency="USD"
          onConnect={props.member ? undefined : () => undefined}
          onImport={props.member ? undefined : () => undefined}
        />
      </div>
    </UiProvider>
  );
}

const meta = {
  title: "Lanes/UxBanking/BankAccounts",
  component: Harness,
} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One bank, working: where each account goes in the books, what waits and what the books hold. */
export const Working: Story = { args: { groups: [ramp] } };
/** Just back from the bank: one account is in the books already; the other is one the books hold, by its last
 * digits, and that account is chosen already. */
export const JustConnected: Story = { args: { groups: [justConnected] } };
/** Two cards named after the cardholder: one is matched by its digits, the other waits for the person to choose. */
export const TwoCards: Story = { args: { groups: [twoCards, ramp] } };
/** A bank that wants the person to sign in again: its rule is orange, and it holds the one action. */
export const NeedsSignIn: Story = { args: { groups: [chase, ramp] } };
/** One account of a bank brings nothing in and the others work: it is said under that account, with what to do. */
export const AccountNotShared: Story = {
  args: {
    groups: [
      {
        ...ramp,
        accounts: [
          checking,
          {
            ...reserve,
            id: "fca_9",
            name: "Treasury",
            ending: "2208",
            ledger: { label: "Treasury", href: "#account" },
            problem:
              "Your bank doesn't share this account's transactions. Import its statements instead.",
          },
        ],
      },
    ],
  },
};
/** No bank yet: one sentence and the two ways to bring transactions in. */
export const Empty: Story = { args: {} };
/** A person who may only look. */
export const Member: Story = { args: { groups: [chase, ramp], member: true } };
export const EmptyMember: Story = { args: { member: true } };
/** What an owner sees: each bank can be synced from its block. */
export const Owner: Story = { args: { groups: [syncable(ramp)] } };
/** Connected Stripe is listed with the banks and cards, last, as a bank is: one row, Stripe balance. */
export const WithStripe: Story = { args: { groups: [syncable(ramp), stripe] } };
/** No bank yet, and Stripe connected: the page is not empty, so its two buttons stay at the top. */
export const StripeOnly: Story = { args: { groups: [stripe] } };
/** Stripe needs the person: its rule is orange, and its one button leads to Settings, Stripe. */
export const StripeNeedsYou: Story = { args: { groups: [syncable(ramp), stripeNeedsYou] } };
/** Stripe was disconnected: listed with what it last read. */
export const StripeDisconnected: Story = { args: { groups: [syncable(ramp), stripeStopped] } };

/** The books start in January and the bank shares about six months, so the spring is missing: the account says so until
 * a statement covers it. */
export const EarlierMonthsMissing: Story = {
  args: {
    groups: [
      {
        ...ramp,
        accounts: [
          {
            ...checking,
            problem:
              "Your bank only shares about six months, so nothing before Apr 22, 2026 came in. Import a statement for anything earlier.",
          },
          reserve,
        ],
      },
    ],
  },
};
