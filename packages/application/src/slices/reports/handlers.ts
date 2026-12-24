import { readAccountTags } from "../../account-tags.ts";
import type {
  LargestKind,
  PayeeTotals,
  ReportBasis,
  ReportComparisonKind,
  ReportShare,
  ReportStatement,
  VarianceCompare,
} from "../../client-contracts.gen.ts";
import { ApplicationError } from "../../errors.ts";
import { compileGeneralLedger } from "../../reports/activity.ts";
import { compileCashFlow } from "../../reports/cash-flow.ts";
import { reportContext, resolveRange } from "../../reports/columns.ts";
import type { ReportOptions } from "../../reports/core.ts";
import { exportStatement } from "../../reports/export.ts";
import { compileLargest, LARGEST_DEFAULT_LIMIT } from "../../reports/largest.ts";
import {
  compileVariance,
  defaultVarianceFrom,
  recurringPayeeWindow,
} from "../../reports/variance.ts";
import { reportCalendar } from "../../reports/window.ts";
import { withReconcileStatus } from "../reconcile/reconciliations.ts";
import { callOperation } from "../shadow/operations.ts";
import { withPayoutNames, withPayoutNamesRead } from "../stripe/names.ts";
import type { SliceContext, SliceHandlers } from "../types.ts";

const text = (input: Record<string, unknown>, key: string): string => String(input[key]);
const revisionOf = (input: Record<string, unknown>): bigint | undefined =>
  input.revision !== undefined ? BigInt(text(input, "revision")) : undefined;

/** The optional parts of a report request. Inputs have been validated against the schema by the
 * time a handler runs, so these are plain reads. */
function reportOptions(input: Record<string, unknown>): ReportOptions {
  return {
    ...(input.from !== undefined ? { from: text(input, "from") } : {}),
    ...(input.basis !== undefined ? { basis: text(input, "basis") as ReportBasis } : {}),
    ...(input.compare !== undefined
      ? { compare: text(input, "compare") as ReportComparisonKind }
      : {}),
    ...(input.share !== undefined ? { share: text(input, "share") as ReportShare } : {}),
  };
}

/** The account tags, read once from product state and passed to the pure compilers. A recorded tag
 * revision pins them, so a report at a pinned book revision reproduces after tags change. */
const tagsFor = (service: SliceContext["service"], input: Record<string, unknown>) =>
  readAccountTags(
    service.store,
    input.tagsRevision !== undefined ? { throughRevision: Number(input.tagsRevision) } : {},
  );

