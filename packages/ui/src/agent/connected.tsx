import { createUniqueId, For, type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { UiLink } from "../kit/link";
import { Notice } from "../notice";
import { PageSkeleton } from "../skeleton";
import { accessName, lastUsedText } from "./text";
import type { AgentConnectedRow } from "./types";
import { words } from "./words";

/** The id of a row's Disconnect button, so that focus can go back to it when its dialog is dismissed. */
export const agentDisconnectId = (id: string): string => `agent-disconnect-${id}`;

/**
 * Connected agents table (GitHub / Stripe / Linear / Midday convention):
 * tabular columns for Agent, Access, Last used, and Disconnect. On narrow screens each row stacks
 * cleanly without horizontal scroll. Omitted when empty (no empty section).
 */
export function AgentConnectedList(props: {
  rows: readonly AgentConnectedRow[];
  loading?: boolean | undefined;
  failed?: boolean | undefined;
  onRetry?: (() => void) | undefined;
  /** The agent being disconnected; its button is busy. */
  disconnecting?: string | undefined;
  onDisconnect: (row: AgentConnectedRow) => void;
  /** Where the changes agents made are listed, for someone who may read them. */
  changesHref?: string | undefined;
  /** The clock, for a story or a test that fixes it. */
  now?: Date | undefined;
}): JSX.Element {
  const titleId = createUniqueId();
  const now = () => props.now ?? new Date();
  const visible = () => Boolean(props.failed || props.loading || props.rows.length > 0);
  return (
    <Show when={visible()}>
      <section class="rt-agent-connected" aria-labelledby={titleId}>
        <div class="rt-agent-card-head">
          <h2 id={titleId} class="rt-agent-label">
            {words.connectedTitle}
          </h2>
          <Show when={props.changesHref && props.rows.length > 0}>
            <UiLink
              href={props.changesHref as string}
              {...buttonAttrs({ variant: "quiet", size: "sm" })}
            >
              {words.changes}
            </UiLink>
          </Show>
        </div>

        <Show when={props.failed}>
          <Notice title={words.connectedFailed} tone="error" role="alert">
            <Show when={props.onRetry}>
              <Button
                label={words.retry}
                variant="secondary"
                size="sm"
                onClick={() => props.onRetry?.()}
              />
            </Show>
          </Notice>
        </Show>

        <Show when={props.loading && props.rows.length === 0 && !props.failed}>
          <PageSkeleton shape="table" label={words.connectedLoading} />
        </Show>

        <Show when={props.rows.length > 0}>
          <table class="rt-agent-table" data-facts="">
            <thead>
              <tr>
                <th scope="col">{words.colAgent}</th>
                <th scope="col">{words.colAccess}</th>
                <th scope="col">{words.colLastUsed}</th>
                <th scope="col" class="rt-agent-col-action">
                  <span class="rt-sr-only">{words.disconnect}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={props.rows}>
                {(row) => (
                  <tr class="rt-agent-connected-row" data-status={row.status}>
                    <td class="rt-agent-cell-name">
                      <span class="rt-agent-connected-lead">
                        <span class="rt-agent-mark" aria-hidden="true">
                          {row.name.trim().charAt(0).toUpperCase() || "A"}
                        </span>
                        <span class="rt-agent-connected-text">
                          <bdi class="rt-agent-connected-name">{row.name}</bdi>
                          <Show when={row.owner}>
                            {(owner) => (
                              <span class="rt-agent-connected-owner">
                                <bdi>{owner()}</bdi>
                              </span>
                            )}
                          </Show>
                        </span>
                      </span>
                    </td>
                    <td class="rt-agent-cell-access">{accessName(row.permissions)}</td>
                    <td class="rt-agent-cell-used">{lastUsedText(row, now())}</td>
                    <td class="rt-agent-cell-action">
                      <Show when={row.status === "active"}>
                        <Button
                          id={agentDisconnectId(row.id)}
                          label={words.disconnect}
                          aria-label={words.disconnectFor(row.name)}
                          variant="secondary"
                          size="sm"
                          pending={props.disconnecting === row.id}
                          pendingLabel={words.disconnecting}
                          onClick={() => props.onDisconnect(row)}
                        />
                      </Show>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </section>
    </Show>
  );
}
