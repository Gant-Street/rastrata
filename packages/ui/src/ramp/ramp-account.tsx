import { createEffect, createSignal, type JSX, on, Show } from "solid-js";
import { RowMenu } from "../accounting/row-menu";
import { Button } from "../button";
import { UiLink } from "../kit/link";
import { SelectField } from "../select-field";
import { type RampAccountOption, rampCardChoices, rampSuggestion, rampWords } from "./choices";

export interface RampAccountProps {
  /** Connected Ramp business legal name (falls back to "Ramp"). */
  readonly businessName?: string | null | undefined;
  /** Subtle status label only for non-normal state: "Test mode" or "Disconnected". */
  readonly note?: string | undefined;
  /** Earliest transaction date imported (`YYYY-MM-DD`). */
  readonly startOn?: string | null | undefined;
  /** Plain dateline ("Updated today at 2:15 PM", or "Syncing now…"). */
  readonly dateline?: string | null | undefined;
  /** What needs the owner besides choosing the card account (reconnect, a failed sync): orange rule and cell. */
  readonly attention?: string | null | undefined;
  /** Currently bound chart liability account ID, if any. */
  readonly ledgerAccountId?: string | null | undefined;
  /** Where the bound account's transactions are listed in the books. */
  readonly ledgerHref?: string | undefined;
  /** The card accounts in the books Ramp's cards can go into (accounts the chart marks as cards). */
  readonly accountOptions: readonly RampAccountOption[];
  /** The name of the new card account the picker offers ("Ramp card"); no new account is offered without it. */
  readonly newAccountName?: string | undefined;
  /** The answer chosen already while no account is bound; `rampSuggestion` when absent, "" for the owner's choice. */
  readonly suggested?: string | undefined;
  /** Whether the viewer may choose the card account. */
  readonly canConfigure: boolean;
  readonly saving?: boolean | undefined;
  readonly saveError?: string | null | undefined;
  /** Save the card account: a chart account's id, or `RAMP_NEW_ACCOUNT` to make "Ramp card". */
  readonly onSaveAccount?: ((ledgerAccountId: string) => void) | undefined;
  /** How many charges wait for review, and where they are listed. */
  readonly review?: { readonly count: number; readonly href: string } | null | undefined;
  /** How a link is drawn (the application's router), with the attributes it carries. */
  readonly renderLink?:
    | ((href: string, children: JSX.Element, attrs: { readonly class?: string }) => JSX.Element)
    | undefined;
}

/** The connected Ramp block in the ledger language (docs/reference/design-language.md), laid out as a bank on Banks and
 * cards: the mark, the business and when it was read, then where Ramp's cards go in the books and what waits for
 * review. Until an account is chosen, that cell asks the one question with the evidence's answer chosen already (a card
 * account named for Ramp, or the only card account) and a new account offered, and the block's rule is orange. Once
 * chosen it is a fact, and its change is in the block's menu, which asks again in the same place. */
