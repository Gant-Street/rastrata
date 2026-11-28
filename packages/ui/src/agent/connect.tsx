import { RadioGroup } from "@ark-ui/solid/radio-group";
import { createUniqueId, For, type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { FieldError } from "../field";
import { CopyButton } from "./copy";
import { askFor } from "./text";
import type { AgentChoice, AgentChoiceId } from "./types";
import { words } from "./words";

/**
 * Connecting an agent, in one calm ledger block: pick the access level, then copy or generate the one
 * command to run in the agent's folder. Hairline-separated choices follow the ledger language ("no box
 * around a list"), with a quiet prompt suggestion underneath.
 */
export function AgentConnect(props: {
  choices: readonly AgentChoice[];
  choice: AgentChoiceId;
  onChoice: (choice: AgentChoiceId) => void;
  /** The command to run, when there is one to show. It holds a code that works once, never a credential. */
  command: string | null;
  /** Asks for the command. Absent where the command is always there. */
  onGetCommand?: (() => void) | undefined;
  pending?: boolean | undefined;
  /** Why the command could not be made, in words. */
  problem?: string | undefined;
  /** Says under the command that its code works once, for ten minutes. */
  once?: boolean | undefined;
  /** The code that was showing ran out before it was used. */
  ranOut?: boolean | undefined;
  /** The name of the agent that has just connected with the command that was showing. */
  connected?: string | undefined;
  /** Where the command line is installed from, where that page is published. */
  installHref?: string | undefined;
  /** Anything the page must say before the command can be asked for (a sign-in that is too old). */
  children?: JSX.Element;
}): JSX.Element {
  const problemId = createUniqueId();
  return (
    <section class="rt-agent-block" aria-label={words.choiceTitle}>
      <RadioGroup.Root
        class="rt-agent-choices"
        value={props.choice}
        disabled={props.pending ?? false}
        onValueChange={(detail) => {
          if (detail.value !== null && detail.value !== props.choice)
            props.onChoice(detail.value as AgentChoiceId);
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
                  <Show when={words.choices[choice.id].detail}>
                    {(detail) => <span class="rt-agent-choice-detail">{detail()}</span>}
                  </Show>
                </RadioGroup.ItemText>
                <RadioGroup.ItemHiddenInput />
              </RadioGroup.Item>
            )}
          </For>
        </div>
      </RadioGroup.Root>

      <div class="rt-agent-connect-band">
        <h2 class="rt-agent-label">{words.commandTitle}</h2>
        {props.children}
        <Show
          when={props.command}
          fallback={
            <Show when={props.onGetCommand}>
              {(get) => (
                <>
                  <Show when={props.connected}>
                    {(name) => (
                      <p class="rt-agent-connected-now" role="status">
                        <bdi>{words.nowConnected(name())}</bdi>
                      </p>
                    )}
                  </Show>
                  <Show when={props.ranOut && !props.connected}>
                    <p class="rt-hint" role="status">
                      {words.codeRanOut}
                    </p>
                  </Show>
                  <Show when={props.problem}>
                    {(problem) => (
                      <div role="alert">
                        <FieldError id={problemId}>{problem()}</FieldError>
                      </div>
                    )}
                  </Show>
                  <div class="rt-agent-get">
                    <Button
                      type="button"
                      variant={props.connected ? "secondary" : "primary"}
                      label={props.connected ? words.another : words.getCommand}
                      pending={props.pending ?? false}
                      pendingLabel={words.gettingCommand}
                      onClick={() => get()()}
                    />
                    <Show when={!props.connected && props.installHref}>
                      {(href) => (
                        <a
                          {...buttonAttrs({ variant: "quiet", size: "sm" })}
                          href={href()}
                          target="_blank"
                          rel="noopener"
                        >
                          {words.install}
                        </a>
                      )}
                    </Show>
                  </div>
                </>
              )}
            </Show>
          }
        >
          {(command) => (
            <>
              <div class="rt-agent-command-row">
                <code class="rt-agent-code" tabindex="0">
                  {command()}
                </code>
                <CopyButton text={command()} size="md" />
              </div>
              <Show when={props.once || props.installHref}>
                <div class="rt-agent-command-meta">
                  <Show when={props.once}>
                    <p class="rt-hint">{words.codeOnce}</p>
                  </Show>
                  <Show when={props.installHref}>
                    {(href) => (
                      <a
                        {...buttonAttrs({ variant: "quiet", size: "sm" })}
                        href={href()}
                        target="_blank"
                        rel="noopener"
                      >
                        {words.install}
                      </a>
                    )}
                  </Show>
                </div>
              </Show>
            </>
          )}
        </Show>
        <p class="rt-agent-ask">{words.askHint(askFor(props.choice))}</p>
      </div>
    </section>
  );
}
