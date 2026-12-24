import { createSignal, type JSX } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  type AccountView,
  BankRows,
  chartWords,
  ChartGroups,
  dateFault,
  type ChartTabId,
  EditAccountDrawer,
  type EditAccountValues,
  groupAccounts,
  ListSearch,
  NewAccountDrawer,
  type NewAccountValues,
  searchAccounts,
  suggestCode,
  UiProvider,
} from "../../src";
import { card, checking, links, stripeIdle, stripeWaiting } from "../uxbanking/fixtures";

function Frame(props: { children: JSX.Element }): JSX.Element {
  return (
    <UiProvider locale="en-US">
      <div class="rt-theme rt-acct-page" style={{ padding: "1.5rem", "max-width": "78rem" }}>
        {props.children}
      </div>
    </UiProvider>
  );
}

const view = (
  code: string,
  name: string,
  role: string,
  balance: string,
  more: Partial<AccountView> = {},
): AccountView => ({
  id: `acct-${code}`,
  code,
  name,
  role,
  parentCode: null,
  openedOn: "2026-03-01",
  closedOn: null,
  balance,
  tags: {},
  ...more,
});

const accounts: AccountView[] = [
  view("1000", "Business checking", "asset", "12400.50", { tags: { cashFlowClass: "cash" } }),
  view("1010", "Business savings", "asset", "5000.00", { tags: { cashFlowClass: "cash" } }),
  view("1100", "Stripe balance", "asset", "320.00", {
    tags: { cashFlowClass: "operating", roleKey: "stripe.balance" },
  }),
  view("1500", "Equipment and computers", "asset", "2400.00"),
  view("2000", "Business credit card", "liability", "-640.25", {
    tags: { cashFlowClass: "operating" },
  }),
  view("3000", "Owner's investment", "equity", "-12000.00"),
  view("3100", "Owner's draw", "equity", "48.76"),
  view("4000", "Sales", "income", "-1420.12", { tags: { taxLine: "scheduleC.line1" } }),
  view("6200", "Software and subscriptions", "expense", "19.00", {
    tags: { taxLine: "scheduleC.line18" },
  }),
  view("6205", "Cloud hosting", "expense", "12.00", { parentCode: "6200" }),
  view("6290", "Other expenses", "expense", "0.00"),
  view("6280", "Old account", "expense", "0.00", { closedOn: "2026-01-31" }),
];
/** A book with Stripe connected: Rastrata made "Stripe" and "Stripe payouts on the way" for it. The books keep them
 * as two accounts; the chart lists the payouts under Stripe, each line with its own balance. Stripe's own account is
 * 0.00 between payouts (the books take Stripe in by payout), and checking is lower by what is on the way, so Assets
 * adds up to the same total as the book without Stripe. */
const withStripe = (onTheWay: string): AccountView[] =>
  accounts.flatMap((account) =>
    account.code === "1100"
      ? [
          {
            ...account,
            name: "Stripe",
            balance: "0.00",
            tags: { cashFlowClass: "cash", roleKey: "stripe.balance" },
          },
          view("1110", "Stripe payouts on the way", "asset", onTheWay, {
            tags: { cashFlowClass: "cash", roleKey: "payouts.in-transit" },
          }),
        ]
      : account.code === "1000"
        ? [{ ...account, balance: onTheWay === "0.00" ? "12720.50" : "11470.50" }]
        : [account],
  );

const taxLineText = (id: string) =>
  id === "scheduleC.line1"
    ? "Schedule C line 1 · Gross receipts or sales"
    : id === "scheduleC.line18"
      ? "Schedule C line 18 · Office expense"
      : undefined;

/** Balances add up in cents: the stories have no service to do the sum. */
const total = (rows: readonly AccountView[]): string => {
  const cents = rows.reduce((sum, row) => sum + Math.round(Number(row.balance) * 100), 0);
  return (cents / 100).toFixed(2);
};

