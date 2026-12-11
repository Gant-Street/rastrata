import { describe, expect, test } from "bun:test";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import {
  BankfeedConnection,
  AccountingSettingsForm,
  BusinessProfileForm,
  CalendarRetainedWrite,
  ChangeAccountDialog,
  EditAccountDrawer,
  GapsScreen,
  JournalRegister,
  NewAccountDrawer,
  OpeningScreen,
  QuickEntryDialog,
  ReconcileStartDialog,
  ReverseDialog,
  TaxAdjustmentsImport,
  TaxExportPanel,
  TaxVendorsView,
  TieoutScreen,
  UiProvider,
  WatchAccountDialog,
  XeroScreen,
  YearEndFlow,
  YearStartChange,
  YearStartNote,
  type AccountChoice,
  type RegisterEntry,
  type TaxPackView,
  type TaxVendorsData,
} from "@rastrata/ui";
import type { JSX } from "solid-js";
import {
  ApplicationRequestError,
  type BrowserApplicationClient,
} from "../../src/application-client";
import { createYearStart } from "../../src/routes/settings/year-start";
import { ExportTab } from "../../src/routes/tax/export-tab";
import { openApp } from "./support/app";

const wrap = (ui: () => JSX.Element) =>
  render(() => <UiProvider locale="en-US">{ui()}</UiProvider>);

const accounts: AccountChoice[] = [
  {
    value: "1000",
    label: "Business checking",
    name: "Business checking",
    code: "1000",
    path: "asset",
    group: "asset",
  },
  {
    value: "6200",
    label: "Software",
    name: "Software",
    code: "6200",
    path: "expense",
    group: "expense",
  },
];

const entry = (id: string): RegisterEntry => ({
  id,
  reference: `REF-${id}`,
  description: `Entry ${id}`,
  date: "Mar 10, 2026",
  isoDate: "2026-03-10",
  status: "Posted",
  type: "bank",
  amount: "50.00",
  debitTotal: "50.00",
  creditTotal: "50.00",
  lines: [
    { id: `${id}-1`, accountId: "6200", debit: "50.00", credit: null },
    { id: `${id}-2`, accountId: "1000", debit: null, credit: "50.00" },
  ],
  history: [],
});

const registerContext = {
  bookName: "Harbor Studio",
  currency: "USD",
  description: "",
  savedMessage: "Saved.",
};

const samplePack: TaxPackView = {
  format: "rastrata-tax-pack-v1",
  taxYear: 2026,
  from: "2026-01-01",
  to: "2026-12-31",
  bookRevision: "10",
  folder: "rastrata-year-end-2026",
  manifestSha256: "a".repeat(64),
  disclaimer: "",
  files: [
    {
      path: "README.txt",
      description: "Overview",
      mediaType: "text/plain",
      bytes: 120,
      sha256: "b".repeat(64),
      content: "hi",
    },
  ],
};

