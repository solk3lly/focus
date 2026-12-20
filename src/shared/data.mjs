export const DEFAULT_TIMEZONE = "Asia/Singapore";
export const STUDY_DAY_START_HOUR = 5;

const DAY_MS = 86400000;
const STUDY_DAY_OFFSET_MS = STUDY_DAY_START_HOUR * 3600000;

export const COMMON_TIMEZONES = Object.freeze([
  ["Asia/Jakarta", "WIB · Jakarta (UTC+7)"],
  ["Asia/Makassar", "WITA · Makassar (UTC+8)"],
  ["Asia/Singapore", "Singapore / Kuala Lumpur (UTC+8)"],
  ["Asia/Jayapura", "WIT · Jayapura (UTC+9)"],
  ["Asia/Bangkok", "Bangkok (UTC+7)"],
  ["Asia/Manila", "Manila (UTC+8)"],
  ["Asia/Tokyo", "Tokyo (UTC+9)"],
  ["Asia/Seoul", "Seoul (UTC+9)"],
  ["Asia/Kolkata", "India (UTC+5:30)"],
  ["Asia/Dubai", "Dubai (UTC+4)"],
  ["UTC", "UTC (UTC+0)"],
  ["Europe/London", "London (Europe/London)"],
  ["Europe/Berlin", "Berlin / Paris (CET)"],
  ["America/New_York", "New York (Eastern)"],
  ["America/Chicago", "Chicago (Central)"],
  ["America/Denver", "Denver (Mountain)"],
  ["America/Los_Angeles", "Los Angeles (Pacific)"],
  ["America/Sao_Paulo", "Sao Paulo (BRT)"],
  ["Australia/Sydney", "Sydney (Australia/Sydney)"],
  ["Pacific/Auckland", "Auckland (Pacific/Auckland)"],
]);

const FIXED_OFFSETS_MS = new Map([
  ["UTC", 0],
  ["Etc/UTC", 0],
  ["Asia/Jakarta", 7 * 3600000],
  ["Asia/Bangkok", 7 * 3600000],
  ["Asia/Singapore", 8 * 3600000],
  ["Asia/Makassar", 8 * 3600000],
  ["Asia/Kuala_Lumpur", 8 * 3600000],
  ["Asia/Manila", 8 * 3600000],
  ["Asia/Jayapura", 9 * 3600000],
  ["Asia/Tokyo", 9 * 3600000],
  ["Asia/Seoul", 9 * 3600000],
  ["Asia/Kolkata", 5.5 * 3600000],
  ["Asia/Dubai", 4 * 3600000],
]);
const MODERN_EPOCH_MS = Date.UTC(1990, 0, 1);
const MAX_CACHE_ENTRIES = 4096;

let activeTimeZone = DEFAULT_TIMEZONE;
let activeDayStartHour = STUDY_DAY_START_HOUR;
let activeFormatLocale = "en-US";

export function getActiveFormatLocale() {
  return activeFormatLocale;
}

export function setActiveFormatLocale(locale) {
  const next = typeof locale === "string" && locale.trim() && locale !== "follow" ? locale.trim() : "en-US";
  if (next !== activeFormatLocale) {
    activeFormatLocale = next;
    dateLabelFormatters.clear();
    dateLabelCache.clear();
  }
  return activeFormatLocale;
}

export function getActiveDayStartHour() {
  return activeDayStartHour;
}

export function setActiveDayStartHour(hour) {
  const n = Number(hour);
  activeDayStartHour = Number.isFinite(n) ? Math.max(0, Math.min(12, Math.trunc(n))) : STUDY_DAY_START_HOUR;
  dayStartCaches.clear();
  return activeDayStartHour;
}
const partsFormatters = new Map();
const tzValidity = new Map();
const dayOffsetCaches = new Map();
const dayStartCaches = new Map();
const utcDayStringCache = new Map();
const dateLabelFormatters = new Map();
const dateLabelCache = new Map();

function trimCache(map, limit = MAX_CACHE_ENTRIES) {
  if (map.size >= limit) map.clear();
}

export function formatUtcDay(utcDayNum) {
  let str = utcDayStringCache.get(utcDayNum);
  if (str === undefined) {
    trimCache(utcDayStringCache, 8192);
    str = new Date(utcDayNum * DAY_MS).toISOString().slice(0, 10);
    utcDayStringCache.set(utcDayNum, str);
  }
  return str;
}

