import {validateThemePack, listAllThemes} from "./theme-packs.mjs";
import {normalizeHex} from "./color-contrast.mjs";

export const SETTINGS_SCHEMA_VERSION = 1;
export const RESET_SYMBOL = Symbol("reset");

export const SETTINGS_SECTIONS = Object.freeze([
  {id: "appearance", order: 0, icon: "paintbrush", labelKey: "category.appearance"},
  {id: "language", order: 1, icon: "globe", labelKey: "category.language"},
  {id: "timer", order: 2, icon: "timer", labelKey: "category.timer"},
  {id: "goals", order: 3, icon: "target", labelKey: "category.goals"},
  {id: "calendar", order: 4, icon: "calendar-days", labelKey: "category.calendar"},
  {id: "statistics", order: 5, icon: "chart-no-axes-column", labelKey: "category.statistics"},
  {id: "reading", order: 6, icon: "book-open-text", labelKey: "category.reading"},
  {id: "workspace", order: 7, icon: "panel-left", labelKey: "category.workspace"},
  {id: "keyboard", order: 8, icon: "keyboard", labelKey: "category.keyboard"},
  {id: "notifications", order: 9, icon: "bell", labelKey: "category.notifications"},
  {id: "desktop", order: 10, icon: "monitor", labelKey: "category.desktop", desktopOnly: true},
  {id: "privacy-data", order: 11, icon: "shield", labelKey: "category.privacy-data"},
]);

export const SETTINGS_REGISTRY = [];

const FORBIDDEN = new Set(["__proto__", "constructor", "prototype", "__unset__"]);
const isPlainObject = v => Boolean(v) && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;
const byteLength = v => new TextEncoder().encode(v).length;

function isCleanValue(v, depth = 0) {
  if (depth > 6 || v == null) return false;
  if (typeof v === "number") return Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER;
  if (typeof v === "string") return !FORBIDDEN.has(v) && !/[<>]/.test(v.replace(/^(>=|<=)$/, ""));
  if (typeof v === "boolean") return true;
  if (Array.isArray(v)) return v.every(x => isCleanValue(x, depth + 1));
  if (isPlainObject(v)) return Object.entries(v).every(([k, x]) => !FORBIDDEN.has(k) && isCleanValue(x, depth + 1));
  return false;
}

const range = (min, max, step = 1) => ({min, max, step});
const choices = (...list) => ({choices: list});
const hexType = {type: "hex", check: v => v === "" || Boolean(normalizeHex(v))};
const column = (path, extra = {}) => ({kind: "column", path, ...extra});
const desktopOption = (path, extra = {}) => ({kind: "studyOptionsDesktop", path, ...extra});
const readingPref = (path, extra = {}) => ({kind: "readingPreferences", path, safeModeBypass: true, ...extra});
const userSetting = (path, extra = {}) => ({kind: "userSettings", path, ...extra});

export const locales = ["en-GB", "en-US", "id-ID", "es-ES", "fr-FR", "ru-RU"];
export const cardKeys = ["duration", "sessions", "days", "streak", "avgDay", "progress"];
export const navTabKeys = ["timer", "calendar", "stats", "progress"];
export const BUILT_IN_PRESET_IDS = Object.freeze(new Set(["stopwatch", "spark5", "focus25", "focus50", "custom"]));
export const WEEKDAY_KEYS = Object.freeze(["sun", "mon", "tue", "wed", "thu", "fri", "sat"]);

export const fonts = Object.freeze({
  default: "",
  figtree: "Figtree, sans-serif",
  instrument: "Instrument Sans, sans-serif",
  nunito: "Nunito, sans-serif",
  literata: "ReaderLiterata, serif",
  vintage: "ReaderOldStandard, serif",
  dyslexic: "OpenDyslexic, sans-serif",
  system: "system-ui, sans-serif",
  mono: "ui-monospace, monospace",
});

