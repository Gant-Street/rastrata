import { createEffect, createMemo, createSignal, createUniqueId, on, Show } from "solid-js";
import { CheckField } from "../accounting-controls";
import { Button } from "../button";
import { ErrorSummary, type FormError } from "../error-summary";
import { Notice } from "../notice";
import { SelectField } from "../select-field";
import { stateChoices } from "./us-states";
import { TextArea, TextField } from "../text-field";
import {
  MAX_POLICIES_TOTAL,
  normalizePolicyLines,
  policiesFromText,
  policiesProblem,
  samePolicies,
} from "./policies";
import { cleanEntryText } from "./quick-entry";
import { businessWords as words } from "./words";

export type BusinessDateFormat = "medium" | "numeric" | "iso";
export type BusinessAcceptMode = "post" | "draft";
export type BusinessEntityType =
  | "sole_proprietorship"
  | "single_member_llc"
  | "multi_member_llc"
  | "s_corp"
  | "c_corp"
  | "partnership"
  | "nonprofit"
  | "other";

export interface BusinessEntityAddress {
  readonly line1?: string | undefined;
  readonly line2?: string | undefined;
  readonly city?: string | undefined;
  readonly state?: string | undefined;
  readonly postalCode?: string | undefined;
  readonly country?: string | undefined;
}

export interface BusinessEntityValues {
  readonly legalName?: string | null | undefined;
  readonly ein?: string | null | undefined;
  readonly entityType?: BusinessEntityType | null | undefined;
  readonly formationState?: string | null | undefined;
  readonly address?: BusinessEntityAddress | null | undefined;
  readonly contactEmail?: string | null | undefined;
}

/** What the two Settings forms edit between them: the business name and the optional legal details
 * (Business), and how the books read, what accepting a suggestion does and the standing accounting policies
 * (Accounting). They are one record in the book, so each form sends the whole of it and the page works out
 * what changed (`changesIn`). */
export interface BusinessValues {
  readonly name: string;
  readonly dateFormat: BusinessDateFormat;
  readonly showAccountNumbers: boolean;
  readonly acceptMode: BusinessAcceptMode;
  readonly entity?: BusinessEntityValues | undefined;
  readonly policies?: readonly string[] | undefined;
}

const MAX_NAME = 120;

const EIN_PATTERN = /^\d{2}-?\d{7}$/;
const STATE_PATTERN = /^[A-Za-z]{2}$/;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;

const ENTITY_TYPE_ITEMS: readonly { value: string; label: string }[] = [
  { value: "none", label: words.entityTypeNone },
  { value: "sole_proprietorship", label: words.entityTypes.sole_proprietorship },
  { value: "single_member_llc", label: words.entityTypes.single_member_llc },
  { value: "multi_member_llc", label: words.entityTypes.multi_member_llc },
  { value: "s_corp", label: words.entityTypes.s_corp },
  { value: "c_corp", label: words.entityTypes.c_corp },
  { value: "partnership", label: words.entityTypes.partnership },
  { value: "nonprofit", label: words.entityTypes.nonprofit },
  { value: "other", label: words.entityTypes.other },
];

export interface BusinessEntityAddressPatch {
  readonly line1?: string;
  readonly line2?: string;
  readonly city?: string;
  readonly state?: string;
  readonly postalCode?: string;
  readonly country?: string;
}

export interface BusinessEntityPatch {
  readonly legalName?: string | null;
  readonly ein?: string | null;
  readonly entityType?: BusinessEntityType | null;
  readonly formationState?: string | null;
  readonly address?: BusinessEntityAddressPatch | null;
  readonly contactEmail?: string | null;
}

export interface BusinessPatch {
  readonly name?: string;
  readonly dateFormat?: BusinessDateFormat;
  readonly showAccountNumbers?: boolean;
  readonly acceptMode?: BusinessAcceptMode;
  readonly entity?: BusinessEntityPatch;
  readonly policies?: readonly string[];
}

const trimOrNull = (value: string | null | undefined): string | null => {
  const cleaned = (value ?? "").trim();
  return cleaned === "" ? null : cleaned;
};

const normalizeEin = (value: string | null | undefined): string | null => {
  const cleaned = (value ?? "").trim();
  if (cleaned === "") return null;
  const digits = cleaned.replace(/-/g, "");
  return /^\d{9}$/.test(digits) ? `${digits.slice(0, 2)}-${digits.slice(2)}` : cleaned;
};