describe("Wave 1B: JournalRegister server-mode filters and selection", () => {
  test("renders server-mode filter chips, labels reset button properly, and clears all filters", () => {
    const changes: Record<string, unknown>[] = [];
    wrap(() => (
      <JournalRegister
        state="ready"
        entries={[]}
        accounts={accounts}
        context={registerContext}
        typeOptions={["bank", "manual"]}
        server={{
          page: 1,
          pageSize: 25,
          count: 0,
          text: "",
          from: "2026-01-01",
          to: "2026-01-31",
          accountId: "6200",
          status: "Posted",
          type: "bank",
          onChange: (patch) => changes.push(patch),
        }}
      />
    ));

    expect(screen.getByRole("button", { name: /Remove Dates:/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Account: Software" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Type: Bank" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Status: Posted" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Remove Account: Software" }));
    expect(changes[0]).toEqual({ accountId: "", page: 1 });

    const reset = screen.getByRole("button", { name: "Reset filters" });
    expect(reset).toBeTruthy();
    fireEvent.click(reset);
    expect(changes[1]).toEqual({
      text: "",
      from: "",
      to: "",
      accountId: "",
      status: "",
      type: "",
      page: 1,
    });
  });

  test("shows Clear search only when search is the sole active filter", () => {
    wrap(() => (
      <JournalRegister
        state="ready"
        entries={[]}
        accounts={accounts}
        context={registerContext}
        server={{
          page: 1,
          pageSize: 25,
          count: 0,
          text: "coffee",
          from: "",
          to: "",
          accountId: "",
          status: "",
          type: "",
          onChange: () => undefined,
        }}
      />
    ));

    expect(screen.getByRole("button", { name: "Remove search: coffee" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear search" })).toBeTruthy();
  });

  test("never renders '0 outside current filters' when selected rows are in the current view", async () => {
    const user = userEvent.setup();
    wrap(() => (
      <JournalRegister
        state="ready"
        entries={[entry("e1")]}
        accounts={accounts}
        context={registerContext}
        selectionActions={[{ id: "move", label: "Move", onSelect: () => undefined }]}
        server={{
          page: 1,
          pageSize: 25,
          count: 1,
          text: "",
          from: "",
          to: "",
          accountId: "",
          status: "",
          type: "",
          onChange: () => undefined,
        }}
      />
    ));

    await user.click(screen.getByLabelText("Select e1"));
    expect(await screen.findByText("1 selected across pages")).toBeTruthy();
    expect(screen.queryByText(/outside current filters/i)).toBeNull();
  });
});

describe("Wave 1B: TaxExportPanel and ExportTab surface errors even with an earlier download listed", () => {
  test("TaxExportPanel displays a failure notice above the last download's files", () => {
    wrap(() => (
      <TaxExportPanel
        onDownloadCpa={() => undefined}
        others={[]}
        pack={samplePack}
        failure="The CPA packet could not be built."
      />
    ));

    expect(screen.getByRole("alert").textContent).toContain("The CPA packet could not be built.");
    expect(screen.getByText("README.txt")).toBeTruthy();
  });

  test("ExportTab: the CPA packet is one press, the other packs are in a menu, and every failure is said", async () => {
    let failCpa = true;
    let failPack = false;
    const reads: string[] = [];
    const client = {
      pending: () => null,
      read: async (name: string, input: unknown) => {
        reads.push(`${name} ${JSON.stringify(input)}`);
        if (name === "taxPack.build" || name === "taxAccountant.build") {
          if (failPack) throw new ApplicationRequestError("Rebuild exploded", "pack_build_failed");
          return samplePack;
        }
        if (name === "taxCpaPacket.build") {
          if (failCpa)
            throw new ApplicationRequestError("CPA packet failed", "service_unavailable");
          return { ...samplePack, folder: "rastrata-cpa-2026" };
        }
        throw new Error(`unexpected ${name}`);
      },
    } as unknown as BrowserApplicationClient;
    const originalCreate = URL.createObjectURL;
    URL.createObjectURL = () => "blob:test";
    // happy-dom treats clicking a[download] as a page navigation to the blob: URL, which would strand
    // subsequent openApp() tests on an opaque origin; intercept the download click as a browser does.
    const preventDownloadNav = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest("a[download]")) event.preventDefault();
    };
    document.addEventListener("click", preventDownloadNav);

    try {
      wrap(() => (
        <ExportTab
          client={client}
          year={() => 2026}
          form={() => "scheduleC"}
          meals={() => 50}
          bookRevision={() => "10"}
        />
      ));

      // No Build step stands before the download.
      expect(screen.queryByRole("button", { name: /Build/ })).toBeNull();

      // The CPA packet's failure, before anything was downloaded, is surfaced in the app's words.
      fireEvent.click(screen.getByRole("button", { name: "Download CPA packet (zip)" }));
      await waitFor(() =>
        expect(screen.getByRole("alert").textContent).toContain("Rastrata could not be reached."),
      );
      expect(screen.getByRole("alert").textContent).not.toContain("CPA packet failed");
      expect(reads.at(-1)).toContain('"mealsPercent":50');

      // The year-end summary pack, from the menu, downloads in one press and is listed.
      fireEvent.click(screen.getByRole("button", { name: "Other exports" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "Year-end summary pack (zip)" }));
      await waitFor(() => expect(screen.getByText("README.txt")).toBeTruthy());
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("Saved rastrata-year-end-2026.zip.")).toBeTruthy();

      // The CPA packet failing again is said beside the files of the last download.
      fireEvent.click(screen.getByRole("button", { name: "Download CPA packet (zip)" }));
      await waitFor(() =>
        expect(screen.getByRole("alert").textContent).toContain("Rastrata could not be reached."),
      );
      expect(screen.getByText("README.txt")).toBeTruthy();

      // The accountant's workpapers failing is said too, never swallowed.
      failPack = true;
      fireEvent.click(screen.getByRole("button", { name: "Other exports" }));
      fireEvent.click(
        await screen.findByRole("menuitem", { name: "Accountant workpapers pack (zip)" }),
      );
      // A failure the app has no words for says so plainly, with the service's text kept under Details.
      await waitFor(() =>
        expect(screen.getByRole("alert").textContent).toContain("The pack could not be built."),
      );
      expect(reads.at(-1)).toBe('taxAccountant.build {"taxYear":2026}');

      // And the CPA packet, once it builds, is saved in one press.
      failCpa = false;
      fireEvent.click(screen.getByRole("button", { name: "Download CPA packet (zip)" }));
      await waitFor(() => expect(screen.getByText("Saved rastrata-cpa-2026.zip.")).toBeTruthy());
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      document.removeEventListener("click", preventDownloadNav);
      URL.createObjectURL = originalCreate;
    }
  });
});

