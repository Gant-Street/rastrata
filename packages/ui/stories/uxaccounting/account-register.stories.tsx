import { createSignal, type JSX, Show } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  AccountRegister,
  type AccountRegisterData,
  type AccountRegisterRow,
  Button,
  buttonAttrs,
  chartWords,
  formatCount,
  PageHeader,
  TransactionDetailDrawer,
  type TransactionDrawerEntry,
  UiLink,
  UiProvider,
} from "../../src";

function Frame(props: { children: JSX.Element }): JSX.Element {
  return (
    <UiProvider locale="en-US">
      <div class="rt-theme rt-acct-page" style={{ padding: "1.5rem", "max-width": "78rem" }}>
        {props.children}
      </div>
    </UiProvider>
  );
}

/** The other side of a line, in the service's words: one other account, or a split over `count` of them. */
type Other = { readonly id: string; readonly code: string; readonly name: string } | number;
const account = (id: string, name: string): Other => ({ id, code: id, name });
const EQUITY = account("3000", "Opening balance equity");
const SOFTWARE = account("6100", "Software and subscriptions");
const MEALS = account("6400", "Meals and entertainment");
const STRIPE = account("1200", "Stripe balance");
const TOOLS = account("6300", "Tools and equipment");
const CHECKING = account("1000", "Business checking");

const row = (
  sequence: number,
  date: string,
  narration: string,
  debit: string,
  credit: string,
  running: string,
  other?: Other,
  status?: "unreconciled" | "cleared" | "reconciled",
): AccountRegisterRow => ({
  journalId: `journal-${sequence}`,
  postingId: `posting-${sequence}`,
  date,
  narration,
  postingSequence: String(sequence),
  debit,
  credit,
  runningBalance: running,
  ...(other === undefined
    ? {}
    : typeof other === "number"
      ? { otherAccountCount: other }
      : { otherAccount: other, otherAccountCount: 1 }),
  ...(status ? { reconcileStatus: status } : {}),
});

/** A bank account's month: three lines on a finished reconciliation, which have a check mark; two ticked on the
 * reconciliation in progress (one a split over two accounts), which stay blank until it is finished; and the last
 * three on no statement yet. */
const ROWS: AccountRegisterRow[] = [
  row(1, "2026-03-01", "Opening balances", "12000.00", "0.00", "12000.00", EQUITY, "reconciled"),
  row(2, "2026-03-20", "LINEAR ORBIT", "0.00", "19.00", "11981.00", SOFTWARE, "reconciled"),
  row(3, "2026-03-20", "PERSONAL GROCERY MARKET", "0.00", "48.76", "11932.24", MEALS, "reconciled"),
  row(
    4,
    "2026-03-21",
    "Stripe payout po_1Nxyz to Business checking",
    "1420.12",
    "0.00",
    "13352.36",
    STRIPE,
    "cleared",
  ),
  row(5, "2026-03-21", "HARBOR SUPPLY CO", "0.00", "212.40", "13139.96", 2, "cleared"),
  row(
    6,
    "2026-03-22",
    "Tools purchase entered twice by mistake",
    "0.00",
    "75.00",
    "13064.96",
    TOOLS,
    "unreconciled",
  ),
  row(
    8,
    "2026-03-23",
    "Reversal of journal-6: Entered twice by mistake",
    "75.00",
    "0.00",
    "13139.96",
    TOOLS,
    "unreconciled",
  ),
  // An entry that is not on this page is named without its identifier.
  row(
    9,
    "2026-03-24",
    "Reversal of source-0df97b9f28718c3c77df091eb7b13076a9bab47b2bab15d606a8d219f7faa224: Wrong account",
    "48.76",
    "0.00",
    "13188.72",
    MEALS,
    "unreconciled",
  ),
];

const DATA: AccountRegisterData = {
  account: { name: "Business checking" },
  currency: "USD",
  from: "2026-03-01",
  to: "2026-03-31",
  balanceKind: "cumulative",
  openingBalance: "0.00",
  closingBalance: "13188.72",
  totalDebit: "13543.88",
  totalCredit: "355.16",
  count: ROWS.length,
  page: 1,
  pageSize: 25,
  rows: ROWS,
};

/** The entries behind the lines, as their sheet reads them: the split lists each of its accounts. */
const ENTRIES: Record<string, TransactionDrawerEntry> = {
  "journal-5": {
    id: "journal-5",
    postingSequence: "5",
    date: "2026-03-21",
    narration: "HARBOR SUPPLY CO",
    currency: "USD",
    correction: null,
    lines: [
      { id: "l1", code: "6200", name: "Office supplies", debit: "142.40", credit: "0.00" },
      { id: "l2", code: "6300", name: "Tools and equipment", debit: "70.00", credit: "0.00" },
      { id: "l3", code: "1000", name: "Business checking", debit: "0.00", credit: "212.40" },
    ],
  },
};