const normalizeState = (value: string | null | undefined): string | null => {
  const cleaned = (value ?? "").trim().toUpperCase();
  return cleaned === "" ? null : cleaned;
};

function normalizeAddress(
  address: BusinessEntityAddress | null | undefined,
): BusinessEntityAddressPatch | null {
  if (!address) return null;
  const line1 = (address.line1 ?? "").trim();
  const line2 = (address.line2 ?? "").trim();
  const city = (address.city ?? "").trim();
  const state = (address.state ?? "").trim().toUpperCase();
  const postalCode = (address.postalCode ?? "").trim();
  const country = (address.country ?? "").trim().toUpperCase();
  if (!line1 && !line2 && !city && !state && !postalCode && !country) return null;
  return {
    ...(line1 ? { line1 } : {}),
    ...(line2 ? { line2 } : {}),
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    ...(postalCode ? { postalCode } : {}),
    ...(country ? { country } : {}),
  };
}

function sameAddress(
  left: BusinessEntityAddressPatch | null,
  right: BusinessEntityAddressPatch | null,
): boolean {
  if (!left && !right) return true;
  if (!left || !right) return false;
  return (
    (left.line1 ?? "") === (right.line1 ?? "") &&
    (left.line2 ?? "") === (right.line2 ?? "") &&
    (left.city ?? "") === (right.city ?? "") &&
    (left.state ?? "") === (right.state ?? "") &&
    (left.postalCode ?? "") === (right.postalCode ?? "") &&
    (left.country ?? "") === (right.country ?? "")
  );
}

function entityDiff(
  saved: BusinessEntityValues | undefined,
  wanted: BusinessEntityValues | undefined,
): BusinessEntityPatch | undefined {
  if (saved === undefined && wanted === undefined) return undefined;
  const patch: {
    legalName?: string | null;
    ein?: string | null;
    entityType?: BusinessEntityType | null;
    formationState?: string | null;
    address?: BusinessEntityAddressPatch | null;
    contactEmail?: string | null;
  } = {};
  const nextLegal = trimOrNull(wanted?.legalName);
  if (nextLegal !== trimOrNull(saved?.legalName)) patch.legalName = nextLegal;
  const nextEin = normalizeEin(wanted?.ein);
  if (nextEin !== normalizeEin(saved?.ein)) patch.ein = nextEin;
  const nextType = wanted?.entityType ?? null;
  if (nextType !== (saved?.entityType ?? null)) patch.entityType = nextType;
  const nextState = normalizeState(wanted?.formationState);
  if (nextState !== normalizeState(saved?.formationState)) patch.formationState = nextState;
  const nextAddr = normalizeAddress(wanted?.address);
  if (!sameAddress(nextAddr, normalizeAddress(saved?.address))) patch.address = nextAddr;
  const nextEmail = trimOrNull(wanted?.contactEmail);
  if (nextEmail !== trimOrNull(saved?.contactEmail)) patch.contactEmail = nextEmail;
  return Object.keys(patch).length > 0 ? patch : undefined;
}

/** What differs between what the book has and what the form holds, ready to send: only the names of
 * what changed. A name that differs only in spacing is not a change. */
export function changesIn(saved: BusinessValues, wanted: BusinessValues): BusinessPatch {
  const name = cleanEntryText(wanted.name, MAX_NAME);
  const entity = entityDiff(saved.entity, wanted.entity);
  const policiesChanged = !samePolicies(saved.policies, wanted.policies);
  return {
    ...(name !== cleanEntryText(saved.name, MAX_NAME) ? { name } : {}),
    ...(wanted.dateFormat !== saved.dateFormat ? { dateFormat: wanted.dateFormat } : {}),
    ...(wanted.showAccountNumbers !== saved.showAccountNumbers
      ? { showAccountNumbers: wanted.showAccountNumbers }
      : {}),
    ...(wanted.acceptMode !== saved.acceptMode ? { acceptMode: wanted.acceptMode } : {}),
    ...(entity !== undefined ? { entity } : {}),
    ...(policiesChanged ? { policies: normalizePolicyLines(wanted.policies) } : {}),
  };
}

/** What a Settings form is told about the save it asked for. */
interface SaveProps {
  saved: BusinessValues;
  pending?: boolean | undefined;
  /** What happened last, read out politely: "Saved." */
  message?: string | undefined;
  /** A refusal in words. */
  error?: string | undefined;
  /** The refusal was about the business name: said under the field, which takes the focus. */
  nameError?: string | undefined;
  /** An earlier save whose reply was lost: resume it, never save again. */
  uncertain?: boolean | undefined;
  onResume?: (() => void) | undefined;
  onSave: (values: BusinessValues) => void;
}