const subsetOf = keys => v => Array.isArray(v) && new Set(v).size === v.length && v.every(k => keys.includes(k));
const isIdentifier = v => typeof v === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(v) && !FORBIDDEN.has(v);
const isValidClockTime = v => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const namedList = (max, valid) => v =>
  Array.isArray(v) && v.length <= max && new Set(v.map(x => x?.id)).size === v.length
  && v.every(x => isPlainObject(x) && isIdentifier(x.id) && typeof x.name === "string" && x.name.trim().length > 0 && x.name.length <= 80 && valid(x));

const VALID_SHORTCUT_ACTIONS = new Set([
  "toggleTimer", "toggleBreak", "viewTimer", "viewCalendar", "viewStats", "viewProgress", "toggleDialog",
]);

function add(section, key, defaultValue, options = {}) {
  const {kind = "uiPreferences", path = key, control, ...rest} = options;
  const type = options.type ?? (options.choices ? "choice" : Array.isArray(defaultValue) ? "array" : typeof defaultValue);
  SETTINGS_REGISTRY.push({
    key,
    section,
    type,
    control: control ?? type,
    default: defaultValue,
    storage: {kind, path},
    safeModeBypass: section === "appearance",
    desktopOnly: section === "desktop",
    webOnly: false,
    ...rest,
  });
}

// 1. Appearance and Themes (29)
add("appearance", "appearance", "auto", column("appearance", {...choices("auto", "light", "dark"), control: "scheme-cards"}));
add("appearance", "accent", "spruce", column("accent", {...choices("spruce", "cobalt", "ochre"), control: "accent-swatches"}));
add("appearance", "themeId", "", {type: "theme", control: "theme-gallery", check: id => !id || /^custom-[a-z0-9-]+$/.test(id) || listAllThemes().some(p => p.id === id)});
add("appearance", "customThemes", [], {control: "theme-studio", check: namedList(24, p => p.id.startsWith("custom-") && validateThemePack(p).ok)});
add("appearance", "separateModeThemes", false, {control: "switch"});
add("appearance", "lightThemeId", "", {type: "theme", control: "theme-select", check: id => !id || /^custom-[a-z0-9-]+$/.test(id) || listAllThemes().some(p => p.id === id)});
add("appearance", "darkThemeId", "", {type: "theme", control: "theme-select", check: id => !id || /^custom-[a-z0-9-]+$/.test(id) || listAllThemes().some(p => p.id === id)});
add("appearance", "oddThemeMode", "follow", {...choices("follow", "custom"), control: "segmented"});
add("appearance", "oddThemeId", "", {type: "theme", control: "theme-select", check: id => !id || /^custom-[a-z0-9-]+$/.test(id) || listAllThemes().some(p => p.id === id)});
for (const key of ["accentHex", "bgHex", "fgHex", "mutedHex"]) {
  add("appearance", key, "", {...hexType, control: "color-hex"});
}
for (const mode of ["light", "dark"]) {
  add("appearance", `${mode}Overrides`, {}, {
    control: "mode-overrides",
    check: v => Object.entries(v).every(([k, x]) => ["accentHex", "bgHex", "fgHex", "mutedHex"].includes(k) && Boolean(normalizeHex(x))),
  });
}
add("appearance", "autoAdjustContrast", false, {control: "switch"});
add("appearance", "contrast", 100, {...range(80, 130), control: "range", unit: "percent"});
for (const [prefix, min, max] of [["ui", 85, 130], ["content", 85, 140], ["timer", 75, 140]]) {
  add("appearance", `${prefix}Font`, "default", {...choices(...Object.keys(fonts)), control: "font-select"});
  add("appearance", `${prefix}FontScale`, 100, {...range(min, max), control: "range", unit: "percent"});
}
add("appearance", "density", "comfortable", {...choices("compact", "comfortable", "spacious"), control: "segmented"});
add("appearance", "radius", "balanced", {...choices("sharp", "balanced", "round"), control: "segmented"});
add("appearance", "reduceMotion", "system", {...choices("system", "on", "off"), control: "segmented"});
add("appearance", "contentWidth", "comfortable", {...choices("comfortable", "wide", "full"), control: "segmented"});
add("appearance", "glassOpacity", 100, {...range(50, 100), control: "range", unit: "percent"});
add("appearance", "customCss", "", {control: "token-editor", check: v => byteLength(v) <= 8192});