export function isValidIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) {
    return false;
  }
  const y = Number(value.slice(0, 4));
  const m = Number(value.slice(5, 7));
  const d = Number(value.slice(8, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

export function isValidTimeZone(tz) {
  if (typeof tz !== "string") return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (tzValidity.has(trimmed)) return tzValidity.get(trimmed);
  let valid = false;
  try {
    new Intl.DateTimeFormat("en-US", {timeZone: trimmed});
    valid = true;
  } catch {
    valid = false;
  }
  tzValidity.set(trimmed, valid);
  return valid;
}

export function getActiveTimeZone() {
  return activeTimeZone;
}

export function setActiveTimeZone(tz) {
  if (isValidTimeZone(tz)) activeTimeZone = tz.trim();
  else activeTimeZone = DEFAULT_TIMEZONE;
  return activeTimeZone;
}

export function detectBrowserTimeZone() {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(detected) ? detected : DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function resolveZone(tz) {
  if (tz === activeTimeZone || !tz) return activeTimeZone;
  return isValidTimeZone(tz) ? tz.trim() : activeTimeZone;
}

function getPartsFormatter(tz) {
  let fmt = partsFormatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      hourCycle: "h23",
    });
    partsFormatters.set(tz, fmt);
  }
  return fmt;
}

function rawTimeZoneOffsetMs(ms, safeTz) {
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const {type, value} of getPartsFormatter(safeTz).formatToParts(new Date(ms))) {
    if (type === "year") year = Number(value);
    else if (type === "month") month = Number(value);
    else if (type === "day") day = Number(value);
    else if (type === "hour") hour = Number(value);
    else if (type === "minute") minute = Number(value);
    else if (type === "second") second = Number(value);
  }
  const asUtc = Date.UTC(year, month - 1, day, hour % 24, minute, second);
  const baseSec = Math.floor(ms / 1000) * 1000;
  return Math.round((asUtc - baseSec) / 60000) * 60000;
}

export function timeZoneOffsetMs(timestamp = Date.now(), tz = activeTimeZone) {
  const safeTz = resolveZone(tz);
  const ms = Number.isFinite(timestamp) ? timestamp : Date.now();
  if (ms >= MODERN_EPOCH_MS) {
    const fixed = FIXED_OFFSETS_MS.get(safeTz);
    if (fixed !== undefined) return fixed;
  }
  // Cache constant UTC-day offsets for DST zones (~363 of 365 days/year need zero Intl calls after warmup).
  let zoneCache = dayOffsetCaches.get(safeTz);
  if (!zoneCache) {
    zoneCache = new Map();
    dayOffsetCaches.set(safeTz, zoneCache);
  }
  const utcDay = Math.floor(ms / DAY_MS);
  let cached = zoneCache.get(utcDay);
  if (cached === undefined) {
    trimCache(zoneCache);
    const o1 = rawTimeZoneOffsetMs(utcDay * DAY_MS, safeTz);
    const o2 = rawTimeZoneOffsetMs((utcDay + 1) * DAY_MS - 1000, safeTz);
    cached = o1 === o2 ? o1 : null;
    zoneCache.set(utcDay, cached);
  }
  return cached !== null ? cached : rawTimeZoneOffsetMs(ms, safeTz);
}

export function localDateTimeToUtc(date, hour, minute = 0, tz = activeTimeZone) {
  const safeTz = resolveZone(tz);
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  const guess = Date.UTC(y, m - 1, d, hour, minute, 0);
  if (!Number.isFinite(guess)) return NaN;
  if (guess >= MODERN_EPOCH_MS) {
    const fixed = FIXED_OFFSETS_MS.get(safeTz);
    if (fixed !== undefined) return guess - fixed;
  }
  const offset1 = timeZoneOffsetMs(guess, safeTz);
  let candidate = guess - offset1;
  const offset2 = timeZoneOffsetMs(candidate, safeTz);
  if (offset2 !== offset1) candidate = guess - offset2;
  // Map nonexistent Spring Forward gap times consistently forward into the post-transition hour.
  const checkOffset = timeZoneOffsetMs(candidate, safeTz);
  const checkLocal = candidate + checkOffset;
  const checkDay = Math.floor(checkLocal / DAY_MS);
  const checkMin = Math.floor((checkLocal - checkDay * DAY_MS) / 60000);
  if (checkMin !== hour * 60 + minute) {
    const afterOffset = timeZoneOffsetMs(candidate + 3600000, safeTz);
    if (afterOffset > checkOffset) {
      candidate = guess - checkOffset;
    }
  }
  return candidate;
}

export function cachedStudyDayStart(date, tz = activeTimeZone) {
  const safeTz = resolveZone(tz);
  let zoneCache = dayStartCaches.get(safeTz);
  if (!zoneCache) {
    zoneCache = new Map();
    dayStartCaches.set(safeTz, zoneCache);
  }
  let ms = zoneCache.get(date);
  if (ms === undefined) {
    trimCache(zoneCache);
    ms = localDateTimeToUtc(date, activeDayStartHour, 0, safeTz);
    zoneCache.set(date, ms);
  }
  return ms;
}

export function formatTimeWithSecondsOffset(timestamp, offsetMs = null) {
  const offset = offsetMs == null ? timeZoneOffsetMs(timestamp) : offsetMs;
  return new Date(timestamp + offset).toISOString().slice(11, 19);
}

export function timeZoneLabel(tz = activeTimeZone, at = Date.now()) {
  const offsetMin = Math.round(timeZoneOffsetMs(at, tz) / 60000);
  if (offsetMin === 0) return "UTC";
  const sign = offsetMin > 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return mins ? `UTC${sign}${hours}:${String(mins).padStart(2, "0")}` : `UTC${sign}${hours}`;
}