function Register(props: {
  data?: Partial<AccountRegisterData>;
  ledger?: boolean;
  /** The account's kind, as the app passes it: its balances and, on a phone, its amounts take its normal sign. */
  role?: string;
  toReview?: number;
  /** The entry whose sheet is open beside the register: a line then opens its sheet, as the app's register does,
   * instead of leading to the entry's page. */
  opened?: string;
  /** The account's name in the page's title, when it is not Business checking. */
  title?: string;
}) {
  const [said, setSaid] = createSignal("");
  const [opened, setOpened] = createSignal(props.opened);
  const data = (): AccountRegisterData => ({ ...DATA, ...props.data });
  const waiting = () => (props.ledger ? 0 : (props.toReview ?? 2));
  const w = chartWords.register;
  return (
    <Frame>
      <PageHeader
        title={props.title ?? "Business checking"}
        description={
          props.ledger ? undefined : (
            <span class="rt-bank-row-line">
              <span>13,188.72 in your books</span>
              <span>Bank says 13,139.96 as of Mar 21, 2026</span>
            </span>
          )
        }
        actions={
          props.ledger ? undefined : (
            <>
              <UiLink {...buttonAttrs({ variant: "secondary" })} href="/import?account=acc_1000">
                {w.importStatement}
              </UiLink>
              <Button
                variant={waiting() > 0 ? "secondary" : "primary"}
                label={w.reconcile}
                onClick={() => setSaid("Reconcile in this preview.")}
              />
              <Show when={waiting() > 0}>
                <UiLink {...buttonAttrs({ variant: "primary" })} href="/inbox?account=acc_1000">
                  {w.reviewPending(waiting(), formatCount(waiting()))}
                </UiLink>
              </Show>
            </>
          )
        }
      />
      <AccountRegister
        data={data()}
        entryHref={(id) => `/journal/${id}`}
        onOpenEntry={props.opened === undefined ? undefined : (id) => setOpened(id)}
        onPage={(page) => setSaid(`Page ${page} in this preview.`)}
        columns={props.ledger ? "ledger" : "money"}
        role={props.role}
      />
      <p role="status" class="rt-hint">
        {said()}
      </p>
      <TransactionDetailDrawer
        open={opened() !== undefined}
        onClose={() => setOpened(undefined)}
        preview={(() => {
          const line = data().rows.find((item) => item.journalId === opened());
          return line
            ? {
                id: line.journalId,
                entryNumber: line.postingSequence,
                date: line.date,
                description: line.narration,
                amount: line.debit === "0.00" ? line.credit : line.debit,
                currency: "USD",
              }
            : undefined;
        })()}
        entry={ENTRIES[opened() ?? ""]}
        loading={opened() !== undefined && ENTRIES[opened() ?? ""] === undefined}
        detailHref={`#/journal/${opened() ?? ""}`}
      />
    </Frame>
  );
}

const meta = {
  title: "Lanes/UXAccounting/Account register",
  component: Register,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "An account's transactions: Date, Description, Account in grey (the other side of each line, or Split when its entry went to several accounts, which the line's sheet lists), the two amounts (Spent and Received for a bank or card account, Debit and Credit for any other) and a running balance, with the balance before the period and the totals. An account that is reconciled has a narrow Reconciled column at the right edge, with a check mark on each line of a finished reconciliation. An amount that is nothing on a line is left blank, and a reversal reads in words. On a phone each day is a grey heading over its lines, and each line is its description and amount over its account and balance in grey; a bank or card account signs money out with a minus and names no figure, the check mark follows the description, and the totals are one block that names each figure.",
      },
    },
  },
} satisfies Meta<typeof Register>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** An account that is not a bank or card account says Debit and Credit, and has no line under its name. An
 * expense account is never reconciled, so it has no Reconciled column. */
export const FiscalYearToDate: Story = {
  args: {
    ledger: true,
    role: "expense",
    data: {
      account: { name: "Software and subscriptions" },
      balanceKind: "fiscalYearToDate",
      openingBalance: "0.00",
      closingBalance: "19.00",
      totalDebit: "19.00",
      totalCredit: "0.00",
      count: 1,
      rows: [row(2, "2026-03-20", "LINEAR ORBIT", "19.00", "0.00", "19.00", CHECKING)],
    },
  },
};

export const NothingInThePeriod: Story = {
  args: {
    data: {
      from: "2026-06-01",
      to: "2026-06-30",
      openingBalance: "13188.72",
      closingBalance: "13188.72",
      totalDebit: "0.00",
      totalCredit: "0.00",
      count: 0,
      rows: [],
    },
  },
};

export const SecondPage: Story = {
  args: {
    data: {
      count: 40,
      page: 2,
      pageSize: 25,
      rows: ROWS.slice(0, 3),
    },
  },
};

/** A split's line opened beside the register: its sheet lists the accounts the entry went to, with their amounts. */
export const SplitOpened: Story = {
  args: { opened: "journal-5" },
};

/** The account Stripe's payouts wait in between Stripe and the bank. Each payout comes in, named by what it carried,
 * and goes out with its bank deposit, named by where it went, so the account reads as what happened. The two of
 * September 18 were written down by Stripe's id before payouts were named in words, and are named when shown. */
export const StripePayoutsOnTheWay: Story = {
  args: {
    ledger: true,
    role: "asset",
    title: "Stripe payouts on the way",
    data: {
      account: { name: "Stripe payouts on the way" },
      from: "2026-09-01",
      to: "2026-09-30",
      openingBalance: "0.00",
      closingBalance: "0.00",
      totalDebit: "1537.68",
      totalCredit: "1537.68",
      count: 4,
      rows: [
        {
          ...row(
            41,
            "2026-09-18",
            "Stripe payout po_1QZ9ExampleAbCdEf (4 transactions)",
            "227.22",
            "0.00",
            "227.22",
          ),
          name: "Stripe payout, 4 sales",
        },
        {
          ...row(
            42,
            "2026-09-18",
            "Stripe payout po_1QZ9ExampleAbCdEf deposited",
            "0.00",
            "227.22",
            "0.00",
          ),
          name: "Stripe payout to Business checking",
        },
        row(
          47,
          "2026-09-25",
          "Stripe payout, 7 sales, 1 refund and 1 dispute",
          "1310.46",
          "0.00",
          "1310.46",
        ),
        row(48, "2026-09-25", "Stripe payout to Business checking", "0.00", "1310.46", "0.00"),
      ],
    },
  },
};
