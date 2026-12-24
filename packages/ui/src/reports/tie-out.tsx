import { For, Show } from "solid-js";
import { useUi } from "../locale";
import { Amount } from "./amount";

/** A check the statement makes on itself, shown rather than assumed: the accounting equation
 * (assets equal liabilities plus equity), debits equal credits, or cash at the end equals cash at
 * the start plus the change. It is one shaded block, as a statement's totals are: the total and the
 * figures that make it up, each name on the left and its figure on the right in one column, then under
 * a rule the difference the service worked out. If the figures disagree the difference is in red and
 * the check tells the reader not to rely on the report. The section is a landmark named for what it
 * checks, so a screen reader can go straight to it. */
export function TieOut(props: {
  /** What the check proves, as the name of the section: "The accounting equation". */
  title: string;
  /** The figure the others add up to. */
  total: { label: string; amount: string };
  /** The figures that add up to it. */
  parts: readonly { label: string; amount: string }[];
  /** `total` less the sum of `parts`, as the service computed it. */
  difference: string;
  /** What the check proves, in a sentence: "Equals the cash on the balance sheet." */
  note?: string | undefined;
  /** The words of the result, for a check that is not a balance ("Adds up.", "Does not add up", and what
   * goes before the difference, "Off by"). Left out, the check says it balances. */
  result?:
    | {
        readonly holds: string;
        readonly broken: string;
        readonly brokenBody: string;
        readonly offBy?: string | undefined;
      }
    | undefined;
}) {
  const ui = useUi();
  const standard = () => ui.messages.reports.tie;
  const brokenBody = () => props.result?.brokenBody ?? standard().notBalancedBody;
  const balanced = () => props.difference === "0.00";
  return (
    <section
      class="rt-tie"
      data-state={balanced() ? "balanced" : "broken"}
      aria-label={props.title}
    >
      <dl class="rt-tie-sum">
        <div class="rt-tie-row">
          <dt>{props.total.label}</dt>
          <dd>
            <Amount value={props.total.amount} />
          </dd>
        </div>
        <For each={props.parts}>
          {(part) => (
            <div class="rt-tie-row">
              <dt>{part.label}</dt>
              <dd>
                <Amount value={part.amount} />
              </dd>
            </div>
          )}
        </For>
        <div class="rt-tie-row rt-tie-difference">
          <dt>{standard().differenceLabel}</dt>
          <dd>
            <Amount value={props.difference} />
          </dd>
        </div>
      </dl>
      <Show
        when={balanced()}
        fallback={
          <p role="alert" class="rt-error-text">
            {brokenBody()}
          </p>
        }
      >
        <Show when={props.note}>{(note) => <p class="rt-tie-result">{note()}</p>}</Show>
      </Show>
    </section>
  );
}
