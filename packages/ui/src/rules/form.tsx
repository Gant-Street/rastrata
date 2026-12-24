import { createSignal, createUniqueId, For, Show, type JSX } from "solid-js";
import { CheckField } from "../accounting-controls";
import { Button } from "../button";
import { ErrorSummary, type FormError } from "../error-summary";
import { UiLink } from "../kit/link";
import { TextArea, TextField } from "../text-field";
import { RuleAction } from "./action";
import { RuleConditions } from "./conditions";
import { fieldId, setScopeAccount } from "./draft";
import type { RuleDraft, RuleOption, RuleSplitPreview } from "./types";
import { words } from "./words";
import { PageHeader } from "../page-header";

type Errors = Readonly<Record<string, string>>;

function Scope(props: {
  draft: RuleDraft;
  onChange: (next: RuleDraft) => void;
  accounts: readonly RuleOption[];
  errors: Errors;
  disabled?: boolean | undefined;
}) {
  const headingId = createUniqueId();
  const some = () => props.draft.scope === "some";
  return (
    <section class="rt-rules-section" aria-labelledby={headingId}>
      <h2 id={headingId}>{words.scopeTitle}</h2>
      <CheckField
        label={words.scopeSome}
        checked={some()}
        disabled={props.disabled ?? false}
        onChange={(on) =>
          props.onChange({
            ...props.draft,
            scope: on ? "some" : "all",
            accountIds: on ? props.draft.accountIds : [],
          })
        }
      />
      <Show when={some()}>
        <fieldset
          class="rt-rules-scope"
          id={fieldId("accountIds")}
          tabindex="-1"
          aria-describedby={props.errors.accountIds ? `${fieldId("accountIds")}-error` : undefined}
        >
          <legend>{words.scopeChoose}</legend>
          <Show when={props.errors.accountIds}>
            {(message) => (
              <p class="rt-error" id={`${fieldId("accountIds")}-error`}>
                {message()}
              </p>
            )}
          </Show>
          <Show
            when={props.accounts.length > 0}
            fallback={<p class="rt-hint">{words.scopeNone}</p>}
          >
            <For each={props.accounts}>
              {(account) => (
                <CheckField
                  label={account.label}
                  checked={props.draft.accountIds.includes(account.value)}
                  disabled={props.disabled ?? false}
                  onChange={(on) => props.onChange(setScopeAccount(props.draft, account.value, on))}
                />
              )}
            </For>
          </Show>
        </fieldset>
      </Show>
    </section>
  );
}

/** The rule editor: a name, the conditions, the accounts it applies to, what it suggests, and a
 * place beside it (`aside`) for the live check of what the rule would do to the lines already
 * there. It is controlled: the draft and its problems come in, changes go out, and nothing here
 * talks to the service. A failed save lists every problem in a summary that takes focus and links
 * to the control each is about; every answer that was valid stays where it was typed. */