describe("Wave 1B: the fiscal year's row, its button and its note, resumable uncertain state", () => {
  test("the note offers Check status when uncertain (even when closed) and suppresses the generic error; the row's button waits", () => {
    let resumed = 0;
    const row = {
      month: 1,
      stage: "closed" as const,
      chosen: 1,
      review: null,
      problem: "Generic error that must not stack",
      uncertain: true,
      onOpen: () => undefined,
      onChoose: () => undefined,
      onReview: () => undefined,
      onCommit: () => undefined,
      onCancel: () => undefined,
      onResume: () => {
        resumed += 1;
      },
    };
    wrap(() => (
      <>
        <YearStartChange {...row} />
        <YearStartNote {...row} />
      </>
    ));

    expect(screen.getByText("Could not confirm your last change")).toBeTruthy();
    expect(screen.queryByText("Generic error that must not stack")).toBeNull();
    const resumeButton = screen.getByRole("button", { name: "Check status" });
    fireEvent.click(resumeButton);
    expect(resumed).toBe(1);
    // The row's button reads "Change" and is named in full for assistive technology.
    const change = screen.getByRole("button", { name: "Change fiscal year" });
    expect(change.textContent).toBe("Change");
    expect(change.hasAttribute("disabled")).toBe(true);
  });

  test("choosing a month happens in a dialog, opened from the row's button, that says how long it can be changed", () => {
    let reviewed = 0;
    wrap(() => (
      <YearStartChange
        month={1}
        stage="choosing"
        chosen={4}
        review={null}
        problem=""
        onOpen={() => undefined}
        onChoose={() => undefined}
        onReview={() => {
          reviewed += 1;
        }}
        onCommit={() => undefined}
        onCancel={() => undefined}
      />
    ));
    const dialog = screen.getByRole("dialog", { name: "Change fiscal year" });
    expect(dialog.textContent).toContain("You can change it until you post your first entry.");
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(reviewed).toBe(1);
  });

  test("the fiscal year's state resumes a retained commit and resolves cleanly", async () => {
    let pending: { name: string; body: string } | null = {
      name: "operations.commit",
      body: "{}",
    };
    let changedCount = 0;
    const client = {
      pending: () => pending,
      write: async () => {
        throw new ApplicationRequestError("Timed out", "timeout", true);
      },
      resume: async () => {
        pending = null;
        return {
          name: "operations.commit",
          data: { disposition: "committed", diagnostics: [] },
        };
      },
    } as unknown as BrowserApplicationClient;

    wrap(() => {
      const row = createYearStart({
        client,
        month: () => 4,
        onChanged: () => {
          changedCount += 1;
        },
      });
      return (
        <>
          {row.action}
          {row.note}
        </>
      );
    });

    const resumeButton = screen.getByRole("button", { name: "Check status" });
    fireEvent.click(resumeButton);
    await waitFor(() => expect(changedCount).toBe(1));
    expect(screen.queryByText("Could not confirm your last change")).toBeNull();
  });
});

describe("Wave 1B: 1099 vendors has no orphan leading middot", () => {
  test("renders At or over the threshold cleanly when payeeKeys is empty or non-empty", () => {
    const data: TaxVendorsData = {
      taxYear: 2026,
      from: "2026-01-01",
      to: "2026-12-31",
      threshold: { taxYear: 2026, amount: "600.00", note: "", sources: [] },
      accounts: [
        { accountId: "6200", code: "6200", name: "Contractors", marked: true, suggested: false },
      ],
      vendors: [
        {
          vendor: {
            id: "v-empty",
            version: 1,
            name: "No Keys LLC",
            payeeKeys: [],
            reporting: "yes",
            reason: null,
            w9: "received",
            w9On: null,
            classification: null,
            paidBy: "bank",
            notes: "",
            recordedAt: "2026-02-01T00:00:00Z",
            principal: "owner",
          },
          payments: 2,
          counted: "1000.00",
          card: "0.00",
          other: "0.00",
          meetsThreshold: true,
          attention: [],
        },
        {
          vendor: {
            id: "v-keys",
            version: 1,
            name: "Has Keys LLC",
            payeeKeys: ["has keys", "hk llc"],
            reporting: "yes",
            reason: null,
            w9: "received",
            w9On: null,
            classification: null,
            paidBy: "bank",
            notes: "",
            recordedAt: "2026-02-01T00:00:00Z",
            principal: "owner",
          },
          payments: 3,
          counted: "1200.00",
          card: "0.00",
          other: "0.00",
          meetsThreshold: true,
          attention: [],
        },
      ],
      payees: [],
      totals: { payments: 5, counted: "2200.00", card: "0.00", other: "0.00" },
      overThreshold: 2,
      needW9: 0,
      undecided: 0,
      warnings: [],
      notes: [],
      disclaimer: "",
    };

    wrap(() => (
      <TaxVendorsView
        data={data}
        onMarkAccount={() => undefined}
        onAddVendor={() => undefined}
        onEditVendor={() => undefined}
        onMakeVendor={() => undefined}
      />
    ));

    const noKeysCell = screen.getByRole("button", { name: "Edit No Keys LLC" }).closest("th");
    expect(noKeysCell?.textContent).toContain("At or over the threshold");
    expect(noKeysCell?.textContent).not.toContain("·");

    const hasKeysCell = screen.getByRole("button", { name: "Edit Has Keys LLC" }).closest("th");
    expect(hasKeysCell?.textContent).toContain("has keys; hk llc");
    expect(hasKeysCell?.textContent).toContain("At or over the threshold");
    expect(hasKeysCell?.textContent).not.toContain("·");
  });
});

