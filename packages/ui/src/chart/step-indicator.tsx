import { Steps } from "@ark-ui/solid/steps";
import { Index, Show, type JSX } from "solid-js";

/**
 * Where a person is in a short sequence. It is Ark's steps: Ark holds which step is current and marks each
 * one done, current or still to come (`data-complete`, `data-current`, `data-incomplete`), and the page moves
 * it by giving the current index. The steps are a list, not tabs, because a person moves through them with
 * the form's own buttons and never jumps to one: the current one is marked for assistive technology
 * (`aria-current="step"`) and in text, so position never depends on color. On a narrow screen the numbers
 * stay in one row and the current step's name sits under them.
 */
export function StepIndicator(props: {
  steps: readonly string[];
  /** Zero-based index of the current step. */
  current: number;
  label: string;
  /** Said to a screen reader for a step already done. */
  doneLabel?: string;
}): JSX.Element {
  const state = (index: number) =>
    index < props.current ? "done" : index === props.current ? "current" : "todo";
  return (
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
                    {index + 1}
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
      <p class="rt-wizard-step-now" aria-hidden="true">
        {props.steps[props.current]}
      </p>
    </Steps.Root>
  );
}