export function RuleForm(props: {
  mode: "new" | "edit";
  /** The page's title where it is not "New rule" or "Edit rule": a deleted rule is titled by its name. */
  title?: string | undefined;
  draft: RuleDraft;
  onChange: (next: RuleDraft) => void;
  /** Problems by where they sit in the rule ("conditions[0].value", "action.accountId"). */
  errors: Errors;
  /** The same problems as a list for the summary, and which attempt to save they belong to. */
  summary: readonly FormError[];
  attempt: number;
  /** Accounts a line can be booked to, grouped by kind. */
  accounts: readonly RuleOption[];
  transferAccounts: readonly RuleOption[];
  /** The accounts bank lines are on: where a rule can be limited, and what the "account" test
   * chooses from. */
  lineAccounts: readonly RuleOption[];
  /** Allowed source providers for the "source" condition dropdown. */
  providers?: readonly string[] | undefined;
  split: {
    amount: string;
    onAmount: (value: string) => void;
    preview: RuleSplitPreview | null;
    /** What the percentages still leave ("10"), or how far over they go ("-5"), while no part takes the rest. */
    left?: string | undefined;
  };
  narrationExample?: string | undefined;
  /** Notices that belong above the form: started from an Inbox line, a lost reply, a conflict. */
  banner?: JSX.Element;
  /** The live check of the rule. */
  aside?: JSX.Element;
  /** What the live check found, in one line ("Catches 14 transactions…"). Where the check sits below the form
   * (a phone), it is said under the conditions with a way down to it. */
  catches?: string | undefined;
  /** Beside the title: the way back to the list, so no state of the editor (a retired rule that cannot be
   * saved included) is a dead end. */
  headerActions?: JSX.Element;
  saving?: boolean | undefined;
  /** Nothing can be edited: the rule was retired, or a request is still unresolved. */
  locked?: boolean | undefined;
  cancelHref: string;
  onSubmit: () => void;
  onDelete?: (() => void) | undefined;
}) {
  const titleId = createUniqueId();
  const asideId = `${titleId}-check`;
  const busy = () => (props.saving ?? false) || (props.locked ?? false);
  /** The note waits behind its button until there is one, or the person asks for it. */
  const [noting, setNoting] = createSignal(false);
  return (
    <form
      class="rt-rules-form"
      novalidate
      aria-labelledby={titleId}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy()) props.onSubmit();
      }}
    >
      <PageHeader
        titleId={titleId}
        title={props.title ?? (props.mode === "new" ? words.editorNewTitle : words.editorEditTitle)}
        actions={props.headerActions}
      />
      {props.banner}
      <Show when={props.summary.length > 0}>
        <ErrorSummary errors={props.summary} attempt={props.attempt} title={words.summaryTitle} />
      </Show>
      <div class="rt-rules-editor">
        {/* What the rule does comes first, in the order a person thinks it: when, then what, where. Its name
            comes last, filled in from what it does on a new rule, so nobody has to invent one first. */}
        <div class="rt-rules-editor-main">
          <RuleConditions
            draft={props.draft}
            onChange={props.onChange}
            lineAccounts={props.lineAccounts}
            providers={props.providers}
            errors={props.errors}
            disabled={busy()}
          />
          <Show when={props.aside && props.catches}>
            {/* Not a live region: the check below already announces what it found. */}
            <p class="rt-rules-catches">
              <span>{props.catches}</span>{" "}
              <Button
                variant="quiet"
                size="sm"
                label={words.seeMatches}
                onClick={() => {
                  const check = document.getElementById(asideId);
                  check?.scrollIntoView({ block: "start" });
                  check?.focus({ preventScroll: true });
                }}
              />
            </p>
          </Show>
          <RuleAction
            draft={props.draft}
            onChange={props.onChange}
            accounts={props.accounts}
            transferAccounts={props.transferAccounts}
            errors={props.errors}
            disabled={busy()}
            split={props.split}
            narrationExample={props.narrationExample}
          />
          <Scope
            draft={props.draft}
            onChange={props.onChange}
            accounts={props.lineAccounts}
            errors={props.errors}
            disabled={busy()}
          />
          <section class="rt-rules-section" aria-label={words.nameTitle}>
            <TextField
              id={fieldId("name")}
              label={words.name}
              required
              maxlength={120}
              autocomplete="off"
              {...(props.mode === "new" ? { hint: words.nameHint } : {})}
              value={props.draft.name}
              disabled={busy()}
              {...(props.errors.name ? { error: props.errors.name } : {})}
              onInput={(event) =>
                props.onChange({ ...props.draft, name: event.currentTarget.value })
              }
            />
            <Show
              when={noting() || props.draft.note !== "" || props.errors.note}
              fallback={
                <div>
                  <Button
                    variant="quiet"
                    size="sm"
                    label={words.addNote}
                    disabled={busy()}
                    onClick={() => {
                      setNoting(true);
                      queueMicrotask(() => document.getElementById(fieldId("note"))?.focus());
                    }}
                  />
                </div>
              }
            >
              <TextArea
                id={fieldId("note")}
                label={words.note}
                maxlength={500}
                value={props.draft.note}
                disabled={busy()}
                {...(props.errors.note ? { error: props.errors.note } : {})}
                onInput={(event) =>
                  props.onChange({ ...props.draft, note: event.currentTarget.value })
                }
              />
            </Show>
            {/* A new rule starts on; the switch is for a rule that exists. */}
            <Show when={props.mode === "edit"}>
              <CheckField
                label={words.enabled}
                checked={props.draft.enabled}
                disabled={busy()}
                onChange={(enabled) => props.onChange({ ...props.draft, enabled })}
              />
            </Show>
          </section>
        </div>
        <Show when={props.aside}>
          <aside
            id={asideId}
            tabindex="-1"
            class="rt-rules-editor-aside"
            aria-label={words.previewTitle}
          >
            {props.aside}
          </aside>
        </Show>
      </div>
      {/* A rule that cannot be changed (a deleted one) has nothing to save: no bar, and the way back to the list
          is beside the title. */}
      <Show when={!props.locked}>
        <div class="rt-rules-actions">
          <Button
            type="submit"
            label={props.mode === "new" ? words.create : words.save}
            pending={props.saving ?? false}
            pendingLabel={words.saving}
            disabled={props.locked ?? false}
          />
          <UiLink class="rt-button" data-variant="secondary" data-size="md" href={props.cancelHref}>
            {words.cancel}
          </UiLink>
          <Show when={props.onDelete}>
            <Button
              variant="danger"
              label={words.deleteRule}
              disabled={busy()}
              onClick={() => props.onDelete?.()}
            />
          </Show>
        </div>
      </Show>
    </form>
  );
}
