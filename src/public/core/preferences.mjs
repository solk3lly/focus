import {readMigrated, writeCanonical, readLegacyUndertone} from "./storage.mjs";
import {isCountdownDuration, MAX_WORK_MINUTES} from "./durations.mjs";

export const appearanceNames = {auto: "Auto", light: "Light", dark: "Dark"};
export const themeNames = appearanceNames;
export const accentNames = {spruce: "Green", cobalt: "Blue", ochre: "Ochre"};
export const noiseNames = {off: "Off", brown: "Brown noise", pink: "Pink noise", white: "White noise"};
export const deskFaceNames = {minimal: "Minimal Mono", flip: "Flip Classic", halo: "Solar Halo", oled: "OLED Drift"};
export const cards = {duration: "Study time", sessions: "Focus sessions", days: "Active days", streak: "Streak", avgDay: "Daily average", progress: "Imported results"};
const appearanceKey = "focus:appearance";
const studioKey = "focus:studio";
const audioKey = "focus:audio";
const legacyAppearance = ["ruang-fokus:appearance", "ruang-utbk:appearance"];
const accents = {spruce: "spruce", cobalt: "cobalt", ochre: "ochre", hijau: "spruce", biru: "cobalt", jingga: "ochre", ungu: "spruce"};
const themes = {dark: "dark", paper: "light", light: "light", lavender: "light"};
const object = value => value && typeof value === "object" && !Array.isArray(value);
const bool = value => typeof value === "boolean" ? value : undefined;
const choice = values => value => values.includes(value) ? value : undefined;
const integer = (min, max) => value => typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : undefined;
const category = value => value === null || typeof value === "string" && value.length > 0 ? value : undefined;

function browserStorage(name) {
  try { return globalThis[name] ?? null; } catch { return null; }
}

function local(options) {
  return options.storage === undefined ? browserStorage("localStorage") : options.storage;
}

function read(storage, key, json = true) {
  return readMigrated({storage, key, fallback: null, decode(raw) {
    try { return {valid: true, value: json ? JSON.parse(raw) : raw}; }
    catch { return {valid: false}; }
  }});
}

function rawBoolean(value) {
  return value === "true" ? true : value === "false" ? false : undefined;
}

function rawNumber(value) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function normalizeOrder(value) {
  if (!Array.isArray(value)) return undefined;
  return [...new Set([...value.filter(key => Object.hasOwn(cards, key)), ...Object.keys(cards)])];
}

export const defaultPreferences = () => ({appearance: "auto", accent: "spruce", noise: "off", deskFace: "minimal", paceEcho: true, customWork: 45, customRest: 10, order: Object.keys(cards)});
export const defaultStudioPreferences = () => ({deckMode: "full", quietActive: false, intentionEnabled: false, countdownEndAction: "fade", countdownChime: false, routines: [], shortcutsEnabled: true, clockMode: "countdown", clockDuration: 25, presets: [15,25,45,60]});
export const defaultAudioPreferences = () => ({categoryId: null, volume: 75, lastAudible: 75, recentTracks: {}, source: null});

const validClockModes = new Set(["countdown", "stopwatch"]);
const validEndActions = new Set(["fade", "sleep-fade", "keep-playing"]);

function isValidRoutine(value, seenIds) {
  if (!object(value) || typeof value.id !== "string" || !value.id || seenIds.has(value.id)) return false;
  if (typeof value.name !== "string" || !value.name.trim() || value.name.trim().length > 20) return false;
  if (category(value.categoryId) === undefined || !validClockModes.has(value.clockMode)) return false;
  if (!isCountdownDuration(value.durationMinutes)) return false;
  if (!Number.isInteger(value.volume) || value.volume < 0 || value.volume > 100) return false;
  return validEndActions.has(value.endAction) && typeof value.autoStart === "boolean";
}

function normalizeRoutines(values) {
  if (!Array.isArray(values)) return undefined;
  const ids = new Set();
  const valid = [];
  for (const value of values) {
    if (!isValidRoutine(value, ids)) continue;
    ids.add(value.id);
    valid.push({
      ...value,
      name: value.name.trim(),
      requiresEdit: value.clockMode === "countdown" && value.durationMinutes > MAX_WORK_MINUTES,
    });
    if (valid.length === 3) break;
  }
  return valid;
}

