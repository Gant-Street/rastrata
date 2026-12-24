import { Checkbox } from "@ark-ui/solid/checkbox";
import { RadioGroup } from "@ark-ui/solid/radio-group";
import { createMemo, createSignal, createUniqueId, For, type JSX, Show } from "solid-js";
import { Logo } from "../brand/logo";
import { Button } from "../button";
import { FieldError } from "../field";
import { Check } from "../icons";
import { SelectField } from "../select-field";
import { TextField } from "../text-field";
import {
  DEFAULT_QUICK_BOOK_CHOICES,
  QuickBookDefaults,
  quickBookSummary,
  type QuickBookChoices,
} from "./book-defaults";
import type { AgentChoice, AgentChoiceId } from "./types";
import { words } from "./words";

export interface OAuthConsentWorkspace {
  readonly id: string;
  readonly name: string;
}

export interface OAuthConsentProps {
  /** Verified application name from its Client ID Metadata Document (e.g., "Claude"). */
  readonly clientName: string;
  /** Verified HTTPS host of the client metadata document (e.g., "claude.ai"). */
  readonly clientHost: string;
  /** Ready workspaces the signed-in person may connect. */
  readonly workspaces: readonly OAuthConsentWorkspace[];
  /** One connection may cover several of them: they are ticked, and not picked from a list. */
  readonly several?: boolean | undefined;
  /** The workspaces chosen: one, unless `several`. */
  readonly workspaceIds: readonly string[];
  readonly onWorkspaces: (workspaceIds: readonly string[]) => void;
  /** The access modes the person may give in every workspace chosen. */
  readonly choices: readonly AgentChoice[];
  /** Currently selected access mode. */
  readonly choice: AgentChoiceId;
  readonly onChoice: (choice: AgentChoiceId) => void;
  /** A connector stays connected while it is used; without this the key ends in 90 days (the command line's). */
  readonly renews?: boolean | undefined;
  /** Signed-in email address shown in the bottom ledger rule. */
  readonly userEmail: string;
  /** True while submitting approval. */
  readonly pending?: boolean | undefined;
  /** Inline error message if approval failed. */
  readonly error?: string | undefined;
  /** Optional ref callback for the heading so focus moves to it on step entry. */
  readonly heading?: ((el: HTMLHeadingElement) => void) | undefined;
  readonly onApprove: () => void;
  readonly onDeny: () => void;
  /** Called when the user has zero businesses yet and creates one inline without leaving OAuth. */
  readonly onCreateBusiness?:
    | ((name: string, referralSource: string | undefined, choices: QuickBookChoices) => void)
    | undefined;
  /** Fallback when the user has zero businesses and inline creation is not wired. */
  readonly onOpenApp?: (() => void) | undefined;
}

/**
 * OAuth 2.1 consent screen for the remote MCP connector (`https://app.rastrata.com/mcp`).
 * Uses Rastrata's Elevated Swiss Ledger card, Ark UI RadioGroup + SelectField, and the exact
 * same access modes as Settings -> Agents.
 */