export function RampAccount(props: RampAccountProps): JSX.Element {
  const [picked, setPicked] = createSignal<string | null>(null);
  // Changing the account reopens the question in the same place, with the account it goes into now chosen.
  const [changing, setChanging] = createSignal(false);
  // A saved answer closes the question; a refused one keeps it open beside its error.
  createEffect(
    on(
      () => props.ledgerAccountId,
      () => {
        setChanging(false);
        setPicked(null);
      },
      { defer: true },
    ),
  );
  const value = () =>
    picked() ??
    (changing() ? props.ledgerAccountId : null) ??
    props.suggested ??
    rampSuggestion(props.accountOptions, !!props.newAccountName);
  const heading = () => props.businessName?.trim() || "Ramp";
  const choosing = () => props.canConfigure && (!props.ledgerAccountId || changing());
  const boundLabel = () =>
    props.accountOptions.find((a) => a.id === props.ledgerAccountId)?.label ??
    rampWords.unavailable;
  const link = (href: string, children: JSX.Element) =>
    props.renderLink ? (
      props.renderLink(href, children, {})
    ) : (
      <UiLink href={href}>{children}</UiLink>
    );

  return (
    <section
      class="rt-rampacct"
      aria-labelledby="rt-rampacct-title"
      data-attention={props.attention || (choosing() && !changing()) ? "" : undefined}
    >
      <header class="rt-rampacct-head">
        <span class="rt-rampacct-mark" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
            <path
              d="M3 12.5L11.5 4M11.5 4H6M11.5 4V9.5"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="square"
            />
          </svg>
        </span>
        <div class="rt-rampacct-name">
          <div class="rt-rampacct-title-row">
            <h2 id="rt-rampacct-title">
              <bdi>{heading()}</bdi>
            </h2>
            <Show when={props.note}>
              <span class="rt-rampacct-note">{props.note}</span>
            </Show>
          </div>
          <Show when={props.startOn && props.ledgerAccountId}>
            <p class="rt-rampacct-sub">{rampWords.importingSince(props.startOn as string)}</p>
          </Show>
        </div>
        <Show when={props.dateline}>
          <span class="rt-rampacct-dateline">{props.dateline}</span>
        </Show>
        <Show when={props.canConfigure && props.ledgerAccountId && !changing()}>
          <RowMenu
            id="rt-rampacct-actions"
            label={rampWords.actions}
            actions={[
              { id: "change", label: rampWords.changeAccount, onSelect: () => setChanging(true) },
            ]}
          />
        </Show>
      </header>

      <Show when={props.attention}>
        {(message) => (
          <div class="rt-rampacct-attention" role="status">
            <span class="rt-cell" data-tone="attention" aria-hidden="true" />
            <p>
              <bdi>{message()}</bdi>
            </p>
          </div>
        )}
      </Show>

      <div class="rt-rampacct-body">
        <Show
          when={choosing()}
          fallback={
            <dl class="rt-rampacct-facts">
              <div>
                <dt>{rampWords.books}</dt>
                <dd>
                  <Show
                    when={props.ledgerAccountId}
                    fallback={<span class="rt-rampacct-muted">{rampWords.waitingForOwner}</span>}
                  >
                    <Show when={props.ledgerHref} fallback={boundLabel()}>
                      {(href) => link(href(), boundLabel())}
                    </Show>
                  </Show>
                </dd>
              </div>
              <Show when={props.ledgerAccountId ? props.review : null}>
                {(review) => (
                  <div>
                    <dt>{rampWords.review}</dt>
                    <dd>
                      <Show
                        when={review().count > 0}
                        fallback={
                          <span class="rt-bankacct-count">
                            <span class="rt-cell" aria-hidden="true" />0
                          </span>
                        }
                      >
                        {link(
                          review().href,
                          <span class="rt-bankacct-count" data-waiting="">
                            <span class="rt-cell" data-tone="attention" aria-hidden="true" />
                            {review().count}
                            <span class="rt-sr-only"> {rampWords.countWords}</span>
                          </span>,
                        )}
                      </Show>
                    </dd>
                  </div>
                )}
              </Show>
            </dl>
          }
        >
          <div class="rt-rampacct-choose">
            <Show when={!changing()}>
              <span class="rt-cell" data-tone="attention" aria-hidden="true" />
            </Show>
            <SelectField
              id="ramp-card-account"
              class="rt-rampacct-select"
              label={rampWords.question}
              placeholder={rampWords.choose}
              items={rampCardChoices(props.accountOptions, props.newAccountName)}
              value={value()}
              error={props.saveError ?? undefined}
              disabled={props.saving}
              onChange={(next) => setPicked(next)}
            />
            <Button
              label={rampWords.save}
              pendingLabel={rampWords.saving}
              pending={props.saving ?? false}
              disabled={value() === "" || (props.saving ?? false)}
              onClick={() => {
                const chosen = value();
                if (!chosen) return;
                if (chosen === props.ledgerAccountId) setChanging(false);
                else props.onSaveAccount?.(chosen);
              }}
            />
            <Show when={changing()}>
              <Button
                variant="secondary"
                label={rampWords.cancel}
                onClick={() => {
                  setChanging(false);
                  setPicked(null);
                }}
              />
            </Show>
          </div>
        </Show>
      </div>
    </section>
  );
}