export const reportsHandlers: SliceHandlers = {
  // The profit and loss reads the tax lines in force on asOf, for its cost of goods sold group.
  "reports.get": (input, { service }) =>
    service.reports(text(input, "asOf"), revisionOf(input), {
      ...reportOptions(input),
      tags: tagsFor(service, input),
    }),
  "reports.cashFlow": async (input, { service }) => {
    const { aggregate } = await service.readAggregate(revisionOf(input));
    return compileCashFlow(aggregate.state, text(input, "asOf"), {
      ...reportOptions(input),
      tags: tagsFor(service, input),
    });
  },
  "reports.export": async (input, { service }) => {
    const { aggregate } = await service.readAggregate(revisionOf(input));
    const options = reportOptions(input);
    return exportStatement(aggregate.state, {
      statement: text(input, "statement") as ReportStatement,
      asOf: text(input, "asOf"),
      ...(options.from !== undefined ? { from: options.from } : {}),
      ...(options.basis !== undefined ? { basis: options.basis } : {}),
      ...(options.compare !== undefined ? { compare: options.compare } : {}),
      ...(options.share !== undefined ? { share: options.share } : {}),
      ...(input.accountId !== undefined ? { accountId: text(input, "accountId") } : {}),
      bookName: service.setupState()?.name ?? "",
      tags: tagsFor(service, input),
      ...(text(input, "statement") === "general-ledger"
        ? { lineDescriptions: service.postedLineDescriptions() }
        : {}),
    });
  },
  "reports.generalLedger": async (input, { service }) => {
    const { aggregate } = await service.readAggregate(revisionOf(input));
    const options = reportOptions(input);
    const ledger = compileGeneralLedger(aggregate.state, {
      asOf: text(input, "asOf"),
      page: input.page === undefined ? 1 : Number(input.page),
      ...(options.from !== undefined ? { from: options.from } : {}),
      ...(options.basis !== undefined ? { basis: options.basis } : {}),
    });
    // A Stripe payout written down by Stripe's id reads in words; the figures and the hash are untouched.
    const lines = withPayoutNames(service, aggregate.state, ledger.lines, (line) => ({
      text: line.narration,
      journalId: line.journalId,
    }));
    // A line's own description is kept beside the journal, not in it: it is added to the page as it is
    // read, and the ledger's figures and its fingerprint are the same with or without it.
    const described = service.lineDescriptionsOf(
      aggregate.state,
      ledger.lines.map((line) => line.journalId),
    );
    return {
      ...ledger,
      lines:
        described.size === 0
          ? lines
          : lines.map((line) => {
              const said = described.get(line.postingId);
              return said ? { ...line, description: said } : line;
            }),
    };
  },
  "reports.largest": async (input, { service }) => {
    const { aggregate } = await service.readAggregate(revisionOf(input));
    return compileLargest(aggregate.state, {
      asOf: text(input, "asOf"),
      ...(input.from !== undefined ? { from: text(input, "from") } : {}),
      kind: input.kind === undefined ? "expense" : (text(input, "kind") as LargestKind),
      limit: input.limit === undefined ? LARGEST_DEFAULT_LIMIT : Number(input.limit),
    });
  },
  "reports.calendar": async (_input, { service }) =>
    reportCalendar((await service.readAggregate()).aggregate.state),
  "reports.variance": async (input, context) => {
    const { service } = context;
    const { aggregate } = await service.readAggregate(revisionOf(input));
    const asOf = text(input, "asOf");
    const basis = input.basis !== undefined ? (text(input, "basis") as ReportBasis) : undefined;
    const fromInput = input.from !== undefined ? text(input, "from") : undefined;
    const booksStartOn = service.setupState()?.booksStartOn;
    const ctx = reportContext(aggregate.state, asOf, basis);
    const range = resolveRange(ctx, asOf, fromInput ?? defaultVarianceFrom(ctx, asOf));
    const window = recurringPayeeWindow(range.from, asOf, ctx.calendar.firstDate, booksStartOn);

    let payeesTotals: Pick<PayeeTotals, "months" | "rows"> | undefined;
    let payeesUnavailable = false;
    if (window !== null) {
      try {
        const rows: PayeeTotals["rows"][number][] = [];
        let months: PayeeTotals["months"];
        for (let page = 1; page <= 5; page++) {
          const reply = await callOperation<PayeeTotals>(context, "payees.totals", {
            from: window.from,
            asOf: window.to,
            byMonth: true,
            page,
            pageSize: 100,
            ...(input.revision !== undefined ? { revision: text(input, "revision") } : {}),
          });
          months = reply.months;
          rows.push(...reply.rows);
          if (reply.rows.length === 0 || page * reply.pageSize >= reply.rowCount) break;
        }
        payeesTotals = { ...(months ? { months } : {}), rows };
      } catch (cause) {
        if (cause instanceof ApplicationError) payeesUnavailable = true;
        else throw cause;
      }
    }

    return compileVariance(
      aggregate.state,
      {
        asOf,
        ...(fromInput !== undefined ? { from: fromInput } : {}),
        ...(basis !== undefined ? { basis } : {}),
        ...(input.compare !== undefined
          ? { compare: text(input, "compare") as VarianceCompare }
          : {}),
        ...(input.minAmount !== undefined ? { minAmount: text(input, "minAmount") } : {}),
        ...(input.minPercent !== undefined ? { minPercent: Number(input.minPercent) } : {}),
      },
      {
        tags: tagsFor(service, input),
        ...(booksStartOn !== undefined ? { booksStartOn } : {}),
        ...(payeesTotals !== undefined ? { payeesTotals } : {}),
        payeesUnavailable,
      },
    );
  },
  "activity.get": async (input, { service }) => {
    const activity = await service.accountActivity({
      accountId: text(input, "accountId"),
      asOf: text(input, "asOf"),
      // Omitted: read the current state. The population hash then fails with report_population_changed
      // if the book has moved since the report, which is the cheap and honest answer; a pinned
      // revision replays history and is for callers that must reproduce an old report exactly.
      ...(input.revision !== undefined ? { revision: BigInt(text(input, "revision")) } : {}),
      ...(input.populationHash !== undefined
        ? { populationHash: text(input, "populationHash") }
        : {}),
      from: text(input, "from"),
      to: text(input, "to"),
      page: input.page === undefined ? 1 : Number(input.page),
      ...(input.reportFrom !== undefined ? { reportFrom: text(input, "reportFrom") } : {}),
    });
    // Each line's status with the bank statements is product state, added after the lines are read: it is not
    // part of the population and changes no figure. A Stripe payout written down by Stripe's id reads in words;
    // the figures and the hash are untouched.
    return withReconcileStatus(service, {
      ...activity,
      rows: await withPayoutNamesRead(
        service,
        async () => (await service.readAggregate(BigInt(activity.revision))).aggregate.state,
        activity.rows,
        (row) => ({ text: row.narration, journalId: row.journalId }),
      ),
    });
  },
};