export function OAuthConsent(props: OAuthConsentProps): JSX.Element {
  const errorId = createUniqueId();
  const businessId = createUniqueId();
  const businessesId = createUniqueId();
  const [defaultsOpen, setDefaultsOpen] = createSignal(false);
  const [bookChoices, setBookChoices] = createSignal<QuickBookChoices>(DEFAULT_QUICK_BOOK_CHOICES);
  const currentWorkspace = createMemo(
    () =>
      props.workspaces.find((ws) => props.workspaceIds.includes(ws.id)) ??
      props.workspaces[0] ??
      null,
  );
  const workspaceItems = createMemo(() =>
    props.workspaces.map((ws) => ({ label: ws.name, value: ws.id })),
  );
  /** The chosen ones after a box is ticked or cleared, in the order the list has them. */
  const withTick = (id: string, ticked: boolean) =>
    props.workspaces
      .map((ws) => ws.id)
      .filter((each) => (each === id ? ticked : props.workspaceIds.includes(each)));
  const creatingInline = () => !currentWorkspace() && props.onCreateBusiness !== undefined;

  return (
    <div class="rt-oauth-consent">
      <div class="rt-oauth-top">
        <Logo class="gate-logo" height={17} />
        <span class="rt-oauth-origin">{props.clientHost}</span>
      </div>

      <div class="rt-oauth-head">
        <h1 ref={props.heading} tabindex="-1">
          {words.oauthTitle(props.clientName)}
        </h1>
        <p class="rt-oauth-subtitle">
          {creatingInline()
            ? words.oauthCreateSubtitle(props.clientName)
            : words.oauthSubtitle(props.clientName)}
        </p>
      </div>

      <Show
        when={currentWorkspace()}
        fallback={
          <Show
            when={props.onCreateBusiness}
            fallback={
              <div class="rt-oauth-empty">
                <p class="rt-oauth-subtitle">{words.oauthNoBusiness}</p>
                <div class="rt-oauth-actions">
                  <Show when={props.onOpenApp}>
                    {(open) => (
                      <Button
                        type="button"
                        variant="primary"
                        label={words.oauthOpenApp}
                        onClick={() => open()()}
                      />
                    )}
                  </Show>
                  <Button
                    type="button"
                    variant="secondary"
                    label={words.oauthCancel}
                    onClick={() => props.onDeny()}
                  />
                </div>
              </div>
            }
          >
            {(createBusiness) => (
              <form
                class="rt-oauth-empty"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const name = String(form.get("name") ?? "");
                  const referralSource = String(form.get("referralSource") ?? "").trim();
                  createBusiness()(name, referralSource || undefined, bookChoices());
                }}
              >
                <TextField
                  label={words.oauthBusinessName}
                  name="name"
                  autocomplete="organization"
                  maxlength={120}
                  aria-required="true"
                  disabled={props.pending ?? false}
                />
                <div class="rt-book-defaults">
                  <div class="rt-book-defaults-row">
                    <span class="rt-book-defaults-summary">{quickBookSummary(bookChoices())}</span>
                    <Button
                      type="button"
                      variant="quiet"
                      size="sm"
                      label={defaultsOpen() ? words.oauthDefaultsDone : words.oauthDefaultsChange}
                      aria-expanded={defaultsOpen()}
                      disabled={props.pending ?? false}
                      onClick={() => setDefaultsOpen((open) => !open)}
                    />
                  </div>
                  <Show when={defaultsOpen()}>
                    <QuickBookDefaults
                      value={bookChoices()}
                      onChange={setBookChoices}
                      disabled={props.pending ?? false}
                    />
                  </Show>
                </div>
                <TextField
                  label={words.oauthReferralLabel}
                  hint={words.oauthReferralHint}
                  name="referralSource"
                  placeholder={words.oauthReferralPlaceholder}
                  maxlength={160}
                  disabled={props.pending ?? false}
                />
                <Show when={props.error}>
                  {(message) => (
                    <div role="alert">
                      <FieldError id={errorId}>{message()}</FieldError>
                    </div>
                  )}
                </Show>
                <div class="rt-oauth-actions">
                  <Button
                    type="submit"
                    variant="primary"
                    label={words.oauthAddBusiness}
                    pendingLabel={words.oauthCreatingBusiness}
                    pending={props.pending ?? false}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    label={words.oauthCancel}
                    disabled={props.pending ?? false}
                    onClick={() => props.onDeny()}
                  />
                </div>
              </form>
            )}
          </Show>
        }
      >
        {(ws) => (
          <>
            <Show
              when={props.workspaces.length > 1}
              fallback={
                <div class="rt-oauth-meta-row">
                  <span class="rt-agent-label">{words.oauthBusiness}</span>
                  <span class="rt-oauth-business-name">
                    <bdi>{ws().name}</bdi>
                  </span>
                </div>
              }
            >
              <Show
                when={props.several}
                fallback={
                  <div class="rt-oauth-field">
                    <SelectField
                      id={businessId}
                      label={words.oauthBusiness}
                      items={workspaceItems()}
                      value={ws().id}
                      disabled={props.pending ?? false}
                      onChange={(value) => {
                        if (value) props.onWorkspaces([value]);
                      }}
                    />
                  </div>
                }
              >
                {/* biome-ignore lint/a11y/useSemanticElements: a fieldset's legend cannot be laid out as the label above the access levels is. */}
                <div class="rt-agent-choices" role="group" aria-labelledby={businessesId}>
                  <span id={businessesId} class="rt-agent-label">
                    {words.oauthBusinesses}
                  </span>
                  <div class="rt-agent-choice-list rt-oauth-businesses">
                    <For each={props.workspaces}>
                      {(workspace) => (
                        <Checkbox.Root
                          class="rt-choice rt-oauth-business"
                          checked={props.workspaceIds.includes(workspace.id)}
                          disabled={props.pending ?? false}
                          onCheckedChange={(detail) =>
                            props.onWorkspaces(withTick(workspace.id, detail.checked === true))
                          }
                        >
                          <Checkbox.HiddenInput />
                          <Checkbox.Control>
                            <Checkbox.Indicator>
                              <Check aria-hidden="true" width={12} height={12} />
                            </Checkbox.Indicator>
                          </Checkbox.Control>
                          <Checkbox.Label class="rt-oauth-business-label">
                            <bdi>{workspace.name}</bdi>
                          </Checkbox.Label>
                        </Checkbox.Root>
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </Show>

            <RadioGroup.Root
              class="rt-agent-choices"
              value={props.choice}
              disabled={props.pending ?? false}
              onValueChange={(detail) => {
                if (detail.value !== null && detail.value !== props.choice) {
                  props.onChoice(detail.value as AgentChoiceId);
                }
              }}
            >
              <RadioGroup.Label class="rt-agent-label">{words.choiceTitle}</RadioGroup.Label>
              <div class="rt-agent-choice-list">
                <For each={props.choices}>
                  {(choice) => (
                    <RadioGroup.Item class="rt-agent-choice" value={choice.id}>
                      <RadioGroup.ItemControl class="rt-agent-choice-mark" />
                      <RadioGroup.ItemText class="rt-agent-choice-text">
                        <span class="rt-agent-choice-title">{words.choices[choice.id].label}</span>
                        <span class="rt-agent-choice-detail">
                          {words.choices[choice.id].detail}
                        </span>
                      </RadioGroup.ItemText>
                      <RadioGroup.ItemHiddenInput />
                    </RadioGroup.Item>
                  )}
                </For>
              </div>
            </RadioGroup.Root>

            <Show when={props.error}>
              {(message) => (
                <div role="alert">
                  <FieldError id={errorId}>{message()}</FieldError>
                </div>
              )}
            </Show>

            <div class="rt-oauth-actions">
              <Button
                type="button"
                variant="primary"
                label={words.oauthAllow(props.clientName)}
                pendingLabel={words.oauthAllowing}
                pending={props.pending ?? false}
                onClick={() => props.onApprove()}
              />
              <Button
                type="button"
                variant="secondary"
                label={words.oauthCancel}
                disabled={props.pending ?? false}
                onClick={() => props.onDeny()}
              />
            </div>
          </>
        )}
      </Show>

      <p class="rt-oauth-foot">
        <span>
          {words.oauthSignedInAs} <strong>{props.userEmail}</strong>
        </span>
        <Show when={currentWorkspace()}>
          <span>{props.renews ? words.oauthRenews : words.oauthExpiry}</span>
        </Show>
      </p>
    </div>
  );
}