// 2. Language and Formatting (4)
add("language", "locale", "id-ID", column("locale", {...choices(...locales), control: "select"}));
add("language", "formatLocale", "follow", {...choices("follow", ...locales), control: "select"});
add("language", "durationFormat", "compact", {...choices("compact", "decimal", "minutes"), control: "segmented"});
add("language", "timeFormat", "24h", {...choices("24h", "12h", "system"), control: "segmented"});

// 3. Study Timer and Sessions (19)
add("timer", "timerPreset", "stopwatch", column("timer_preset", {
  type: "preset",
  control: "preset-select",
  check: v => BUILT_IN_PRESET_IDS.has(v) || isIdentifier(v),
}));
add("timer", "customWork", 45, column("custom_work", {...range(1, 240), control: "number", unit: "minutes"}));
add("timer", "customRest", 10, column("custom_rest", {...range(0, 180), control: "number", unit: "minutes"}));
add("timer", "timerPresets", [], {
  control: "preset-list",
  check: namedList(32, p =>
    !BUILT_IN_PRESET_IDS.has(p.id)
    && Number.isInteger(p.workMinutes) && p.workMinutes >= 1 && p.workMinutes <= 240
    && Number.isInteger(p.restMinutes) && p.restMinutes >= 0 && p.restMinutes <= 180),
});
add("timer", "timerStyle", "digits", {...choices("digits", "ring", "minimal", "split"), control: "segmented"});
add("timer", "timerDirection", "auto", {...choices("auto", "countdown", "countup"), control: "segmented"});
add("timer", "sparkWarmupMinutes", 5, {...range(1, 30), control: "range", unit: "minutes"});
add("timer", "autoBreak", false, {kind: "studyOptions", path: "autoBreak", control: "switch"});
add("timer", "longBreakEnabled", false, {control: "switch"});
add("timer", "longBreakEvery", 4, {...range(2, 12), control: "number", unit: "cycles"});
add("timer", "longBreakMinutes", 20, {...range(5, 60), control: "number", unit: "minutes"});
add("timer", "autoStartNextFocus", false, {control: "switch"});
add("timer", "overtimeMode", "stop", {...choices("stop", "continue", "notify"), control: "segmented"});
add("timer", "minSessionSeconds", 1, {...range(1, 1800), control: "number", unit: "seconds"});
add("timer", "strictMode", "off", {...choices("off", "limited", "locked"), control: "segmented"});
add("timer", "maxPauses", 2, {...range(0, 10), control: "number", unit: "pauses"});
add("timer", "sessionNoteMode", "optional", {...choices("off", "optional", "required"), control: "segmented"});
add("timer", "warnOnClose", false, column("warn_on_close", {control: "switch"}));
add("timer", "faviconMode", "bar", {...choices("bar", "ring", "minutes", "off"), control: "segmented"});

// 4. Study Goals and Streaks (6)
add("goals", "dailyGoalMinutes", 240, userSetting("daily_goal_minutes", {...range(15, 1440), control: "number", unit: "minutes"}));
add("goals", "dailyGoalsByWeekday", {}, {
  control: "weekday-goals",
  check: v => Object.entries(v).every(([k, x]) => WEEKDAY_KEYS.includes(k) && Number.isInteger(x) && x >= 15 && x <= 1440),
});
add("goals", "streakMinMinutes", 60, userSetting("streak_min_minutes", {...range(5, 720), control: "number", unit: "minutes"}));
add("goals", "streakRestDays", [], {
  control: "weekday-chips",
  check: v => v.length <= 6 && new Set(v).size === v.length && v.every(d => Number.isInteger(d) && d >= 0 && d <= 6),
});
add("goals", "timeZone", "Asia/Singapore", userSetting("time_zone", {
  control: "timezone-select",
  check: v => typeof v === "string" && v.trim().length > 0 && Boolean(Intl.DateTimeFormat("en", {timeZone: v})),
}));
add("goals", "dayStartHour", 5, userSetting("day_start_hour", {...range(0, 12), control: "hour-select"}));

