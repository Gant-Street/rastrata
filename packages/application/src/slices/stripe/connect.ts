import { ApplicationError } from "../../errors.ts";
import { StripeClient, StripeError } from "../../stripe/client.ts";
import {
  ENVIRONMENT_VARIABLE,
  describeKey,
  inspectKey,
  isKeyProblem,
  keyMode,
} from "../../stripe/credentials.ts";
import { decodeAccount } from "../../stripe/decode.ts";
import type { SliceContext } from "../types.ts";
import { stripeRuntime } from "./runtime.ts";
import { stripeStore } from "./store.ts";
import { stripeFailure } from "./sync.ts";

/** `stripe.connectKey`: connect Stripe on a service that keeps the key itself (one a person runs), in one step.
 *
 * The order is fixed so that a key is only ever kept once it is known to work, and never anywhere but its file:
 *
 *  1. A key from `RASTRATA_STRIPE_KEY` wins over a pasted one, so while it is set nothing is pasted over it.
 *  2. The key's shape is checked (the message never repeats it), and the place it is kept is proven writable.
 *  3. It is checked with Stripe in one read (`GET /v1/account`): Stripe accepts it, it may read the account, and the
 *     account and the mode (live or test) are the ones these books already read, if they read one.
 *  4. Only then is it written to `stripe.key` beside the book, readable and writable by the service's user alone.
 *
 * Nothing returned, logged or kept in the book holds the key: the answer says how the key ends and what it is. The
 * request is retained under its identity like any write (the book keeps a digest of it, never the key), so a lost
 * reply returns the first answer instead of asking Stripe again. Nothing is imported here: the first reading is a
 * sync. */
export async function connectStripeKey(context: SliceContext, input: { readonly key: string }) {
  const { service, operationId } = context;
  return service.retainAsyncRequest(operationId, "stripe.connectKey", input, async () => {
    const runtime = stripeRuntime(service);
    const store = stripeStore(service);
    const source = runtime.keySource;

    // 1. The environment variable wins.
    if (describeKey(source).source === "environment")
      throw new ApplicationError(
        "stripe_key_from_environment",
        `The Stripe key comes from ${ENVIRONMENT_VARIABLE}, which wins over a pasted key. Change the key there, or remove the variable and restart Rastrata to paste one instead.`,
        409,
      );
    if (!source.save || !source.place)
      throw new ApplicationError(
        "stripe_key_not_kept",
        runtime.senderFetches
          ? "This workspace keeps no Stripe key. Connect Stripe with the Connect Stripe button, or read it from your computer with rastrata stripe pull."
          : `This service has nowhere to keep a Stripe key. Set ${ENVIRONMENT_VARIABLE} instead.`,
        409,
      );

    // 2. The shape, and a place to keep it.
    const inspected = inspectKey(input.key, "file");
    if (isKeyProblem(inspected))
      throw new ApplicationError("stripe_key_invalid", inspected.problem, 400, [
        { path: "input.key", message: inspected.problem },
      ]);
    const key = inspected.key;
    const unwritable = source.place();
    if (unwritable !== null) throw new ApplicationError("stripe_key_not_kept", unwritable, 409);
    const connection = store.connection();
    const mode = keyMode(key);
    if (connection.mode !== null && connection.mode !== mode)
      throw new ApplicationError(
        "stripe_mode_changed",
        connection.mode === "live"
          ? "These books hold Stripe's live mode (real sales), and this is a test mode key. Nothing was saved. Use a live key."
          : "These books hold Stripe's test mode (practice data), and this is a live key. Nothing was saved. Real sales belong in books of their own.",
        409,
      );

    // 3. One read, with the key itself.
    const client = new StripeClient({
      key,
      fetch: runtime.fetch,
      now: () => Date.parse(runtime.now()),
      maxAttempts: 2,
      ...(runtime.sleep ? { sleep: runtime.sleep } : {}),
      ...(runtime.random ? { random: runtime.random } : {}),
      ...(runtime.baseUrl ? { baseUrl: runtime.baseUrl } : {}),
    });
    let answer: unknown;
    try {
      answer = (await client.get("/v1/account")).json;
    } catch (error) {
      if (!(error instanceof StripeError)) throw error;
      const failure = stripeFailure(error);
      throw new ApplicationError(
        failure.code,
        `${failure.message} Nothing was saved.`,
        failure.status,
        [],
        failure.retryable,
      );
    }
    const account = decodeAccount(answer);
    if (!account.ok)
      throw new ApplicationError(
        "stripe_bad_response",
        "Stripe's account answer could not be read. Nothing was saved.",
        424,
      );
    if (connection.accountId !== null && connection.accountId !== account.value.id)
      throw new ApplicationError(
        "stripe_account_changed",
        "This key belongs to a different Stripe account than the one these books read. Nothing was saved. Use a key from the original account, or start new books for the other one.",
        409,
      );

    // 4. Kept, privately.
    try {
      source.save(key);
    } catch {
      throw new ApplicationError(
        "stripe_key_not_kept",
        "Stripe accepted the key, but Rastrata could not save it. Nothing was changed. Fix the folder's permissions and try again.",
        500,
      );
    }
    return {
      key: describeKey(source),
      account: {
        id: account.value.id,
        displayName: account.value.displayName,
        defaultCurrency: account.value.defaultCurrency ?? "",
        timeZone: account.value.dashboardTimeZone,
      },
    };
  });
}