function recentTracks(value) {
  if (!object(value)) return undefined;
  return Object.fromEntries(Object.entries(value).filter(([, ids]) => Array.isArray(ids)).map(([key, ids]) => [key, ids.filter(id => typeof id === "string" && id).slice(0, 4)]));
}

function source(value) {
  if (value === null) return null;
  if (!object(value)) return undefined;
  if (value.kind === "noise" && ["brown", "pink", "white"].includes(value.noise)) return {kind: "noise", noise: value.noise};
  if (value.kind === "catalog" && typeof value.categoryId === "string" && value.categoryId) return {kind: "catalog", categoryId: value.categoryId};
  return undefined;
}

const focusCodecs = {
  appearance: choice(Object.keys(appearanceNames)), accent: value => Object.hasOwn(accents, value) ? accents[value] : undefined,
  noise: choice(Object.keys(noiseNames)), deskFace: choice(Object.keys(deskFaceNames)), paceEcho: bool,
  customWork: integer(1, 240), customRest: integer(0, 180), order: normalizeOrder,
};
const studioCodecs = {
  deckMode: choice(["full", "zen"]), quietActive: bool, intentionEnabled: bool,
  countdownEndAction: choice(["fade", "sleep-fade", "keep-playing"]), countdownChime: bool,
  routines: normalizeRoutines, shortcutsEnabled: bool, clockMode: choice(["countdown", "stopwatch"]),
  clockDuration: value => isCountdownDuration(value) ? value : undefined,
  presets: values => Array.isArray(values) && values.length === 4 && new Set(values).size === 4 && values.every(isCountdownDuration) ? [...values] : undefined,
};
const audioCodecs = {categoryId: category, volume: integer(0, 100), lastAudible: integer(5, 100), recentTracks, source};

function collect(codecs, ...sources) {
  const output = {};
  for (const candidate of sources) {
    if (!object(candidate)) continue;
    for (const [key, decode] of Object.entries(codecs)) {
      if (Object.hasOwn(output, key)) continue;
      const value = decode(candidate[key]);
      if (value !== undefined) output[key] = value;
    }
  }
  return output;
}

export function settings(value) {
  return {...defaultPreferences(), ...collect(focusCodecs, value)};
}
export function studioSettings(value) {
  return {...defaultStudioPreferences(), ...collect(studioCodecs, value)};
}
export function audioSettings(value) {
  return {...defaultAudioPreferences(), ...collect(audioCodecs, value)};
}

export function preserveLegacyUndertone(options = {}) {
  const storage = local(options);
  const old = read(storage, "focus:legacy:undertone");
  const capture = readLegacyUndertone({localStorage: storage, sessionStorage: options.sessionStorage ?? null});
  const preserved = {version: 1, local: {...capture.local, ...(object(old?.local) ? old.local : {})}};
  const saved = writeCanonical({storage, key: "focus:legacy:undertone", value: preserved});
  if (!saved) options.onStorageError?.("legacy-undertone");
  return preserved;
}

function save(storage, key, value) {
  const previous = read(storage, key);
  return writeCanonical({storage, key, value: {...(object(previous) ? previous : {}), ...value}});
}

export function readPreferences(options = {}) {
  const storage = local(options);
  preserveLegacyUndertone({storage});
  const legacy = legacyAppearance.map(key => {
    const value = read(storage, key);
    return object(value) ? {...value, appearance: themes[value.theme]} : null;
  });
  const value = settings(collect(focusCodecs, read(storage, appearanceKey), ...legacy, {appearance: read(storage, "undertone.appearance", false)}));
  save(storage, appearanceKey, value);
  return value;
}

export function savePreferences(value, options = {}) {
  const storage = local(options);
  return save(storage, appearanceKey, settings({...readPreferences({storage}), ...value}));
}

