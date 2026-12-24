import type {
  PeriodList,
  PreparedOperation,
  YearEndPlan,
  YearEndReceipt,
  YearEndReview,
} from "@rastrata/application/client-contracts";
import { words } from "@rastrata/ui/calendar/words";
import { type PlainProblem, plainProblem } from "@rastrata/ui/problem-words";
import type {
  CalendarView,
  ChangePlanView as PeriodChangePlan,
  FiscalYearView as CalendarFiscalYear,
  HistoryEntry as PeriodHistoryEntry,
  PeriodView as CalendarPeriod,
  StatementsView as YearEndStatementsView,
  YearEndPlanView,
  YearEndReceiptView,
} from "@rastrata/ui/calendar/types";

/** Turn what the service answered into what the calendar components show. Nothing is computed here
 * that the service has not said: a status, a count and a hash arrive as they are, and these functions
 * only name things for a person ("March 2028") and shape them for the components. */

type Row = PeriodList["periods"][number];

/** A period named so it is unambiguous in a book of several years: its label and the year it starts
 * in ("March 2028", "Q1 2027"). */
export const nameOf = (period: { label: string; startsOn: string }): string =>
  `${period.label} ${period.startsOn.slice(0, 4)}`;

/** The Reports screen for a date. The current books, never a pinned old revision, so it is quick. */
export const reportHref = (asOf: string): string => `/reports?asOf=${encodeURIComponent(asOf)}`;

/** The calendar as the person sees it: from the day the books began (the book keeps earlier years for a
 * history that may come in, and says nothing of them). */
export function toCalendar(list: PeriodList): CalendarView {
  const calendar = list.calendar;
  return {
    firstDate: calendar.booksBegan ?? calendar.firstDate,
    lastDate: calendar.lastDate,
    fiscalYearStartMonth: calendar.fiscalYearStartMonth,
    today: calendar.today,
    booksBegan: calendar.booksBegan,
  };
}

/** The fiscal years from the one the books began in; a year that ended before them is not shown. */
export function toYears(list: PeriodList): CalendarFiscalYear[] {
  return list.calendar.fiscalYears.filter((year) => !year.beforeBooks).map((year) => ({ ...year }));
}

export function toPeriods(list: PeriodList, fiscalYear: number): CalendarPeriod[] {
  const byId = new Map(list.periods.map((period) => [period.id, period]));
  return list.periods
    .filter((period) => period.fiscalYear === fiscalYear)
    .map((period) => periodView(period, byId));
}

function periodView(period: Row, byId: ReadonlyMap<string, Row>): CalendarPeriod {
  return {
    id: period.id,
    label: period.label,
    startsOn: period.startsOn,
    endsOn: period.endsOn,
    status: period.status,
    closeSuperseded: period.closeSuperseded,
    ended: period.ended,
    closingReportHref:
      period.status === "closed" && !period.closeSuperseded ? reportHref(period.endsOn) : null,
    closingRevision: period.closingRevision,
    beforeBooks: period.beforeBooks,
    empty: period.empty,
    supersedes: period.supersedes.map((id) => {
      const other = byId.get(id);
      return other ? nameOf(other) : id;
    }),
  };
}

/** One period of the list by id, or undefined when the book no longer has it. */
export function toPeriod(list: PeriodList, periodId: string): CalendarPeriod | undefined {
  const byId = new Map(list.periods.map((period) => [period.id, period]));
  const period = byId.get(periodId);
  return period ? periodView(period, byId) : undefined;
}

export function toHistory(list: PeriodList): PeriodHistoryEntry[] {
  const byId = new Map(list.periods.map((period) => [period.id, period]));
  const name = (id: string) => {
    const period = byId.get(id);
    return period ? nameOf(period) : id;
  };
  return list.history.map((entry) => ({
    periodLabel: name(entry.periodId),
    kind: entry.kind === "reopen" ? "reopen" : "close",
    recordedAt: entry.recordedAt,
    bookRevision: entry.bookRevision,
    reason: entry.reason,
    superseded: entry.supersededPeriodIds.map(name),
  }));
}

/** When a period's current close was recorded: the newest close in the history (which lists newest first), or
 * null when the history has none for it. */
export function closedOn(list: PeriodList, periodId: string): string | null {
  return (
    list.history.find((entry) => entry.periodId === periodId && entry.kind !== "reopen")
      ?.recordedAt ?? null
  );
}

