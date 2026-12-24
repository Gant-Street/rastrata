// The side sheet of one posted transaction (routes/accounting/transaction-drawer.tsx), on a list of its own: it draws
// from the row that was clicked before the entry is read, reads nothing until a row is clicked, shows the entry's
// lines and its notes and receipts, opens a linked reversal in place, and gives focus back to the row on closing. A
// receipt opened from inside closes alone on Escape.
import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import { ToastProvider, type TransactionDrawerPreview, UiProvider } from "@rastrata/ui";
import { createSignal } from "solid-js";
import type { BrowserApplicationClient } from "../../src/application-client";
import { AppTransactionDrawer } from "../../src/routes/accounting/transaction-drawer";

type Entry = ApplicationOutputs["journal.get"];

afterEach(cleanup);

const figma: Entry = {
  id: "j_341",
  kind: "manual",
  date: "2026-03-18",
  narration: "Figma annual plan",
  recordedAt: "2026-03-18T16:04:00Z",
  postingSequence: "341",
  bookRevision: "40",
  viewedAtRevision: "40",
  currency: "USD",
  correction: null,
  annotation: {
    journalId: "j_341",
    workpaper: "Renews every March.",
    externalRef: "INV-2026-0318",
    payeeId: null,
    taxTag: null,
    businessPct: null,
    attachments: [
      {
        sha256: "a".repeat(64),
        kind: "invoice",
        filename: "figma-invoice.txt",
        mediaType: "text/plain",
        size: 1_024,
        summary: null,
        attachedAt: "2026-03-18T16:05:00Z",
        attachedBy: "owner",
      },
    ],
    updatedAt: "2026-03-18T16:05:00Z",
    updatedBy: "owner",
  } as unknown as NonNullable<Entry["annotation"]>,
  lines: [
    {
      id: "l1",
      accountId: "a6200",
      account: "Software",
      code: "6200",
      name: "Software",
      debit: "540.00",
      credit: "0.00",
    },
    {
      id: "l2",
      accountId: "a1000",
      account: "Business checking",
      code: "1000",
      name: "Business checking",
      debit: "0.00",
      credit: "540.00",
    },
  ],
};

const correction = {
  kind: "reversal",
  originalJournalId: "j_212",
  correctionJournalId: "j_219",
  originalPostingSequence: "212",
  correctionPostingSequence: "219",
};

// An entry with no notes and no receipts.
const { annotation: _none, ...plain } = figma;
const adobe: Entry = {
  ...plain,
  id: "j_212",
  narration: "Adobe Creative Cloud",
  postingSequence: "212",
  correction,
};

const adobeReversal: Entry = {
  ...adobe,
  id: "j_219",
  postingSequence: "219",
  narration: "Reversal of j_212: Entered twice",
  lines: [
    { ...figma.lines[1], id: "r1", debit: "540.00", credit: "0.00" } as Entry["lines"][number],
    { ...figma.lines[0], id: "r2", debit: "0.00", credit: "540.00" } as Entry["lines"][number],
  ],
};

// The same entry with who made it, as `journal.get` reads it: the owner decided the bank line, an agent named for its
// computer posted it, and the owner added the invoice.
const owner = { kind: "owner", label: "owner" } as const;
const macAgent = { kind: "agent", label: "Agent on MacBook-Pro", id: "tok_9d41c6a0" } as const;
const figmaMade: Entry = {
  ...figma,
  caller: owner,
  postedBy: macAgent,
  postedAt: "2026-03-19T15:15:00.000Z",
  approvedBy: owner,
  history: [
    { kind: "created", at: "2026-03-18T16:02:00.000Z", by: owner },
    { kind: "posted", at: "2026-03-19T15:15:00.000Z", by: macAgent },
    { kind: "attached", at: "2026-03-19T17:40:00.000Z", by: owner, attachment: "invoice" },
  ],
};

const preview: TransactionDrawerPreview = {
  id: "j_341",
  entryNumber: "341",
  date: "2026-03-18",
  description: "Figma annual plan",
  amount: "540.00",
  currency: "USD",
  lines: [
    { id: "l1", code: "6200", name: "Software", debit: "540.00", credit: null },
    { id: "l2", code: "1000", name: "Business checking", debit: null, credit: "540.00" },
  ],
};

