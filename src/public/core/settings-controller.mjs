import {
  BUILT_IN_PRESET_IDS,
  RESET_SYMBOL,
  SETTINGS_REGISTRY,
  SETTINGS_SECTIONS,
  applyUnsetPaths,
  buildRegistryPatch,
  exportPreferencesBundle,
  getSettingDefinition,
  resolveEffectiveSettings,
  validatePreferencesImport,
  validateSettingValue,
} from "../../shared/settings-registry.mjs";
import {parseCustomCssTokens} from "../../shared/custom-css.mjs";
import {getClientState, patchClientState} from "./client-state.mjs";
import {safeModeEnabled} from "./preferences.mjs";

const BUILT_IN_ACCENTS = new Set(["spruce", "cobalt", "ochre"]);
const MAX_HISTORY = 60;

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function cloneMap(map) {
  const out = new Map();
  for (const [k, v] of map.entries()) {
    out.set(k, v === RESET_SYMBOL ? RESET_SYMBOL : structuredClone(v));
  }
  return out;
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function mergePlain(base, patch) {
  const out = isPlainObject(base) ? structuredClone(base) : {};
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (isPlainObject(v) && isPlainObject(out[k])) out[k] = mergePlain(out[k], v);
    else out[k] = structuredClone(v);
  }
  return out;
}

export function resetEntries(resolved, {key, section, desktop = false} = {}) {
  const out = {};
  for (const d of SETTINGS_REGISTRY) {
    if (d.desktopOnly && !desktop) continue;
    if (d.webOnly && desktop) continue;
    if (key && d.key !== key) continue;
    if (section && d.section !== section) continue;
    if (resolved.sources[d.key] === "user") out[d.key] = RESET_SYMBOL;
  }
  return out;
}

export function preferencesDownload(clientState, userSettings) {
  const bundle = exportPreferencesBundle(clientState, userSettings);
  return {
    name: "focus-preferences-v1.json",
    blob: new Blob([JSON.stringify(bundle, null, 2)], {type: "application/json"}),
  };
}

