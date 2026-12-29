import type { ScheduleKind, TimetableDayEntry } from "../../types";

export const WEEKDAY_OPTIONS = [
  { value: 0, label: "Sun" },
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
] as const;

export const KIND_LABELS: Record<ScheduleKind, string> = {
  class: "Class",
  study: "Study",
  task: "Task",
  event: "Event",
  work: "Work",
};

export function KindOptions() {
  return Object.entries(KIND_LABELS).map(([kind, label]) => (
    <option key={kind} value={kind}>
      {label}
    </option>
  ));
}

export interface SelectedTimetableItem {
  entry: TimetableDayEntry;
  date: string;
}

export const HOUR_HEIGHT_PX = 48;
export const PX_PER_MIN = HOUR_HEIGHT_PX / 60;

export function formatHourAxis(hour: number, timeFormat: "12h" | "24h"): string {
  const hh = `${String(hour).padStart(2, "0")}:00`;
  if (timeFormat === "24h") return hh;
  const suffix = hour % 24 >= 12 ? "p" : "a";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}${suffix}`;
}

export function addOneHour(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return "10:00";
  const total = Math.min(23 * 60 + 55, h * 60 + m + 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function extractUrlHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname || rawUrl;
  } catch {
    return rawUrl;
  }
}