/** The words for refusals, each said once: the same sentence for two refusals is one line. */
const once = (problems: readonly PlainProblem[]): PlainProblem[] => {
  const seen = new Set<string>();
  return problems.filter((problem) => {
    const key = `${problem.text}\n${problem.raw ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** What the books said against closing or reopening one period, in words a person reads: the service
 * names the period by its id and in its own terms, so each refusal is said by its code, with the period's
 * name (`period`, "March 2028"). */
export function changeProblems(
  problems: readonly { code: string; message: string }[],
  operation: "close" | "reopen",
  period: string,
): PlainProblem[] {
  const options = {
    fallback: words.changeFailed(operation, period),
    words: words.changeProblems(operation, period),
  };
  return once(
    problems.length > 0
      ? problems.map((problem) => plainProblem(problem, options))
      : [{ text: options.fallback }],
  );
}

/** The facts of a prepared close or reopening for the review panel. `list` names the periods the
 * plan supersedes; `asOf` is where the report of the closing figures is, for a close; `subject` is the
 * period and what is done to it, which name a refusal. */
export function toChangePlan(
  plan: PreparedOperation,
  list: PeriodList,
  asOf: string | null,
  subject?: { readonly periodId: string; readonly operation: "close" | "reopen" },
): PeriodChangePlan {
  const byId = new Map(list.periods.map((period) => [period.id, period]));
  const superseded = plan.effects.periods.flatMap((effect) => effect.supersededPeriodIds ?? []);
  const named = subject ? byId.get(subject.periodId) : undefined;
  return {
    bookRevision: plan.bookRevision,
    valid: plan.valid,
    problems: plan.valid
      ? []
      : changeProblems(
          plan.problems,
          subject?.operation ?? "close",
          named ? nameOf(named) : words.thisPeriod,
        ),
    // The consequence of a reopening is shown on its own, from the same plan, so its warning is not
    // shown twice.
    warnings: (plan.warnings ?? [])
      .filter((warning) => warning.code !== "reopen_supersedes_closes")
      .map((warning) => warning.message),
    supersedes: superseded.map((id) => {
      const period = byId.get(id);
      return period ? nameOf(period) : id;
    }),
    reportHref: asOf ? reportHref(asOf) : undefined,
  };
}

export function toStatements(
  statements: YearEndReview["statements"] | YearEndPlan["statements"],
): YearEndStatementsView {
  return {
    currency: statements.currency,
    basis: statements.basis,
    asOf: statements.asOf,
    periodStart: statements.periodStart,
    revenue: statements.revenue,
    expenses: statements.expenses,
    netIncome: statements.netIncome,
    assets: statements.assets,
    liabilities: statements.liabilities,
    equity: statements.equity,
    priorEarnings: statements.priorEarnings,
    reportHref: reportHref(statements.asOf),
  };
}

/** Why a prepared year-end cannot be closed, at the period it stops at: the step whose command the books
 * would not take, said by the refusal's code with the period's name. */
function yearEndProblems(plan: YearEndPlan): PlainProblem[] {
  if (plan.valid) return [];
  const found: PlainProblem[] = [];
  for (const step of plan.steps)
    for (const command of step.plans) {
      if (command.valid) continue;
      const kind = command.kind === "reopenPeriod" ? "reopen" : "close";
      const period = nameOf(step);
      const options = {
        fallback: words.yearEndStepFailed(period),
        words: words.yearEndProblems(kind, period),
      };
      found.push(
        ...(command.problems.length > 0
          ? command.problems.map((problem) => plainProblem(problem, options))
          : [{ text: options.fallback }]),
      );
    }
  if (found.length > 0) return once(found);
  return once(
    plan.problems.length > 0
      ? plan.problems.map((problem) =>
          plainProblem(problem, {
            fallback: words.yearEndInvalid,
          }),
        )
      : [{ text: words.yearEndInvalid }],
  );
}

export function toYearEndPlan(plan: YearEndPlan): YearEndPlanView {
  return {
    fiscalYear: plan.fiscalYear,
    valid: plan.valid,
    closes: plan.openCount,
    superseded: plan.supersededCount,
    reason: plan.reason,
    problems: yearEndProblems(plan),
    steps: plan.steps.map((step) => ({
      order: step.order,
      label: step.label,
      startsOn: step.startsOn,
      endsOn: step.endsOn,
      status: step.status,
      closeSuperseded: step.closeSuperseded,
      commands: step.plans.map((command) => ({
        kind: command.kind === "reopenPeriod" ? "reopen" : "close",
        valid: command.valid,
        warnings: (command.warnings ?? []).map((warning) => warning.message),
        problems: command.diagnostics,
      })),
    })),
  };
}

/** The refusals a stop of the year-end is read as "the books changed after the review": the book moved on,
 * or the period was no longer open, which is the same thing seen from the period. */
const CHANGED = new Set(["stale_book_revision", "fiscal_period_admission"]);

/** What a year-end's commit did. A stop names the period it stopped at (`nameOfPeriod` names one by its id,
 * from the plan or the list) and whether the books changed; the service's own words are kept only when it
 * stopped for another reason, for a quiet fold. */
export function toReceipt(
  receipt: YearEndReceipt,
  nameOfPeriod: (periodId: string) => string | null = () => null,
): YearEndReceiptView {
  if (receipt.disposition === "committed")
    return {
      disposition: "committed",
      closed: receipt.closedCount,
      total: receipt.totalCount,
    };
  const stop = (receipt.steps ?? []).find((step) => step.disposition === "rejected");
  const problems = stop?.problems ?? receipt.problems ?? [];
  const changed = problems.length === 0 || problems.every((problem) => CHANGED.has(problem.code));
  const raw = (stop?.diagnostics ?? []).join(" ").trim();
  return {
    disposition: "rejected",
    closed: receipt.closedCount,
    total: receipt.totalCount,
    stoppedAt: stop ? nameOfPeriod(stop.periodId) : null,
    changed,
    ...(changed || raw === "" ? {} : { raw }),
  };
}
