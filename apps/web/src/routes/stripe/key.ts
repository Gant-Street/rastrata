/** What the Stripe page says when the key it sent was not kept. It is a file of its own, and not in controller.ts,
 * because Home reads the controller and the first script Home waits for has no room for the Stripe page's words. */
import { words as stripeWords } from "@rastrata/ui/stripe/words";

/** The sentence for a key that was not kept, by the service's code: one a person can act on, never the key and never
 * Stripe's raw words. */
export function keyRefusal(error: { code?: string | undefined; uncertain?: boolean }): string {
  if (error.uncertain) return stripeWords.keyUncertain;
  return stripeWords.keyRefusal(error.code ?? null);
}