// 5. Calendar and Schedule (7)
add("calendar", "weekStart", 1, {...choices(1, 0, 6), control: "segmented"});
add("calendar", "defaultCalendarView", "day", {...choices("day", "week"), control: "segmented"});
add("calendar", "calendarStartHour", 5, {...range(0, 23), control: "hour-select"});
add("calendar", "calendarHideWeekends", false, {control: "switch"});
add("calendar", "heatmapPalette", "accent", {...choices("accent", "warm", "cool", "mono", "contrast"), control: "heatmap-swatches"});
add("calendar", "subjectVisuals", {}, {
  control: "subject-visuals",
  check: v => Object.values(v).every(x =>
    isPlainObject(x)
    && (x.colorHex === undefined || x.colorHex === "" || Boolean(normalizeHex(x.colorHex)))
    && (x.icon === undefined || typeof x.icon === "string")),
});
add("calendar", "defaultTaskEstimateMinutes", 30, {...range(5, 240), control: "number", unit: "minutes"});

// 6. Statistics and Progress (6)
add("statistics", "defaultStatsPeriod", "minggu", {...choices("hari", "minggu", "bulan"), control: "segmented"});
add("statistics", "paceEcho", true, column("pace_echo", {control: "switch"}));
add("statistics", "paceEchoDays", 7, {...choices(7, 14, 30), control: "segmented"});
add("statistics", "cardOrder", cardKeys, column("card_order", {
  control: "card-manager",
  check: v => v.length === cardKeys.length && subsetOf(cardKeys)(v),
}));
add("statistics", "hiddenCards", [], {
  control: "card-visibility",
  check: v => v.length < cardKeys.length && subsetOf(cardKeys)(v),
});
add("statistics", "arcLabel", "Focus arc", {control: "text", check: v => v.trim().length > 0 && v.length <= 40});

// 7. Odd Subject and Reading (13)
add("reading", "defaultOddTab", "auto", {...choices("auto", "explore", "library", "roadmaps", "mastery"), control: "select"});
add("reading", "reading.contentLanguage", "id", readingPref("contentLanguage", {...choices("id", "en"), control: "segmented"}));
add("reading", "reading.readerTheme", "match", readingPref("readerTheme", {...choices("match", "paper", "sepia", "night", "high-contrast"), control: "reader-theme-swatches"}));
add("reading", "reading.fontFamily", "sans", readingPref("fontFamily", {...choices("sans", "serif", "mono", "dyslexic", "book", "vintage"), control: "select"}));
add("reading", "reading.fontSize", 18, readingPref("fontSize", {...range(12, 32), control: "range", unit: "pixels"}));
add("reading", "reading.lineHeight", 1.7, readingPref("lineHeight", {...range(1.2, 2.5, 0.05), control: "range"}));
add("reading", "reading.letterSpacing", 0, readingPref("letterSpacing", {...range(-0.02, 0.2, 0.01), control: "range"}));
add("reading", "reading.wordSpacing", 0, readingPref("wordSpacing", {...range(0, 0.6, 0.02), control: "range"}));
add("reading", "reading.fontWeight", 400, readingPref("fontWeight", {...choices(400, 500, 600, 700), control: "segmented"}));
add("reading", "reading.width", "medium", readingPref("width", {...choices("narrow", "medium", "wide"), control: "segmented"}));
add("reading", "reading.align", "left", readingPref("align", {...choices("left", "justify"), control: "segmented"}));
add("reading", "reviewMultipliers", {again: 1, hard: 1.25, good: 2, easy: 3}, {
  control: "review-multipliers",
  check: v => {
    const keys = ["again", "hard", "good", "easy"];
    return Object.entries(v).every(([k, x]) => keys.includes(k) && Number.isFinite(x) && x >= 1 && x <= 10);
  },
});
add("reading", "maxReviewIntervalDays", 365, {...range(30, 365), control: "number", unit: "days"});

// 8. Workspace and Navigation (4)
add("workspace", "defaultProduct", "odd-subject", {...choices("odd-subject", "focus", "last-used"), control: "segmented"});
add("workspace", "defaultFocusView", "timer", {...choices(...navTabKeys), control: "select"});
add("workspace", "navOrder", navTabKeys, {
  control: "nav-manager",
  check: v => v.length === navTabKeys.length && subsetOf(navTabKeys)(v),
});
add("workspace", "hiddenNavTabs", [], {
  control: "nav-visibility",
  check: v => v.length < navTabKeys.length && subsetOf(navTabKeys)(v),
});