describe("Wave 1B: collapsed Details folds auto-open on validation errors", () => {
  test("NewAccountDrawer opens Advanced when effectiveOn is empty", async () => {
    wrap(() => (
      <NewAccountDrawer
        open
        values={{
          name: "Travel",
          kind: "expense",
          code: "6500",
          parentId: "",
          taxLine: "",
          cashFlowClass: "",
          roleKey: "",
          effectiveOn: "",
        }}
        onChange={() => undefined}
        accounts={[]}
        taxLines={() => []}
        suggestedCode="6500"
        stage="compose"
        warnings={[]}
        problems={[]}
        onSubmit={() => undefined}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />
    ));

    const toggle = screen.getByRole("button", { name: "Advanced" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "Add account" }));
    await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("true"));
  });

  test("EditAccountDrawer opens Advanced when effectiveOn is empty", async () => {
    wrap(() => (
      <EditAccountDrawer
        open
        account={{ name: "Software", code: "6200" }}
        values={{ name: "Software & SaaS", close: false, effectiveOn: "" }}
        onChange={() => undefined}
        stage="compose"
        warnings={[]}
        problems={[]}
        onSubmit={() => undefined}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />
    ));

    const toggle = screen.getByRole("button", { name: "Advanced" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("true"));
  });

  const harbor = {
    name: "Harbor Studio",
    dateFormat: "medium",
    showAccountNumbers: false,
    acceptMode: "post",
  } as const;

  test("Business is one card with one Save: it validates the legal details and keeps what was typed", async () => {
    wrap(() => <BusinessProfileForm saved={harbor} onSave={() => undefined} />);

    expect(screen.queryByRole("tab", { name: "Legal details" })).toBeNull();
    // One way to save on the page, and how the books read is not on it.
    expect(screen.getAllByRole("button", { name: /^Save/ }).length).toBe(1);
    expect(screen.queryByLabelText("Date format")).toBeNull();
    const ein = screen.getByLabelText("EIN") as HTMLInputElement;
    fireEvent.input(ein, { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(ein.getAttribute("aria-invalid")).toBe("true"));
    expect(ein.value).toBe("123");
  });

  test("Business saves the name and the legal details together, and nothing else of the book", async () => {
    const sent: unknown[] = [];
    wrap(() => (
      <BusinessProfileForm
        saved={{ ...harbor, policies: ["Keep it"] }}
        onSave={(v) => sent.push(v)}
      />
    ));
    fireEvent.input(screen.getByLabelText(/^Business name/), {
      target: { value: "Harbor Studio LLC" },
    });
    fireEvent.input(screen.getByLabelText("EIN"), { target: { value: "123456789" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sent.length).toBe(1));
    expect(sent[0]).toMatchObject({
      name: "Harbor Studio LLC",
      entity: { ein: "12-3456789" },
      dateFormat: "medium",
      policies: ["Keep it"],
    });
  });

  test("Accounting is one card with one Save: it validates the policies before it saves anything", async () => {
    const sent: unknown[] = [];
    wrap(() => <AccountingSettingsForm saved={harbor} onSave={(v) => sent.push(v)} />);

    expect(screen.getAllByRole("button", { name: /^Save/ }).length).toBe(1);
    expect(screen.queryByLabelText(/^Business name/)).toBeNull();
    const policies = screen.getByLabelText("Policies, one per line");
    fireEvent.input(policies, { target: { value: "x".repeat(401) } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(policies.getAttribute("aria-invalid")).toBe("true"));
    expect(sent.length).toBe(0);

    fireEvent.input(policies, { target: { value: "Expense equipment under $2,500." } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sent.length).toBe(1));
    expect(sent[0]).toMatchObject({
      name: "Harbor Studio",
      policies: ["Expense equipment under $2,500."],
    });
  });
});

const apiOk = (data: unknown, init?: RequestInit) => {
  const parsed =
    typeof init?.body === "string"
      ? (JSON.parse(init.body) as { bookId?: string; operationId?: string })
      : {};
  return new Response(
    JSON.stringify({
      version: "rastrata-application-v1",
      bookId: parsed.bookId ?? "local-book",
      ...(parsed.operationId !== undefined ? { operationId: parsed.operationId } : {}),
      ok: true,
      data,
    }),
    { headers: { "content-type": "application/json" } },
  );
};

describe("Wave 1B: HistoryWorkspace loading gate, ReconcileDetailPage !latest.loading(), and Rules editor deletion resume", () => {
  test("HistoryWorkspace gates empty dropzone with skeleton while history.status is loading", async () => {
    let resolveStatus!: (value: Response) => void;
    let statusInit: RequestInit | undefined;
    const statusPromise = new Promise<Response>((resolve) => {
      resolveStatus = resolve;
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/capabilities")) {
        return new Response(JSON.stringify({ accounts: false }), {
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/v1/history.status")) {
        statusInit = init;
        return statusPromise;
      }
      if (url.endsWith("/v1/accounts.list"))
        return apiOk({ accounts: [], bookRevision: "1" }, init);
      if (url.endsWith("/v1/book.get")) {
        return apiOk(
          {
            enabled: true,
            setup: {
              name: "Harbor Studio",
              currency: "USD",
              fiscalYear: 2026,
              periodModel: "monthly",
              basis: "cash",
            },
            permissions: ["configure"],
          },
          init,
        );
      }
      return apiOk({}, init);
    }) as typeof fetch;

    try {
      await openApp("/settings/history");
      await waitFor(() => expect(screen.getByText("Reading your history…")).toBeTruthy());
      // Must NOT flash the empty dropzone before status loads.
      expect(screen.queryByText("Upload your exports")).toBeNull();

      resolveStatus(
        apiOk(
          {
            years: [
              {
                fiscalYear: 2024,
                startsOn: "2024-01-01",
                endsOn: "2024-12-31",
                entries: 42,
                closed: false,
                openPeriods: 12,
                tieOut: {
                  asOf: "2024-12-31",
                  tied: true,
                  differing: 0,
                  unmapped: 0,
                },
              },
            ],
            lastEntryDate: "2024-12-31",
          },
          statusInit,
        ),
      );

      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Import another year" })).toBeTruthy(),
      );
      expect(screen.getByText("2024")).toBeTruthy();
      expect(screen.queryByText("Upload your exports")).toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("ReconcileDetailPage exits Checking state once reconcile.status finishes loading", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/capabilities")) {
        return new Response(JSON.stringify({ accounts: false }), {
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/v1/reconcile.get")) {
        return apiOk(
          {
            id: "rec-old",
            status: "completed",
            account: {
              id: "1000",
              code: "1000",
              name: "Business checking",
              role: "asset",
              normalSide: "debit",
            },
            currency: "USD",
            statementDate: "2026-01-31",
            statementBalance: "1000.00",
            openingBalance: "0.00",
            selectedCount: 1,
            selectedTotal: "1000.00",
            clearedBalance: "1000.00",
            difference: "0.00",
            stale: false,
            snapshotRevision: "5",
            completedAt: "2026-02-01T10:00:00.000Z",
            previous: null,
            void: null,
            warnings: [],
            lines: [],
          },
          init,
        );
      }
      if (url.endsWith("/v1/reconcile.status")) {
        return apiOk(
          {
            accounts: [
              {
                account: { id: "1000", code: "1000", name: "Business checking" },
                lastReconciliationId: "rec-newer",
              },
            ],
          },
          init,
        );
      }
      if (url.endsWith("/v1/reconcile.report")) {
        return apiOk(
          {
            id: "rec-old",
            status: "completed",
            account: {
              id: "1000",
              code: "1000",
              name: "Business checking",
              role: "asset",
              normalSide: "debit",
            },
            currency: "USD",
            statementDate: "2026-01-31",
            statementBalance: "1000.00",
            openingBalance: "0.00",
            previous: null,
            completedAt: "2026-02-01T10:00:00.000Z",
            recordHash: "0".repeat(64),
            previousHash: null,
            bookRevision: "5",
            void: null,
            cleared: { count: 0, total: "0.00", lines: [] },
            outstanding: { count: 0, total: "0.00", lines: [] },
            bookBalance: "1000.00",
            difference: "0.00",
          },
          init,
        );
      }
      return apiOk({}, init);
    }) as typeof fetch;

    try {
      await openApp("/reconcile/rec-old");
      await waitFor(() =>
        expect(
          screen.getByText(
            "Only the newest reconciliation of an account can be voided. Void the later ones first.",
          ),
        ).toBeTruthy(),
      );
      expect(screen.queryByText("Checking whether this can be voided…")).toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("Rules editor renders a working Resume button for an uncertain rule deletion", async () => {
    const deleteKey = "rastrata:rastrata-application-v1:local-book:rules:delete:rule-1:pending";
    const opId = "11111111-1111-4111-8111-111111111111";
    window.localStorage.setItem(
      deleteKey,
      JSON.stringify({
        name: "rules.delete",
        body: JSON.stringify({
          version: "rastrata-application-v1",
          bookId: "local-book",
          operationId: opId,
          input: { ruleId: "rule-1", expectedRevision: 1 },
        }),
      }),
    );

    let resumedDelete = false;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/capabilities")) {
        return new Response(JSON.stringify({ accounts: false }), {
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/v1/accounts.list")) {
        return apiOk(
          {
            accounts: [
              {
                id: "1000",
                code: "1000",
                name: "Business checking",
                role: "asset",
                closedOn: null,
                tags: {},
              },
              {
                id: "6200",
                code: "6200",
                name: "Software",
                role: "expense",
                closedOn: null,
                tags: {},
              },
            ],
            bookRevision: "1",
          },
          init,
        );
      }
      if (url.endsWith("/v1/rules.get")) {
        return apiOk(
          {
            rule: {
              id: "rule-1",
              revision: 1,
              status: "active",
              name: "Coffee",
              enabled: true,
              note: "",
              accountIds: [],
              match: "all",
              conditions: [{ field: "description", op: "contains", value: "coffee" }],
              groups: [],
              action: { kind: "categorize", accountId: "6200" },
              problems: [],
              position: 1,
            },
            history: [],
          },
          init,
        );
      }
      if (url.endsWith("/v1/rules.test")) {
        return apiOk({ lines: [], matched: 0, considered: 0, samples: [], notes: [] }, init);
      }
      if (url.endsWith("/v1/rules.delete")) {
        resumedDelete = true;
        return apiOk({ id: "rule-1", status: "deleted", revision: 2 }, init);
      }
      return apiOk({}, init);
    }) as typeof fetch;

    try {
      await openApp("/rules/rule-1");
      const resumeButton = await screen.findByRole("button", { name: "Check status" });
      fireEvent.click(resumeButton);
      await waitFor(() => expect(resumedDelete).toBe(true));
      expect(window.localStorage.getItem(deleteKey)).toBeNull();
    } finally {
      window.localStorage.removeItem(deleteKey);
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Wave 1B: mutually exclusive uncertain and error banners", () => {
  test("Account drawers, the two Settings forms, QuickEntryDialog, TaxAdjustmentsImport, BankfeedConnection suppress error when uncertain", () => {
    const v0 = wrap(() => (
      <NewAccountDrawer
        open
        values={{
          name: "Travel",
          kind: "expense",
          code: "6500",
          parentId: "",
          taxLine: "",
          cashFlowClass: "",
          roleKey: "",
          effectiveOn: "2026-01-01",
        }}
        onChange={() => undefined}
        accounts={[]}
        taxLines={() => []}
        suggestedCode="6500"
        stage="compose"
        warnings={[]}
        problems={[]}
        error="New account error hidden"
        uncertain
        onResume={() => undefined}
        onSubmit={() => undefined}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />
    ));
    expect(screen.queryByText("New account error hidden")).toBeNull();
    v0.unmount();

    const v0b = wrap(() => (
      <EditAccountDrawer
        open
        account={{ name: "Software", code: "6200" }}
        values={{ name: "Software & SaaS", close: false, effectiveOn: "2026-01-01" }}
        onChange={() => undefined}
        stage="compose"
        warnings={[]}
        problems={[]}
        error="Edit account error hidden"
        uncertain
        onResume={() => undefined}
        onSubmit={() => undefined}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />
    ));
    expect(screen.queryByText("Edit account error hidden")).toBeNull();
    v0b.unmount();

    for (const Form of [BusinessProfileForm, AccountingSettingsForm]) {
      const view1 = wrap(() => (
        <Form
          saved={{
            name: "Harbor Studio",
            dateFormat: "medium",
            showAccountNumbers: false,
            acceptMode: "post",
          }}
          error="Must not show when uncertain"
          uncertain
          onResume={() => undefined}
          onSave={() => undefined}
        />
      ));
      expect(screen.queryByText("Must not show when uncertain")).toBeNull();
      expect(screen.getByRole("button", { name: "Check status" })).toBeTruthy();
      view1.unmount();
    }

    const view2 = wrap(() => (
      <QuickEntryDialog
        kind="spend"
        open
        onClose={() => undefined}
        accounts={[]}
        today="2026-03-10"
        error="Quick entry error hidden"
        uncertain
        onResume={() => undefined}
        onPost={() => undefined}
        onSaveDraft={() => undefined}
      />
    ));
    expect(screen.queryByText("Quick entry error hidden")).toBeNull();
    view2.unmount();

    const view3 = wrap(() => (
      <TaxAdjustmentsImport
        state="idle"
        preview={null}
        imported={null}
        error="Adjustment error hidden"
        journalHref="/journal"
        uncertain
        onResume={() => undefined}
        onFile={() => undefined}
        onImport={() => undefined}
      />
    ));
    expect(screen.queryByText("Adjustment error hidden")).toBeNull();
    view3.unmount();

    const view4 = wrap(() => (
      <BankfeedConnection
        connected={false}
        host={null}
        connectUncertain
        connectFailure="Connect failure hidden"
        onConnect={() => undefined}
        onDisconnect={() => undefined}
      />
    ));
    expect(screen.queryByText("Connect failure hidden")).toBeNull();
    view4.unmount();
  });

  test("ReverseDialog, ChangeAccountDialog, WatchAccountDialog, ReconcileStartDialog suppress error when uncertain", () => {
    const v1 = wrap(() => (
      <ReverseDialog
        open
        label="No. 1"
        description="Test"
        entryDate="2026-03-10"
        amount="10.00"
        date="2026-03-10"
        onDate={() => undefined}
        reason="Mistake"
        onReason={() => undefined}
        stage="compose"
        warnings={[]}
        problems={[]}
        error="Reverse error hidden"
        uncertain
        onResume={() => undefined}
        onSubmit={() => undefined}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />
    ));
    expect(screen.queryByText("Reverse error hidden")).toBeNull();
    v1.unmount();

    const v2 = wrap(() => (
      <ChangeAccountDialog
        open
        count={1}
        stage="choose"
        accounts={[]}
        accountsState="ready"
        accountId=""
        onAccount={() => undefined}
        reason=""
        onReason={() => undefined}
        target=""
        rows={[]}
        error="Change account error hidden"
        uncertain
        onResume={() => undefined}
        onPlan={() => undefined}
        onBack={() => undefined}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />
    ));
    expect(screen.queryByText("Change account error hidden")).toBeNull();
    v2.unmount();

    const v3 = wrap(() => (
      <WatchAccountDialog
        open
        mode="watch"
        account={{ name: "Misc", role: "expense" }}
        error="Watch error hidden"
        uncertain
        onResume={() => undefined}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />
    ));
    expect(screen.queryByText("Watch error hidden")).toBeNull();
    v3.unmount();

    const v4 = wrap(() => (
      <ReconcileStartDialog
        open
        onOpenChange={() => undefined}
        accounts={[]}
        errors={{ form: "Reconcile error hidden" }}
        retained
        onResume={() => undefined}
        onSubmit={() => undefined}
      />
    ));
    expect(screen.queryByText("Reconcile error hidden")).toBeNull();
    v4.unmount();
  });

  test("YearEndFlow and CalendarRetainedWrite omit duplicate paragraph and suppress error when uncertain", () => {
    const v1 = wrap(() => (
      <YearEndFlow
        fiscalYear={2026}
        startsOn="2026-01-01"
        endsOn="2026-12-31"
        stage="reason"
        checklist={[]}
        statements={null}
        reason=""
        onReason={() => undefined}
        error={{ text: "Year-end error hidden" }}
        plan={null}
        planCurrent={false}
        receipt={null}
        uncertain
        periodsToClose={12}
        onPrepare={() => undefined}
        onCommit={() => undefined}
        onResume={() => undefined}
        onBack={() => undefined}
        onReviewAgain={() => undefined}
      />
    ));
    expect(screen.queryByText("Year-end error hidden")).toBeNull();
    expect(screen.queryByText(/An original request is retained/)).toBeNull();
    expect(
      screen.getByText(/We could not confirm whether your year-end close finished/),
    ).toBeTruthy();
    v1.unmount();

    const v2 = wrap(() => <CalendarRetainedWrite onResume={() => undefined} />);
    expect(screen.queryByText(/An original request is retained/)).toBeNull();
    expect(screen.getByText(/We could not confirm whether your last change saved/)).toBeTruthy();
    v2.unmount();
  });

  test("Shadow screens (Opening, Tieout, Xero, Gaps) suppress error when uncertain", () => {
    const v1 = wrap(() => (
      <OpeningScreen
        state="ready"
        error="Opening error hidden"
        uncertain={{ resuming: false }}
        onResume={() => undefined}
        opening={{ status: "none" }}
        cutover={{
          recorded: null,
          date: "",
          locked: false,
          onDate: () => undefined,
          onToggle: () => undefined,
          onSubmit: () => undefined,
          accounts: [],
          sources: [],
        }}
        balances={{
          sections: [],
          entered: { debit: "0.00", credit: "0.00" },
          totals: { debit: "0.00", credit: "0.00" },
          offset: null,
          offsetChoices: [],
          offsetValue: "",
          offsetRequired: false,
          file: { reading: false },
          problems: 0,
          anyEntered: false,
          onInput: () => undefined,
          onBlur: () => undefined,
          onToggleSection: () => undefined,
          onOffset: () => undefined,
          onFile: () => undefined,
          onClear: () => undefined,
        }}
        review={{
          stage: "none",
          stale: false,
          entry: null,
          issues: [],
          valid: false,
          onReview: () => undefined,
        }}
        plan={{
          stage: "none",
          entry: null,
          valid: false,
          revision: "",
          hash: "",
          warnings: [],
          problems: [],
          onPrepare: () => undefined,
        }}
        post={{
          pending: false,
          done: false,
          error: "Post error hidden",
          onPost: () => undefined,
        }}
        nextSteps={[]}
      />
    ));
    expect(screen.queryByText("Opening error hidden")).toBeNull();
    expect(screen.queryByText("Post error hidden")).toBeNull();
    v1.unmount();

    const v2 = wrap(() => (
      <TieoutScreen
        state="ready"
        error="Tieout error hidden"
        uncertain={{ resuming: false }}
        onResume={() => undefined}
        range={{
          from: "2026-01-01",
          to: "2026-03-31",
          tolerance: "0.00",
          running: false,
          onFrom: () => undefined,
          onTo: () => undefined,
          onTolerance: () => undefined,
          onRun: () => undefined,
        }}
        report={null}
        record={{
          pending: false,
          result: null,
          error: "Record error hidden",
          onRecord: () => undefined,
        }}
        links={{ xero: "/xero", gaps: "/gaps" }}
      />
    ));
    expect(screen.queryByText("Tieout error hidden")).toBeNull();
    expect(screen.queryByText("Record error hidden")).toBeNull();
    v2.unmount();

    const keep = {
      pending: false,
      canKeep: false,
      unreadable: 0,
      skipUnreadable: true,
      onSkipUnreadable: () => undefined,
      onKeep: () => undefined,
    };
    const v3 = wrap(() => (
      <XeroScreen
        state="ready"
        error="Xero error hidden"
        uncertain={{ resuming: false }}
        onResume={() => undefined}
        status={null}
        chart={{
          fileName: null,
          busy: false,
          onFile: () => undefined,
          preview: null,
          choices: [],
          onChoose: () => undefined,
          acceptLikely: true,
          onAcceptLikely: () => undefined,
          keep,
        }}
        trialBalance={{
          fileName: null,
          busy: false,
          onFile: () => undefined,
          dateOrder: "mdy",
          onDateOrder: () => undefined,
          includeProfitLoss: false,
          onIncludeProfitLoss: () => undefined,
          preview: null,
          keep,
          canUseAsOpening: false,
          onUseAsOpening: () => undefined,
        }}
        transactions={{
          fileName: null,
          busy: false,
          onFile: () => undefined,
          dateOrder: "mdy",
          onDateOrder: () => undefined,
          preview: null,
          keep,
        }}
        reconciled={{
          rows: [],
          onThrough: () => undefined,
          save: { pending: false, canSave: false, onSave: () => undefined },
        }}
        links={{ tieout: "/tie-out", opening: "/opening" }}
      />
    ));
    expect(screen.queryByText("Xero error hidden")).toBeNull();
    v3.unmount();

    const v4 = wrap(() => (
      <GapsScreen
        state="ready"
        error="Gaps error hidden"
        uncertain={{ resuming: false }}
        onResume={() => undefined}
        filter="open"
        onFilter={() => undefined}
        counts={{ open: 0, closed: 0 }}
        gaps={[]}
        busyId={null}
        actionError={null}
        onClose={() => undefined}
        onReopen={() => undefined}
        add={{
          title: "",
          kind: "difference",
          detail: "",
          pending: false,
          done: false,
          error: "Add gap error hidden",
          onTitle: () => undefined,
          onKind: () => undefined,
          onDetail: () => undefined,
          onSubmit: () => undefined,
        }}
      />
    ));
    expect(screen.queryByText("Gaps error hidden")).toBeNull();
    expect(screen.queryByText("Add gap error hidden")).toBeNull();
    v4.unmount();
  });
});