export function readStudioPreferences(options = {}) {
  const storage = local(options);
  preserveLegacyUndertone({storage});
  const legacy = {};
  for (const key of Object.keys(studioCodecs)) {
    const raw = read(storage, `undertone.${key}`, false);
    if (["quietActive", "intentionEnabled", "countdownChime", "shortcutsEnabled"].includes(key)) legacy[key] = rawBoolean(raw);
    else if (key === "clockDuration") legacy[key] = rawNumber(raw);
    else if (["presets", "routines"].includes(key)) legacy[key] = read(storage, `undertone.${key}`);
    else legacy[key] = raw;
  }
  const value = studioSettings(collect(studioCodecs, read(storage, studioKey), legacy));
  save(storage, studioKey, value);
  return value;
}

export function saveStudioPreferences(value, options = {}) {
  const storage = local(options);
  return save(storage, studioKey, studioSettings({...readStudioPreferences({storage}), ...value}));
}

export function readAudioPreferences(options = {}) {
  const storage = local(options);
  preserveLegacyUndertone({storage});
  const legacy = {categoryId: read(storage, "undertone.category", false), volume: rawNumber(read(storage, "undertone.volume", false)), recentTracks: read(storage, "undertone.recentTracks")};
  const value = audioSettings(collect(audioCodecs, read(storage, audioKey), legacy));
  save(storage, audioKey, value);
  return value;
}

export function saveAudioPreferences(value, options = {}) {
  const storage = local(options);
  return save(storage, audioKey, audioSettings({...readAudioPreferences({storage}), ...value}));
}

function validScope(scope) {
  return typeof scope === "string" && scope.trim().length > 0;
}

export function readTimerDraft(scope, options = {}) {
  if (!validScope(scope)) return options.fallback ?? null;
  return readMigrated({storage: local(options), key: `focus:timer:${scope}`, legacyKeys: [`ruang-fokus:timer:${scope}`, `ruang-utbk:timer:${scope}`], fallback: options.fallback ?? null, decode(raw) {
    try {
      const value = JSON.parse(raw);
      return {valid: !!object(value) && !!object(value.timer) && Array.isArray(value.pending), value};
    } catch { return {valid: false}; }
  }});
}

export function saveTimerDraft(scope, draft, options = {}) {
  if (!validScope(scope) || !object(draft) || !object(draft.timer) || !Array.isArray(draft.pending)) return false;
  return writeCanonical({storage: local(options), key: `focus:timer:${scope}`, value: draft});
}

export function installAppearance({
  root = globalThis.document?.documentElement, meta = globalThis.document?.querySelector("[data-theme-color]"),
  storage, matchMedia = globalThis.matchMedia?.bind(globalThis),
  requestFrame = globalThis.requestAnimationFrame?.bind(globalThis) ?? (fn => setTimeout(fn, 0)),
  cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis) ?? clearTimeout,
  onChange = () => {}, onStorageError = () => {},
} = {}) {
  let preferences = readPreferences({storage});
  let frame;
  let generation = 0;
  let disposed = false;
  const media = matchMedia?.("(prefers-color-scheme: dark)");
  const readValue = () => ({appearance: preferences.appearance, accent: preferences.accent, resolvedMode: preferences.appearance === "auto" ? media?.matches ? "dark" : "light" : preferences.appearance});
  function apply(snap = false) {
    if (disposed) return;
    const value = readValue();
    if (snap) {
      const current = ++generation;
      cancelFrame(frame);
      root?.classList?.add("theme-switching");
      frame = requestFrame(() => { frame = requestFrame(() => { if (current === generation) root?.classList?.remove("theme-switching"); }); });
    }
    if (root) Object.assign(root.dataset, value);
    meta?.setAttribute("content", value.resolvedMode === "dark" ? "#131715" : "#f5f4ee");
    onChange(value);
  }
  const changed = () => { if (preferences.appearance === "auto") apply(true); };
  media?.addEventListener?.("change", changed);
  apply();
  function set(key, value) {
    if (!Object.hasOwn(key === "appearance" ? appearanceNames : accentNames, value)) return false;
    preferences = {...preferences, [key]: value};
    const saved = savePreferences(preferences, {storage});
    if (!saved) onStorageError("appearance");
    apply(true);
    return true;
  }
  return {
    read: readValue, setAppearance: value => set("appearance", value), setAccent: value => set("accent", value),
    dispose() { disposed = true; ++generation; cancelFrame(frame); root?.classList?.remove("theme-switching"); media?.removeEventListener?.("change", changed); },
  };
}