function Chart(props: {
  empty?: boolean;
  includeZeroBank?: boolean;
  tab?: ChartTabId;
  width?: string;
  /** Stripe connected, with this much in payouts on their way to the bank. */
  stripeOnTheWay?: string;
  query?: string;
}) {
  const rows = () =>
    props.empty
      ? accounts.map((account) => ({ ...account, balance: "0.00" }))
      : props.stripeOnTheWay !== undefined
        ? withStripe(props.stripeOnTheWay)
        : accounts;
  const [query, setQuery] = createSignal(props.query ?? "");
  const [said, setSaid] = createSignal("");
  const [tab, setTab] = createSignal<ChartTabId>(props.tab ?? "all");
  const groups = () => groupAccounts(searchAccounts(rows(), query(), taxLineText));
  const bankTiles = () => {
    if (props.empty) return [stripeIdle];
    if (props.stripeOnTheWay !== undefined) return [checking, card, stripeWaiting];
    if (!props.includeZeroBank) return [checking, card, stripeIdle];
    return [
      checking,
      {
        accountId: "acc_1015",
        code: "1015",
        name: "Reserve Account 4425",
        kind: "bank" as const,
        bookBalance: "0.00",
        toReview: 0,
        imported: false,
      },
      card,
      stripeIdle,
    ];
  };
  return (
    <Frame>
      <div style={{ "max-width": props.width ?? "none" }}>
        <section class="rt-accounts-section" aria-labelledby="story-bank-title">
          <div class="rt-accounts-section-head">
            <h2 id="story-bank-title" class="rt-accounts-section-title">
              Banks and cards
            </h2>
          </div>
          <BankRows
            label="Banks and cards"
            tiles={bankTiles()}
            links={links}
            onReconcile={(tile) => setSaid(`Reconcile ${tile.name}`)}
          />
        </section>
        <section class="rt-accounts-section" aria-labelledby="story-chart-title">
          <div class="rt-accounts-section-head">
            <h2 id="story-chart-title" class="rt-accounts-section-title">
              Chart of accounts
            </h2>
            <ListSearch
              label="Search accounts"
              placeholder="Search accounts"
              value={query()}
              onInput={setQuery}
            />
          </div>
          {groups().length === 0 ? (
            <p role="status">No accounts match</p>
          ) : (
            <ChartGroups
              groups={groups()}
              total={(group) => total(group.accounts)}
              tab={tab()}
              onTabChange={setTab}
              searching={query().trim() !== ""}
              accountHref={(account) => `/ledger?accountId=${account.id}`}
            />
          )}
        </section>
      </div>
      <p role="status" class="rt-hint">
        {said()}
      </p>
    </Frame>
  );
}

const taxLines = [
  { value: "scheduleC.line18", label: "Schedule C · Line 18 · Office expense" },
  { value: "scheduleC.line25", label: "Schedule C · Line 25 · Utilities" },
];

type NewPreview = Partial<NewAccountValues> & {
  stage?: "compose" | "working" | "review";
  warnings?: string[];
  problems?: string[];
  faults?: { code?: string | undefined; effectiveOn?: string | undefined };
  dateWarned?: boolean;
  error?: string;
};

/** The drawer as the page wires it: what the service said stays until a field is edited, and an edit drops
 * it (the button goes back to Add account), as the page drops the plan. Nothing is sent. */
function NewAccount(props: NewPreview) {
  const [open, setOpen] = createSignal(true);
  const [answered, setAnswered] = createSignal(true);
  const shown = <T,>(value: T, none: T): T => (answered() ? value : none);
  const [values, setValues] = createSignal<NewAccountValues>({
    name: props.name ?? "",
    kind: props.kind ?? "expense",
    code: props.code ?? suggestCode(accounts, props.kind ?? "expense"),
    parentId: "",
    effectiveOn: "2026-03-21",
    cashFlowClass: "",
    taxLine: "",
    roleKey: "",
  });
  const [typed, setTyped] = createSignal(props.code !== undefined);
  const [said, setSaid] = createSignal("");
  return (
    <Frame>
      <button
        type="button"
        class="rt-button"
        data-variant="secondary"
        tabindex="-1"
        onClick={() => setOpen(true)}
      >
        New account
      </button>
      <p role="status" class="rt-hint">
        {said()}
      </p>
      <NewAccountDrawer
        open={open()}
        values={values()}
        onChange={(patch) => {
          setAnswered(false);
          setValues((previous) => {
            const next = { ...previous, ...patch };
            if (patch.code !== undefined) setTyped(true);
            if (patch.kind !== undefined && !typed()) next.code = suggestCode(accounts, patch.kind);
            return next;
          });
        }}
        accounts={accounts}
        taxLines={() => taxLines}
        suggestedCode={suggestCode(accounts, values().kind)}
        stage={shown(props.stage ?? "compose", "compose")}
        warnings={shown(props.warnings ?? [], [])}
        problems={shown(props.problems ?? [], [])}
        faults={shown(props.faults, undefined)}
        dateWarned={shown(props.dateWarned, undefined)}
        error={shown(props.error, undefined)}
        onSubmit={() => {
          setSaid(`Adding ${values().code} ${values().name} in this preview.`);
          setOpen(false);
        }}
        onConfirm={() => {
          setSaid("Added anyway in this preview.");
          setOpen(false);
        }}
        onCancel={() => setOpen(false)}
        returnFocus={() => document.querySelector<HTMLElement>("button.rt-button[tabindex]")}
      />
    </Frame>
  );
}