// 9. Keyboard Shortcuts (2)
add("keyboard", "shortcutsEnabled", true, column("shortcuts_enabled", {safeModeBypass: true, control: "switch"}));
add("keyboard", "shortcutBindings", {}, {
  safeModeBypass: true,
  control: "key-recorder",
  check: v => Object.entries(v).every(([action, key]) =>
    VALID_SHORTCUT_ACTIONS.has(action) && typeof key === "string" && key.trim().length === 1),
});

// 10. Notifications (6)
add("notifications", "studyCompleteNotification", true, desktopOption("studyEnabled", {control: "switch"}));
add("notifications", "studyCompleteMessage", "", desktopOption("studyText", {control: "text", check: v => v.length <= 180}));
add("notifications", "breakCompleteNotification", true, desktopOption("breakEnabled", {control: "switch"}));
add("notifications", "breakCompleteMessage", "", desktopOption("breakText", {control: "text", check: v => v.length <= 180}));
add("notifications", "browserNotifications", false, {control: "browser-notifications", webOnly: true});
add("notifications", "quietHours", {enabled: false, start: "22:00", end: "07:00"}, {
  control: "quiet-hours",
  check: v => typeof v.enabled === "boolean" && isValidClockTime(v.start) && isValidClockTime(v.end),
});

// 11. Desktop Application and Updates (1 registry setting + native desktop actions)
add("desktop", "trayMode", "label-time", {...choices("label-time", "time", "phase", "hidden"), control: "segmented", desktopOnly: true});

// 12. Privacy, Backup, and Account (1 registry setting + transfer/backup/account actions)
add("privacy-data", "privacyMode", false, {control: "switch"});

const definitions = new Map(SETTINGS_REGISTRY.map(d => [d.key, d]));

export function getSettingDefinition(key) {
  return definitions.get(key) ?? null;
}

export function validateSettingValue(key, raw) {
  const d = definitions.get(key);
  try {
    if (
      d && isCleanValue(raw)
      && typeof raw === typeof d.default
      && Array.isArray(raw) === Array.isArray(d.default)
      && (!d.choices || d.choices.includes(raw))
      && (d.min === undefined || (raw >= d.min && raw <= d.max && (d.step !== 1 || Number.isInteger(raw))))
      && (!d.check || d.check(raw))
      && byteLength(JSON.stringify(raw)) <= 262144
    ) {
      const normalized = d.type === "hex" && raw ? normalizeHex(raw) : structuredClone(raw);
      return {valid: true, value: normalized};
    }
  } catch { /* reject malformed values and invalid time zones */ }
  return {valid: false, reason: "Invalid value for " + key};
}

function storesFrom(clientState, userSettings) {
  return {
    column: clientState ?? {},
    readingPreferences: clientState?.reading_preferences ?? {},
    studyOptions: clientState?.study_options ?? {},
    studyOptionsDesktop: isPlainObject(clientState?.study_options?.desktop) ? clientState.study_options.desktop : {},
    userSettings: userSettings ?? {},
    uiPreferences: clientState?.ui_preferences ?? {},
  };
}

