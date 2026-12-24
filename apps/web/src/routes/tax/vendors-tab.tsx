import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import {
  emptyVendorValues,
  TaxVendorForm,
  TaxVendorsView,
  taxWords,
  type TaxVendorFormValues,
  type TaxVendorView,
  vendorFields,
  vendorValues,
  PageSkeleton,
} from "@rastrata/ui";
import { type Accessor, createMemo, createSignal, Show } from "solid-js";
import { ApplicationRequestError, type BrowserApplicationClient } from "../../application-client";
import { createKeyedLoader } from "../../loader";
import { payeeHref } from "../payees/controller";
import type { TaxToolbar } from "./controller";
import { createCsvExports, provideToolbar } from "./exports";
import { failureText, TaxFailure } from "./failure";

type Vendor = ApplicationOutputs["taxVendors.save"]["vendor"];

interface Editing {
  /** The vendor being changed, or null for a new one. */
  readonly vendor: TaxVendorView | null;
  readonly initial: TaxVendorFormValues;
}

/** The 1099 vendor list for the year: mark the accounts that hold payments, record who is a vendor, whether
 * they need a 1099 and whether a W-9 is on file. Every change is a new version with who and when, and a write
 * whose reply was lost is shown as uncertain, never repeated silently. Nothing is filed and no taxpayer
 * identification number is ever asked for. */
export function VendorsTab(props: {
  client: BrowserApplicationClient;
  year: Accessor<number | undefined>;
  /** Something that changes the readiness checks was saved: read them again. */
  onChanged: () => void;
  /** Where the list's downloads go: the Export menu in the row of choices. */
  onToolbar?: ((toolbar: TaxToolbar | null) => void) | undefined;
}) {
  const key = createMemo(
    () => {
      const taxYear = props.year();
      return taxYear === undefined ? undefined : { taxYear };
    },
    undefined,
    { equals: (left, right) => left?.taxYear === right?.taxYear },
  );
  const vendors = createKeyedLoader(key, (input) => props.client.read("taxVendors.list", input), {
    peek: (input) => props.client.peek?.("taxVendors.list", input),
  });
  const [editing, setEditing] = createSignal<Editing | null>(null);
  const [history, setHistory] = createSignal<readonly TaxVendorView[]>([]);
  const [saving, setSaving] = createSignal(false);
  const [failure, setFailure] = createSignal<string | undefined>();
  const [pendingAccount, setPendingAccount] = createSignal<string | null>(null);
  const [accountsError, setAccountsError] = createSignal<string | undefined>();
  const csv = createCsvExports((file: "vendors" | "payments") => {
    const input = key();
    return input ? props.client.read("taxVendors.export", { ...input, file }) : undefined;
  });
  provideToolbar(props.onToolbar, () =>
    vendors.value()
      ? {
          busy: csv.exporting() !== null,
          exports: [
            {
              id: "vendors",
              label: taxWords.exportVendors,
              onSelect: () => void csv.download("vendors"),
            },
            {
              id: "payments",
              label: taxWords.exportPayments,
              onSelect: () => void csv.download("payments"),
            },
          ],
        }
      : null,
  );
  // What the page last said: a vendor saved, or a file downloaded.
  const message = csv.message;

  const changed = async () => {
    await vendors.reload();
    props.onChanged();
  };

  let editTurn = 0;

  function openNew(payee?: string) {
    editTurn += 1;
    setFailure(undefined);
    setHistory([]);
    setEditing({ vendor: null, initial: emptyVendorValues(payee) });
  }

  async function openEdit(vendorId: string) {
    const row = vendors.value()?.vendors.find((entry) => entry.vendor.id === vendorId);
    const taxYear = props.year();
    if (!row || taxYear === undefined) return;
    const mine = ++editTurn;
    setFailure(undefined);
    setHistory([]);
    setEditing({ vendor: row.vendor, initial: vendorValues(row.vendor) });
    try {
      const detail = await props.client.read("taxVendors.get", { vendorId, taxYear });
      if (mine === editTurn) setHistory(detail.history.slice(0, -1));
    } catch {
      // The form works without the history; it is only shown when it could be read.
    }
  }

  async function save(values: TaxVendorFormValues) {
    const current = editing();
    if (!current) return;
    setFailure(undefined);
    setSaving(true);
    try {
      const saved = await props.client.write(
        "taxVendors.save",
        {
          ...vendorFields(values, current.vendor),
          ...(current.vendor
            ? { vendorId: current.vendor.id, expectedVersion: current.vendor.version }
            : {}),
        },
        `tax:vendor:${current.vendor?.id ?? "new"}`,
      );
      const vendor: Vendor = saved.vendor;
      setEditing(null);
      csv.setMessage(taxWords.formSaved(vendor.name));
      await changed();
    } catch (cause) {
      setFailure(
        cause instanceof ApplicationRequestError && cause.uncertain
          ? taxWords.formUncertain
          : failureText(cause, taxWords.formFailed),
      );
    } finally {
      setSaving(false);
    }
  }

  async function mark(accountId: string, marked: boolean) {
    setAccountsError(undefined);
    setPendingAccount(accountId);
    try {
      await props.client.write(
        "taxVendors.setAccounts",
        marked ? { add: [accountId] } : { remove: [accountId] },
        "tax:accounts",
      );
      await changed();
    } catch (cause) {
      setAccountsError(
        cause instanceof ApplicationRequestError && cause.uncertain
          ? taxWords.formUncertain
          : failureText(cause, taxWords.accountsMarkError),
      );
    } finally {
      setPendingAccount(null);
    }
  }

  return (
    <div class="rt-tax-section">
      <Show when={message()}>
        <p class="rt-hint" role="status" aria-live="polite">
          {message()}
        </p>
      </Show>
      <Show
        when={vendors.error() === undefined}
        fallback={<TaxFailure error={vendors.error()} retry={() => void vendors.reload()} />}
      >
        <Show
          when={vendors.value()}
          fallback={<PageSkeleton shape="table" label={taxWords.loading} />}
        >
          {(data) => (
            <TaxVendorsView
              data={data()}
              busy={vendors.loading()}
              pendingAccountId={pendingAccount()}
              accountsError={accountsError()}
              onMarkAccount={(accountId, marked) => void mark(accountId, marked)}
              onAddVendor={() => openNew()}
              onEditVendor={(id) => void openEdit(id)}
              onMakeVendor={(payee) => openNew(payee)}
              payeeHref={(vendorId) => payeeHref(vendorId, data().from, data().to)}
            />
          )}
        </Show>
      </Show>
      <Show when={editing()} keyed>
        {(current) => (
          <TaxVendorForm
            open
            vendor={current.vendor}
            initial={current.initial}
            history={history()}
            saving={saving()}
            failure={failure()}
            onSave={(values) => void save(values)}
            onClose={() => setEditing(null)}
          />
        )}
      </Show>
    </div>
  );
}