export function formatTimeOffset(timestamp, offsetMs = null) {
  const offset = offsetMs == null ? timeZoneOffsetMs(timestamp) : offsetMs;
  return new Date(timestamp + offset).toISOString().slice(11, 16);
}

export function localHourOf(timestamp, offsetMs = null) {
  const offset = offsetMs == null ? timeZoneOffsetMs(timestamp) : offsetMs;
  return new Date(timestamp + offset).getUTCHours();
}

export function studyDayClockOffset(minutes, startOffsetMs = STUDY_DAY_OFFSET_MS) {
  return new Date(Math.round(minutes * 60000) + startOffsetMs).toISOString().slice(11, 19);
}

export function daysInMonthOf(date) {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function todayKey(now = new Date(), tz = activeTimeZone) {
  const safeTz = resolveZone(tz);
  const ms = now instanceof Date ? now.getTime() : Number(now);
  const offset = timeZoneOffsetMs(ms, safeTz);
  return formatUtcDay(Math.floor((ms + offset) / DAY_MS));
}

export function shiftDay(date, step) {
  if (!isValidIsoDate(date) || !Number.isFinite(step)) return "";
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  return formatUtcDay(Math.floor(Date.UTC(y, m - 1, d) / DAY_MS) + Math.trunc(step));
}

function getDateLabelFormatter(fields) {
  const key = `${activeFormatLocale}|${fields.weekday ?? ""}|${fields.year ?? ""}|${fields.month ?? ""}|${fields.day ?? ""}`;
  let entry = dateLabelFormatters.get(key);
  if (!entry) {
    entry = {key, fmt: new Intl.DateTimeFormat(activeFormatLocale, {...fields, timeZone: "UTC"})};
    dateLabelFormatters.set(key, entry);
  }
  return entry;
}

const DEFAULT_DATE_FIELDS = Object.freeze({month: "short", day: "numeric"});

export function dateLabel(date, fields = DEFAULT_DATE_FIELDS) {
  if (!isValidIsoDate(date)) return "Unknown date";
  const {key, fmt} = getDateLabelFormatter(fields);
  const cacheKey = `${key}:${date}`;
  let label = dateLabelCache.get(cacheKey);
  if (label === undefined) {
    trimCache(dateLabelCache);
    label = fmt.format(new Date(`${date}T00:00:00Z`));
    dateLabelCache.set(cacheKey, label);
  }
  return label;
}

export function dateRange(first, length) {
  if (length <= 0) return [];
  const y = Number(first.slice(0, 4));
  const m = Number(first.slice(5, 7));
  const d = Number(first.slice(8, 10));
  const startDay = Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
  const out = new Array(length);
  for (let i = 0; i < length; i++) out[i] = formatUtcDay(startDay + i);
  return out;
}

export function monthGrid(date, weekStart = 1) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}/.test(date)) return [];
  const monthPrefix = date.slice(0, 7);
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return [];
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const firstMs = Date.UTC(y, m - 1, 1);
  const startOffset = [0, 1, 6].includes(Number(weekStart)) ? Number(weekStart) : 1;
  const lead = (new Date(firstMs).getUTCDay() - startOffset + 7) % 7;
  const totalCells = Math.ceil((lead + daysInMonth) / 7) * 7;
  const startDay = Math.floor(firstMs / DAY_MS) - lead;
  const out = new Array(totalCells);
  for (let i = 0; i < totalCells; i++) {
    const day = formatUtcDay(startDay + i);
    out[i] = {day, inMonth: day.slice(0, 7) === monthPrefix};
  }
  return out;
}

export function shiftMonth(date, delta) {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return formatUtcDay(Math.floor(Date.UTC(y, m - 1 + delta, 1) / DAY_MS));
}

export function duration(seconds, format = "compact") {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const clamped = Math.max(0, seconds);
  if (format === "decimal") return `${Number((clamped / 3600).toFixed(1))}h`;
  if (format === "minutes") return `${Math.round(clamped / 60)} min`;
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  if (hours) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  return minutes ? `${minutes}m` : `${Math.floor(clamped)}s`;
}

export function clockLabel(timestamp, format = "24h", tz = activeTimeZone) {
  const safeTz = resolveZone(tz);
  const options = {timeZone: safeTz, hour: "2-digit", minute: "2-digit"};
  if (format === "12h") options.hour12 = true;
  else if (format === "24h") options.hour12 = false;
  const locale = format === "system" ? (activeFormatLocale || undefined) : activeFormatLocale;
  return new Intl.DateTimeFormat(locale, options).format(new Date(timestamp));
}

export function studyDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0 min";
  return seconds < 60 ? duration(seconds) : `${Math.floor(seconds / 60)} min`;
}

export function clockText(seconds) {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor(safe / 60) % 60;
  const s = safe % 60;
  return `${h < 10 ? "0" : ""}${h}:${m < 10 ? "0" : ""}${m}:${s < 10 ? "0" : ""}${s}`;
}
