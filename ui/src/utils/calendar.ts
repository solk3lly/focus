const toIso = (date: Date) => date.toISOString().slice(0, 10);
const fromIso = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);

/** The current day (`YYYY-MM-DD`) in `timezone` if provided, otherwise on this device. */
export function todayIso(timezone?: string): string {
  const now = new Date();
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(now);
      const y = parts.find((p) => p.type === "year")?.value;
      const m = parts.find((p) => p.type === "month")?.value;
      const d = parts.find((p) => p.type === "day")?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
      // Fall back to local device clock if timezone is invalid.
    }
  }
  return toIso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

export function addDays(isoDate: string, days: number): string {
  const date = fromIso(isoDate);
  date.setUTCDate(date.getUTCDate() + days);
  return toIso(date);
}

/** The same day in another month, or that month's last day when it is shorter. */
export function addMonths(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return toIso(new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay))));
}

/** Six weeks from Monday that hold the month `YYYY-MM`. The fixed height keeps things still. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const start = addDays(first, -((fromIso(first).getUTCDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** `2026-12-25` as "25 Dec 2026". */
export function formatFullDate(isoDate: string): string {
  const date = fromIso(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Returns an ISO-8601 UTC timestamp corresponding to 12:00:00 local wall time on `isoDate`
 * in `timezone` (preventing +/-1 day shifts when the device timezone differs from the app's).
 */
export function localNoonIsoInTimezone(isoDate: string, timezone?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return new Date().toISOString();
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const approxUtcMs = Date.UTC(y, mo - 1, d, 12, 0, 0);
  if (!timezone) return new Date(approxUtcMs).toISOString();
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(new Date(approxUtcMs));
    const num = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const tzH = num("hour") === 24 ? 0 : num("hour");
    const tzWallAsUtcMs = Date.UTC(num("year"), num("month") - 1, num("day"), tzH, num("minute"), num("second"));
    const offsetMs = tzWallAsUtcMs - approxUtcMs;
    return new Date(approxUtcMs - offsetMs).toISOString();
  } catch {
    return new Date(approxUtcMs).toISOString();
  }
}
