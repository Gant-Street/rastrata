import { createSignal, createUniqueId, For, Show } from "solid-js";
import { SelectField } from "../select-field";
import { Button } from "../button";
import { ErrorSummary, type FormError } from "../error-summary";
import { Notice } from "../notice";
import {
  STRIPE_ROLE_ORDER,
  type StripeAccountOption,
  type StripeRoleKey,
  type StripeRoleView,
  type StripeSettingsErrors,
  type StripeSettingsValues,
} from "./types";
import { roleLabels, words } from "./words";

const KINDS: Readonly<Record<StripeRoleKey, readonly string[]>> = {
  "payouts.in-transit": ["asset"],
  "revenue.sales": ["income"],
  "tax.sales": ["liability"],
  refunds: ["income", "expense"],
  chargebacks: ["expense", "income"],
  "stripe.fees": ["expense"],
  "stripe.adjustments": ["expense", "income"],
  "stripe.balance": ["asset"],
};

/** Chart account mapping for Stripe's roles. Shown only when a custom chart is missing a required
 * account role (otherwise every role resolves automatically from the chart's role keys, time zone
 * comes from Stripe, sales tax splits automatically when reported, and internal sync/match windows
 * stay at their defaults). */
export function StripeSettingsForm(props: {
  accounts: readonly StripeAccountOption[];
  initial: StripeSettingsValues;
  /** The account each role uses today and why, as the service resolved it. */
  roles?: readonly StripeRoleView[];
  errors?: StripeSettingsErrors;
  pending?: boolean;
  saved?: boolean;
  /** Kept for caller compatibility; start date is now edited from the Change start date dialog. */
  startLocked?: boolean;
  onSubmit: (values: StripeSettingsValues) => void;
}) {
  const uid = createUniqueId();
  const id = (name: string): string => `${uid}-${name}`;
  const [mapping, setMapping] = createSignal<Partial<Record<StripeRoleKey, string>>>({
    ...props.initial.mapping,
  });
  const [attempt, setAttempt] = createSignal(0);
  const shown = (): StripeSettingsErrors => ({
    ...(props.errors ?? {}),
    mapping: { ...(props.errors?.mapping ?? {}) },
  });
  const view = (role: StripeRoleKey): StripeRoleView | undefined =>
    props.roles?.find((r) => r.role === role);
  const labelOf = (accountId: string | null): string | null =>
    accountId === null ? null : (props.accounts.find((a) => a.value === accountId)?.label ?? null);
  const needed = (role: StripeRoleKey): boolean =>
    (view(role)?.required ?? role !== "stripe.adjustments") &&
    (role !== "tax.sales" || props.initial.salesTax === "stripe");

  const list = (): FormError[] => {
    const errors = shown();
    return STRIPE_ROLE_ORDER.flatMap((role) =>
      errors.mapping?.[role] ? [{ id: id(role), message: errors.mapping[role] as string }] : [],
    );
  };

  const optionsFor = (role: StripeRoleKey) =>
    props.accounts.filter(
      (account) =>
        KINDS[role].includes(account.kind) &&
        (!account.closed || mapping()[role] === account.value),
    );

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (props.pending) return;
    if (list().length > 0) setAttempt((value) => value + 1);
    const chosen = Object.fromEntries(
      STRIPE_ROLE_ORDER.flatMap((role) => (mapping()[role] ? [[role, mapping()[role]]] : [])),
    ) as Partial<Record<StripeRoleKey, string>>;
    props.onSubmit({
      mapping: chosen,
      syncFrom: props.initial.syncFrom,
      timeZone: props.initial.timeZone,
      salesTax: props.initial.salesTax,
      overlapDays: props.initial.overlapDays,
      matchWindowDays: props.initial.matchWindowDays,
    });
  };

  const problemOf = (role: StripeRoleKey): string | null => {
    if (mapping()[role]) return null;
    const current = view(role);
    if (!current || current.state === "chosen" || current.state === "tagged" || !needed(role))
      return null;
    return current.problem ?? words.roleState(current.state, "");
  };

  const chartChoice = (role: StripeRoleKey): string => {
    const current = view(role);
    return current?.state === "tagged"
      ? words.fromChart(labelOf(current.accountId) ?? current.code ?? "")
      : words.noAccount;
  };

  return (
    <form class="rt-stripe-settings" onSubmit={submit} noValidate aria-label={words.rolesTitle}>
      <Show when={list().length > 0}>
        <ErrorSummary errors={list()} title={words.errorsTitle} attempt={attempt()} />
      </Show>
      <Show when={shown().form}>
        <Notice title={words.saveFailed} tone="error" role="alert">
          {shown().form}
        </Notice>
      </Show>
      <div class="rt-stripe-roles">
        <For each={STRIPE_ROLE_ORDER}>
          {(role) => (
            <div class="rt-stripe-role" data-role={role}>
              <SelectField
                id={id(role)}
                label={roleLabels[role]}
                aside={
                  <Show when={!needed(role)}>
                    <span class="rt-stripe-tag">{words.optional}</span>
                  </Show>
                }
                error={shown().mapping?.[role]}
                describedBy={`${id(role)}-status`}
                value={mapping()[role] ?? ""}
                items={[{ value: "", label: chartChoice(role) }, ...optionsFor(role)]}
                onChange={(value) =>
                  setMapping((current) => ({ ...current, [role]: value || undefined }))
                }
              />
              <p class="rt-stripe-role-status" id={`${id(role)}-status`}>
                <Show when={problemOf(role)}>
                  {(problem) => (
                    <>
                      <span class="rt-cell" data-tone="attention" aria-hidden="true" />
                      <bdi>{problem()}</bdi>
                    </>
                  )}
                </Show>
              </p>
            </div>
          )}
        </For>
      </div>
      <div class="rt-stripe-actions">
        <Button
          type="submit"
          label={words.save}
          pendingLabel={words.saving}
          pending={props.pending ?? false}
        />
        <Show when={props.saved}>
          <p role="status" class="rt-stripe-saved">
            {words.saved}
          </p>
        </Show>
      </div>
    </form>
  );
}
