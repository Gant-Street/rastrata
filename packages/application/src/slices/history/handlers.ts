import { describePrincipal } from "../../agent/principal.ts";
import { fiscalYearViews, periodViews } from "../../calendar/periods.ts";
import { ApplicationError } from "../../errors.ts";
import { importHistory, previewHistory, type HistoryInput } from "../../history/run.ts";
import { historyStatus } from "../../history/status.ts";
import { tieOut, type TieOutInput } from "../../history/tie-out.ts";
import { serialized } from "../shadow/queue.ts";
import type { SliceHandlers } from "../types.ts";
import { historyStore } from "./store.ts";

export const historyHandlers: SliceHandlers = {
  "history.status": (_input, { service }) => historyStatus(service),
  "history.preview": (input, { service }) =>
    previewHistory(service, input as unknown as HistoryInput),
  "history.tieOut": (input, { service }) => tieOut(service, input as unknown as TieOutInput),
  "history.recordTieOut": (input, { service, access, operationId }) =>
    service.retainAsyncRequest(operationId, "history.recordTieOut", input, () =>
      serialized(service, async () => {
        const request = input as unknown as TieOutInput;
        const result = await tieOut(service, request);
        if (result.asOf !== null && result.problemCount === 0) {
          const { aggregate } = await service.readAggregate();
          const years = fiscalYearViews(periodViews(aggregate.state, service.today(), null));
          const year = years.find(
            (item) =>
              result.asOf !== null && result.asOf >= item.startsOn && result.asOf <= item.endsOn,
          );
          historyStore(service).recordTieOut({
            asOf: result.asOf,
            fiscalYear: year?.fiscalYear ?? null,
            file: request.file,
            tied: result.tied,
            differing: result.differing,
            unmapped: result.unmapped.length,
            checkedAt: service.now(),
            principal: describePrincipal(access.principal),
          });
        }
        return result;
      }),
    ),
  "history.import": (input, { service, access, operationId }) => {
    // Adding accounts to the book is a change of its configuration, which `post` alone does not allow.
    const adds = ((input as unknown as HistoryInput).map ?? []).some(
      (pair) => pair.add !== undefined,
    );
    if (adds && !access.permissions.includes("configure"))
      throw new ApplicationError(
        "permission_denied",
        access.principal?.kind === "token"
          ? `Adding accounts requires configure permission; this token grants ${access.permissions.join(", ") || "nothing"}`
          : "Adding accounts requires configure permission",
        403,
      );
    return service.retainAsyncRequest(operationId, "history.import", input, () =>
      serialized(service, () =>
        importHistory(service, input as unknown as HistoryInput, {
          by: describePrincipal(access.principal),
          operation: "history.import",
        }),
      ),
    );
  },
};
