import { createUniqueId, For, type JSX } from "solid-js";
import { Button } from "../button";
import { CopyButton } from "./copy";
import { words } from "./words";

/**
 * Claude or ChatGPT: the connector address to copy, then the steps in each. Named for the tools a person uses,
 * not for the protocol; Claude Code's own term ("HTTP MCP server") stays inside its step.
 */
export function AgentMcpCard(props: {
  /** Public HTTPS MCP endpoint URL (e.g. `https://app.rastrata.com/mcp`). */
  readonly url: string;
}): JSX.Element {
  const titleId = createUniqueId();
  const addressId = createUniqueId();
  return (
    <section class="rt-agent-block rt-agent-mcp" aria-labelledby={titleId}>
      <h2 id={titleId} class="rt-agent-label">
        {words.mcpTitle}
      </h2>

      <div class="rt-agent-address">
        <span id={addressId} class="rt-label">
          {words.mcpAddress}
        </span>
        <div class="rt-agent-command-row">
          {/* biome-ignore lint/a11y/useSemanticElements: the address is one line of text that scrolls on a phone, not a set of fields; a fieldset would say the wrong thing, and the group only names it when it takes focus */}
          <code class="rt-agent-url" tabindex="0" role="group" aria-labelledby={addressId}>
            {props.url}
          </code>
          <CopyButton text={props.url} label={words.copyCommand} size="md" />
        </div>
      </div>

      <ol class="rt-agent-mcp-steps">
        <For each={words.mcpSteps}>
          {(step, index) => (
            <li class="rt-agent-mcp-step">
              <span class="rt-agent-step-num" aria-hidden="true">
                {index() + 1}
              </span>
              <span>{step}</span>
            </li>
          )}
        </For>
      </ol>
    </section>
  );
}

/**
 * Claude Code, Codex or another terminal agent: what it is for, in one sentence, and the button that opens
 * the access choice and its one-time command.
 */
export function AgentTerminalCard(props: {
  readonly onConnect: () => void;
  readonly disabled?: boolean | undefined;
}): JSX.Element {
  const titleId = createUniqueId();
  return (
    <section class="rt-agent-block rt-agent-terminal" aria-labelledby={titleId}>
      <h2 id={titleId} class="rt-agent-label">
        {words.terminalTitle}
      </h2>
      <p class="rt-agent-terminal-body">{words.terminalBody}</p>
      <div>
        <Button
          type="button"
          variant="secondary"
          label={words.connectCli}
          disabled={props.disabled ?? false}
          onClick={() => props.onConnect()}
        />
      </div>
    </section>
  );
}
