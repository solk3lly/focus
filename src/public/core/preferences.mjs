import {getClientState, patchClientState} from "./client-state.mjs";
import {readCanonical, writeCanonical} from "./storage.mjs";
import {presets} from "./timer.mjs";

export const appearanceNames = {auto: "Auto", light: "Light", dark: "Dark"};
export const accentNames = {spruce: "Green", cobalt: "Blue", ochre: "Ochre"};
export const cards = {
  duration: "Study time",
  sessions: "Focus sessions",
  days: "Active days",
  streak: "Streak",
  avgDay: "Daily average",
  progress: "Practice results",
};

const appearanceKey = "focus:appearance";
const object = value => value && typeof value === "object" && !Array.isArray(value);
const bool = value => typeof value === "boolean" ? value : undefined;
const choice = values => value => values.includes(value) ? value : undefined;
const integer = (min, max) => value =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value)))
    : undefined;

const memoryDrafts = new Map();

function local(options) {
  return options.storage ?? null;
}

function read(storage, key) {
  return storage ? readCanonical({storage, key, fallback: null}) : null;
}

function clientStateToRaw(state) {
  return {
    appearance: state.appearance,
    accent: state.accent,
    paceEcho: state.pace_echo,
    warnOnClose: state.warn_on_close,
    customWork: state.custom_work,
    customRest: state.custom_rest,
    order: state.card_order,
    timerPreset: state.timer_preset,
  };
}

function prefPatchToClientPatch(value) {
  const patch = {};
  if (Object.hasOwn(value, "appearance")) patch.appearance = value.appearance;
  if (Object.hasOwn(value, "accent")) patch.accent = value.accent;
  if (Object.hasOwn(value, "paceEcho")) patch.pace_echo = value.paceEcho;
  if (Object.hasOwn(value, "warnOnClose")) patch.warn_on_close = value.warnOnClose;
  if (Object.hasOwn(value, "customWork")) patch.custom_work = value.customWork;
  if (Object.hasOwn(value, "customRest")) patch.custom_rest = value.customRest;
  if (Object.hasOwn(value, "order")) patch.card_order = value.order;
  if (Object.hasOwn(value, "timerPreset")) patch.timer_preset = value.timerPreset;
  return patch;
}

function normalizeOrder(value) {
  if (!Array.isArray(value)) return undefined;
  return [...new Set([...value.filter(key => Object.hasOwn(cards, key)), ...Object.keys(cards)])];
}

export const defaultPreferences = () => ({
  appearance: "auto",
  accent: "spruce",
  paceEcho: true,
  warnOnClose: false,
  customWork: 45,
  customRest: 10,
  order: Object.keys(cards),
});

const focusCodecs = {
  appearance: choice(Object.keys(appearanceNames)),
  accent: choice(Object.keys(accentNames)),
  paceEcho: bool,
  warnOnClose: bool,
  customWork: integer(1, 240),
  customRest: integer(0, 180),
  order: normalizeOrder,
  timerPreset: choice(Object.keys(presets)),
};

function collect(codecs, candidate) {
  const output = {};
  if (!object(candidate)) return output;
  for (const [key, decode] of Object.entries(codecs)) {
    const value = decode(candidate[key]);
    if (value !== undefined) output[key] = value;
  }
  return output;
}

export function settings(value) {
  return {...defaultPreferences(), ...collect(focusCodecs, value)};
}

function save(storage, key, value) {
  const previous = read(storage, key);
  return writeCanonical({storage, key, value: {...(object(previous) ? previous : {}), ...value}});
}

export function readPreferences(options = {}) {
  const storage = local(options);
  if (!storage) return settings(clientStateToRaw(getClientState()));
  return settings(read(storage, appearanceKey));
}

export function savePreferences(value, options = {}) {
  const storage = local(options);
  if (!storage) {
    // Only send the validated keys being updated so concurrent changes to other preferences stay intact.
    const patch = prefPatchToClientPatch(collect(focusCodecs, value));
    return patchClientState(patch);
  }
  return save(storage, appearanceKey, settings({...readPreferences({storage}), ...value}));
}

function validScope(scope) {
  return typeof scope === "string" && scope.trim().length > 0;
}

export function readTimerSubject(scope, {storage = null} = {}) {
  if (!validScope(scope)) return null;
  if (!storage) return getClientState().last_subject_id ?? null;
  const id = read(storage, `focus:timer-subject:${scope}`);
  return typeof id === "string" && id ? id : null;
}

