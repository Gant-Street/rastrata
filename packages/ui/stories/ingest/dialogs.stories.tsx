import { createSignal, Show } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { expect, userEvent, within } from "storybook/test";
import { CategorizeDialog, PostDialog, ReasonDialog, SourceDialog, UiProvider } from "../../src";
import { accounts, sources } from "./fixtures";
import { createNewAccountDemo } from "./new-account-demo";

/** The chart with the checking account named with its last digits, as many owners name theirs. */
const namedChart = accounts.map((account) =>
  account.value === "1000" ? { ...account, label: "Operating checking 4417" } : account,
);
/** What is already in the checking account from a statement: the connected account starts the day after. */
const covered = sources.map((source) =>
  source.accountKey === "csv:1000" ? { ...source, lastLineOn: "2026-10-31", batches: 3 } : source,
);

function DialogHarness(props: {
  kind: "exclude" | "restore" | "categorize" | "post" | "source";
  scope?: string;
  /** The connected account's place is shown in the chart by its last digits, and its account holds lines. */
  placed?: boolean;
}) {
  const [open, setOpen] = createSignal(true);
  const close = () => setOpen(false);
  const demo = createNewAccountDemo(props.placed ? namedChart : accounts);
  return (
    <UiProvider locale="en-US">
      <div class="rt-theme rt-inbox-story">
        <Show when={!open()}>
          <p class="rt-hint" role="status">
            The dialog is closed. Choose the story again to see it open.
          </p>
        </Show>
        {props.kind === "exclude" ? (
          <ReasonDialog
            open={open()}
            title="Exclude 3 transactions"
            body="They stay in the list of excluded transactions, and you can return them to review later."
            confirm="Exclude 3 transactions"
            fallback="Excluded"
            quick={[
              "Personal expense",
              "Not this business",
              "Duplicate of another transaction",
              "Handled elsewhere",
            ]}
            {...(props.scope ? { scope: props.scope } : {})}
            onConfirm={close}
            onClose={close}
          />
        ) : props.kind === "restore" ? (
          <ReasonDialog
            open={open()}
            title="Return 2 transactions to review"
            body="Excluded transactions come back as waiting. One with a draft loses the draft and starts again."
            confirm="Return 2 transactions"
            hint="Optional. For example: this was a business expense after all."
            fallback="Returned to review"
            onConfirm={close}
            onClose={close}
          />
        ) : props.kind === "categorize" ? (
          <CategorizeDialog
            open={open()}
            count={1621}
            accounts={demo.accounts()}
            onCreate={(name, chosen) => demo.request({ name, kind: "expense", chosen })}
            {...(props.scope ? { scope: props.scope } : {})}
            onConfirm={close}
            onClose={close}
          />
        ) : props.kind === "post" ? (
          <PostDialog
            open={open()}
            count={88}
            {...(props.scope ? { scope: props.scope } : {})}
            onConfirm={close}
            onClose={close}
          />
        ) : (
          <SourceDialog
            open={open()}
            source={sources[2] ?? null}
            sourceLabel={(source) => `${source.accountKey} (${source.provider})`}
            accounts={demo.accounts()}
            sources={props.placed ? covered : sources}
            firstDay="2026-01-01"
            onCreate={(name, kind, chosen) => demo.request({ name, kind, chosen })}
            onSave={close}
            onClose={close}
          />
        )}
        <demo.Drawer />
      </div>
    </UiProvider>
  );
}

const meta = {
  title: "Lanes/Ingest/Dialogs",
  component: DialogHarness,
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta<typeof DialogHarness>;
export default meta;
type DialogStory = StoryObj<typeof meta>;

export const ExcludeWithAReason: DialogStory = { args: { kind: "exclude" } };
/** The common reasons are one list to choose from; Other opens a box for the person's own words. */
export const ExcludeWithAReasonOfTheirOwn: DialogStory = {
  args: { kind: "exclude" },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog"));
    await userEvent.click(dialog.getByRole("radio", { name: "Other" }));
    const box = await dialog.findByRole("textbox", { name: "Your reason" });
    await userEvent.type(box, "Paid back by the client in March");
    await expect(box).toHaveValue("Paid back by the client in March");
  },
};
export const ExcludeEverythingMatching: DialogStory = {
  args: {
    kind: "exclude",
    scope:
      "This changes all 1,621 transactions that match your search and filters. It stops if the list changes.",
  },
};
export const ReturnToReview: DialogStory = { args: { kind: "restore" } };
export const CategorizeMany: DialogStory = {
  args: {
    kind: "categorize",
    scope:
      "This changes all 1,621 transactions that match your search and filters. It stops if the list changes.",
  },
};
export const PostConfirmation: DialogStory = { args: { kind: "post" } };
/** A connected account that is not in the books yet, named as its file names it. Nothing in the chart holds its
 * last digits, so nothing is chosen; it starts on the day the books start; the list ends with "New account: Bank
 * account 4417", which opens the New account form on a bank account of that name. */
export const ChooseSourceAccount: DialogStory = { args: { kind: "source" } };
/** The checking account's name holds the connected account's last digits, so it is chosen already, and it
 * starts the day after the last line already in that account. */
export const PlacedByItsLastDigits: DialogStory = { args: { kind: "source", placed: true } };
