import type { PreparedOperation } from "@rastrata/application/client-contracts";
import {
  settingsWords,
  YearStartChange,
  YearStartNote,
  type YearStartProps,
  type YearStartReview,
  type YearStartStage,
  yearStartHasNote,
} from "@rastrata/ui";
import { createSignal, type JSX } from "solid-js";
import { ApplicationRequestError, type BrowserApplicationClient } from "../../application-client";
import { CHANGE_WORKFLOW } from "../calendar/change";

const words = settingsWords.business.yearStart;

/** What the prepared plan says the calendar becomes: its first and last day and how many fiscal years. */
export function reviewOf(plan: PreparedOperation): YearStartReview | null {
  const periods = plan.effects.calendar ?? [];
  const first = periods[0];
  const last = periods[periods.length - 1];
  if (!first || !last) return null;
  return {
    firstDate: first.startsOn,
    lastDate: last.endsOn,
    years: new Set(periods.map((period) => period.fiscalYear)).size,
  };
}

/** What the fiscal year's row on Settings, Accounting is given while the month can still be changed. */
export interface YearStartRow {
  /** The button at the end of the row, with the dialog it opens. */
  readonly action: JSX.Element;
  /** What is said under the row (the month was changed; a change was not answered). */
  readonly note: JSX.Element;
  /** Whether there is anything to say under the row now. */
  readonly hasNote: () => boolean;
}

/** Settings, Accounting: the month fiscal years start in, changeable until the book has an entry. The
 * change draws the calendar again, so it is reviewed first and committed as exactly the plan that was
 * reviewed. It shares the retained write of the Periods screen (`CHANGE_WORKFLOW`), so a reply lost here
 * is resumed there and the two cannot run over each other. Called once, as the page is made: it holds the
 * state of the change, and what it returns is drawn in the fiscal year's row. */
export function createYearStart(props: {
  client: BrowserApplicationClient;
  month: () => number;
  onChanged: () => void;
}): YearStartRow {
  const [stage, setStage] = createSignal<YearStartStage>("closed");
  const [chosen, setChosen] = createSignal(props.month());
  const [plan, setPlan] = createSignal<PreparedOperation | null>(null);
  const [problem, setProblem] = createSignal("");
  const [changed, setChanged] = createSignal(false);
  const [uncertain, setUncertain] = createSignal(false);
  const [resuming, setResuming] = createSignal(false);

  const sync = () => {
    try {
      setUncertain(props.client.pending(CHANGE_WORKFLOW) !== null);
    } catch {
      setUncertain(true);
    }
  };
  sync();

  function failed(cause: unknown, keepClosed = false) {
    sync();
    if (cause instanceof ApplicationRequestError && cause.uncertain) {
      setProblem("");
    } else {
      setProblem(cause instanceof Error ? cause.message : words.failed);
    }
    if (!keepClosed) setStage(plan() ? "review" : "choosing");
  }

  async function review() {
    if (stage() === "preparing" || resuming() || uncertain() || chosen() === props.month()) return;
    setProblem("");
    setChanged(false);
    setStage("preparing");
    try {
      const prepared = await props.client.write(
        "periods.changeYearStart",
        { fiscalYearStartMonth: chosen() },
        CHANGE_WORKFLOW,
      );
      sync();
      if (!prepared.valid || reviewOf(prepared) === null) {
        setProblem(prepared.diagnostics.join("; ") || words.failed);
        setPlan(null);
        setStage("choosing");
        return;
      }
      setPlan(prepared);
      setStage("review");
    } catch (cause) {
      failed(cause);
    }
  }

  async function commit() {
    const current = plan();
    if (!current?.valid || stage() === "committing" || resuming() || uncertain()) return;
    setProblem("");
    setStage("committing");
    try {
      const receipt = await props.client.write(
        "operations.commit",
        { planId: current.planId, planHash: current.planHash },
        CHANGE_WORKFLOW,
      );
      sync();
      if (receipt.disposition === "committed") {
        setPlan(null);
        setChanged(true);
        setStage("closed");
        props.onChanged();
      } else {
        setProblem(receipt.diagnostics.join("; ") || words.failed);
        setPlan(null);
        setStage("choosing");
      }
    } catch (cause) {
      failed(cause);
    }
  }

  async function resume() {
    if (resuming() || stage() === "preparing" || stage() === "committing") return;
    setResuming(true);
    setProblem("");
    try {
      const completion = await props.client.resume(CHANGE_WORKFLOW);
      sync();
      if (completion.name === "periods.changeYearStart") {
        const prepared = completion.data;
        const first = prepared.effects.calendar?.[0];
        if (first) {
          const month = Number(first.startsOn.split("-")[1]);
          if (month >= 1 && month <= 12) setChosen(month);
        }
        if (!prepared.valid || reviewOf(prepared) === null) {
          setProblem(prepared.diagnostics.join("; ") || words.failed);
          setPlan(null);
          setStage("choosing");
          return;
        }
        setPlan(prepared);
        setStage("review");
      } else if (completion.name === "operations.commit") {
        const receipt = completion.data;
        if (receipt.disposition === "committed") {
          setPlan(null);
          setChanged(true);
          setStage("closed");
          props.onChanged();
        } else {
          setProblem(receipt.diagnostics.join("; ") || words.failed);
          setPlan(null);
          setStage("choosing");
        }
      } else {
        props.onChanged();
      }
    } catch (cause) {
      failed(cause, stage() === "closed");
    } finally {
      setResuming(false);
    }
  }

  // One set of facts for both parts, read as they are drawn so each follows the change as it moves.
  const view: YearStartProps = {
    get month() {
      return props.month();
    },
    get stage() {
      return stage();
    },
    get chosen() {
      return chosen();
    },
    get review() {
      const current = plan();
      return (stage() === "review" || stage() === "committing") && current
        ? reviewOf(current)
        : null;
    },
    get problem() {
      return problem();
    },
    get blocked() {
      return uncertain();
    },
    get uncertain() {
      return uncertain();
    },
    get resuming() {
      return resuming();
    },
    get changed() {
      return changed();
    },
    onOpen: () => {
      setChosen(props.month());
      setProblem("");
      setChanged(false);
      setStage("choosing");
    },
    onChoose: (month) => {
      setChosen(month);
      setPlan(null);
      setProblem("");
      if (stage() === "review") setStage("choosing");
    },
    onReview: () => void review(),
    onCommit: () => void commit(),
    onCancel: () => {
      setPlan(null);
      setProblem("");
      setStage("closed");
    },
    onResume: () => void resume(),
  };
  return {
    action: <YearStartChange {...view} />,
    note: <YearStartNote {...view} />,
    hasNote: () => yearStartHasNote(view),
  };
}