export function saveTimerSubject(scope, id, {storage = null} = {}) {
  if (!validScope(scope) || typeof id !== "string" || !id) return false;
  if (!storage) {
    void patchClientState({last_subject_id: id});
    return true;
  }
  return writeCanonical({storage, key: `focus:timer-subject:${scope}`, value: id});
}

export function readTimerDraft(scope, options = {}) {
  if (!validScope(scope)) return options.fallback ?? null;
  const storage = local(options);
  if (!storage) {
    const cached = memoryDrafts.get(scope);
    return cached ? structuredClone(cached) : (options.fallback ?? null);
  }
  return readCanonical({
    storage,
    key: `focus:timer:${scope}`,
    fallback: options.fallback ?? null,
    decode(raw) {
      try {
        const value = JSON.parse(raw);
        return {valid: Boolean(object(value) && object(value.timer) && Array.isArray(value.pending)), value};
      } catch {
        return {valid: false};
      }
    },
  });
}

export function saveTimerDraft(scope, draft, options = {}) {
  if (!validScope(scope) || !object(draft) || !object(draft.timer) || !Array.isArray(draft.pending)) return false;
  const storage = local(options);
  if (!storage) {
    memoryDrafts.set(scope, structuredClone(draft));
    return true;
  }
  return writeCanonical({storage, key: `focus:timer:${scope}`, value: draft});
}

export function installAppearance({
  root = globalThis.document?.documentElement,
  meta = globalThis.document?.querySelector("[data-theme-color]"),
  storage,
  matchMedia = globalThis.matchMedia?.bind(globalThis),
  requestFrame = globalThis.requestAnimationFrame?.bind(globalThis) ?? (fn => setTimeout(fn, 0)),
  cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis) ?? clearTimeout,
  onChange = () => {},
  onStorageError = () => {},
} = {}) {
  let preferences = readPreferences({storage});
  let previewState = null;
  let frame;
  let generation = 0;
  let disposed = false;
  const media = matchMedia?.("(prefers-color-scheme: dark)");
  const active = () => previewState ?? preferences;
  const readValue = () => {
    const current = active();
    return {
      appearance: current.appearance,
      accent: current.accent,
      resolvedMode: current.appearance === "auto" ? (media?.matches ? "dark" : "light") : current.appearance,
    };
  };
  function apply(snap = false, detail = {preview: false}) {
    if (disposed) return;
    const value = readValue();
    if (snap) {
      const current = ++generation;
      cancelFrame(frame);
      root?.classList?.add("theme-switching");
      frame = requestFrame(() => {
        frame = requestFrame(() => { if (current === generation) root?.classList?.remove("theme-switching"); });
      });
    }
    if (root) Object.assign(root.dataset, value);
    meta?.setAttribute("content", value.resolvedMode === "dark" ? "#131715" : "#f5f4ee");
    onChange(value, detail);
  }
  const changed = () => { if (active().appearance === "auto") apply(true, {preview: Boolean(previewState)}); };
  media?.addEventListener?.("change", changed);
  apply();
  function set(key, value) {
    if (!Object.hasOwn(key === "appearance" ? appearanceNames : accentNames, value)) return false;
    preferences = {...preferences, [key]: value};
    previewState = null;
    const saved = savePreferences({[key]: value}, {storage});
    if (!saved) onStorageError("appearance");
    apply(true, {preview: false});
    return true;
  }
  function preview(patch) {
    if (!patch) return clearPreview();
    const current = active();
    const nextAppearance = patch.appearance ?? current.appearance;
    const nextAccent = patch.accent ?? current.accent;
    if (!Object.hasOwn(appearanceNames, nextAppearance) || !Object.hasOwn(accentNames, nextAccent)) return false;
    previewState = {appearance: nextAppearance, accent: nextAccent};
    apply(true, {preview: true});
    return true;
  }
  function clearPreview() {
    if (!previewState) return false;
    previewState = null;
    apply(true, {preview: false});
    return true;
  }
  function commit({appearance: nextAppearance, accent: nextAccent} = {}) {
    const mode = nextAppearance ?? preferences.appearance;
    const acc = nextAccent ?? preferences.accent;
    if (!Object.hasOwn(appearanceNames, mode) || !Object.hasOwn(accentNames, acc)) return false;
    preferences = {...preferences, appearance: mode, accent: acc};
    previewState = null;
    apply(true, {preview: false});
    return true;
  }
  return {
    read: readValue,
    setAppearance: value => set("appearance", value),
    setAccent: value => set("accent", value),
    preview,
    clearPreview,
    commit,
    dispose() {
      disposed = true;
      previewState = null;
      ++generation;
      cancelFrame(frame);
      root?.classList?.remove("theme-switching");
      media?.removeEventListener?.("change", changed);
    },
  };
}
