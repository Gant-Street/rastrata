import type { Advisor } from "../types.ts";
import { projectSchedules } from "./logic.ts";
import { schedulesStore } from "./store.ts";

/** Advise on period close when active monthly schedules have unposted installments dated in or
 * before the period being closed. */
export const schedulesAdvisor: Advisor = async ({ service, kind, command, state }) => {
  if (kind !== "closePeriod" || command.type !== "closePeriod") return [];
  const period = state.periods.find((item) => item.id === command.periodId);
  if (!period) return [];
  const store = schedulesStore(service);
  const projected = projectSchedules(state, store.list(), period.endsOn as string);
  let dueCount = 0;
  for (const item of projected) {
    if (item.schedule.status === "active") dueCount += item.schedule.dueCount;
  }
  if (dueCount === 0) return [];
  return [
    {
      code: "schedules_due",
      message: `${dueCount} scheduled ${dueCount === 1 ? "entry is" : "entries are"} due on or before ${period.endsOn}. Post scheduled entries before closing ${period.label} ${period.startsOn.slice(0, 4)}.`,
    },
  ];
};