/** A client that answers from the test: each `journal.get` waits until the test lets it go. */
function fakeClient(entries: Record<string, Entry>) {
  const asked: string[] = [];
  const held = new Map<string, () => void>();
  let hold = false;
  const client = {
    async read(name: string, input: Record<string, unknown>) {
      asked.push(name === "journal.get" ? `journal.get:${String(input.journalId)}` : name);
      switch (name) {
        case "journal.get": {
          const id = String(input.journalId);
          if (hold) await new Promise<void>((done) => held.set(id, done));
          const found = entries[id];
          if (!found) throw new Error("not found");
          return found;
        }
        case "book.get":
          return { bookId: "book-1", permissions: ["read", "draft"] };
        case "payees.list":
          return { payees: [], total: 0, page: 1, pageSize: 200 };
        case "periods.list":
          return { bookRevision: "40", periods: [], calendar: null };
        default:
          throw new Error(`unexpected read ${name}`);
      }
    },
    async write() {
      throw new Error("no writes in this test");
    },
    pending: () => null,
    discard: () => {},
  };
  return {
    client: client as unknown as BrowserApplicationClient,
    asked,
    holdReads: () => {
      hold = true;
    },
    release: (id: string) => held.get(id)?.(),
  };
}

/** A list with one row that opens the sheet, as a host page does. */
function mount(options: {
  entries: Record<string, Entry>;
  start?: string | null;
  preview?: TransactionDrawerPreview;
  hold?: boolean;
}) {
  const fake = fakeClient(options.entries);
  if (options.hold) fake.holdReads();
  const closed: string[] = [];
  const [open, setOpen] = createSignal<string | null>(options.start ?? null);
  let row: HTMLButtonElement | undefined;
  const view = render(() => (
    <UiProvider locale="en-US">
      <ToastProvider>
        <button
          type="button"
          ref={(element) => {
            row = element;
          }}
          onClick={() => setOpen("j_341")}
        >
          Figma annual plan row
        </button>
        <AppTransactionDrawer
          client={fake.client}
          journalId={open()}
          preview={options.preview}
          returnFocus={() => row ?? null}
          onClose={() => {
            closed.push(open() ?? "");
            setOpen(null);
          }}
        />
      </ToastProvider>
    </UiProvider>
  ));
  return { ...view, ...fake, closed, setOpen, row: () => row as HTMLButtonElement };
}

const drawer = () => screen.getByRole("dialog");

