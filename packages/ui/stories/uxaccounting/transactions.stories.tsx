import { createSignal, type JSX, Show } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  JournalRegister,
  type JournalRegisterProps,
  type RegisterEntry,
  UiProvider,
} from "../../src";
import {
  accounts,
  corrections,
  longTransactions,
  stripeAccounts,
  stripeTransactions,
  transactions,
} from "./fixtures";

/** The page the application puts the register on: the theme class and a measure as wide as the header. */
function Frame(props: { children: JSX.Element }): JSX.Element {
  return (
    <UiProvider locale="en-US">
      <div class="rt-theme" style={{ padding: "1.5rem", "max-width": "78rem" }}>
        {props.children}
      </div>
    </UiProvider>
  );
}

function Transactions(props: {
  entries: RegisterEntry[];
  /** The chart, when the entries book to accounts the usual one does not have. */
  chart?: typeof accounts;
  state?: JournalRegisterProps["state"];
  count?: number;
  /** The book's fiscal calendar is given, so the dates and the account are chosen with the kit's controls. */
  kit?: boolean;
  /** The entries have no page of their own: a row's name opens the entry in a sheet beside the list. */
  sheet?: boolean;
}) {
  const [text, setText] = createSignal("");
  const [type, setType] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [from, setFrom] = createSignal("");
  const [to, setTo] = createSignal("");
  const [accountId, setAccountId] = createSignal("");
  const [done, setDone] = createSignal("");
  const reversed = new Set(
    corrections.flatMap((link) => [link.originalJournalId, link.correctionJournalId]),
  );
  return (
    <Frame>
      <JournalRegister
        state={props.state ?? "ready"}
        selectable={false}
        entries={props.entries}
        accounts={props.chart ?? accounts}
        corrections={corrections}
        typeOptions={["bank", "stripe", "manual", "opening"]}
        context={{
          bookName: "Willow Lane Studio",
          currency: "USD",
          description: "Persisted book entries",
          savedMessage: "Draft saved",
        }}
        {...(props.kit
          ? {
              fiscal: {
                years: [{ startsOn: "2026-01-01", endsOn: "2026-12-31" }],
                today: "2026-03-23",
              },
              fiscalState: "ready" as const,
            }
          : {})}
        newEntryHref="/journal/new"
        // What the Journal route does: an entry is "No. 23", a draft has no number yet.
        entryLabel={(entry) => (entry.postingSequence ? `No. ${entry.postingSequence}` : "Draft")}
        {...(props.sheet
          ? {}
          : {
              entryHref: (entry: RegisterEntry) =>
                entry.postingSequence ? `/journal/${entry.id}` : undefined,
            })}
        // A posted entry that no reversal links can be reversed; a draft is edited.
        rowActions={(entry) =>
          entry.status === "Draft"
            ? [
                {
                  id: "edit",
                  label: "Edit draft",
                  onSelect: () => setDone(`Edit ${entry.reference}`),
                },
              ]
            : reversed.has(entry.id)
              ? []
              : [
                  {
                    id: "reverse",
                    label: "Reverse",
                    onSelect: () => setDone(`Reverse No. ${entry.postingSequence}`),
                  },
                ]
        }
        server={{
          page: 1,
          pageSize: 25,
          count: props.count ?? props.entries.length,
          text: text(),
          from: from(),
          to: to(),
          accountId: accountId(),
          status: status(),
          type: type(),
          onChange: (change) => {
            if (change.text !== undefined) setText(change.text);
            if (change.type !== undefined) setType(change.type);
            if (change.status !== undefined) setStatus(change.status);
            if (change.from !== undefined) setFrom(change.from);
            if (change.to !== undefined) setTo(change.to);
            if (change.accountId !== undefined) setAccountId(change.accountId);
          },
        }}
      />
      <Show when={done()}>
        <p role="status" class="rt-hint">
          {done()} chosen in this preview. No entries changed.
        </p>
      </Show>
      {/* What the filters chose, for the Storybook specs to read: off screen, so the story looks like the app. */}
      <output class="rt-sr-only" aria-label="What the filters chose">
        {`dates ${from() || "all"} to ${to() || "all"}, account ${accountId() || "all"}, status ${status() || "all"}`}
      </output>
    </Frame>
  );
}

const meta = {
  title: "Lanes/UXAccounting/Transactions",
  component: Transactions,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The Transactions register as the Journal screen shows it: a search box with one button for the filters (dates, account, type, status), then Date, Description, Category and Amount on one screen, never a sideways scroll at desktop width. An entry is named by what it says and goes to its own page, where its number is (No. 23) and the long identifier the ledger gives it is under Details; a state is said only when it is not the normal one (a draft, a reversed entry). The category is what the money was for, in grey: the account on the entry's other side, Split when it went to several, and both accounts of a move between two of the same kind. Money out has a minus. The menu at the end of a row offers what can be done to it. On a phone each day is a heading over its first transaction, and a transaction is its description and amount over its category; tapping the row opens it.",
      },
    },
  },
  args: { entries: transactions },
} satisfies Meta<typeof Transactions>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
/** The book's fiscal calendar is given: the period list (everything starts on "All dates") and the account picker
 * ("All accounts") are the kit's, as in every report. */
export const KitFilters: Story = { args: { kit: true } };
/** A list whose entries have no page of their own: a row's name opens the entry in a sheet beside the list. */
export const SideSheet: Story = { args: { sheet: true } };
export const Empty: Story = { args: { entries: [], count: 0, state: "empty" } };
export const Loading: Story = { args: { state: "loading" } };
export const Failed: Story = { args: { state: "error" } };
export const Refreshing: Story = { args: { state: "refreshing" } };
export const LongContent: Story = { args: { entries: longTransactions } };
/** Stripe's payouts in words. A payout is two entries: the payout, named by what it carried ("Stripe payout, 4 sales"),
 * and its bank deposit, named by where it went ("Stripe payout to Business checking"). The two of September 18 were
 * written down by Stripe's id before payouts were named in words; the books name them when they are shown, and
 * their stored words are unchanged. */
export const StripePayouts: Story = {
  args: { entries: stripeTransactions, chart: stripeAccounts },
};
/** A book with one bank account and no card: every line went through it, so the list does not say so on each one.
 * A book with more than one bank or card (the other stories) has a Bank or card column, and on a phone the name
 * under the amount. */
export const OneBankAccount: Story = {
  args: {
    // Business checking stays a bank account; savings and the card become plain accounts.
    chart: accounts.map(({ kind, ...account }) =>
      account.value === "1000" && kind ? { ...account, kind } : account,
    ),
  },
};
