import type { SelectItem } from "../select-field";
import type { SettingsView } from "./types";
import { words } from "./words";

/** The schedules a person picks from, in hours, as Time Machine and Synology offer them. */
const SCHEDULES = [1, 24, 168] as const;
const OFF = "off";

/** The choice the settings stand for: "24", or "off". */
export function scheduleOf(settings: SettingsView): string {
  return settings.enabled ? String(settings.intervalHours) : OFF;
}

/** The choices: every hour, day or week, and off, with the schedule in force kept when it is none of those (a
 * book set to every 6 hours from the command line still says so, and saving does not change it). */
export function scheduleItems(settings: SettingsView): SelectItem[] {
  const hours = new Set<number>(SCHEDULES);
  if (settings.enabled) hours.add(settings.intervalHours);
  return [
    ...[...hours]
      .sort((left, right) => left - right)
      .map((value) => ({ value: String(value), label: words.scheduleChoice(value) })),
    { value: OFF, label: words.scheduleNever },
  ];
}

/**
 * The settings a schedule stands for. Only the schedule changes: what is kept, whether each backup is checked and
 * the rest stay as they are (they are the command line's and the API's, with their defaults). The warning about
 * checks that stopped follows the schedule, at least two of its turns, because the service refuses a warning that
 * comes before the next backup is due.
 */
export function withSchedule(settings: SettingsView, choice: string): SettingsView {
  if (choice === OFF) return { ...settings, enabled: false };
  const intervalHours = Number(choice);
  return {
    ...settings,
    enabled: true,
    intervalHours,
    warnAfterHours: Math.min(8760, Math.max(settings.warnAfterHours, intervalHours * 2)),
  };
}
