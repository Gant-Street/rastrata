import { Steps } from "@ark-ui/solid/steps";
import { Index, Show, type JSX } from "solid-js";
import { Check } from "../icons";

/**
 * Where a person is in a short sequence. It is Ark's steps: Ark holds which step is current and marks each
 * one done, current or still to come (`data-complete`, `data-current`, `data-incomplete`), and the page moves
 * it by giving the current index. The steps are a list, not tabs, because a person moves through them with
 * the form's own buttons and never jumps to one: the current one is marked for assistive technology
 * (`aria-current="step"`) and in text, so position never depends on color. A step already done has a check
 * mark in place of its number, so it never looks like one still to come.
 *
 * On a phone the row of steps gives way to one grey line ("Step 2 of 4") over the current step's name; the list
 * stays for assistive technology. Once every step is done (`current` past the last) nothing is shown: the page
 * says what was done.
 */
export function StepIndicator(props: {
  steps: readonly string[];
  /** Zero-based index of the current step. */
  current: number;
  label: string;
  /** Said to a screen reader for a step already done. */
  doneLabel?: string;
  /** The grey line on a phone. Default: "Step 2 of 4". */
  positionLabel?: ((step: number, count: number) => string) | undefined;
}): JSX.Element {
  const state = (index: number) =>
    index < props.current ? "done" : index === props.current ? "current" : "todo";
  const position = () =>
    (props.positionLabel ?? ((step: number, count: number) => `Step ${step} of ${count}`))(
      props.current + 1,
      props.steps.length,
    );
  return (
    <Show when={props.current < props.steps.length}>
      <Steps.Root
        count={props.steps.length}
        step={props.current}
        linear
        class="rt-wizard-steps-nav"
        asChild={(part) => <nav {...part()} aria-label={props.label} />}
      >
        <ol class="rt-wizard-steps">
          <Index each={props.steps}>
            {(title, index) => (
              <Steps.Item
                index={index}
                asChild={(part) => (
                  <li
                    {...part()}
                    aria-current={index === props.current ? "step" : undefined}
                    data-state={state(index)}
                  >
                    <Steps.Indicator
                      class="rt-wizard-step-number"
                      asChild={(indicator) => <span {...indicator()} />}
                    >
                      <Show when={index < props.current} fallback={index + 1}>
                        <Check aria-hidden="true" />
                      </Show>
                    </Steps.Indicator>
                    <span class="rt-wizard-step-title">{title()}</span>
                    <Show when={index < props.current && props.doneLabel}>
                      <span class="rt-sr-only"> ({props.doneLabel})</span>
                    </Show>
                  </li>
                )}
              />
            )}
          </Index>
        </ol>
        <div class="rt-wizard-step-now" aria-hidden="true">
          <p class="rt-wizard-step-of">{position()}</p>
          <p class="rt-wizard-step-name">{props.steps[props.current]}</p>
        </div>
      </Steps.Root>
    </Show>
  );
}