describe("the transaction drawer", () => {
  test("reads nothing until a row is clicked", async () => {
    const page = mount({ entries: { j_341: figma } });
    await Promise.resolve();
    expect(page.asked).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("draws the row's preview on the first frame while the entry is still being read", async () => {
    const page = mount({ entries: { j_341: figma }, preview, hold: true });
    page.setOpen("j_341");
    // No waiting: what the row holds is on the screen in the same update that opened the sheet.
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("heading", { name: "Figma annual plan" })).toBeTruthy();
    expect(sheet.textContent).toContain("No. 341");
    expect(sheet.textContent).toContain("540.00");
    expect(within(sheet).getByRole("rowheader", { name: /Software/ })).toBeTruthy();
    expect(within(sheet).queryByRole("heading", { name: "Notes & receipts" })).toBeNull();
    expect(page.asked).toContain("journal.get:j_341");
    page.release("j_341");
    await within(sheet).findByRole("heading", { name: "Notes & receipts" });
  });

  test("shows the lines, the notes and the receipt, with no Posted badge and no middle dot", async () => {
    mount({ entries: { j_341: figma }, start: "j_341" });
    const sheet = await screen.findByRole("dialog");
    await within(sheet).findByRole("heading", { name: "Notes & receipts" });
    expect(within(sheet).getByRole("rowheader", { name: /Business checking/ })).toBeTruthy();
    expect(sheet.textContent).toContain("Renews every March.");
    expect(sheet.textContent).toContain("INV-2026-0318");
    expect(within(sheet).getByRole("button", { name: /View/ })).toBeTruthy();
    expect(within(sheet).getByRole("link", { name: "Open full page" }).getAttribute("href")).toBe(
      "/journal/j_341",
    );
    await within(sheet).findByRole("button", { name: "Reverse" });
    expect(sheet.textContent).not.toContain("Posted");
    expect(sheet.textContent).not.toContain("·");
    // A side with no amount is a blank cell, never 0.00.
    const software = within(sheet)
      .getByRole("rowheader", { name: /Software/ })
      .closest("tr");
    expect(software?.querySelectorAll("td")[1]?.textContent).toBe("");
  });

  test("says under the date who posted the entry and that you approved it, and lists its history at the foot", async () => {
    mount({ entries: { j_341: figmaMade }, start: "j_341" });
    const sheet = await screen.findByRole("dialog");
    const history = await within(sheet).findByRole("region", { name: "History" });
    expect(sheet.textContent).toContain(
      "Posted on Mar 19, 2026 by Agent on MacBook-Pro. You approved it.",
    );
    // A feed, oldest first: a sentence for each thing done, in the names Activity gives, with when under it.
    const said = (part: string) =>
      Array.from(history.querySelectorAll(`li ${part}`)).map((node) =>
        node.textContent?.replace(/\s+/g, " ").trim(),
      );
    expect(said(".rt-entry-history-what")).toEqual([
      "You created it",
      "Agent on MacBook-Pro posted it",
      "You added an invoice",
    ]);
    expect(said(".rt-entry-history-when")).toEqual([
      "Mar 18, 2026, 4:02 PM",
      "Mar 19, 2026, 3:15 PM",
      "Mar 19, 2026, 5:40 PM",
    ]);
  });

  test("an agent whose name does not say so is called your agent the first time it is named", async () => {
    const weeklyRun = { kind: "agent", label: "weekly-run", id: "tok_7f3a91c2" } as const;
    mount({
      entries: {
        j_341: {
          ...figmaMade,
          postedBy: weeklyRun,
          history: [
            { kind: "created", at: "2026-03-18T16:02:00.000Z", by: owner },
            { kind: "posted", at: "2026-03-19T15:15:00.000Z", by: weeklyRun },
            { kind: "noted", at: "2026-03-19T15:16:00.000Z", by: weeklyRun },
          ],
        },
      },
      start: "j_341",
    });
    const sheet = await screen.findByRole("dialog");
    const history = await within(sheet).findByRole("region", { name: "History" });
    expect(sheet.textContent).toContain(
      "Posted on Mar 19, 2026 by weekly-run, your agent. You approved it.",
    );
    expect(
      Array.from(history.querySelectorAll(".rt-entry-history-what")).map((node) =>
        node.textContent?.replace(/\s+/g, " ").trim(),
      ),
    ).toEqual(["You created it", "weekly-run, your agent, posted it", "weekly-run added a note"]);
    // No Agent tag: the sentence says what it is.
    expect(history.querySelector(".rt-change-role-tag")).toBeNull();
  });

  test("its buttons sit in a bar along the bottom: Open full page first, then what can be done to the entry", async () => {
    mount({ entries: { j_341: figma }, start: "j_341" });
    const sheet = await screen.findByRole("dialog");
    await within(sheet).findByRole("button", { name: "Reverse" });
    const bar = sheet.querySelector(".rt-dialog-actions") as HTMLElement;
    expect(bar).toBeTruthy();
    expect(sheet.querySelector(".rt-dialog-toolbar")).toBeNull();
    const controls = Array.from(bar.querySelectorAll("a, button")).map((control) =>
      control.textContent?.trim(),
    );
    expect(controls[0]).toBe("Open full page");
    expect(controls).toContain("Reverse");
  });

  test("says nothing of who made an entry the books did not record, and has no history to show", async () => {
    mount({ entries: { j_341: figma }, start: "j_341" });
    const sheet = await screen.findByRole("dialog");
    await within(sheet).findByRole("heading", { name: "Notes & receipts" });
    expect(sheet.textContent).not.toContain("Posted on");
    expect(within(sheet).queryByRole("region", { name: "History" })).toBeNull();
  });

  test("an entry you decided and posted says so, and a history that would only repeat it is not shown", async () => {
    const mine: Entry = {
      ...figma,
      caller: owner,
      postedBy: owner,
      postedAt: "2026-03-18T16:20:00.000Z",
      history: [
        { kind: "created", at: "2026-03-18T16:19:00.000Z", by: owner },
        { kind: "posted", at: "2026-03-18T16:20:00.000Z", by: owner },
      ],
    };
    mount({ entries: { j_341: mine }, start: "j_341" });
    const sheet = await screen.findByRole("dialog");
    await within(sheet).findByRole("heading", { name: "Notes & receipts" });
    expect(sheet.textContent).toContain("Posted on Mar 18, 2026 by you.");
    expect(sheet.textContent).not.toContain("approved");
    expect(within(sheet).queryByRole("region", { name: "History" })).toBeNull();
  });

  test("a history shows what an agent drafted before you posted it, which the line does not say", async () => {
    const drafted: Entry = {
      ...figma,
      caller: owner,
      postedBy: owner,
      postedAt: "2026-03-18T16:20:00.000Z",
      history: [
        { kind: "created", at: "2026-03-18T16:02:00.000Z", by: macAgent },
        { kind: "posted", at: "2026-03-18T16:20:00.000Z", by: owner },
      ],
    };
    mount({ entries: { j_341: drafted }, start: "j_341" });
    const sheet = await screen.findByRole("dialog");
    const history = await within(sheet).findByRole("region", { name: "History" });
    expect(sheet.textContent).toContain("Posted on Mar 18, 2026 by you.");
    expect(history.textContent).toContain("Agent on MacBook-Pro");
  });

  test("Escape closes a receipt opened from inside, and leaves the sheet open", async () => {
    // The receipt is answered here, as the service would answer it.
    const original = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response("Figma, Inc. Professional plan", {
        headers: { "content-type": "text/plain" },
      })) as unknown as typeof fetch;
    try {
      mount({ entries: { j_341: figma }, start: "j_341" });
      const sheet = await screen.findByRole("dialog");
      fireEvent.click(await within(sheet).findByRole("button", { name: /View/ }));
      await waitFor(() => expect(screen.getAllByRole("dialog").length).toBe(2));
      const viewer = screen.getAllByRole("dialog")[1] as HTMLElement;
      await within(viewer).findByText(/Professional plan/);
      fireEvent.keyDown(viewer, { key: "Escape" });
      await waitFor(() => expect(screen.getAllByRole("dialog").length).toBe(1));
      expect(within(drawer()).getByRole("heading", { name: "Figma annual plan" })).toBeTruthy();
    } finally {
      globalThis.fetch = original;
    }
  });

  test("opens the linked reversal in the same sheet", async () => {
    const page = mount({
      entries: { j_212: adobe, j_219: adobeReversal },
      start: "j_212",
    });
    const sheet = await screen.findByRole("dialog");
    await within(sheet).findByRole("heading", { name: "Adobe Creative Cloud" });
    expect(sheet.textContent).toContain("Reversed by No. 219");
    // A reversed entry is not reversed again.
    expect(within(sheet).queryByRole("button", { name: "Reverse" })).toBeNull();
    fireEvent.click(within(sheet).getByRole("button", { name: "Open No. 219" }));
    await within(drawer()).findByRole("heading", { name: "Reversal of No. 212: Entered twice" });
    expect(page.asked).toContain("journal.get:j_219");
    expect(drawer().textContent).toContain("Reversal of No. 212");
    expect(within(drawer()).getByRole("button", { name: "Open No. 212" })).toBeTruthy();
  });

  test("closing calls onClose and gives focus back to the row", async () => {
    const page = mount({ entries: { j_341: figma }, preview });
    page.row().focus();
    fireEvent.click(page.row());
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(page.closed).toEqual(["j_341"]);
    await waitFor(() => expect(document.activeElement).toBe(page.row()));
  });
});
