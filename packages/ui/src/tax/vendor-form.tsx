import { createMemo, createSignal, For, Show } from "solid-js";
import { Button } from "../button";
import { DateField } from "../date-field";
import { Dialog } from "../dialog";
import { ErrorSummary, type FormError } from "../error-summary";
import { formatInstant } from "../format";
import { Notice } from "../notice";
import { SelectField } from "../select-field";
import { type TabItem, Tabs } from "../tabs";
import { TextArea, TextField } from "../text-field";
import { hasVendorErrors, vendorErrors, vendorHistorySentences } from "./logic";
import type {
  TaxVendorClassification,
  TaxVendorFormErrors,
  TaxVendorFormValues,
  TaxVendorPaidBy,
  TaxVendorReason,
  TaxVendorReporting,
  TaxVendorTinStatus,
  TaxVendorView,
  TaxVendorW9,
} from "./types";
import { words } from "./words";

/** `error` only when there is one: the fields take it as an optional string, not as undefined. */
const maybeError = (message: string | undefined): { error?: string } =>
  message ? { error: message } : {};

const REPORTING_ITEMS = [
  { value: "undecided", label: words.reportingUndecided },
  { value: "yes", label: words.reportingYes },
  { value: "no", label: words.reportingNo },
] as const;
const REASON_ITEMS = [
  { value: "corporation", label: words.reasonCorporation },
  { value: "employee", label: words.reasonEmployee },
  { value: "personal", label: words.reasonPersonal },
  { value: "merchandise", label: words.reasonMerchandise },
  { value: "exempt_organization", label: words.reasonExempt },
  { value: "card_or_network", label: words.reasonCard },
  { value: "other", label: words.reasonOther },
] as const;
const W9_ITEMS = [
  { value: "not_requested", label: words.w9NotRequested },
  { value: "requested", label: words.w9Requested },
  { value: "received", label: words.w9Received },
] as const;
const CLASSIFICATION_ITEMS = [
  { value: "none", label: words.formClassificationNone },
  { value: "individual", label: words.classificationIndividual },
  { value: "c_corporation", label: words.classificationC },
  { value: "s_corporation", label: words.classificationS },
  { value: "partnership", label: words.classificationPartnership },
  { value: "trust_estate", label: words.classificationTrust },
  { value: "llc_c", label: words.classificationLlcC },
  { value: "llc_s", label: words.classificationLlcS },
  { value: "llc_p", label: words.classificationLlcP },
  { value: "other", label: words.classificationOther },
] as const;
const PAID_BY_ITEMS = [
  { value: "unknown", label: words.paidByUnknown },
  { value: "bank", label: words.paidByBank },
  { value: "card_or_network", label: words.paidByCard },
] as const;
const TIN_STATUS_ITEMS = [
  { value: "not_collected", label: words.tinNotCollected },
  { value: "on_file", label: words.tinOnFile },
  { value: "verified", label: words.tinVerified },
] as const;

/** Add or change a vendor, in a sheet at the side like a payee's and an account's, in tabs: Details (its
 * name, the payee texts that match it to bank transactions, whether it needs a 1099 and why not, the W-9,
 * how it is paid, notes), Filing (the classification, legal name, email, TIN status and address, all
 * optional) and, for a vendor with earlier versions, History. There is no field for a taxpayer
 * identification number and the form says never to type one. A problem is said beside its field and in a
 * summary above the tabs, which opens the field's tab and moves focus there; a refusal from the service is
 * shown above the form and every answer stays. Closing leaves nothing changed. */
