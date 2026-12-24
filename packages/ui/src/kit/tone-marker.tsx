import { Show, type JSX } from "solid-js";
import { Check } from "../icons";
import { useUi } from "../locale";
import type { Tone } from "./tones";

/** The small mark that goes with a tone on a row of a list: an orange square asks for a decision, a red
 * triangle says something failed, an ink circle is good to know, and an empty square is a plain fact, as the
 * calm `Status` cell is. A tick is only for a check that passed (`passed`), so a fact never reads as one. Each
 * tone has its own shape as well as its own colour, so a marker means something without its colour.
 *
 * The mark is only a glance. The row's own words say what to do, and the tone is also said to a screen
 * reader ("Needs attention: "), except for `calm`, which is a fact and says nothing. Turn that off with
 * `announce={false}` where the words already say it. */
export function ToneMarker(props: {
  tone: Tone;
  announce?: boolean | undefined;
  /** A calm row that is a check that passed (a readiness list's done item): a tick in place of the square. */
  passed?: boolean | undefined;
}): JSX.Element {
  const ui = useUi();
  const words = () => ui.messages.kit.tone[props.tone];
  const tick = () => props.tone === "calm" && props.passed === true;
  return (
    <>
      <span
        class="rt-tone-marker"
        data-tone={props.tone}
        data-passed={tick() ? "" : undefined}
        aria-hidden="true"
      >
        <Show when={tick()}>
          <Check />
        </Show>
      </span>
      <Show when={props.announce !== false && words()}>
        <span class="rt-sr-only">{words()}: </span>
      </Show>
    </>
  );
}