export function applyUnsetPaths(tree, paths = []) {
  for (const path of paths) {
    const parts = String(path).split(".");
    if (!parts.length || parts.some(p => !/^[a-zA-Z0-9_:-]+$/.test(p) || FORBIDDEN.has(p))) continue;
    const leaf = parts.pop();
    let node = tree;
    for (const part of parts) {
      if (!isPlainObject(node?.[part])) { node = null; break; }
      node = node[part];
    }
    if (isPlainObject(node)) delete node[leaf];
  }
  return tree;
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function resolveEffectiveSettings({clientState = {}, userSettings = {}, safeMode = false} = {}) {
  const data = storesFrom(clientState, userSettings);
  const sources = {};
  const values = {};
  const overriddenKeys = [];

  for (const d of SETTINGS_REGISTRY) {
    const {key, storage: {kind, path}} = d;
    let value = structuredClone(d.default);
    let source = "default";
    const stored = data[kind]?.[path] ?? (kind === "userSettings" ? userSettings?.[key] : undefined);
    if (safeMode && d.safeModeBypass) {
      source = "safe-mode";
    } else if (stored !== undefined) {
      const decoded = validateSettingValue(key, stored);
      if (decoded.valid) {
        value = isPlainObject(decoded.value) && isPlainObject(d.default) && Object.keys(d.default).length > 0
          ? {...value, ...decoded.value}
          : decoded.value;
        source = deepEqual(value, d.default) ? "default" : "user";
      }
    }
    sources[key] = source;
    values[key] = value;
    if (source === "user") overriddenKeys.push(key);
  }

  // Ensure active timerPreset always refers to a built-in preset or an existing custom timerPreset.
  if (!BUILT_IN_PRESET_IDS.has(values.timerPreset)) {
    const exists = Array.isArray(values.timerPresets) && values.timerPresets.some(p => p.id === values.timerPreset);
    if (!exists) {
      values.timerPreset = "stopwatch";
      sources.timerPreset = "default";
      const idx = overriddenKeys.indexOf("timerPreset");
      if (idx >= 0) overriddenKeys.splice(idx, 1);
    }
  }

  return {values, sources, overriddenKeys};
}

export function buildRegistryPatch(entries, currentState = {}) {
  const out = {
    columnPatch: {},
    uiPreferencesPatch: {},
    uiPreferencesUnset: [],
    studyOptionsPatch: {},
    readingPatch: {},
    userSettingsPatch: {},
  };
  let desktopDirty = false;
  const desktopNext = isPlainObject(currentState.study_options?.desktop)
    ? structuredClone(currentState.study_options.desktop)
    : {};

  for (const [key, raw] of entries instanceof Map ? entries : Object.entries(entries)) {
    const d = definitions.get(key);
    if (!d) continue;
    const {kind, path} = d.storage;
    const reset = raw === undefined || raw === RESET_SYMBOL;

    if (reset && kind === "uiPreferences") {
      out.uiPreferencesUnset.push(path);
      continue;
    }

    const decoded = validateSettingValue(key, reset ? d.default : raw);
    if (!decoded.valid) continue;

    if (kind === "studyOptionsDesktop") {
      desktopDirty = true;
      desktopNext[path] = decoded.value;
      continue;
    }

    const patchTarget = out[kind === "readingPreferences" ? "readingPatch" : kind + "Patch"];
    if (kind === "uiPreferences" && isPlainObject(decoded.value)) {
      const previous = currentState.ui_preferences?.[path];
      for (const name of Object.keys(previous ?? {})) {
        if (!Object.hasOwn(decoded.value, name)) out.uiPreferencesUnset.push(`${path}.${name}`);
      }
    }
    patchTarget[path] = reset && ["studyOptions", "readingPreferences"].includes(kind) ? null : decoded.value;
  }

  if (desktopDirty) {
    out.studyOptionsPatch.desktop = desktopNext;
  }
  return out;
}

export function searchSettings(query, locale = "en", getText = null) {
  const words = String(query ?? "").trim().toLocaleLowerCase(locale).split(/\s+/).filter(Boolean);
  if (!words.length) return [...SETTINGS_REGISTRY];
  return SETTINGS_REGISTRY.filter(d => {
    const extra = typeof getText === "function" ? getText(d) : "";
    const text = [d.section, d.key, extra, ...(d.choices ?? [])].join(" ").toLocaleLowerCase(locale);
    return words.every(w => text.includes(w));
  });
}

export function exportPreferencesBundle(clientState, userSettings) {
  const {values} = resolveEffectiveSettings({clientState, userSettings, safeMode: false});
  const preferences = {};
  for (const {key} of SETTINGS_REGISTRY) {
    preferences[key] = structuredClone(values[key]);
  }
  return {version: SETTINGS_SCHEMA_VERSION, exportedAt: new Date().toISOString(), preferences};
}

export function validatePreferencesImport(raw) {
  try {
    if (byteLength(typeof raw === "string" ? raw : JSON.stringify(raw)) > 262144) {
      throw new Error("File exceeds the maximum size of 256 kilobytes.");
    }
    const bundle = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (bundle?.version !== SETTINGS_SCHEMA_VERSION || !isPlainObject(bundle.preferences)) {
      throw new Error("Expected a version 1 preferences file.");
    }
    const errors = [];
    const skippedKeys = [];
    const preferences = {};
    for (const [key, value] of Object.entries(bundle.preferences)) {
      if (FORBIDDEN.has(key)) {
        errors.push(`Forbidden key "${key}" is not allowed.`);
        continue;
      }
      if (!definitions.has(key)) {
        skippedKeys.push(key);
        continue;
      }
      const decoded = validateSettingValue(key, value);
      if (!decoded.valid) errors.push(decoded.reason);
      else preferences[key] = decoded.value;
    }
    if (errors.length) return {ok: false, errors, skippedKeys};
    return {
      ok: true,
      errors: [],
      skippedKeys,
      preferences,
      patch: buildRegistryPatch(preferences),
    };
  } catch (error) {
    return {ok: false, errors: [error.message], skippedKeys: []};
  }
}

// Registered by the desktop shell only. Web clients keep their v1 registry.
export function registerNotesPreferences(){
  if(definitions.has("folderProgress"))return;
  definitions.get("defaultProduct").choices.push("dot-dash");
  const ranges={height:[4,12],radius:[0,99],segments:[10,40],amplitude:[1,8],wavelength:[14,55],speed:[0.5,2]};
  const check=progress=>Object.keys(progress).every(key=>{
    const v=progress[key];
    if(Object.hasOwn(ranges,key))return typeof v==="number"&&v>=ranges[key][0]&&v<=ranges[key][1];
    if(key==="style")return ["Classic","Flow","Stripes","Segments","Wave"].includes(v);
    if(key==="direction")return ["normal","reverse","alternate"].includes(v);
    if(key==="colors")return Array.isArray(v)&&v.length>0&&v.length<=4&&v.every(c=>/^#[0-9a-f]{6}$/i.test(c));
    return ["reduced","percent","eta","rate","file"].includes(key)&&typeof v==="boolean";
  });
  add("workspace","folderProgress",{}, {check,control:"folder-progress",desktopOnly:true});
  add("workspace","notesFontSize",16,{...range(12,32),control:"range",unit:"pixels",desktopOnly:true});
  add("workspace","notesWrap",true,{control:"switch",desktopOnly:true});
  add("workspace","dailyCalendar",false,{control:"switch",desktopOnly:true});
  const widgetIds=["quick-actions","recent","pinned","inbox","tasks","favorites","tags","folders","stats"];
  const defaultHome={greeting:true,subtitle:"",widgets:widgetIds.map(id=>({id,enabled:true}))};
  const checkHome=h=>isPlainObject(h)
    &&typeof h.greeting==="boolean"
    &&typeof h.subtitle==="string"&&h.subtitle.length<=160
    &&Array.isArray(h.widgets)&&h.widgets.length<=widgetIds.length
    &&new Set(h.widgets.map(w=>w?.id)).size===h.widgets.length
    &&h.widgets.every(w=>isPlainObject(w)&&widgetIds.includes(w.id)&&typeof w.enabled==="boolean");
  const checkStartup=s=>isPlainObject(s)
    &&["home","continue","specific"].includes(s.mode)
    &&Array.isArray(s.pages)&&s.pages.length<=24
    &&s.pages.every(p=>typeof p==="string"&&p.length>0&&p.length<=512&&!p.startsWith(".")&&!p.includes(".."));
  add("workspace","notesHome",defaultHome,{check:checkHome,control:"home-layout",desktopOnly:true});
  add("workspace","notesStartup",{mode:"home",pages:[]},{check:checkStartup,control:"startup-mode",desktopOnly:true});
  add("workspace","notesZoom",100,{...range(50,200),control:"range",unit:"percent",desktopOnly:true});
  add("workspace","notesQuickCapture",false,{control:"switch",desktopOnly:true});
  for(const def of SETTINGS_REGISTRY.slice(-8))definitions.set(def.key,def);
}
