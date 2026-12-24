import { OpeningScreen } from "@rastrata/ui";
import { BrowserApplicationClient } from "../../application-client";
import { ReversalWaiting, ReverseEntryDialog } from "../reverse-dialog";
import { createOpeningController } from "./opening-controller";

/** Opening balances: the start date, the balances and the entry they make. The route is thin: the
 * controller holds the state and the writes, and the screen renders what it is given. Reversing the
 * posted entry is the books' own reversal dialog. */
export function OpeningPage() {
  const client = new BrowserApplicationClient(window.localStorage);
  const controller = createOpeningController(client);
  return (
    <>
      <OpeningScreen {...controller.props()} />
      <ReversalWaiting controller={controller.reverse} />
      <ReverseEntryDialog
        controller={controller.reverse}
        client={client}
        returnFocus={() => document.querySelector<HTMLElement>("[data-opening-actions]")}
      />
    </>
  );
}
