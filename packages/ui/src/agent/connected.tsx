import { createUniqueId, For, type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { UiLink } from "../kit/link";
import { Notice } from "../notice";
import { PageSkeleton } from "../skeleton";
import { ToneMarker } from "../kit/tone-marker";
import {
  accessDetail,
  accessName,
  endsUnused,
  expiresSoon,
  expiresText,
  lastUsedText,
} from "./text";
import type { AgentConnectedRow } from "./types";
import { words } from "./words";

/** The id of a row's Disconnect button, so that focus can go back to it when its dialog is dismissed. */
export const agentDisconnectId = (id: string): string => `agent-disconnect-${id}`;

/** The id of a row's Remove button, so that focus can be put back near it. */
export const agentRemoveId = (id: string): string => `agent-remove-${id}`;

/**
 * Connected agents table (GitHub / Stripe / Linear / Midday convention): Agent, Access, Last used and Expires,
 * with Disconnect. An agent whose access ran out is not connected, so it is listed under Ended, with Remove.
 * On a phone each agent is its name with its button at the right and one grey line under the name for the rest,
 * without horizontal scroll. Omitted when empty (no empty section).
 */
export function AgentConnectedList(props: {
  rows: readonly AgentConnectedRow[];
  loading?: boolean | undefined;
  failed?: boolean | undefined;
  onRetry?: (() => void) | undefined;
  /** The agent being disconnected; its button is busy. */
  disconnecting?: string | undefined;
  onDisconnect: (row: AgentConnectedRow) => void;
  /** Take an ended agent off the list. Without it, ended agents are listed with no button. */
  onRemove?: ((row: AgentConnectedRow) => void) | undefined;
  /** The ended agent being removed; its button is busy. */
  removing?: string | undefined;
  /** The name of an ended agent that could not be removed. */
  removeFailed?: string | undefined;
  /** Where the changes agents made are listed, for someone who may read them. */
  changesHref?: string | undefined;
  /** The clock, for a story or a test that fixes it. */
  now?: Date | undefined;
}): JSX.Element {
  const titleId = createUniqueId();
  const endedId = createUniqueId();
  const now = () => props.now ?? new Date();
  const active = () => props.rows.filter((row) => row.status === "active");
  const ended = () => props.rows.filter((row) => row.status !== "active");
  const visible = () => Boolean(props.failed || props.loading || props.rows.length > 0);

  const nameCell = (row: AgentConnectedRow) => (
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
          {/* On a phone the access, when it was last used and when it ends are one grey line under the name, in
              place of their columns. Only a date that is days away has the attention mark. */}
          <span class="rt-agent-phone-line">
            {accessName(row.permissions)}
            <Show when={accessDetail(row.permissions)}>{(detail) => ` (${detail()})`}</Show>
            {words.separator}
            <span class="rt-agent-phone-part">
              {row.lastUsedAt ? words.usedAgo(lastUsedText(row, now())) : words.neverUsed}
            </span>
            {words.separator}
            <span class="rt-agent-phone-part">
              <Show when={expiresSoon(row, now())}>
                <ToneMarker tone="attention" />{" "}
              </Show>
              {row.status !== "active"
                ? words.endedOn(expiresText(row, now()))
                : endsUnused(row, now())
                  ? words.expiresUnusedLine
                  : words.expiresOn(expiresText(row, now()))}
            </span>
          </span>
        </span>
      </span>
    </td>
  );
  const accessCell = (row: AgentConnectedRow) => (
    <td class="rt-agent-cell-access">
      {accessName(row.permissions)}
      <Show when={accessDetail(row.permissions)}>
        {(detail) => <span class="rt-agent-access-detail">{detail()}</span>}
      </Show>
    </td>
  );
  const usedCell = (row: AgentConnectedRow) => (
    <td class="rt-agent-cell-used" data-heading={words.colLastUsed}>
      {lastUsedText(row, now())}
    </td>
  );
  const head = (dateColumn: string, action: string) => (
    <thead>
      <tr>
        <th scope="col">{words.colAgent}</th>
        <th scope="col">{words.colAccess}</th>
        <th scope="col">{words.colLastUsed}</th>
        <th scope="col">{dateColumn}</th>
        <th scope="col" class="rt-agent-col-action">
          <span class="rt-sr-only">{action}</span>
        </th>
      </tr>
    </thead>
  );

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

        <Show when={active().length > 0}>
          <table class="rt-agent-table" data-facts="">
            {head(words.colExpires, words.disconnect)}
            <tbody>
              <For each={active()}>
                {(row) => (
                  <tr class="rt-agent-connected-row" data-status={row.status}>
                    {nameCell(row)}
                    {accessCell(row)}
                    {usedCell(row)}
                    <td class="rt-agent-cell-expires" data-heading={words.colExpires}>
                      <Show when={expiresSoon(row, now())} fallback={expiresText(row, now())}>
                        <span class="rt-agent-soon">
                          <ToneMarker tone="attention" />
                          {expiresText(row, now())}
                        </span>
                      </Show>
                    </td>
                    <td class="rt-agent-cell-action">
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
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>

        <Show when={ended().length > 0}>
          <div class="rt-agent-ended">
            <h3 id={endedId} class="rt-agent-label">
              {words.endedTitle}
            </h3>
            <Show when={props.removeFailed}>
              {(name) => <Notice title={words.removeFailed(name())} tone="error" role="alert" />}
            </Show>
            <table class="rt-agent-table" data-facts="" aria-labelledby={endedId}>
              {head(words.colEnded, words.remove)}
              <tbody>
                <For each={ended()}>
                  {(row) => (
                    <tr class="rt-agent-connected-row" data-status={row.status}>
                      {nameCell(row)}
                      {accessCell(row)}
                      {usedCell(row)}
                      <td class="rt-agent-cell-expires" data-heading={words.colEnded}>
                        {expiresText(row, now())}
                      </td>
                      <td class="rt-agent-cell-action">
                        <Show when={props.onRemove}>
                          {(remove) => (
                            <Button
                              id={agentRemoveId(row.id)}
                              label={words.remove}
                              aria-label={words.removeFor(row.name)}
                              variant="quiet"
                              size="sm"
                              pending={props.removing === row.id}
                              pendingLabel={words.removing}
                              onClick={() => remove()(row)}
                            />
                          )}
                        </Show>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </section>
    </Show>
  );
}
