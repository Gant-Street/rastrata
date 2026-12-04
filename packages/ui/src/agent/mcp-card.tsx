import { createUniqueId, For, type JSX } from "solid-js";
import { CopyButton } from "./copy";
import { words } from "./words";

/**
 * Remote MCP server setup card (Midday / Mercury / Linear convention):
 * one copyable HTTPS endpoint URL + concise 3-step setup instructions.
 */
export function AgentMcpCard(props: {
  /** Public HTTPS MCP endpoint URL (e.g. `https://app.rastrata.com/mcp`). */
  readonly url: string;
}): JSX.Element {
  const titleId = createUniqueId();
  return (
    <section class="rt-agent-block rt-agent-mcp" aria-labelledby={titleId}>
      <div class="rt-agent-card-head">
        <h2 id={titleId} class="rt-agent-label">
          {words.mcpTitle}
        </h2>
        <span class="rt-agent-clients">{words.mcpClients}</span>
      </div>

      <div class="rt-agent-command-row">
        <code class="rt-agent-url" tabindex="0">
          {props.url}
        </code>
        <CopyButton text={props.url} label={words.copyCommand} size="md" />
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
