import { createSignal, type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { formatDate } from "../format";
import { UiLink } from "../kit/link";
import { SelectField } from "../select-field";

export interface RampAccountOption {
  readonly id: string;
  readonly label: string;
}

export interface RampAccountProps {
  /** Connected Ramp business legal name (falls back to "Ramp"). */
  readonly businessName?: string | null | undefined;
  /** Subtle status label only for non-normal state: "Test mode" or "Disconnected". */
  readonly note?: string | undefined;
  /** Earliest transaction date imported (`YYYY-MM-DD`). */
  readonly startOn?: string | null | undefined;
  /** Plain dateline ("Updated today at 2:15 PM", or "Syncing now…"). */
  readonly dateline?: string | null | undefined;
  /** Attention message when action is required (orange top rule + status cell). */
  readonly attention?: string | null | undefined;
  /** Currently bound chart liability account ID, if any. */
  readonly ledgerAccountId?: string | null | undefined;
  /** Liability / credit card accounts eligible for Ramp card charges. */
  readonly accountOptions: readonly RampAccountOption[];
  /** Whether the viewer may change the card account binding. */
  readonly canConfigure: boolean;
  readonly saving?: boolean | undefined;
  readonly saveError?: string | null | undefined;
  readonly onSaveAccount?: ((ledgerAccountId: string) => void) | undefined;
  /** Optional button to jump straight to For review once synced. */
  readonly inboxHref?: string | undefined;
  readonly renderLink?:
    | ((href: string, children: JSX.Element, attrs: ReturnType<typeof buttonAttrs>) => JSX.Element)
    | undefined;
}

/** The connected Ramp card block in the ledger language (docs/reference/design-language.md):
 * one ink rule over the sheet, Ramp mark, business name, last sync dateline, attention row
 * when the owner needs to pick a card account or reconnect, and an Ark UI SelectField for the
 * card liability account. */
export function RampAccount(props: RampAccountProps): JSX.Element {
  const [picked, setPicked] = createSignal<string | null>(null);
  const currentValue = () => picked() ?? props.ledgerAccountId ?? "";
  const dirty = () => {
    const val = currentValue();
    return val !== "" && val !== (props.ledgerAccountId ?? "");
  };
  const heading = () => props.businessName?.trim() || "Ramp";

  return (
    <section
      class="rt-rampacct"
      aria-labelledby="rt-rampacct-title"
      data-attention={props.attention ? "" : undefined}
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
          <Show when={props.startOn}>
            {(from) => <p class="rt-rampacct-sub">Importing since {formatDate(from())}</p>}
          </Show>
        </div>
        <div class="rt-rampacct-meta">
          <Show when={props.dateline}>
            <span>{props.dateline}</span>
          </Show>
        </div>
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
        <Show when={props.canConfigure}>
          <div class="rt-rampacct-binding">
            <SelectField
              id="ramp-card-account"
              label="Card account"
              placeholder="Choose a credit card account"
              hint="Cleared Ramp card charges and receipts book to this card account."
              items={props.accountOptions.map((a) => ({ value: a.id, label: a.label }))}
              value={currentValue()}
              error={props.saveError ?? undefined}
              disabled={props.saving}
              onChange={(next) => setPicked(next)}
            />
            <Show when={dirty() || !props.ledgerAccountId}>
              <Button
                label="Save account"
                pendingLabel="Saving…"
                pending={props.saving ?? false}
                disabled={currentValue() === "" || (props.saving ?? false)}
                onClick={() => {
                  const chosen = currentValue();
                  if (chosen) props.onSaveAccount?.(chosen);
                }}
              />
            </Show>
          </div>
        </Show>

        <Show when={!props.canConfigure && props.ledgerAccountId}>
          <p class="rt-rampacct-facts">
            <span>
              Booked to{" "}
              <strong>
                {props.accountOptions.find((a) => a.id === props.ledgerAccountId)?.label ??
                  "Unavailable account"}
              </strong>
            </span>
          </p>
        </Show>

        <Show when={props.ledgerAccountId && props.inboxHref}>
          {(href) => (
            <div class="rt-rampacct-facts">
              <span>Cleared charges and receipts are imported automatically.</span>
              <Show
                when={props.renderLink}
                fallback={
                  <UiLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href={href()}>
                    Review transactions
                  </UiLink>
                }
              >
                {(render) =>
                  render()(
                    href(),
                    "Review transactions",
                    buttonAttrs({ variant: "secondary", size: "sm" }),
                  )
                }
              </Show>
            </div>
          )}
        </Show>
      </div>
    </section>
  );
}
