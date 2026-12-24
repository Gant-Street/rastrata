import { Index, Show } from "solid-js";
import { Button } from "../button";
import { formatDate, formatInstant } from "../format";
import { Status } from "../notice";
import { settingsWords } from "./words";

/** One invitation that nobody has accepted yet, as the Members page lists it. */
export interface PendingInvitationRow {
  readonly id: string;
  readonly email: string;
  /** The role in the page's words ("Accountant"). */
  readonly role: string;
  /** When the link stops working. */
  readonly expiresAt: string;
  /** The link has stopped working: the row says Expired, and Resend sends a new one. */
  readonly expired: boolean;
  /** The person looking may send it again or take it back (an owner any invitation; an administrator an
   * accountant's or a member's). Without it the row has no buttons. */
  readonly canManage: boolean;
}

/** What the last Resend of an invitation did, said on its row. */
export type InvitationResent =
  | { readonly sent: true }
  | { readonly sent: false; readonly reason: string };

export interface PendingInvitationsProps {
  readonly invitations: readonly PendingInvitationRow[];
  /** What the last Resend did, by invitation id. */
  readonly resent?: Readonly<Record<string, InvitationResent>> | undefined;
  /** The invitation being sent again: its button says so. */
  readonly resending?: string | null | undefined;
  /** Something on the page is being saved: every button waits. */
  readonly busy?: boolean | undefined;
  readonly onResend: (id: string) => unknown;
  readonly onRevoke: (id: string) => unknown;
}

/**
 * Settings, Members: the invitations nobody has accepted yet (Linear, Vercel and GitHub list them under the people,
 * with Resend and Revoke on each). Resend sends the same invitation again with a new link and a new date, and says
 * on the row what happened. An invitation whose link ran out stays listed as Expired, so it can be sent again.
 * Omitted when there is none (no empty section).
 */
export function PendingInvitations(props: PendingInvitationsProps) {
  const w = settingsWords.members;
  return (
    <Show when={props.invitations.length > 0}>
      <section class="rt-settings-block" aria-labelledby="members-waiting">
        <div class="rt-settings-head">
          <h2 id="members-waiting" class="rt-settings-label">
            {w.waiting}
          </h2>
        </div>
        <table class="rt-settings-table rt-settings-invitations" aria-label={w.waitingCaption}>
          <thead>
            <tr>
              <th scope="col">{w.colEmail}</th>
              <th scope="col">{w.colRole}</th>
              <th scope="col">{w.colExpires}</th>
              <th scope="col" class="rt-settings-col-action">
                <span class="rt-sr-only">{w.colActions}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <Index each={props.invitations}>
              {(invitation) => {
                const said = () => props.resent?.[invitation().id];
                return (
                  <tr>
                    <td class="rt-settings-cell-primary">
                      <span class="rt-settings-lead">
                        <span class="rt-settings-mark" aria-hidden="true">
                          {invitation().email.trim().charAt(0).toUpperCase() || "I"}
                        </span>
                        <bdi class="rt-settings-lead-name">{invitation().email}</bdi>
                      </span>
                      {/* On a phone the role and the date are one grey line under the address, in place of their
                          columns. */}
                      <span class="rt-settings-invite-sub">
                        {invitation().role}
                        {w.separator}
                        {invitation().expired
                          ? w.expiredLower
                          : w.expiresOn(formatDate(invitation().expiresAt))}
                      </span>
                      {/* Always in the row, so that what Resend did is read out when it is said. */}
                      <span
                        class="rt-settings-row-note"
                        role="status"
                        data-said={said() ? "" : undefined}
                      >
                        <Show when={said()} keyed>
                          {(outcome) =>
                            outcome.sent ? (
                              <>
                                <span aria-hidden="true">{w.sentAgain}</span>
                                <span class="rt-sr-only">
                                  {w.sentAgainSaid(invitation().email)}
                                </span>
                              </>
                            ) : (
                              <Status tone="problem">{outcome.reason}</Status>
                            )
                          }
                        </Show>
                      </span>
                    </td>
                    <td class="rt-settings-cell-secondary">{invitation().role}</td>
                    <td class="rt-settings-cell-meta">
                      <Show
                        when={invitation().expired}
                        fallback={formatInstant(invitation().expiresAt)}
                      >
                        <Status tone="calm">{w.expired}</Status>
                      </Show>
                    </td>
                    <td class="rt-settings-cell-action rt-settings-cell-actions">
                      <Show when={invitation().canManage}>
                        <span class="rt-settings-actions">
                          <Button
                            variant="secondary"
                            size="sm"
                            label={w.resend}
                            aria-label={w.resendNamed(invitation().email)}
                            pending={props.resending === invitation().id}
                            pendingLabel={w.resending}
                            disabled={props.busy === true && props.resending !== invitation().id}
                            onClick={() => void props.onResend(invitation().id)}
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            label={w.revoke}
                            aria-label={w.revokeNamed(invitation().email)}
                            disabled={props.busy === true}
                            onClick={() => void props.onRevoke(invitation().id)}
                          />
                        </span>
                      </Show>
                    </td>
                  </tr>
                );
              }}
            </Index>
          </tbody>
        </table>
      </section>
    </Show>
  );
}