export function TaxVendorForm(props: {
  open: boolean;
  /** The vendor being changed, or null for a new one. */
  vendor: TaxVendorView | null;
  initial: TaxVendorFormValues;
  /** Earlier versions of the vendor, oldest first, with who recorded each and when. */
  history?: readonly TaxVendorView[] | undefined;
  saving?: boolean | undefined;
  /** What the service said when it refused or could not be reached. */
  failure?: string | undefined;
  onSave: (values: TaxVendorFormValues) => void;
  onClose: () => void;
}) {
  const [values, setValues] = createSignal<TaxVendorFormValues>(props.initial);
  const [attempt, setAttempt] = createSignal(0);
  const [shown, setShown] = createSignal<TaxVendorFormErrors>({});
  /** A problem is said until the person changes what it is about: then it goes, and what is still wrong
   * stays said. */
  const set = <K extends keyof TaxVendorFormValues>(key: K, value: TaxVendorFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    const about: Partial<Record<keyof TaxVendorFormValues, keyof TaxVendorFormErrors>> = {
      name: "name",
      payees: "payees",
      reporting: "reason",
      reason: "reason",
      w9On: "w9On",
      email: "email",
    };
    const field = about[key];
    if (field) setShown((current) => ({ ...current, [field]: undefined }));
  };
  const summary = createMemo<FormError[]>(() => {
    const errors = shown();
    return (
      [
        ["name", errors.name],
        ["payees", errors.payees],
        ["reason", errors.reason],
        ["w9On", errors.w9On],
        ["email", errors.email],
      ] as const
    ).flatMap(([id, message]) => (message ? [{ id: `tax-vendor-${id}`, message }] : []));
  });
  const [tab, setTab] = createSignal<"details" | "filing" | "history">("details");
  /** Typed into: a stray click beside the sheet then leaves the answers where they are. */
  const dirty = () => JSON.stringify(values()) !== JSON.stringify(props.initial);
  const submit = () => {
    if (props.saving) return;
    const errors = vendorErrors(values());
    setShown(errors);
    if (hasVendorErrors(errors)) {
      // The summary's links move focus to a field, so the field's tab is the one open: the details'
      // first, since they come first in the summary.
      const inDetails = Boolean(errors.name || errors.payees || errors.reason || errors.w9On);
      setTab(inDetails ? "details" : "filing");
      setAttempt((count) => count + 1);
      return;
    }
    props.onSave(values());
  };
  const history = () => (props.vendor ? (props.history ?? []) : []);
  const historySentences = createMemo(() => vendorHistorySentences(history()));
  const details = (
    <div class="rt-stack">
      <TextField
        id="tax-vendor-name"
        label={words.formName}
        value={values().name}
        maxLength={120}
        required
        {...maybeError(shown().name)}
        onInput={(event) => set("name", event.currentTarget.value)}
      />
      <TextArea
        id="tax-vendor-payees"
        label={words.formPayees}
        hint={words.formPayeesHint}
        rows={3}
        value={values().payees}
        {...maybeError(shown().payees)}
        onInput={(event) => set("payees", event.currentTarget.value)}
      />
      <SelectField
        label={words.formReporting}
        items={REPORTING_ITEMS}
        value={values().reporting}
        onChange={(value) => set("reporting", value as TaxVendorReporting)}
      />
      <Show when={values().reporting === "no"}>
        <SelectField
          id="tax-vendor-reason"
          label={words.formReason}
          items={REASON_ITEMS}
          value={values().reason}
          {...maybeError(shown().reason)}
          onChange={(value) => set("reason", value as TaxVendorReason)}
        />
      </Show>
      <div class="rt-tax-formrow">
        <SelectField
          label={words.formW9}
          items={W9_ITEMS}
          value={values().w9}
          onChange={(value) => set("w9", value as TaxVendorW9)}
        />
        <Show when={values().w9 === "received"}>
          <DateField
            id="tax-vendor-w9On"
            label={words.formW9On}
            value={values().w9On}
            {...maybeError(shown().w9On)}
            onChange={(value) => set("w9On", value)}
          />
        </Show>
      </div>
      <SelectField
        label={words.formPaidBy}
        items={PAID_BY_ITEMS}
        value={values().paidBy}
        onChange={(value) => set("paidBy", value as TaxVendorPaidBy)}
      />
      <TextArea
        id="tax-vendor-notes"
        label={words.formNotes}
        rows={2}
        maxLength={500}
        value={values().notes}
        onInput={(event) => set("notes", event.currentTarget.value)}
      />
    </div>
  );
  const filing = (
    <div class="rt-stack">
      <SelectField
        label={words.formClassification}
        items={CLASSIFICATION_ITEMS}
        value={values().classification === "" ? "none" : values().classification}
        onChange={(value) =>
          set("classification", value === "none" ? "" : (value as TaxVendorClassification))
        }
      />
      <TextField
        id="tax-vendor-legalName"
        label={words.formLegalName}
        hint={words.formLegalNameHint}
        maxLength={200}
        value={values().legalName ?? ""}
        onInput={(event) => set("legalName", event.currentTarget.value)}
      />
      <div class="rt-tax-formrow">
        <TextField
          id="tax-vendor-email"
          type="email"
          label={words.formEmail}
          maxLength={254}
          value={values().email ?? ""}
          {...maybeError(shown().email)}
          onInput={(event) => set("email", event.currentTarget.value)}
        />
        <SelectField
          label={words.formTinStatus}
          hint={words.formTinStatusHint}
          items={TIN_STATUS_ITEMS}
          value={values().tinStatus ?? "not_collected"}
          onChange={(value) => set("tinStatus", value as TaxVendorTinStatus)}
        />
      </div>
      <TextField
        id="tax-vendor-addressLine1"
        label={words.formAddressLine1}
        maxLength={200}
        value={values().addressLine1 ?? ""}
        onInput={(event) => set("addressLine1", event.currentTarget.value)}
      />
      <TextField
        id="tax-vendor-addressLine2"
        label={words.formAddressLine2}
        maxLength={200}
        value={values().addressLine2 ?? ""}
        onInput={(event) => set("addressLine2", event.currentTarget.value)}
      />
      <div class="rt-tax-formrow">
        <TextField
          id="tax-vendor-addressCity"
          label={words.formAddressCity}
          maxLength={120}
          value={values().addressCity ?? ""}
          onInput={(event) => set("addressCity", event.currentTarget.value)}
        />
        <TextField
          id="tax-vendor-addressState"
          label={words.formAddressState}
          maxLength={40}
          value={values().addressState ?? ""}
          onInput={(event) => set("addressState", event.currentTarget.value)}
        />
        <TextField
          id="tax-vendor-addressPostalCode"
          label={words.formAddressPostal}
          maxLength={20}
          value={values().addressPostalCode ?? ""}
          onInput={(event) => set("addressPostalCode", event.currentTarget.value)}
        />
      </div>
    </div>
  );
  // A feed, oldest first, as an entry's history is: a sentence for each saved version, when in grey under it.
  const historyList = (
    <section class="rt-tax-history" aria-label={words.formHistory}>
      <ol class="rt-entry-history-list">
        <For each={history()}>
          {(version, index) => (
            <li>
              <span class="rt-entry-history-what">{historySentences()[index()]}</span>
              <span class="rt-entry-history-when">{formatInstant(version.recordedAt)}</span>
            </li>
          )}
        </For>
      </ol>
    </section>
  );
  // The same three items each time, so a tab that appears (the history, once it is read) leaves the others
  // and what was typed in them where they are.
  const detailsTab: TabItem = { value: "details", label: words.formTabDetails, content: details };
  const filingTab: TabItem = { value: "filing", label: words.formTabFiling, content: filing };
  const historyTab: TabItem = { value: "history", label: words.formHistory, content: historyList };
  const tabs = createMemo<TabItem[]>(() =>
    history().length > 0 ? [detailsTab, filingTab, historyTab] : [detailsTab, filingTab],
  );
  return (
    <Dialog
      open={props.open}
      placement="end"
      class="rt-tax-vendorsheet"
      closeOnInteractOutside={!dirty()}
      onOpenChange={(open) => {
        if (!open && !props.saving) props.onClose();
      }}
      title={props.vendor ? words.formVendorEdit : words.formVendorNew}
      closeLabel={words.formDialogClose}
      footer={
        <>
          <Button
            variant="quiet"
            label={words.formCancel}
            disabled={props.saving ?? false}
            onClick={props.onClose}
          />
          <Button
            variant="primary"
            label={words.formSave}
            pending={props.saving ?? false}
            pendingLabel={words.formSaving}
            onClick={submit}
          />
        </>
      }
    >
      <form
        class="rt-tax-vendorform rt-stack"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        noValidate
      >
        <Show when={props.failure}>
          <Notice title={props.failure ?? ""} tone="error" role="alert" />
        </Show>
        <Show when={summary().length > 0}>
          <ErrorSummary errors={summary()} attempt={attempt()} />
        </Show>
        <Tabs
          label={words.formTabsLabel}
          items={tabs()}
          value={tab()}
          onChange={(value) => setTab(value as "details" | "filing" | "history")}
        />
      </form>
    </Dialog>
  );
}