/** A refusal, or a save whose reply was lost, said above the cards of either form. */
function SaveNotices(
  props: Pick<SaveProps, "error" | "uncertain" | "onResume"> & { fieldLevel?: boolean },
) {
  return (
    <>
      <Show when={props.error && !props.uncertain}>
        {/* Said once. A refusal about one field is said under that field, so the notice has only its title. */}
        <Notice title={words.failed} tone="error" role="alert">
          <Show when={!props.fieldLevel}>{props.error}</Show>
        </Notice>
      </Show>
      <Show when={props.uncertain}>
        <Notice title={words.uncertain} tone="review" role="status">
          <Button
            type="button"
            label={words.resume}
            variant="secondary"
            size="sm"
            onClick={() => props.onResume?.()}
          />
        </Notice>
      </Show>
    </>
  );
}

/**
 * Settings, Business: who the business is, as one card with one Save. The name comes first (the only thing
 * a business must have), then the legal details an export or a year-end packet prints, all of them optional.
 * It is the page QuickBooks calls Company and Xero calls Organisation details.
 */
export function BusinessProfileForm(props: SaveProps) {
  const uid = createUniqueId();
  const legalTitleId = `${uid}-legal`;
  const nameId = `${uid}-name`;
  const einId = `${uid}-ein`;
  const stateId = `${uid}-formation-state`;
  const emailId = `${uid}-contact-email`;

  const [name, setName] = createSignal(props.saved.name);
  const [legalName, setLegalName] = createSignal(props.saved.entity?.legalName ?? "");
  const [ein, setEin] = createSignal(props.saved.entity?.ein ?? "");
  const [entityType, setEntityType] = createSignal<BusinessEntityType | "">(
    props.saved.entity?.entityType ?? "",
  );
  const [formationState, setFormationState] = createSignal(
    props.saved.entity?.formationState ?? "",
  );
  const [contactEmail, setContactEmail] = createSignal(props.saved.entity?.contactEmail ?? "");
  const [addressLine1, setAddressLine1] = createSignal(props.saved.entity?.address?.line1 ?? "");
  const [addressLine2, setAddressLine2] = createSignal(props.saved.entity?.address?.line2 ?? "");
  const [addressCity, setAddressCity] = createSignal(props.saved.entity?.address?.city ?? "");
  const [addressState, setAddressState] = createSignal(props.saved.entity?.address?.state ?? "");
  const [addressPostal, setAddressPostal] = createSignal(
    props.saved.entity?.address?.postalCode ?? "",
  );

  const [attempt, setAttempt] = createSignal(0);
  const [problem, setProblem] = createSignal<string | undefined>(undefined);

  // A refusal about the name is said under it, and the cursor goes there. One reason needs no list of what to
  // fix above the form: the list is for the form's own checks, which can find several.
  const [refused, setRefused] = createSignal(false);
  createEffect(
    on(
      () => props.nameError,
      (reason) => {
        if (!reason) return;
        setProblem(reason);
        setRefused(true);
        queueMicrotask(() => document.getElementById(nameId)?.focus());
      },
    ),
  );
  const [einError, setEinError] = createSignal<string | undefined>(undefined);
  const [stateError, setStateError] = createSignal<string | undefined>(undefined);
  const [emailError, setEmailError] = createSignal<string | undefined>(undefined);

  // What the book holds replaces what the form shows when it changes there (a save, or another person's).
  createEffect(
    on(
      () => props.saved,
      (saved, prev) => {
        if (!prev || saved.name !== prev.name) {
          setName(saved.name);
          setProblem(undefined);
        }
        if (!prev || entityDiff(prev.entity, saved.entity) !== undefined) {
          setLegalName(saved.entity?.legalName ?? "");
          setEin(saved.entity?.ein ?? "");
          setEntityType(saved.entity?.entityType ?? "");
          setFormationState(saved.entity?.formationState ?? "");
          setContactEmail(saved.entity?.contactEmail ?? "");
          setAddressLine1(saved.entity?.address?.line1 ?? "");
          setAddressLine2(saved.entity?.address?.line2 ?? "");
          setAddressCity(saved.entity?.address?.city ?? "");
          setAddressState(saved.entity?.address?.state ?? "");
          setAddressPostal(saved.entity?.address?.postalCode ?? "");
          setEinError(undefined);
          setStateError(undefined);
          setEmailError(undefined);
        }
      },
      { defer: true },
    ),
  );

  const wantedEntity = (): BusinessEntityValues => ({
    legalName: trimOrNull(legalName()),
    ein: normalizeEin(ein()),
    entityType: entityType() === "" ? null : (entityType() as BusinessEntityType),
    formationState: normalizeState(formationState()),
    contactEmail: trimOrNull(contactEmail()),
    address: normalizeAddress({
      line1: addressLine1(),
      line2: addressLine2(),
      city: addressCity(),
      state: addressState(),
      postalCode: addressPostal(),
    }),
  });

  const changed = createMemo(() => {
    const patch = changesIn(props.saved, {
      ...props.saved,
      name: name(),
      entity: wantedEntity(),
    });
    return patch.name !== undefined || patch.entity !== undefined;
  });

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (props.pending) return;
    setRefused(false);
    const clean = cleanEntryText(name(), MAX_NAME);
    const nextNameProblem = clean.length < 2 ? words.nameRequired : undefined;
    const rawEin = ein().trim();
    const nextEinProblem =
      rawEin !== "" && !EIN_PATTERN.test(rawEin) ? words.entityEinBad : undefined;
    const rawState = formationState().trim();
    const nextStateProblem =
      rawState !== "" && !STATE_PATTERN.test(rawState) ? words.entityStateBad : undefined;
    const rawEmail = contactEmail().trim();
    const nextEmailProblem =
      rawEmail !== "" && !EMAIL_PATTERN.test(rawEmail) ? words.entityEmailBad : undefined;
    setProblem(nextNameProblem);
    setEinError(nextEinProblem);
    setStateError(nextStateProblem);
    setEmailError(nextEmailProblem);
    if (nextNameProblem || nextEinProblem || nextStateProblem || nextEmailProblem) {
      setAttempt((count) => count + 1);
      return;
    }
    if (!changed()) return;
    props.onSave({ ...props.saved, name: clean, entity: wantedEntity() });
  };

  const errors = (): FormError[] =>
    [
      problem() ? { id: nameId, message: problem() as string } : null,
      einError() ? { id: einId, message: einError() as string } : null,
      stateError() ? { id: stateId, message: stateError() as string } : null,
      emailError() ? { id: emailId, message: emailError() as string } : null,
    ].filter((item): item is FormError => item !== null);

  return (
    <div class="rt-business-form">
      <SaveNotices
        error={props.error}
        uncertain={props.uncertain}
        onResume={props.onResume}
        fieldLevel={props.nameError !== undefined}
      />
      <form class="rt-settings-block" onSubmit={submit} novalidate aria-label={words.profileLabel}>
        <Show when={errors().length > 0 && !refused()}>
          <ErrorSummary errors={errors()} title={words.fixFirst} attempt={attempt()} />
        </Show>
        <div class="rt-stack rt-business-card-fields--wide">
          <TextField
            id={nameId}
            label={words.nameLabel}
            autocomplete="organization"
            maxLength={MAX_NAME}
            required
            disabled={props.pending ?? false}
            value={name()}
            onInput={(event) => {
              setName(event.currentTarget.value);
              setProblem(undefined);
            }}
            {...(problem() ? { error: problem() as string } : {})}
          />
        </div>
        <fieldset class="rt-settings-part" aria-labelledby={legalTitleId}>
          <div class="rt-settings-head rt-settings-head--stacked">
            <h2 id={legalTitleId} class="rt-settings-label">
              {words.entitySummary}
            </h2>
            <p class="rt-settings-sub">{words.entitySubtitle}</p>
          </div>
          <div class="rt-stack rt-business-entity rt-business-card-fields--wide">
            <TextField
              label={words.entityLegalNameLabel}
              hint={words.entityLegalNameHint}
              maxLength={200}
              disabled={props.pending ?? false}
              value={legalName()}
              onInput={(event) => setLegalName(event.currentTarget.value)}
            />
            <div class="rt-business-entity-row">
              <SelectField
                label={words.entityTypeLabel}
                items={ENTITY_TYPE_ITEMS}
                value={entityType() === "" ? "none" : entityType()}
                onChange={(value) =>
                  setEntityType(value === "none" ? "" : (value as BusinessEntityType))
                }
                disabled={props.pending ?? false}
              />
              <TextField
                id={einId}
                label={words.entityEinLabel}
                hint={words.entityEinHint}
                maxLength={10}
                inputMode="numeric"
                disabled={props.pending ?? false}
                value={ein()}
                onInput={(event) => {
                  setEin(event.currentTarget.value);
                  setEinError(undefined);
                }}
                {...(einError() ? { error: einError() as string } : {})}
              />
            </div>
            <div class="rt-business-entity-row">
              {/* A state is chosen from the list by its name, so "Delaware", "de" or a typo cannot go in; the
                  two-letter code is what is kept. */}
              <SelectField
                id={stateId}
                label={words.entityStateLabel}
                disabled={props.pending ?? false}
                value={formationState()}
                items={stateChoices(
                  props.saved.entity?.formationState ?? "",
                  words.entityStateNone,
                )}
                onChange={(value) => {
                  setFormationState(value);
                  setStateError(undefined);
                }}
                {...(stateError() ? { error: stateError() as string } : {})}
              />
              <TextField
                id={emailId}
                type="email"
                label={words.entityEmailLabel}
                maxLength={254}
                disabled={props.pending ?? false}
                value={contactEmail()}
                onInput={(event) => {
                  setContactEmail(event.currentTarget.value);
                  setEmailError(undefined);
                }}
                {...(emailError() ? { error: emailError() as string } : {})}
              />
            </div>
            <div class="rt-business-entity-street">
              <TextField
                label={words.entityAddressLine1Label}
                maxLength={200}
                disabled={props.pending ?? false}
                value={addressLine1()}
                onInput={(event) => setAddressLine1(event.currentTarget.value)}
              />
              <TextField
                label={words.entityAddressLine2Label}
                maxLength={200}
                disabled={props.pending ?? false}
                value={addressLine2()}
                onInput={(event) => setAddressLine2(event.currentTarget.value)}
              />
            </div>
            <div class="rt-business-entity-addr">
              <TextField
                label={words.entityAddressCityLabel}
                maxLength={120}
                disabled={props.pending ?? false}
                value={addressCity()}
                onInput={(event) => setAddressCity(event.currentTarget.value)}
              />
              <SelectField
                label={words.entityAddressStateLabel}
                disabled={props.pending ?? false}
                value={addressState()}
                items={stateChoices(
                  props.saved.entity?.address?.state ?? "",
                  words.entityStateNone,
                )}
                onChange={setAddressState}
              />
              <TextField
                label={words.entityAddressPostalLabel}
                maxLength={20}
                disabled={props.pending ?? false}
                value={addressPostal()}
                onInput={(event) => setAddressPostal(event.currentTarget.value)}
              />
            </div>
          </div>
        </fieldset>
        <div class="rt-settings-foot">
          <div class="rt-settings-foot-meta">
            <Show when={props.message}>
              <p class="rt-business-status" role="status">
                {props.message}
              </p>
            </Show>
          </div>
          <div class="rt-settings-foot-actions">
            <Button
              type="submit"
              label={words.save}
              pendingLabel={words.saving}
              pending={Boolean(props.pending)}
              disabled={!changed() && !props.pending}
            />
          </div>
        </div>
      </form>
    </div>
  );
}