function EditAccount(props: {
  start?: Partial<EditAccountValues>;
  stage?: "compose" | "working" | "review";
  problems?: string[];
}) {
  const [open, setOpen] = createSignal(true);
  const [values, setValues] = createSignal<EditAccountValues>({
    name: "Software and subscriptions",
    close: false,
    effectiveOn: "2026-03-21",
    ...props.start,
  });
  const [said, setSaid] = createSignal("");
  return (
    <Frame>
      <button
        type="button"
        class="rt-button"
        data-variant="secondary"
        tabindex="-1"
        onClick={() => setOpen(true)}
      >
        Edit account
      </button>
      <p role="status" class="rt-hint">
        {said()}
      </p>
      <EditAccountDrawer
        open={open()}
        account={{ name: "Software and subscriptions", code: "6200" }}
        values={values()}
        onChange={(patch) => setValues((previous) => ({ ...previous, ...patch }))}
        stage={props.stage ?? "compose"}
        warnings={[]}
        problems={props.problems ?? []}
        onSubmit={() => {
          setSaid("Saved in this preview.");
          setOpen(false);
        }}
        onConfirm={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      />
    </Frame>
  );
}

const meta = {
  title: "Lanes/UXAccounting/Chart of accounts",
  component: Chart,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          'Accounts: the bank and card accounts as rows (what the bank says, the balance, Reconcile), then the Chart of accounts with type tabs (All, Assets, Liabilities, Equity, Income, Expenses, and Closed when closed accounts exist), each type showing all active accounts directly with indented sub-accounts and muted zero balances. "New account" and "Edit account" open in a drawer whose footer says what saving will do.',
      },
    },
  },
} satisfies Meta<typeof Chart>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A working book: All active accounts shown across type tabs, closed accounts in Closed tab. */
export const Default: Story = {};
/** Single account-type tab active. */
export const EveryKindOpen: Story = {
  args: { tab: "all" },
};
/** A new book: all active accounts still show cleanly with muted zero balances. */
export const NewBook: Story = { args: { empty: true } };
/** A phone: a bank row is two lines, and the chart keeps the name and the balance on one. */
export const AtPhoneWidth: Story = { args: { width: "22.5rem" } };
/** All bank and card accounts show by default with muted zero balances. */
export const WithZeroBalance: Story = { args: { includeZeroBank: true } };
/** Stripe connected, with a payout on its way to the bank: the books keep it in its own account, and the chart
 * lists it under Stripe, indented as a sub-account is, each line with its own balance. Its name opens its own
 * transactions. The Assets total is every account added up once, as before. */
export const StripePayoutOnTheWay: Story = { args: { stripeOnTheWay: "1250.00", tab: "asset" } };
/** The same with nothing on the way: the line is still there under Stripe, at a muted 0.00, as every open
 * account is. */
export const StripeNothingOnTheWay: Story = { args: { stripeOnTheWay: "0.00", tab: "asset" } };
/** A search for Stripe finds both accounts, the payouts still under Stripe. */
export const StripeSearched: Story = { args: { stripeOnTheWay: "1250.00", query: "stripe" } };

export const NewAccountDrawerOpen: StoryObj = {
  render: () => <NewAccount name="Software" />,
};
export const NewAccountEmpty: StoryObj = { render: () => <NewAccount /> };
export const NewBankAccount: StoryObj = { render: () => <NewAccount kind="bank" name="Savings" /> };
/** A warning about the start date: Advanced opens on it, every field stays open, and Add anyway adds it as
 * it is. Any edit drops the warning and the button goes back to Add account. */
export const NewAccountWarning: StoryObj = {
  render: () => (
    <NewAccount
      name="Software"
      stage="review"
      warnings={["The start date is in a month that is already closed."]}
      dateWarned
    />
  ),
};
/** The books already have the code: the code field says so, the cursor is on it, and Add account waits
 * until the code is changed. */
export const NewAccountRefused: StoryObj = {
  render: () => (
    <NewAccount name="Software" code="6200" faults={{ code: chartWords.add.codeTaken("6200") }} />
  ),
};
/** The start date is in a closed month: Advanced opens on the date, which says so, and Add account waits
 * until the date is changed. */
export const NewAccountDateRefused: StoryObj = {
  render: () => (
    <NewAccount
      name="Software"
      stage="review"
      faults={{ effectiveOn: dateFault("fiscal_period_admission", "2026-03-21") }}
    />
  ),
};
export const EditAccountDrawerOpen: StoryObj = { render: () => <EditAccount /> };
export const EditAccountClosing: StoryObj = {
  render: () => <EditAccount start={{ close: true }} />,
};
