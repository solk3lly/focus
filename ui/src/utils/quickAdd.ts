import { addDays } from "./calendar";

interface ParsedQuickAddTask {
  title: string;
  /** Canonical 24h `HH:mm`, or `null` if no explicit time was recognized. */
  time: string | null;
  /** Canonical `YYYY-MM-DD`, or `null` to default to Today. */
  date: string | null;
}

const WEEKDAY_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  sund: 0,
  mon: 1,
  monday: 1,
  mond: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  weds: 3,
  wednesday: 3,
  wednsday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const TOMORROW_WORDS = new Set([
  "tomorrow",
  "tmrw",
  "tmr",
  "tomorow",
  "tommorrow",
  "tomoroww",
  "tommorow",
  "tomoro",
]);

const TODAY_WORDS = new Set(["today", "tdy", "tonight", "tonite", "tnght"]);

function normalizeMeridiem(raw: string): "am" | "pm" | null {
  const cleaned = raw.toLowerCase().replace(/[\s.,!?;:]+/g, "");
  if (cleaned === "am" || cleaned === "a") return "am";
  if (cleaned === "pm" || cleaned === "p") return "pm";
  return null;
}

/**
 * Parses a single explicit clock time expression (NOT bare 1-2 digit numbers like "9" or "14",
 * and NOT ambiguous tokens like "9a" unless `allowLooseShort` is true via an `at`/`@` prefix).
 */
