import { createSignal, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { PasswordField } from "../password-field";
import type { StripeKeyInfo } from "./types";
import { words } from "./words";

/** Stripe's page of API keys, where a restricted key is made. Stripe documents no address that ticks a key's
 * permissions in advance, so the link opens the page and Help lists what the key reads. */
export const STRIPE_KEYS_URL = "https://dashboard.stripe.com/apikeys";

/** The key field and its button, with the one link to where Stripe makes keys: the whole of connecting by key, and of
 * changing the key. The key is typed into a masked field, sent once and the field emptied; it is never shown again. */
export function StripeKeyForm(props: {
  /** Send the key. Absent, the field is shown but cannot be sent. */
  onConnect?: ((key: string) => void) | undefined;
  connecting?: boolean | undefined;
  /** Why the key just sent, or the one kept, cannot be used, in the page's words. */
  error?: string | null | undefined;
  /** The button's words: Connect to connect, Save to change the key. */
  submitLabel?: string | undefined;
  pendingLabel?: string | undefined;
}) {
  const [key, setKey] = createSignal("");
  const [missing, setMissing] = createSignal(false);
  const error = () => (missing() ? words.keyNeeded : (props.error ?? undefined));
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const value = key().trim();
    if (value === "") {
      setMissing(true);
      return;
    }
    setMissing(false);
    props.onConnect?.(value);
    setKey("");
  };
  return (
    <form class="rt-stripe-key" onSubmit={submit} noValidate>
      <PasswordField
        label={words.keyLabel}
        hint={words.keyHint}
        {...(error() ? { error: error() as string } : {})}
        name="stripe-key"
        autocomplete="off"
        autocapitalize="off"
        spellcheck={false}
        data-lpignore="true"
        data-1p-ignore
        disabled={props.connecting ?? false}
        value={key()}
        onInput={(value) => {
          setKey(value);
          if (value.trim() !== "") setMissing(false);
        }}
      />
      <div class="rt-bankacct-buttons">
        <Button
          type="submit"
          label={props.submitLabel ?? words.connect}
          pendingLabel={props.pendingLabel ?? words.connecting}
          pending={props.connecting ?? false}
        />
        <a
          {...buttonAttrs({ variant: "secondary" })}
          href={STRIPE_KEYS_URL}
          target="_blank"
          rel="noreferrer"
        >
          {words.makeKey}
          <span class="rt-sr-only"> {words.newTab}</span>
        </a>
      </div>
    </form>
  );
}

/** Connecting Stripe where the service holds the key (a Rastrata a person runs themselves): one sentence, the key, one
 * button, and the one link to where Stripe makes keys. The service checks the key with Stripe and keeps it in its own
 * folder, readable only by it (the connected block then says only how it ends). The environment variable still works,
 * and wins, and is told in Help. A key that works draws nothing here: the connected block is the page. */
export function StripeConnection(props: {
  keyInfo: StripeKeyInfo;
  /** Send the key. Absent, the field is shown but cannot be sent. */
  onConnect?: ((key: string) => void) | undefined;
  connecting?: boolean | undefined;
  /** Stripe refused the key just sent, in the page's words (`words.keyRefusal`). */
  refused?: string | null | undefined;
}) {
  const found = () => props.keyInfo.present && props.keyInfo.problem === null;
  return (
    <Show when={!found()}>
      <section class="rt-stripe-empty rt-stripe-connect" aria-labelledby="rt-stripe-connection">
        <h2 id="rt-stripe-connection" class="rt-sr-only">
          {words.connectionTitle}
        </h2>
        <p class="rt-stripe-empty-lead">{words.empty}</p>
        <StripeKeyForm
          onConnect={props.onConnect}
          connecting={props.connecting}
          error={props.refused ?? (props.keyInfo.problem ? words.keySavedUnusable : null)}
        />
      </section>
    </Show>
  );
}

/** Connecting Stripe where Rastrata's Stripe app does it (the hosted service): one sentence and one button, which
 * takes the person to Stripe and back. Nothing about accounts is asked, before or after. */
export function StripeAppConnect(props: {
  /** Whether this person may connect it; a member is told an owner can. */
  canConnect: boolean;
  /** Connecting is not offered here yet. */
  unavailable?: boolean | undefined;
  connecting?: boolean | undefined;
  onConnect: () => void;
}) {
  return (
    <section class="rt-stripe-empty" aria-labelledby="rt-stripe-app-connect">
      <h2 id="rt-stripe-app-connect" class="rt-sr-only">
        {words.connectionTitle}
      </h2>
      <p class="rt-stripe-empty-lead">
        {props.unavailable
          ? words.appUnavailable
          : props.canConnect
            ? words.empty
            : words.emptyMember}
      </p>
      <Show when={props.canConnect && !props.unavailable}>
        <Button
          label={words.appConnect}
          pendingLabel={words.appConnecting}
          pending={props.connecting ?? false}
          onClick={props.onConnect}
        />
      </Show>
    </section>
  );
}
