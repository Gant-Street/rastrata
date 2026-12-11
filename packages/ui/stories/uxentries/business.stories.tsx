import { createSignal } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  AccountingSettingsForm,
  BusinessProfileForm,
  type BusinessValues,
  formatDate,
  UiProvider,
} from "../../src";

/** What each choice of date format looks like, written by the formatter every screen uses. */
const examples = {
  medium: formatDate("2026-03-20", { format: "medium" }),
  numeric: formatDate("2026-03-20", { format: "numeric" }),
} as const;

const saved: BusinessValues = {
  name: "Willow Lane Studio",
  dateFormat: "medium",
  showAccountNumbers: false,
  acceptMode: "post",
};

/** The two forms as Settings shows them, Business over Accounting (each is a page of its own in the app).
 * Saving is the parent's: it sends only what changed and passes back what the book now holds. */
function Harness(props: {
  saved?: BusinessValues;
  pending?: boolean;
  message?: string;
  error?: string;
  nameError?: string;
  uncertain?: boolean;
  dir?: "rtl";
}) {
  const [now, setNow] = createSignal(props.saved ?? saved);
  const [message, setMessage] = createSignal(props.message);
  return (
    <UiProvider locale="en-US">
      <div class="rt-theme" dir={props.dir}>
        <BusinessProfileForm
          saved={now()}
          pending={props.pending}
          message={message()}
          error={props.error}
          nameError={props.nameError}
          uncertain={props.uncertain}
          onSave={(values) => {
            setNow(values);
            setMessage("Saved.");
          }}
        />
        <AccountingSettingsForm
          saved={now()}
          pending={props.pending}
          message={message()}
          dateExamples={examples}
          onSave={(values) => {
            setNow(values);
            setMessage("Saved.");
          }}
        />
      </div>
    </UiProvider>
  );
}

const meta = {
  title: "Lanes/UXEntries/BusinessSettings",
  component: Harness,
  parameters: { layout: "padded", a11y: { test: "error" } },
} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing to save until something changes: the button waits. */
export const Default: Story = { args: {} };

export const Saving: Story = { args: { pending: true } };

export const Saved: Story = { args: { message: "Saved." } };

/** The service refused the name: the banner says nothing was saved, and the reason is under the field,
 * which has the cursor. */
export const Refused: Story = {
  args: {
    saved: { ...saved, name: "W" },
    error: "A business name needs at least two characters.",
    nameError: "Use at least two characters.",
  },
};

/** A refusal that is not about one field is said in the banner. */
export const RefusedOther: Story = {
  args: { error: "The book is closed through March. Nothing was changed." },
};

/** Legal details filled in: the state fields show the state by name and store its two-letter code. */
export const LegalDetails: Story = {
  args: {
    saved: {
      ...saved,
      entity: {
        legalName: "Willow Lane Studio LLC",
        ein: "12-3456789",
        entityType: "single_member_llc",
        formationState: "DE",
        contactEmail: "books@example.com",
        address: {
          line1: "100 Main Street",
          city: "Austin",
          state: "TX",
          postalCode: "78701",
        },
      },
    },
  },
};

export const ReplyLost: Story = { args: { uncertain: true } };

export const AccountNumbersOnAndDraftsOn: Story = {
  args: {
    saved: { ...saved, showAccountNumbers: true, acceptMode: "draft", dateFormat: "numeric" },
  },
};

export const LongName: Story = {
  args: {
    saved: {
      ...saved,
      name: "Willow Lane Studio, a sole proprietorship doing business as Willow Lane Photography and Design",
    },
  },
};

export const RightToLeft: Story = { args: { dir: "rtl" } };