function parseExplicitTimeToken(
  token: string,
  allowLooseShort: boolean,
): string | null {
  const clean = token.trim().replace(/[.,!?;]+$/g, "").trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();

  if (lower === "noon" || lower === "midday") return "12:00";
  if (lower === "midnight") return "00:00";

  // Match explicit meridiem forms: `9am`, `9 pm`, `9:30 p.m.`, `9.30pm`, `9;30pm`, `230p`, `930a`, `6:5pm`
  const merMatch =
    /^(\d{1,4})(?:([:;.\uFF1A])(\d{1,2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?|[ap])$/i.exec(clean);
  if (merMatch) {
    const numPart = merMatch[1];
    const sep = merMatch[2];
    const minPart = merMatch[3];
    const rawMer = merMatch[4];
    const mer = normalizeMeridiem(rawMer);
    if (!mer) return null;

    const isSingleLetterMer = rawMer.replace(/[^a-z]/gi, "").length === 1;
    // Reject ambiguous "Section 9a" / "Problem 2a" unless preceded by `@`/`at`,
    // has a separator (`9:30p`, `9.30p`), or is 3-4 digits (`230p`, `1130a`).
    if (isSingleLetterMer && !sep && numPart.length <= 2 && !allowLooseShort) {
      return null;
    }

    let hours: number;
    let mins: number;
    if (sep && minPart !== undefined) {
      if (numPart.length > 2) return null;
      hours = Number(numPart);
      mins = Number(minPart);
    } else if (numPart.length <= 2) {
      hours = Number(numPart);
      mins = 0;
    } else if (numPart.length === 3) {
      hours = Number(numPart.slice(0, 1));
      mins = Number(numPart.slice(1));
    } else {
      hours = Number(numPart.slice(0, 2));
      mins = Number(numPart.slice(2));
    }

    if (hours < 1 || hours > 12 || mins < 0 || mins > 59) return null;
    if (mer === "am") {
      hours = hours === 12 ? 0 : hours;
    } else {
      hours = hours === 12 ? 12 : hours + 12;
    }
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
  }

  // Match 24h explicit separator forms: `14:30`, `9:00`, `14;30` (common colon typo),
  // and `14.30` only when explicitly introduced by `at`/`@` (so `Python 3.12` stays intact).
  const sepMatch = /^(\d{1,2})([:;.\uFF1A])(\d{2})$/.exec(clean);
  if (sepMatch) {
    const sep = sepMatch[2];
    if (sep === "." && !allowLooseShort) return null;
    const hours = Number(sepMatch[1]);
    const mins = Number(sepMatch[3]);
    if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
  }

  // When explicitly preceded by `@` or `at`, allow 3-4 digit 24h shorthand (`@1430`, `at 930`).
  if (allowLooseShort && /^\d{3,4}$/.test(clean)) {
    const hours = clean.length === 3 ? Number(clean.slice(0, 1)) : Number(clean.slice(0, 2));
    const mins = Number(clean.slice(-2));
    if (hours >= 0 && hours <= 23 && mins >= 0 && mins <= 59) {
      return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
    }
  }

  return null;
}

function isValidIsoDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function nextWeekdayIso(todayIso: string, targetDow: number, forceNextWeek: boolean): string {
  const [y, m, d] = todayIso.split("-").map(Number);
  const currentDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  let delta = (targetDow - currentDow + 7) % 7;
  if (delta === 0 || forceNextWeek) {
    delta = delta === 0 ? 7 : delta;
  }
  return addDays(todayIso, delta);
}

/**
 * Extracts a trailing or leading explicit time (including time ranges, common typos, and
 * optional `at`/`@`/`by` connectors) plus optional explicit/relative date from a quick-add task.
 *
 * Plain titles containing bare numbers (`Read chapter 9`, `CS 101`, `Python 3.12`, `Section 9a`)
 * are preserved untouched, and an input that is solely a time/date keeps its original text as title.
 */
export function parseQuickAddTask(raw: string, todayIso: string): ParsedQuickAddTask {
  const original = raw.trim();
  if (!original) return { title: "", time: null, date: null };

  let working = original;
  let time: string | null = null;
  let date: string | null = null;

  // 1. Try extracting a trailing time range (e.g. `14:00-15:30`, `2pm - 4pm`, `9:30 to 11:00`)
  const trailingRangeRe =
    /(?:^|\s+)(?:(?:at|by|around|from)\s+|@\s*)?(\d{1,4}(?:[:;.\uFF1A]\d{1,2})?(?:\s*(?:a\.?\s*m\.?|p\.?\s*m\.?|[ap]))?)\s*(?:-|–|—|to)\s*(\d{1,4}(?:[:;.\uFF1A]\d{1,2})?(?:\s*(?:a\.?\s*m\.?|p\.?\s*m\.?|[ap]))?)[.,!?]*$/i;
  const rangeMatch = trailingRangeRe.exec(working);
  if (rangeMatch) {
    const startRaw = rangeMatch[1];
    const endRaw = rangeMatch[2];
    const hasConnector = /(?:at|by|around|from)\s+|@/i.test(rangeMatch[0]);
    const startTime = parseExplicitTimeToken(startRaw, hasConnector);
    const endTime = parseExplicitTimeToken(endRaw, hasConnector);
    // Reject page ranges like `100-120` by requiring both sides to parse as explicit times.
    if (startTime && endTime) {
      const candidate = working.slice(0, rangeMatch.index).trim();
      if (candidate) {
        time = startTime;
        working = candidate;
      }
    }
  }

  // 2. Try extracting a trailing single time (e.g. `14:30`, `at 9:30 p.m.`, `@9p`, `230p`, `by noon`)
  if (!time) {
    const trailingTimeRe =
      /(?:^|\s+)(?:(at|by|around)\s+|@\s*)?((?:\d{1,4}(?:[:;.\uFF1A]\d{1,2})?\s*(?:a\.?\s*m\.?|p\.?\s*m\.?|[ap])|\d{1,2}[:;.\uFF1A]\d{2}|\d{3,4}|noon|midday|midnight))[.,!?]*$/i;
    const match = trailingTimeRe.exec(working);
    if (match) {
      const hasConnector = Boolean(match[1]) || match[0].includes("@");
      const token = match[2];
      // Require connector for standalone `noon`/`midday`/`midnight`? No, trailing `noon`/`midnight` is explicit.
      const parsed = parseExplicitTimeToken(token, hasConnector);
      if (parsed) {
        const candidate = working.slice(0, match.index).trim();
        if (candidate) {
          time = parsed;
          working = candidate;
        }
      }
    }
  }

  // 3. Try extracting a trailing date (`tomorrow`, `tmrw`, `today`, `tonight`, `2027-01-05`, `on fri`, `next mon`)
  const tryStripTrailingDate = (text: string): { next: string; date: string } | null => {
    const isoMatch = /(?:^|\s+)(?:on\s+)?(\d{4}-\d{2}-\d{2})[.,!?]*$/i.exec(text);
    if (isoMatch && isValidIsoDate(isoMatch[1])) {
      const candidate = text.slice(0, isoMatch.index).trim();
      if (candidate) return { next: candidate, date: isoMatch[1] };
    }

    const relMatch = /(?:^|\s+)(?:for\s+|on\s+)?([a-z]+)[.,!?]*$/i.exec(text);
    if (relMatch) {
      const word = relMatch[1].toLowerCase();
      if (TOMORROW_WORDS.has(word)) {
        const candidate = text.slice(0, relMatch.index).trim();
        if (candidate) return { next: candidate, date: addDays(todayIso, 1) };
      }
      if (TODAY_WORDS.has(word)) {
        const candidate = text.slice(0, relMatch.index).trim();
        if (candidate) return { next: candidate, date: todayIso };
      }
    }

    const wdMatch = /(?:^|\s+)(on|next)\s+([a-z]+)[.,!?]*$/i.exec(text);
    if (wdMatch) {
      const dow = WEEKDAY_MAP[wdMatch[2].toLowerCase()];
      if (dow !== undefined) {
        const candidate = text.slice(0, wdMatch.index).trim();
        if (candidate) {
          return {
            next: candidate,
            date: nextWeekdayIso(todayIso, dow, wdMatch[1].toLowerCase() === "next"),
          };
        }
      }
    }

    return null;
  };

  const trailingDate = tryStripTrailingDate(working);
  if (trailingDate) {
    working = trailingDate.next;
    date = trailingDate.date;
  }

  // 4. If no time was found at the end, check for a leading explicit time (`14:30 Math lecture`, `@9am Review`)
  if (!time) {
    const leadingTimeRe =
      /^(?:@\s*)?((?:\d{1,4}(?:[:;.\uFF1A]\d{1,2})?\s*(?:a\.?\s*m\.?|p\.?\s*m\.?|[ap])|\d{1,2}[:;.\uFF1A]\d{2}|noon|midday|midnight))\s+(.+)$/i;
    const leadMatch = leadingTimeRe.exec(working);
    if (leadMatch) {
      const hasAt = working.startsWith("@");
      const parsed = parseExplicitTimeToken(leadMatch[1], hasAt);
      const rest = leadMatch[2].trim();
      if (parsed && rest) {
        time = parsed;
        working = rest;
      }
    }
  }

  // Strip stray trailing connector if date was stripped after time (`Submit essay at` -> shouldn't happen, but safe)
  const finalTitle = working.trim();
  if (!finalTitle) {
    return { title: original, time: null, date: null };
  }

  return { title: finalTitle, time, date };
}