export function downloadFile({name, blob}) {
  const link = document.createElement("a");
  link.download = name;
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function previewPreferencesImport(raw, currentValues) {
  const result = validatePreferencesImport(raw);
  if (!result.ok) return {...result, changes: []};
  const changes = Object.entries(result.preferences)
    .filter(([k, v]) => !deepEqual(currentValues[k], v))
    .map(([key, after]) => ({key, before: currentValues[key], after}));
  return {...result, changes};
}

function sessionHeaders() {
  const sid = globalThis.focusSession?.sessionId || globalThis.focusSessionId || "";
  return sid ? {"X-Focus-Session": sid} : {};
}

export async function fetchUserSettingsAndSubjects({fetchFn = globalThis.fetch?.bind(globalThis)} = {}) {
  const headers = sessionHeaders();
  if (typeof fetchFn !== "function" || !headers["X-Focus-Session"]) {
    return {userSettings: {}, subjects: []};
  }
  const [settingsRes, subjectsRes] = await Promise.all([
    fetchFn("/api/data/user_settings?select=daily_goal_minutes,streak_min_minutes,time_zone,day_start_hour", {
      method: "GET",
      headers,
    }).catch(() => null),
    fetchFn("/api/data/subjects?select=id,name,color,archived&archived=eq.false&order=sort_order.asc,id.asc", {
      method: "GET",
      headers,
    }).catch(() => null),
  ]);
  let userSettings = {};
  let settingsAvailable = false;
  if (settingsRes?.ok) {
    const rows = await settingsRes.json().catch(() => null);
    settingsAvailable = Array.isArray(rows);
    const row = Array.isArray(rows) ? rows[0] : null;
    if (row) {
      userSettings = {
        daily_goal_minutes: row.daily_goal_minutes,
        streak_min_minutes: row.streak_min_minutes,
        time_zone: row.time_zone,
        day_start_hour: row.day_start_hour,
        dailyGoalMinutes: row.daily_goal_minutes,
        streakMinMinutes: row.streak_min_minutes,
        timeZone: row.time_zone,
        dayStartHour: row.day_start_hour,
      };
    }
  }
  let subjects = [];
  if (subjectsRes?.ok) {
    const rows = await subjectsRes.json().catch(() => []);
    if (Array.isArray(rows)) {
      subjects = rows.filter(r => r && !r.archived).map(r => ({id: r.id, name: r.name, color: r.color}));
    }
  }
  return {userSettings, subjects, settingsAvailable};
}

export async function saveUserSettingsDirect(values, {fetchFn = globalThis.fetch?.bind(globalThis)} = {}) {
  const headers = sessionHeaders();
  const userId = globalThis.focusSession?.user?.id || globalThis.focusMemberId;
  if (typeof fetchFn !== "function" || !headers["X-Focus-Session"] || !userId) {
    throw new Error("Sign in required to update study goals and time zone.");
  }
  const res = await fetchFn("/api/data/user_settings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates",
      ...headers,
    },
    body: JSON.stringify({
      user_id: userId,
      daily_goal_minutes: values.dailyGoalMinutes,
      streak_min_minutes: values.streakMinMinutes,
      time_zone: values.timeZone,
      day_start_hour: values.dayStartHour,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) throw new Error("Could not save study goals and time zone.");
  return true;
}

export function createSettingsController({
  getClient = () => getClientState(),
  getUserSettings = () => ({}),
  isSafeMode: rawSafeMode = () => safeModeEnabled(),
  isDesktop: rawDesktop = () => Boolean(globalThis.focusDesktop),
  saveUserSettings = values => saveUserSettingsDirect(values),
  persistClientState = (patch, opts) => patchClientState(patch, opts),
  onPreview = () => {},
  onRevert = () => {},
  onSaved = () => {},
} = {}) {
  const isSafeMode = typeof rawSafeMode === "function" ? rawSafeMode : () => Boolean(rawSafeMode);
  const isDesktop = typeof rawDesktop === "function" ? rawDesktop : () => Boolean(rawDesktop);
  const profile = globalThis.focusDesktop?.profile;
  let profileRevision = profile?.revision;
  let baseClient = structuredClone(getClient() ?? {});
  let baseUserSettings = structuredClone(getUserSettings() ?? {});
  let initialResolved = resolveEffectiveSettings({
    clientState: baseClient,
    userSettings: baseUserSettings,
    safeMode: isSafeMode(),
  });
  let draftEntries = new Map();
  let history = [];
  let errors = new Map();

  function computeResolved(entriesMap = draftEntries) {
    const patch = buildRegistryPatch(entriesMap, baseClient);
    const uiPrefs = mergePlain(baseClient.ui_preferences ?? {}, patch.uiPreferencesPatch);
    applyUnsetPaths(uiPrefs, patch.uiPreferencesUnset);

    const readingPrefs = {...(baseClient.reading_preferences ?? {}), ...patch.readingPatch};
    for (const [k, v] of Object.entries(patch.readingPatch)) {
      if (v === null) delete readingPrefs[k];
    }

    const studyOpts = mergePlain(baseClient.study_options ?? {}, patch.studyOptionsPatch);
    for (const [k, v] of Object.entries(patch.studyOptionsPatch)) {
      if (v === null) delete studyOpts[k];
    }

    const virtualClient = {
      ...baseClient,
      ...patch.columnPatch,
      ui_preferences: uiPrefs,
      reading_preferences: readingPrefs,
      study_options: studyOpts,
    };
    const virtualUser = {
      ...baseUserSettings,
      ...patch.userSettingsPatch,
    };
    if (patch.userSettingsPatch.daily_goal_minutes !== undefined) virtualUser.dailyGoalMinutes = patch.userSettingsPatch.daily_goal_minutes;
    if (patch.userSettingsPatch.streak_min_minutes !== undefined) virtualUser.streakMinMinutes = patch.userSettingsPatch.streak_min_minutes;
    if (patch.userSettingsPatch.time_zone !== undefined) virtualUser.timeZone = patch.userSettingsPatch.time_zone;
    if (patch.userSettingsPatch.day_start_hour !== undefined) virtualUser.dayStartHour = patch.userSettingsPatch.day_start_hour;

    return resolveEffectiveSettings({
      clientState: virtualClient,
      userSettings: virtualUser,
      safeMode: isSafeMode(),
    });
  }

  function pushHistory() {
    history.push(cloneMap(draftEntries));
    if (history.length > MAX_HISTORY) history.shift();
  }

  function emitPreview() {
    const resolved = computeResolved();
    onPreview(resolved.values, resolved);
    return resolved;
  }

  function open(overrideUserSettings = null) {
    profileRevision = profile?.revision;
    baseClient = structuredClone(getClient() ?? {});
    baseUserSettings = structuredClone(overrideUserSettings ?? getUserSettings() ?? {});
    draftEntries = new Map();
    history = [];
    errors = new Map();
    initialResolved = resolveEffectiveSettings({
      clientState: baseClient,
      userSettings: baseUserSettings,
      safeMode: isSafeMode(),
    });
    return getStatus();
  }

  function refreshBase(overrideUserSettings = null) {
    baseClient = structuredClone(getClient() ?? {});
    if (overrideUserSettings) baseUserSettings = structuredClone(overrideUserSettings);
    else baseUserSettings = structuredClone(getUserSettings() ?? {});
    initialResolved = resolveEffectiveSettings({
      clientState: baseClient,
      userSettings: baseUserSettings,
      safeMode: isSafeMode(),
    });
    return getStatus();
  }

  function setError(key, message) {
    if (message) errors.set(key, String(message));
    else errors.delete(key);
  }

  function clearError(key) {
    errors.delete(key);
  }

  function batchSet(updates, {recordHistory = true} = {}) {
    const list = updates instanceof Map ? [...updates.entries()] : Object.entries(updates ?? {});
    if (!list.length) return {ok: true, status: getStatus()};

    const currentValues = computeResolved().values;
    const validated = new Map();
    const invalid = [];

    for (const [key, raw] of list) {
      const def = getSettingDefinition(key);
      if (!def) continue;
      if (raw === RESET_SYMBOL || raw === undefined) {
        validated.set(key, RESET_SYMBOL);
        continue;
      }
      const check = validateSettingValue(key, raw);
      if (!check.valid) {
        invalid.push([key, check.reason]);
        errors.set(key, check.reason);
        continue;
      }
      if (key === "customCss" && check.value) {
        const parsed = parseCustomCssTokens(check.value);
        if (parsed.errors.length) {
          const msg = parsed.errors.map(e => `Line ${e.line}: ${e.message}`).join(" · ");
          errors.set(key, msg);
          // Still update draft so user can see/edit text, while blocking save via error map
          validated.set(key, check.value);
          continue;
        }
      }
      errors.delete(key);
      validated.set(key, check.value);
    }

    if (!validated.size) return {ok: false, invalid, status: getStatus()};

    if (recordHistory) pushHistory();

    // Maintain coherent cross-setting invariants atomically inside the same edit
    if (validated.has("accent") && !validated.has("themeId") && currentValues.themeId) {
      validated.set("themeId", RESET_SYMBOL);
      errors.delete("themeId");
    }
    if (validated.has("themeId") && !validated.has("accent")) {
      const nextTheme = validated.get("themeId");
      if (typeof nextTheme === "string" && BUILT_IN_ACCENTS.has(nextTheme)) {
        validated.set("accent", nextTheme);
        errors.delete("accent");
      }
    }
    if (validated.has("customThemes")) {
      const nextThemes = validated.get("customThemes") === RESET_SYMBOL ? [] : validated.get("customThemes");
      const validIds = new Set(nextThemes.map(t => t.id));
      for (const refKey of ["themeId", "lightThemeId", "darkThemeId", "oddThemeId"]) {
        const currentRef = validated.has(refKey) ? validated.get(refKey) : currentValues[refKey];
        if (typeof currentRef === "string" && currentRef.startsWith("custom-") && !validIds.has(currentRef)) {
          validated.set(refKey, RESET_SYMBOL);
          errors.delete(refKey);
        }
      }
    }
    if (validated.has("timerPresets")) {
      const nextPresets = validated.get("timerPresets") === RESET_SYMBOL ? [] : validated.get("timerPresets");
      const validIds = new Set(nextPresets.map(p => p.id));
      const activePreset = validated.has("timerPreset") ? validated.get("timerPreset") : currentValues.timerPreset;
      if (typeof activePreset === "string" && !BUILT_IN_PRESET_IDS.has(activePreset) && !validIds.has(activePreset)) {
        validated.set("timerPreset", RESET_SYMBOL);
        errors.delete("timerPreset");
      }
    }

    for (const [k, v] of validated.entries()) {
      draftEntries.set(k, v);
    }

    emitPreview();
    return {ok: invalid.length === 0, invalid, status: getStatus()};
  }

  function setValue(key, value) {
    return batchSet({[key]: value});
  }

  function resetKey(key) {
    const def = getSettingDefinition(key);
    if (!def) return getStatus();
    pushHistory();
    draftEntries.set(key, RESET_SYMBOL);
    errors.delete(key);
    emitPreview();
    return getStatus();
  }

  function resetCategory(sectionId) {
    const resolved = computeResolved();
    const toReset = resetEntries(resolved, {section: sectionId, desktop: isDesktop()});
    const keys = Object.keys(toReset);
    if (!keys.length) return getStatus();
    pushHistory();
    for (const key of keys) {
      draftEntries.set(key, RESET_SYMBOL);
      errors.delete(key);
    }
    emitPreview();
    return getStatus();
  }

  function resetAll() {
    const resolved = computeResolved();
    const toReset = resetEntries(resolved, {desktop: isDesktop()});
    const keys = Object.keys(toReset);
    if (!keys.length) return getStatus();
    pushHistory();
    for (const key of keys) {
      draftEntries.set(key, RESET_SYMBOL);
      errors.delete(key);
    }
    emitPreview();
    return getStatus();
  }

  function undo() {
    if (!history.length) return {undone: false, status: getStatus()};
    draftEntries = history.pop();
    errors.clear();
    const resolved = emitPreview();
    if (resolved.values.customCss) {
      const parsed = parseCustomCssTokens(resolved.values.customCss);
      if (parsed.errors.length) {
        errors.set("customCss", parsed.errors.map(e => `Line ${e.line}: ${e.message}`).join(" · "));
      }
    }
    return {undone: true, status: getStatus()};
  }

  function discard() {
    draftEntries = new Map();
    history = [];
    errors = new Map();
    onRevert();
    return getStatus();
  }

  function getStatus() {
    const resolved = computeResolved();
    const desktop = isDesktop();
    const dirtyKeys = [];
    const dirtyByCategory = Object.fromEntries(SETTINGS_SECTIONS.map(s => [s.id, 0]));
    const overriddenByCategory = Object.fromEntries(SETTINGS_SECTIONS.map(s => [s.id, 0]));

    for (const d of SETTINGS_REGISTRY) {
      if (d.desktopOnly && !desktop) continue;
      if (d.webOnly && desktop) continue;
      if (resolved.sources[d.key] === "user") {
        overriddenByCategory[d.section] = (overriddenByCategory[d.section] ?? 0) + 1;
      }
      if (!deepEqual(resolved.values[d.key], initialResolved.values[d.key])) {
        dirtyKeys.push(d.key);
        dirtyByCategory[d.section] = (dirtyByCategory[d.section] ?? 0) + 1;
      }
    }

    return {
      resolved,
      dirty: dirtyKeys.length > 0,
      dirtyKeys,
      dirtyCount: dirtyKeys.length,
      dirtyByCategory,
      overriddenByCategory,
      canUndo: history.length > 0,
      errorCount: errors.size,
      errors: Object.fromEntries(errors.entries()),
      safeMode: isSafeMode(),
    };
  }

  async function save() {
    const status = getStatus();
    if (errors.size > 0) {
      return {ok: false, reason: "validation", errors: Object.fromEntries(errors.entries())};
    }
    if (!status.dirty && !draftEntries.size) {
      return {ok: true, values: status.resolved.values, status};
    }

    // Build minimal entries to persist (all dirty keys + any explicit resets that clear stored ui_preferences)
    const liveClient = getClient() ?? {};
    const persistEntries = new Map();
    for (const key of status.dirtyKeys) {
      persistEntries.set(
        key,
        draftEntries.get(key) === RESET_SYMBOL ? RESET_SYMBOL : status.resolved.values[key],
      );
    }
    for (const [key, val] of draftEntries.entries()) {
      if (val === RESET_SYMBOL && !persistEntries.has(key)) {
        const def = getSettingDefinition(key);
        if (def?.storage.kind === "uiPreferences" && Object.hasOwn(liveClient.ui_preferences ?? {}, def.storage.path)) {
          persistEntries.set(key, RESET_SYMBOL);
        }
      }
    }

    const {
      columnPatch,
      studyOptionsPatch,
      readingPatch,
      userSettingsPatch,
      uiPreferencesPatch,
      uiPreferencesUnset,
    } = buildRegistryPatch(persistEntries, liveClient);

    if (profile) {
      const changes = Object.fromEntries([...persistEntries.keys()].map(k=>[k,status.resolved.values[k]]));
      const saved = await profile.applyProfile(changes, profileRevision, saveUserSettings);
      profileRevision = saved.revision;
    } else if (Object.keys(userSettingsPatch).length) {
      await saveUserSettings(status.resolved.values);
    }

    const patch = {...columnPatch};
    if (Object.keys(studyOptionsPatch).length) patch.study_options = studyOptionsPatch;
    if (Object.keys(readingPatch).length) {
      patch.reading_preferences = {...(liveClient.reading_preferences ?? {}), ...readingPatch};
      for (const [key, value] of Object.entries(readingPatch)) {
        if (value === null) delete patch.reading_preferences[key];
      }
    }
    if (Object.keys(uiPreferencesPatch).length) patch.ui_preferences = uiPreferencesPatch;
    if (uiPreferencesUnset.length) patch.ui_preferences_unset = uiPreferencesUnset;

    if (Object.keys(patch).length) {
      const ok = await persistClientState(patch, {immediate: true, persist: !profile});
      if (!ok) {
        return {ok: false, reason: "network"};
      }
    }

    // Sync baseline after successful persistence
    baseClient = structuredClone(getClient() ?? {});
    if (Object.keys(userSettingsPatch).length) {
      baseUserSettings = {
        ...baseUserSettings,
        daily_goal_minutes: status.resolved.values.dailyGoalMinutes,
        streak_min_minutes: status.resolved.values.streakMinMinutes,
        time_zone: status.resolved.values.timeZone,
        day_start_hour: status.resolved.values.dayStartHour,
        dailyGoalMinutes: status.resolved.values.dailyGoalMinutes,
        streakMinMinutes: status.resolved.values.streakMinMinutes,
        timeZone: status.resolved.values.timeZone,
        dayStartHour: status.resolved.values.dayStartHour,
      };
    } else {
      baseUserSettings = structuredClone(getUserSettings() ?? baseUserSettings);
    }
    draftEntries = new Map();
    history = [];
    errors = new Map();
    initialResolved = resolveEffectiveSettings({
      clientState: baseClient,
      userSettings: baseUserSettings,
      safeMode: isSafeMode(),
    });
    onSaved(initialResolved.values, initialResolved);
    return {ok: true, values: initialResolved.values, status: getStatus()};
  }

  return {
    open,
    refreshBase,
    setValue,
    batchSet,
    setError,
    clearError,
    resetKey,
    resetCategory,
    resetAll,
    undo,
    discard,
    save,
    getStatus,
    resolvedDraft: computeResolved,
  };
}