/**
 * Settings, Accounting: how the books read and what accepting a suggestion does, and under them the standing
 * policies an agent and an accountant work to. One card with one Save, as on Business: a page of Settings has
 * one way to save (GitHub's Primer: "There should only be one save button on a page"; Shopify's admin: one
 * save bar for the page). It is where QuickBooks keeps its date format and account numbers (Advanced).
 */
export function AccountingSettingsForm(
  props: SaveProps & {
    /** An example date for each format, rendered by the formatter. */
    dateExamples?: Partial<Record<BusinessDateFormat, string>> | undefined;
  },
) {
  const uid = createUniqueId();
  const preferencesTitleId = `${uid}-preferences`;
  const policiesTitleId = `${uid}-policies-title`;
  const policiesId = `${uid}-policies`;

  const [dateFormat, setDateFormat] = createSignal<BusinessDateFormat>(props.saved.dateFormat);
  const [accountNumbers, setAccountNumbers] = createSignal(props.saved.showAccountNumbers);
  const [acceptMode, setAcceptMode] = createSignal<BusinessAcceptMode>(props.saved.acceptMode);
  const [policiesText, setPoliciesText] = createSignal((props.saved.policies ?? []).join("\n"));

  const [attempt, setAttempt] = createSignal(0);
  const [policiesError, setPoliciesError] = createSignal<string | undefined>(undefined);

  // What the book holds replaces what the form shows when it changes there (a save, or another person's);
  // a part that did not change there keeps what is typed in it.
  createEffect(
    on(
      () => props.saved,
      (saved, prev) => {
        if (
          !prev ||
          saved.dateFormat !== prev.dateFormat ||
          saved.showAccountNumbers !== prev.showAccountNumbers ||
          saved.acceptMode !== prev.acceptMode
        ) {
          setDateFormat(saved.dateFormat);
          setAccountNumbers(saved.showAccountNumbers);
          setAcceptMode(saved.acceptMode);
        }
        if (!prev || !samePolicies(prev.policies, saved.policies)) {
          setPoliciesText((saved.policies ?? []).join("\n"));
          setPoliciesError(undefined);
        }
      },
      { defer: true },
    ),
  );

  const wanted = (): BusinessValues => ({
    ...props.saved,
    dateFormat: dateFormat(),
    showAccountNumbers: accountNumbers(),
    acceptMode: acceptMode(),
    policies: policiesFromText(policiesText()),
  });

  const changed = createMemo(() => Object.keys(changesIn(props.saved, wanted())).length > 0);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (props.pending) return;
    const nextPoliciesProblem = policiesProblem(policiesText());
    setPoliciesError(nextPoliciesProblem);
    if (nextPoliciesProblem) {
      setAttempt((count) => count + 1);
      return;
    }
    if (!changed()) return;
    props.onSave(wanted());
  };

  const items = (): { value: BusinessDateFormat; label: string }[] =>
    (["medium", "numeric", "iso"] as const).map((value) => {
      const example = props.dateExamples?.[value];
      return {
        value,
        label: example ? `${words.dateOptions[value]} (${example})` : words.dateOptions[value],
      };
    });

  const errors = (): FormError[] =>
    policiesError() ? [{ id: policiesId, message: policiesError() as string }] : [];

  return (
    <div class="rt-business-form">
      <SaveNotices error={props.error} uncertain={props.uncertain} onResume={props.onResume} />
      <form
        class="rt-settings-block"
        onSubmit={submit}
        novalidate
        aria-labelledby={preferencesTitleId}
      >
        <div class="rt-settings-head">
          <h2 id={preferencesTitleId} class="rt-settings-label">
            {words.preferencesSummary}
          </h2>
        </div>
        <Show when={errors().length > 0}>
          <ErrorSummary errors={errors()} title={words.fixFirst} attempt={attempt()} />
        </Show>
        <div class="rt-stack rt-business-card-fields">
          <SelectField
            label={words.dateLabel}
            items={items()}
            value={dateFormat()}
            onChange={(value) => setDateFormat(value as BusinessDateFormat)}
            disabled={props.pending ?? false}
          />
          <CheckField
            label={words.accountNumbersLabel}
            checked={accountNumbers()}
            onChange={setAccountNumbers}
            disabled={props.pending ?? false}
          />
          <SelectField
            label={words.acceptLabel}
            items={[
              { value: "post", label: words.acceptOptions.post },
              { value: "draft", label: words.acceptOptions.draft },
            ]}
            value={acceptMode()}
            onChange={(value) => setAcceptMode(value as BusinessAcceptMode)}
            disabled={props.pending ?? false}
          />
        </div>
        <fieldset class="rt-settings-part" aria-labelledby={policiesTitleId}>
          <div class="rt-settings-head rt-settings-head--stacked">
            <h2 id={policiesTitleId} class="rt-settings-label">
              {words.policiesSummary}
            </h2>
            <p class="rt-settings-sub">{words.policiesSubtitle}</p>
          </div>
          <div class="rt-business-policies rt-business-card-fields--wide">
            <TextArea
              id={policiesId}
              label={words.policiesLabel}
              hint={words.policiesHint}
              rows={4}
              maxLength={MAX_POLICIES_TOTAL}
              disabled={props.pending ?? false}
              value={policiesText()}
              onInput={(event) => {
                setPoliciesText(event.currentTarget.value);
                setPoliciesError(undefined);
              }}
              {...(policiesError() ? { error: policiesError() as string } : {})}
            />
          </div>
        </fieldset>
        <div class="rt-settings-foot">
          <div class="rt-settings-foot-meta">
            <Show when={props.message}>
              <p class="rt-business-status" role="status">
                {props.message}
              </p>
            </Show>
          </div>
          <div class="rt-settings-foot-actions">
            <Button
              type="submit"
              label={words.save}
              pendingLabel={words.saving}
              pending={Boolean(props.pending)}
              disabled={!changed() && !props.pending}
            />
          </div>
        </div>
      </form>
    </div>
  );
}
