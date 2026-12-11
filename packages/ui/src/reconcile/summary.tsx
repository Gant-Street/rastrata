import { Show } from "solid-js";
import { LedgerMark } from "../kit/ledger-marks";
import type { ReconcileFigures } from "./types";
import { words } from "./words";
import { formatMoney, formatMoneyAbsolute, isNegativeMoney } from "../format";
import { Money } from "../money";

/** The figure a reconciliation exists to state is the difference, so it is the largest thing on
 * the page. It is announced politely as it changes. Balanced is a sentence and the balance mark, never a
 * color. The other figures show how it is made: the statement balance, what earlier statements
 * cleared, and what is ticked now. */
export function ReconcileSummary(props: {
  figures: ReconcileFigures;
  currency?: string;
  /** A finished record: balanced is a fact, not an invitation to finish. */
  finished?: boolean;
  /** Why a balanced draft cannot be finished yet: a tick is being saved, or the books changed. */
  waiting?: "saving" | "stale" | undefined;
}) {
  const balanced = () => props.figures.difference === "0.00";
  const balancedWords = () =>
    props.finished
      ? words.balancedRecord
      : props.waiting === "stale"
        ? words.balancedStale
        : props.waiting === "saving"
          ? words.balancedSaving
          : words.balanced;
  const note = () =>
    isNegativeMoney(props.figures.difference)
      ? words.lower(formatMoneyAbsolute(props.figures.difference))
      : words.higher(formatMoney(props.figures.difference));
  return (
    <section
      class="rt-sheet rt-recon-summary"
      aria-label={words.figures}
      data-balanced={balanced() ? "" : undefined}
      data-tone={balanced() || props.finished ? undefined : "attention"}
    >
      <div class="rt-recon-difference">
        <span class="rt-recon-label">{words.difference}</span>
        <div aria-live="polite" aria-atomic="true">
          <Money class="rt-recon-difference-figure" value={props.figures.difference} />
          <span class="rt-recon-difference-note">
            <Show when={balanced()} fallback={note()}>
              <LedgerMark name="balanced" size={28} class="rt-recon-balanced-mark" />
              {balancedWords()}
            </Show>
          </span>
        </div>
      </div>
      <dl class="rt-recon-figures">
        <div>
          <dt>{words.statementBalance}</dt>
          <dd class="rt-recon-amount">
            <Money value={props.figures.statementBalance} />
          </dd>
        </div>
        <div>
          <dt>{words.opening}</dt>
          <dd class="rt-recon-amount">
            <Money value={props.figures.openingBalance} />
          </dd>
        </div>
        <div>
          <dt>{(props.finished ? words.cleared : words.selected)(props.figures.selectedCount)}</dt>
          <dd class="rt-recon-amount">
            <Money value={props.figures.selectedTotal} />
          </dd>
        </div>
        <div>
          <dt>{words.clearedBalance}</dt>
          <dd class="rt-recon-amount">
            <Money value={props.figures.clearedBalance} />
          </dd>
        </div>
      </dl>
    </section>
  );
}
