import { useRouter } from "@tanstack/solid-router";
import { onMount } from "solid-js";
import { capabilities, has } from "../../capabilities";

/** `/settings/connections` was a page with a card for the bank connection and one for Stripe, on a person's own
 * computer. Each is an entry of Settings now, under Connections and by the names the hosted service gives them
 * (Banks and cards, Stripe), so the old address (a bookmark, a link in a message) opens the first: the hosted
 * service's Banks and cards where it can connect a bank, and the one that reads a bank through SimpleFIN Bridge
 * everywhere else (which says so itself where the service keeps no connection at all). */
export function ConnectionsRedirect() {
  const router = useRouter();
  onMount(() =>
    router.history.replace(has(capabilities(), "banks") ? "/settings/banks" : "/settings/bankfeed"),
  );
  return null;
}
