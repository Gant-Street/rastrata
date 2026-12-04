import { RadioGroup } from "@ark-ui/solid/radio-group";
import { createMemo, createUniqueId, For, type JSX, Show } from "solid-js";
import { Logo } from "../brand/logo";
import { Button } from "../button";
import { FieldError } from "../field";
import { SelectField } from "../select-field";
import type { AgentChoice, AgentChoiceId } from "./types";
import { words } from "./words";

export interface OAuthConsentWorkspace {
  readonly id: string;
  readonly name: string;
  readonly choices: readonly AgentChoice[];
}

export interface OAuthConsentProps {
  /** Verified application name from its Client ID Metadata Document (e.g., "Claude"). */
  readonly clientName: string;
  /** Verified HTTPS host of the client metadata document (e.g., "claude.ai"). */
  readonly clientHost: string;
  /** Ready workspaces the signed-in person may connect. */
  readonly workspaces: readonly OAuthConsentWorkspace[];
  /** Currently selected workspace ID. */
  readonly workspaceId: string;
  readonly onWorkspace: (workspaceId: string) => void;
  /** Currently selected access mode for that workspace. */
  readonly choice: AgentChoiceId;
  readonly onChoice: (choice: AgentChoiceId) => void;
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
  /** Called when the user has zero businesses yet and chooses to open Rastrata. */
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
  const currentWorkspace = createMemo(
    () => props.workspaces.find((ws) => ws.id === props.workspaceId) ?? props.workspaces[0] ?? null,
  );
  const workspaceItems = createMemo(() =>
    props.workspaces.map((ws) => ({ label: ws.name, value: ws.id })),
  );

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
        <p class="rt-oauth-subtitle">{words.oauthSubtitle(props.clientName)}</p>
      </div>

      <Show
        when={currentWorkspace()}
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
              <div class="rt-oauth-field">
                <SelectField
                  id={businessId}
                  label={words.oauthBusiness}
                  items={workspaceItems()}
                  value={ws().id}
                  disabled={props.pending ?? false}
                  onChange={(value) => {
                    if (value) props.onWorkspace(value);
                  }}
                />
              </div>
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
                <For each={ws().choices}>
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
        <span>{words.oauthExpiry}</span>
      </p>
    </div>
  );
}
