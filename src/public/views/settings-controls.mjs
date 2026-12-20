import {
  BUILT_IN_PRESET_IDS,
  SETTINGS_REGISTRY,
  WEEKDAY_KEYS,
  fonts,
} from "../../shared/settings-registry.mjs";
import {
  getCategoryMeta,
  getChoiceLabel,
  getSettingMeta,
  getSettingsCatalogue,
  normalizeSettingsLocale,
  tSettings,
} from "../../shared/settings-locales.mjs";
import {basePalette, listAllThemes, resolveThemeTokens} from "../../shared/theme-packs.mjs";
import {parseCustomCssTokens} from "../../shared/custom-css.mjs";
import {contrastRatio, normalizeHex} from "../../shared/color-contrast.mjs";
import {DEFAULT_SHORTCUT_BINDINGS, detectShortcutConflicts} from "../core/shortcuts.mjs";
import {ALLOWED_SUBJECT_ICONS} from "./week-calendar.mjs";

const SHORTCUT_ACTION_ORDER = Object.freeze([
  "toggleTimer",
  "toggleBreak",
  "viewTimer",
  "viewCalendar",
  "viewStats",
  "viewProgress",
  "toggleDialog",
]);

const NAV_ICONS = Object.freeze({
  timer: "timer",
  calendar: "calendar-days",
  stats: "chart-no-axes-column",
  progress: "trending-up",
});

const ACCENT_SWATCH_COLORS = Object.freeze({
  spruce: {light: "#1f5c3e", dark: "#91d1aa"},
  cobalt: {light: "#1f5382", dark: "#96c7f2"},
  ochre: {light: "#864314", dark: "#f0b67d"},
});

const HEATMAP_SWATCHES = Object.freeze({
  accent: ["#e6f0ea", "#b8dac4", "#78b992", "#3a8c5f", "#1f5c3e"],
  warm: ["#fbf1e1", "#f4d3a1", "#e5a654", "#c56f22", "#864314"],
  cool: ["#e4f0f7", "#b5d6eb", "#73aed4", "#3578a8", "#1f5382"],
  mono: ["#ecece7", "#cbccc5", "#969890", "#5d605a", "#262825"],
  contrast: ["#f2f0d8", "#d7c976", "#a88d25", "#69550c", "#261f04"],
});

const READER_SWATCHES = Object.freeze({
  match: {bg: "var(--panel, #fcfcf8)", fg: "var(--ink, #19201d)", accent: "var(--accent, #1f5c3e)"},
  paper: {bg: "#f8f7f2", fg: "#19201d", accent: "#20496b"},
  sepia: {bg: "#f4ecd8", fg: "#3d2f1d", accent: "#864314"},
  night: {bg: "#151a1e", fg: "#e7e5dc", accent: "#91d1aa"},
  "high-contrast": {bg: "#000000", fg: "#ffffff", accent: "#ffdf5d"},
});

const STUDIO_CORE_TOKENS = Object.freeze([
  "accent", "panel", "canvas", "raised", "chrome", "ink", "muted", "line", "controlLine", "danger",
]);

const COMMON_TIMEZONES = Object.freeze([
  "Asia/Jakarta",
  "Asia/Makassar",
  "Asia/Jayapura",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Asia/Bangkok",
  "Asia/Kolkata",
  "Europe/London",
  "Europe/Paris",
  "Europe/Madrid",
  "Europe/Berlin",
  "Europe/Moscow",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Australia/Sydney",
  "UTC",
]);

let cachedTimeZones = null;
export function listTimeZones() {
  if (cachedTimeZones) return cachedTimeZones;
  let supported = [];
  try {
    if (typeof Intl !== "undefined" && typeof Intl.supportedValuesOf === "function") {
      supported = Intl.supportedValuesOf("timeZone");
    }
  } catch { /* fallback below */ }
  const seen = new Set();
  const out = [];
  for (const tz of [...COMMON_TIMEZONES, ...supported]) {
    if (tz && !seen.has(tz)) {
      seen.add(tz);
      out.push(tz);
    }
  }
  cachedTimeZones = out;
  return out;
}

function timeZoneOffsetLabel(tz) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {timeZone: tz, timeZoneName: "shortOffset"}).formatToParts(new Date());
    return parts.find(p => p.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

export function iconSvg(name, cls = "icon") {
  return `<svg class="${escapeHtml(cls)}" aria-hidden="true" focusable="false"><use href="/icons.svg#${escapeHtml(name)}"></use></svg>`;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function orderedWeekdayIndices(weekStart = 1) {
  const start = [0, 1, 6].includes(Number(weekStart)) ? Number(weekStart) : 1;
  return Array.from({length: 7}, (_, i) => (start + i) % 7);
}

function unitText(locale, unit) {
  if (!unit) return "";
  const map = {
    minutes: "minutesUnit",
    seconds: "secondsUnit",
    pixels: "pixelsUnit",
    days: "daysUnit",
    cycles: "cyclesUnit",
    pauses: "pausesUnit",
    percent: "percentUnit",
  };
  return map[unit] ? tSettings(locale, map[unit]) : "";
}

function resetOneButton(def, resolved, locale, label) {
  if (resolved.sources[def.key] !== "user") return "";
  const tip = tSettings(locale, "resetSetting");
  return `<button class="settings-reset-one" type="button" data-action="setting-reset-one" data-key="${escapeHtml(def.key)}" aria-label="${escapeHtml(tip)}: ${escapeHtml(label)}" title="${escapeHtml(tip)}">${iconSvg("rotate-ccw", "icon icon-sm")}</button>`;
}

function settingHeader(def, resolved, locale, extraResetKeys = []) {
  const meta = getSettingMeta(locale, def.key);
  const isCustom = resolved.sources[def.key] === "user"
    || extraResetKeys.some(k => resolved.sources[k] === "user");
  const tip = tSettings(locale, "resetSetting");
  const resetBtn = isCustom
    ? `<button class="settings-reset-one" type="button" data-action="setting-reset-one" data-key="${escapeHtml(def.key)}"${extraResetKeys.length ? ` data-reset-extra="${escapeHtml(extraResetKeys.join(","))}"` : ""} aria-label="${escapeHtml(tip)}: ${escapeHtml(meta.label)}" title="${escapeHtml(tip)}">${iconSvg("rotate-ccw", "icon icon-sm")}</button>`
    : "";
  return `
    <div class="settings-item__head">
      <div class="settings-item__copy">
        <span class="settings-item__label">${escapeHtml(meta.label)}</span>
        <p class="settings-item__desc">${escapeHtml(meta.description)}</p>
      </div>
      ${resetBtn}
    </div>`;
}

function validationBanner(key, errors) {
  const msg = errors?.[key] ?? "";
  return `<output class="settings-item__error" data-error-for="${escapeHtml(key)}" role="alert"${msg ? "" : " hidden"}>${escapeHtml(msg)}</output>`;
}

function renderSchemeCards(def, value, locale) {
  const svgFor = mode => {
    if (mode === "light") {
      return `<svg class="scheme-preview" viewBox="0 0 64 42" aria-hidden="true"><rect width="64" height="42" rx="6" fill="#f5f4ee" stroke="#dadcd3"/><rect x="8" y="8" width="22" height="5" rx="2.5" fill="#1f5c3e"/><rect x="8" y="18" width="48" height="16" rx="4" fill="#ffffff" stroke="#dadcd3"/></svg>`;
    }
    if (mode === "dark") {
      return `<svg class="scheme-preview" viewBox="0 0 64 42" aria-hidden="true"><rect width="64" height="42" rx="6" fill="#131715" stroke="#2f3833"/><rect x="8" y="8" width="22" height="5" rx="2.5" fill="#91d1aa"/><rect x="8" y="18" width="48" height="16" rx="4" fill="#1c221f" stroke="#2f3833"/></svg>`;
    }
    return `<svg class="scheme-preview" viewBox="0 0 64 42" aria-hidden="true"><defs><clipPath id="scheme-right"><rect x="32" y="0" width="32" height="42"/></clipPath></defs><rect width="64" height="42" rx="6" fill="#f5f4ee" stroke="#dadcd3"/><rect x="8" y="8" width="18" height="5" rx="2.5" fill="#1f5c3e"/><rect x="8" y="18" width="48" height="16" rx="4" fill="#ffffff" stroke="#dadcd3"/><g clip-path="url(#scheme-right)"><rect width="64" height="42" rx="6" fill="#131715" stroke="#2f3833"/><rect x="38" y="8" width="18" height="5" rx="2.5" fill="#91d1aa"/><rect x="8" y="18" width="48" height="16" rx="4" fill="#1c221f" stroke="#2f3833"/></g><line x1="32" y1="1" x2="32" y2="41" stroke="#858d83" stroke-width="1"/></svg>`;
  };
  return `<div class="settings-card-grid settings-card-grid--3" role="group" aria-label="${escapeHtml(getSettingMeta(locale, def.key).label)}" data-setting-key="${escapeHtml(def.key)}">
    ${def.choices.map(choice => `
      <button type="button" class="settings-visual-card${choice === value ? " is-selected" : ""}" data-action="setting-choice" data-key="${escapeHtml(def.key)}" data-value="${escapeHtml(choice)}" aria-pressed="${choice === value}">
        ${svgFor(choice)}
        <span>${escapeHtml(getChoiceLabel(locale, def.key, choice))}</span>
      </button>`).join("")}
  </div>`;
}

function renderAccentSwatches(def, value, locale) {
  return `<div class="settings-swatch-row" role="group" aria-label="${escapeHtml(getSettingMeta(locale, def.key).label)}" data-setting-key="${escapeHtml(def.key)}">
    ${def.choices.map(choice => {
      const pair = ACCENT_SWATCH_COLORS[choice] ?? ACCENT_SWATCH_COLORS.spruce;
      return `<button type="button" class="settings-swatch-btn${choice === value ? " is-selected" : ""}" data-action="setting-choice" data-key="${escapeHtml(def.key)}" data-value="${escapeHtml(choice)}" aria-pressed="${choice === value}">
        <span class="settings-swatch-pair" aria-hidden="true">
          <span style="background:${pair.light}"></span>
          <span style="background:${pair.dark}"></span>
        </span>
        <span>${escapeHtml(getChoiceLabel(locale, def.key, choice))}</span>
      </button>`;
    }).join("")}
  </div>`;
}

function renderThemeStudioEditor(pack, locale) {
  if (!pack) return "";
  const tokenLabel = name => ({
    accent: tSettings(locale, "accentColour"),
    panel: tSettings(locale, "backgroundColour"),
    canvas: tSettings(locale, "canvasColour"),
    raised: tSettings(locale, "surfaceColour"),
    chrome: tSettings(locale, "headerColour"),
    ink: tSettings(locale, "foregroundColour"),
    muted: tSettings(locale, "mutedColour"),
    line: tSettings(locale, "borderColour"),
    controlLine: tSettings(locale, "controlBorderColour"),
    danger: tSettings(locale, "dangerColour"),
  }[name] ?? name);

  const modeFields = mode => `
    <div class="theme-studio__mode">
      <h4>${escapeHtml(tSettings(locale, mode === "light" ? "lightModeTitle" : "darkModeTitle"))}</h4>
      <div class="theme-studio__tokens">
        ${STUDIO_CORE_TOKENS.map(tok => `
          <label class="theme-studio__token">
            <span>${escapeHtml(tokenLabel(tok))}</span>
            <span class="settings-color-inline">
              <input type="color" data-studio-mode="${mode}" data-studio-token="${tok}" value="${escapeHtml(normalizeHex(pack[mode]?.[tok]) || "#1f5c3e")}">
              <input type="text" data-studio-hex-mode="${mode}" data-studio-hex-token="${tok}" value="${escapeHtml(pack[mode]?.[tok] ?? "")}" maxlength="7" spellcheck="false">
            </span>
          </label>`).join("")}
      </div>
    </div>`;

  return `
    <div class="theme-studio-editor" data-theme-studio-editor="${escapeHtml(pack.id)}">
      <div class="theme-studio__header">
        <label class="settings-inline-field">
          <span>${escapeHtml(tSettings(locale, "themeNameLabel"))}</span>
          <input type="text" data-studio-name value="${escapeHtml(pack.name)}" maxlength="80">
        </label>
        <div class="settings-btn-row">
          <button type="button" class="button button-primary button-sm" data-action="theme-studio-save">${escapeHtml(tSettings(locale, "themeStudioSave"))}</button>
          <button type="button" class="button button-light button-sm" data-action="theme-studio-cancel">${escapeHtml(tSettings(locale, "themeStudioCancel"))}</button>
        </div>
      </div>
      <div class="theme-studio__grid">
        ${modeFields("light")}
        ${modeFields("dark")}
      </div>
    </div>`;
}

function renderThemeGallery(def, resolved, locale, uiState) {
  const values = resolved.values;
  const themes = listAllThemes(values.customThemes);
  const selectedId = values.themeId;
  const activePack = themes.find(p => p.id === (selectedId || values.accent)) ?? themes[0];
  const isCustomSelected = Boolean(activePack?.id?.startsWith("custom-"));
  const editingPack = uiState?.editingThemeId
    ? (values.customThemes ?? []).find(p => p.id === uiState.editingThemeId) ?? null
    : null;

  return `
    <div class="settings-theme-gallery-wrap" data-setting-key="themeId">
      <div class="settings-theme-select-row">
        <select class="settings-select" data-setting-key="themeId" data-control="setting-edit" aria-label="${escapeHtml(getSettingMeta(locale, "themeId").label)}">
          <option value="">${escapeHtml(tSettings(locale, "useDefault"))}</option>
          ${themes.map(p => `<option value="${escapeHtml(p.id)}"${p.id === selectedId ? " selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
        </select>
      </div>
      <div class="settings-theme-grid" role="group" aria-label="${escapeHtml(tSettings(locale, "themeGalleryHeading", {count: themes.length}))}">
        ${themes.map(p => `
          <button type="button" class="settings-theme-card${p.id === selectedId ? " is-selected" : ""}" data-action="theme-pick" data-theme-id="${escapeHtml(p.id)}" aria-pressed="${p.id === selectedId}">
            <span class="settings-theme-card__swatches" aria-hidden="true">
              <span style="background:${escapeHtml(p.light.panel)};color:${escapeHtml(p.light.accent)};border-color:${escapeHtml(p.light.line)}">Aa</span>
              <span style="background:${escapeHtml(p.dark.panel)};color:${escapeHtml(p.dark.accent)};border-color:${escapeHtml(p.dark.line)}">Aa</span>
            </span>
            <span class="settings-theme-card__name">${escapeHtml(p.name)}</span>
          </button>`).join("")}
      </div>
      <div class="settings-theme-actions" data-setting-key="customThemes">
        <button type="button" class="button button-light button-sm" data-action="theme-create">${iconSvg("plus", "icon icon-sm")}<span>${escapeHtml(tSettings(locale, "themeCreate"))}</span></button>
        <button type="button" class="button button-light button-sm" data-action="theme-duplicate">${iconSvg("copy", "icon icon-sm")}<span>${escapeHtml(tSettings(locale, "themeDuplicate"))}</span></button>
        ${isCustomSelected ? `<button type="button" class="button button-light button-sm" data-action="theme-edit">${iconSvg("palette", "icon icon-sm")}<span>${escapeHtml(tSettings(locale, "themeEdit"))}</span></button>` : ""}
        ${isCustomSelected ? `<button type="button" class="button button-light button-sm" data-action="theme-delete">${iconSvg("trash-2", "icon icon-sm")}<span>${escapeHtml(tSettings(locale, "themeDelete"))}</span></button>` : ""}
        <button type="button" class="button button-light button-sm" data-action="theme-share">${escapeHtml(tSettings(locale, "themeShare"))}</button>
        <button type="button" class="button button-light button-sm" data-action="theme-export">${iconSvg("download", "icon icon-sm")}<span>${escapeHtml(tSettings(locale, "themeExport"))}</span></button>
        <button type="button" class="button button-light button-sm" data-action="theme-import-toggle">${iconSvg("upload", "icon icon-sm")}<span>${escapeHtml(tSettings(locale, "themeImport"))}</span></button>
      </div>
      ${uiState?.themeImportOpen ? `
        <div class="settings-theme-import-box">
          <textarea class="settings-textarea" data-theme-import-input rows="3" spellcheck="false" placeholder="${escapeHtml(tSettings(locale, "themeImportPlaceholder"))}">${escapeHtml(uiState.themeImportText ?? "")}</textarea>
          <div class="settings-btn-row">
            <button type="button" class="button button-primary button-sm" data-action="theme-import-apply">${escapeHtml(tSettings(locale, "themeImportAction"))}</button>
            <input type="file" accept=".json,application/json" data-control="theme-file-input" class="settings-file-inline">
          </div>
        </div>` : ""}
      ${uiState?.themeNotice ? `<output class="settings-inline-status" role="status">${escapeHtml(uiState.themeNotice)}</output>` : ""}
      ${renderThemeStudioEditor(editingPack, locale)}
    </div>`;
}

function activeModeForPreview(resolved) {
  const pref = resolved?.values?.appearance;
  if (pref === "dark" || pref === "light") return pref;
  return globalThis.document?.documentElement?.dataset?.resolvedMode === "dark" ? "dark" : "light";
}

function resolveModePalette(resolved, mode) {
  const v = resolved?.values ?? {};
  const id = (v.separateModeThemes && v[mode + "ThemeId"]) || v.themeId || "";
  if (id) return resolveThemeTokens(id, mode, v.customThemes);
  const accent = resolveThemeTokens(v.accent || "spruce", mode).accent;
  return {...basePalette[mode], accent};
}

function renderColorHex(def, value, resolved, locale) {
  const meta = getSettingMeta(locale, def.key);
  const mode = activeModeForPreview(resolved);
  const palette = resolveModePalette(resolved, mode);
  const defaultByKey = {bgHex: palette.panel, fgHex: palette.ink, mutedHex: palette.muted, accentHex: palette.accent};
  const pickerVal = normalizeHex(value) || defaultByKey[def.key] || palette.accent || "#1f5c3e";
  const disabled = Boolean(resolved.values.separateModeThemes);
  let contrastNote = "";
  const bg = normalizeHex(resolved.values.bgHex) || palette.panel;
  const fg = normalizeHex(value);
  if (def.key !== "bgHex") {
    const ratio = fg && bg ? contrastRatio(fg, bg) : 0;
    contrastNote = `<span class="settings-contrast-pill${ratio < 4.5 ? " is-low" : ""}" data-contrast-for="${escapeHtml(def.key)}" data-contrast-bg="${escapeHtml(palette.panel)}"${fg && bg ? "" : " hidden"}>${fg && bg ? `${ratio.toFixed(1)}:1` : ""}</span>`;
  }
  return `
    <div class="settings-color-control">
      <input type="color" class="settings-color-swatch" data-control="color-picker" data-for-key="${escapeHtml(def.key)}" value="${escapeHtml(pickerVal)}" aria-label="${escapeHtml(tSettings(locale, "colorPickerLabel", {label: meta.label}))}"${disabled ? " disabled" : ""}>
      <input type="text" class="settings-input settings-input--hex" data-setting-key="${escapeHtml(def.key)}" data-control="setting-edit" value="${escapeHtml(value)}" placeholder="${escapeHtml(tSettings(locale, "colorCodePlaceholder"))}" maxlength="7" spellcheck="false" aria-label="${escapeHtml(meta.label)}"${disabled ? " disabled" : ""}>
      ${value ? `<button type="button" class="button button-light button-sm" data-action="color-clear" data-key="${escapeHtml(def.key)}"${disabled ? " disabled" : ""}>${escapeHtml(tSettings(locale, "clearValue"))}</button>` : ""}
      ${contrastNote}
    </div>`;
}

function renderModeOverrides(def, value, resolved, locale) {
  const mode = def.key === "lightOverrides" ? "light" : "dark";
  const palette = resolveModePalette(resolved, mode);
  const disabled = !resolved?.values?.separateModeThemes;
  const bg = normalizeHex(value?.bgHex) || palette.panel;
  const defaults = {accentHex: palette.accent, bgHex: palette.panel, fgHex: palette.ink, mutedHex: palette.muted};
  const fields = [
    ["accentHex", tSettings(locale, "accentColour")],
    ["bgHex", tSettings(locale, "backgroundColour")],
    ["fgHex", tSettings(locale, "foregroundColour")],
    ["mutedHex", tSettings(locale, "mutedColour")],
  ];
  return `
    <div class="settings-mode-overrides" data-setting-key="${escapeHtml(def.key)}">
      ${fields.map(([subKey, subLabel]) => {
        const current = value?.[subKey] ?? "";
        const picker = normalizeHex(current) || defaults[subKey] || "#1f5c3e";
        const fg = normalizeHex(current);
        const showRatio = subKey !== "bgHex" && fg && bg;
        const ratio = showRatio ? contrastRatio(fg, bg) : 0;
        const pill = subKey !== "bgHex"
          ? `<span class="settings-contrast-pill${ratio < 4.5 ? " is-low" : ""}" data-mode-contrast-for="${escapeHtml(def.key)}:${subKey}" data-contrast-bg="${escapeHtml(palette.panel)}"${showRatio ? "" : " hidden"}>${showRatio ? `${ratio.toFixed(1)}:1` : ""}</span>`
          : "";
        return `
          <div class="settings-mode-override-row">
            <span class="settings-mode-override-row__label">${escapeHtml(subLabel)}</span>
            <div class="settings-color-control">
              <input type="color" class="settings-color-swatch" data-control="mode-override-picker" data-key="${escapeHtml(def.key)}" data-subkey="${subKey}" value="${escapeHtml(picker)}" aria-label="${escapeHtml(tSettings(locale, "colorPickerLabel", {label: subLabel}))}"${disabled ? " disabled" : ""}>
              <input type="text" class="settings-input settings-input--hex" data-control="mode-override-hex" data-key="${escapeHtml(def.key)}" data-subkey="${subKey}" value="${escapeHtml(current)}" placeholder="${escapeHtml(tSettings(locale, "colorCodePlaceholder"))}" maxlength="7" spellcheck="false" aria-label="${escapeHtml(subLabel)}"${disabled ? " disabled" : ""}>
              ${current ? `<button type="button" class="button button-light button-sm" data-action="mode-override-clear" data-key="${escapeHtml(def.key)}" data-subkey="${subKey}"${disabled ? " disabled" : ""}>${escapeHtml(tSettings(locale, "clearValue"))}</button>` : ""}
              ${pill}
            </div>
          </div>`;
      }).join("")}
    </div>
    ${disabled ? `<p class="settings-hint">${escapeHtml(tSettings(locale, "separateThemesDisabledNote"))}</p>` : ""}`;
}

function renderRange(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  const unit = unitText(locale, def.unit);
  const display = def.unit === "percent"
    ? `${value}%`
    : unit
      ? `${value} ${unit}`
      : String(value);
  return `
    <div class="settings-range-control">
      <input type="range" class="settings-range" data-setting-key="${escapeHtml(def.key)}" data-control="setting-edit" min="${def.min}" max="${def.max}" step="${def.step ?? 1}" value="${escapeHtml(value)}" aria-label="${escapeHtml(meta.label)}">
      <output class="settings-range-value" data-range-output="${escapeHtml(def.key)}">${escapeHtml(display)}</output>
    </div>`;
}

function renderSegmented(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  return `
    <div class="settings-segmented" role="group" aria-label="${escapeHtml(meta.label)}" data-setting-key="${escapeHtml(def.key)}">
      ${def.choices.map(choice => {
        const active = String(choice) === String(value);
        return `<button type="button" class="settings-segmented__btn${active ? " is-selected" : ""}" data-action="setting-choice" data-key="${escapeHtml(def.key)}" data-value="${escapeHtml(choice)}" aria-pressed="${active}">
          ${escapeHtml(getChoiceLabel(locale, def.key, choice))}
        </button>`;
      }).join("")}
    </div>`;
}

function renderSwitch(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  return `
    <label class="settings-switch">
      <input type="checkbox" class="settings-switch__input" data-setting-key="${escapeHtml(def.key)}" data-control="setting-edit" aria-label="${escapeHtml(meta.label)}"${value ? " checked" : ""}>
      <span class="settings-switch__track" aria-hidden="true"></span>
      <span class="settings-switch__state">${escapeHtml(tSettings(locale, value ? "on" : "off"))}</span>
    </label>`;
}

function renderNumber(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  const unit = unitText(locale, def.unit);
  return `
    <div class="settings-number-control">
      <input type="number" class="settings-input settings-input--number" data-setting-key="${escapeHtml(def.key)}" data-control="setting-edit" min="${def.min}" max="${def.max}" step="${def.step ?? 1}" value="${escapeHtml(value)}" aria-label="${escapeHtml(meta.label)}">
      ${unit ? `<span class="settings-unit">${escapeHtml(unit)}</span>` : ""}
    </div>`;
}

function renderText(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  let placeholder = "";
  if (def.key === "studyCompleteMessage") placeholder = tSettings(locale, "notificationStudyDefault");
  else if (def.key === "breakCompleteMessage") placeholder = tSettings(locale, "notificationBreakDefault");
  return `<input type="text" class="settings-input" data-setting-key="${escapeHtml(def.key)}" data-control="setting-edit" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" aria-label="${escapeHtml(meta.label)}">`;
}

function renderSelect(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  return `
    <select class="settings-select" data-setting-key="${escapeHtml(def.key)}" data-control="setting-edit" aria-label="${escapeHtml(meta.label)}">
      ${def.choices.map(choice => `<option value="${escapeHtml(choice)}"${String(choice) === String(value) ? " selected" : ""}>${escapeHtml(getChoiceLabel(locale, def.key, choice))}</option>`).join("")}
    </select>`;
}

function renderFontSelect(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  const sampleStyle = fonts[value] ? ` style="font-family:${escapeHtml(fonts[value])}"` : "";
  const sampleText = def.key === "timerFont" ? "25:00 · 01:45:30" : "Aa Bb Cc 0123456789";
  return `
    <div class="settings-font-control">
      <select class="settings-select" data-setting-key="${escapeHtml(def.key)}" data-control="setting-edit" aria-label="${escapeHtml(meta.label)}">
        ${def.choices.map(choice => `<option value="${escapeHtml(choice)}"${choice === value ? " selected" : ""}>${escapeHtml(getChoiceLabel(locale, def.key, choice))}</option>`).join("")}
      </select>
      <span class="settings-font-sample"${sampleStyle}>${sampleText}</span>
    </div>`;
}

function renderTokenEditor(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  const parsed = value ? parseCustomCssTokens(value) : {errors: []};
  const safeHref = "?safe=1";
  const hint = escapeHtml(tSettings(locale, "customTokenHint", {link: "__SAFE_LINK__"}))
    .replace("__SAFE_LINK__", `<a href="${safeHref}">?safe=1</a>`);
  const parseStatus = parsed.errors.length
    ? parsed.errors.map(e => `Line ${e.line}: ${e.message}`).join(" · ")
    : "";
  return `
    <div class="settings-token-editor">
      <textarea class="settings-textarea settings-textarea--mono" data-setting-key="customCss" data-control="setting-edit" rows="4" spellcheck="false" placeholder="--accent: #1f5c3e;" aria-label="${escapeHtml(meta.label)}">${escapeHtml(value)}</textarea>
      <p class="settings-hint">${hint}</p>
      ${parseStatus ? `<output class="settings-inline-warning" role="status">${escapeHtml(parseStatus)}</output>` : ""}
    </div>`;
}

function renderPresetSelect(def, value, resolved, locale) {
  const meta = getSettingMeta(locale, def.key);
  const customPresets = Array.isArray(resolved.values.timerPresets) ? resolved.values.timerPresets : [];
  const minutesLabel = tSettings(locale, "minutesUnit");
  return `
    <select class="settings-select" data-setting-key="timerPreset" data-control="setting-edit" aria-label="${escapeHtml(meta.label)}">
      ${[...BUILT_IN_PRESET_IDS].map(id => `<option value="${escapeHtml(id)}"${id === value ? " selected" : ""}>${escapeHtml(getChoiceLabel(locale, "timerPreset", id))}</option>`).join("")}
      ${customPresets.map(p => `<option value="${escapeHtml(p.id)}"${p.id === value ? " selected" : ""}>${escapeHtml(p.name)} (${p.workMinutes} / ${p.restMinutes} ${escapeHtml(minutesLabel)})</option>`).join("")}
    </select>`;
}

function renderPresetList(def, value, locale) {
  const list = Array.isArray(value) ? value : [];
  const minutesLabel = tSettings(locale, "minutesUnit");
  return `
    <div class="settings-preset-builder" data-setting-key="timerPresets">
      ${list.length
        ? `<ul class="settings-preset-list">
            ${list.map((p, index) => `
              <li class="settings-preset-row" data-preset-index="${index}">
                <input type="text" class="settings-input" data-control="preset-edit-name" data-preset-id="${escapeHtml(p.id)}" value="${escapeHtml(p.name)}" maxlength="80" aria-label="${escapeHtml(tSettings(locale, "presetNamePlaceholder"))}">
                <label class="settings-preset-num">
                  <span>${escapeHtml(tSettings(locale, "presetFocusLabel"))}</span>
                  <input type="number" class="settings-input settings-input--number" data-control="preset-edit-work" data-preset-id="${escapeHtml(p.id)}" min="1" max="240" value="${p.workMinutes}">
                </label>
                <label class="settings-preset-num">
                  <span>${escapeHtml(tSettings(locale, "presetBreakLabel"))}</span>
                  <input type="number" class="settings-input settings-input--number" data-control="preset-edit-rest" data-preset-id="${escapeHtml(p.id)}" min="0" max="180" value="${p.restMinutes}">
                </label>
                <button type="button" class="button button-light button-sm" data-action="preset-remove" data-preset-id="${escapeHtml(p.id)}" aria-label="${escapeHtml(tSettings(locale, "removeItem"))}: ${escapeHtml(p.name)}">${iconSvg("trash-2", "icon icon-sm")}</button>
              </li>`).join("")}
          </ul>`
        : `<p class="settings-empty-inline">${escapeHtml(tSettings(locale, "presetEmpty"))}</p>`}
      <div class="settings-preset-add" data-preset-add-row>
        <input type="text" class="settings-input" data-preset-new-name placeholder="${escapeHtml(tSettings(locale, "presetNamePlaceholder"))}" maxlength="80">
        <input type="number" class="settings-input settings-input--number" data-preset-new-work min="1" max="240" value="40" aria-label="${escapeHtml(tSettings(locale, "presetFocusLabel"))}" title="${escapeHtml(tSettings(locale, "presetFocusLabel"))}">
        <input type="number" class="settings-input settings-input--number" data-preset-new-rest min="0" max="180" value="10" aria-label="${escapeHtml(tSettings(locale, "presetBreakLabel"))}" title="${escapeHtml(tSettings(locale, "presetBreakLabel"))}">
        <button type="button" class="button button-light button-sm" data-action="preset-add">${iconSvg("plus", "icon icon-sm")}<span>${escapeHtml(tSettings(locale, "presetAdd"))}</span></button>
      </div>
      <p class="settings-hint">${escapeHtml(tSettings(locale, "presetFocusLabel"))} · ${escapeHtml(tSettings(locale, "presetBreakLabel"))} (${escapeHtml(minutesLabel)})</p>
    </div>`;
}

function renderWeekdayGoals(def, value, resolved, locale) {
  const cat = getSettingsCatalogue(locale);
  const dailyDefault = resolved.values.dailyGoalMinutes;
  const order = orderedWeekdayIndices(resolved.values.weekStart);
  const hasAny = value && Object.keys(value).length > 0;
  return `
    <div class="settings-weekday-goals" data-setting-key="dailyGoalsByWeekday">
      <div class="settings-weekday-grid">
        ${order.map(idx => {
          const dayKey = WEEKDAY_KEYS[idx];
          const dayName = cat.weekdays[dayKey];
          const current = value?.[dayKey] ?? "";
          return `
            <label class="settings-weekday-cell">
              <span>${escapeHtml(dayName)}</span>
              <input type="number" class="settings-input settings-input--number" data-control="weekday-goal" data-day="${dayKey}" min="15" max="1440" value="${escapeHtml(current)}" placeholder="${escapeHtml(tSettings(locale, "weekdayDefaultPlaceholder", {minutes: dailyDefault}))}">
            </label>`;
        }).join("")}
      </div>
      ${hasAny ? `<button type="button" class="button button-light button-sm" data-action="weekday-goals-clear">${escapeHtml(tSettings(locale, "weekdayClearAll"))}</button>` : ""}
    </div>`;
}

function renderWeekdayChips(def, value, resolved, locale) {
  const cat = getSettingsCatalogue(locale);
  const selected = new Set(Array.isArray(value) ? value : []);
  const order = orderedWeekdayIndices(resolved.values.weekStart);
  return `
    <div class="settings-chips-wrap" data-setting-key="streakRestDays">
      <div class="settings-chip-group" role="group" aria-label="${escapeHtml(getSettingMeta(locale, "streakRestDays").label)}">
        ${order.map(idx => {
          const on = selected.has(idx);
          const dayKey = WEEKDAY_KEYS[idx];
          return `<button type="button" class="settings-chip${on ? " is-selected" : ""}" data-action="rest-day-toggle" data-day-index="${idx}" aria-pressed="${on}">${escapeHtml(cat.weekdays[dayKey])}</button>`;
        }).join("")}
      </div>
      <p class="settings-hint">${escapeHtml(tSettings(locale, "restDaysHint"))}</p>
    </div>`;
}

function renderTimeZonePicker(def, value, locale, uiState) {
  const meta = getSettingMeta(locale, def.key);
  const filter = String(uiState?.timeZoneQuery ?? "").trim().toLowerCase();
  const allZones = listTimeZones();
  const filtered = filter
    ? allZones.filter(z => z.toLowerCase().includes(filter))
    : allZones;
  if (value && !filtered.includes(value)) filtered.unshift(value);
  return `
    <div class="settings-timezone-picker">
      <input type="search" class="settings-input" data-control="timezone-filter" value="${escapeHtml(uiState?.timeZoneQuery ?? "")}" placeholder="${escapeHtml(tSettings(locale, "timeZoneSearchPlaceholder"))}" aria-label="${escapeHtml(tSettings(locale, "timeZoneSearchPlaceholder"))}">
      <select class="settings-select" data-setting-key="timeZone" data-control="setting-edit" aria-label="${escapeHtml(meta.label)}">
        ${filtered.map(tz => {
          const off = timeZoneOffsetLabel(tz);
          const label = off ? `${tz.replaceAll("_", " ")} (${off})` : tz.replaceAll("_", " ");
          return `<option value="${escapeHtml(tz)}"${tz === value ? " selected" : ""}>${escapeHtml(label)}</option>`;
        }).join("")}
      </select>
    </div>`;
}

function renderHourSelect(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  const hours = [];
  for (let h = def.min; h <= def.max; h++) hours.push(h);
  const endHour = (Number(value) + 23) % 24;
  const preview = def.key === "dayStartHour"
    ? `<p class="settings-hint">${escapeHtml(tSettings(locale, "studyDayPreview", {start: `${pad2(value)}:00`, end: `${pad2(endHour)}:59`}))}</p>`
    : "";
  return `
    <div class="settings-hour-control">
      <select class="settings-select" data-setting-key="${escapeHtml(def.key)}" data-control="setting-edit" aria-label="${escapeHtml(meta.label)}">
        ${hours.map(h => `<option value="${h}"${Number(h) === Number(value) ? " selected" : ""}>${pad2(h)}:00</option>`).join("")}
      </select>
      ${preview}
    </div>`;
}

function renderHeatmapSwatches(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  return `
    <div class="settings-heatmap-grid" role="group" aria-label="${escapeHtml(meta.label)}" data-setting-key="heatmapPalette">
      ${def.choices.map(choice => {
        const steps = HEATMAP_SWATCHES[choice] ?? HEATMAP_SWATCHES.accent;
        return `<button type="button" class="settings-heatmap-card${choice === value ? " is-selected" : ""}" data-action="setting-choice" data-key="heatmapPalette" data-value="${escapeHtml(choice)}" aria-pressed="${choice === value}">
          <span class="settings-heatmap-strip" aria-hidden="true">${steps.map(c => `<span style="background:${c}"></span>`).join("")}</span>
          <span>${escapeHtml(getChoiceLabel(locale, "heatmapPalette", choice))}</span>
        </button>`;
      }).join("")}
    </div>`;
}

function renderSubjectVisuals(def, value, locale, context) {
  const subjects = Array.isArray(context?.subjects) ? context.subjects : [];
  if (!subjects.length) {
    return `<p class="settings-empty-inline" data-setting-key="subjectVisuals">${escapeHtml(tSettings(locale, "subjectVisualsEmpty"))}</p>`;
  }
  const icons = [...ALLOWED_SUBJECT_ICONS];
  return `
    <div class="settings-subject-visuals" data-setting-key="subjectVisuals">
      ${subjects.map(subj => {
        const entry = value?.[subj.id] ?? {};
        const color = entry.colorHex ?? "";
        const activeIcon = entry.icon ?? "";
        return `
          <div class="settings-subject-row" data-subject-id="${escapeHtml(subj.id)}">
            <div class="settings-subject-row__head">
              <strong>${escapeHtml(subj.name)}</strong>
              <div class="settings-color-control">
                <input type="color" class="settings-color-swatch" data-control="subject-color-picker" data-subject-id="${escapeHtml(subj.id)}" value="${escapeHtml(normalizeHex(color) || "#1f5c3e")}" aria-label="${escapeHtml(tSettings(locale, "colorPickerLabel", {label: subj.name}))}">
                <input type="text" class="settings-input settings-input--hex" data-control="subject-color-hex" data-subject-id="${escapeHtml(subj.id)}" value="${escapeHtml(color)}" placeholder="${escapeHtml(tSettings(locale, "colorCodePlaceholder"))}" maxlength="7" spellcheck="false">
                ${color ? `<button type="button" class="button button-light button-sm" data-action="subject-color-clear" data-subject-id="${escapeHtml(subj.id)}">${escapeHtml(tSettings(locale, "clearValue"))}</button>` : ""}
              </div>
            </div>
            <div class="settings-subject-icons" role="group" aria-label="${escapeHtml(subj.name)}">
              <button type="button" class="settings-icon-chip${!activeIcon ? " is-selected" : ""}" data-action="subject-icon-pick" data-subject-id="${escapeHtml(subj.id)}" data-icon="" aria-pressed="${!activeIcon}">${escapeHtml(tSettings(locale, "subjectIconNone"))}</button>
              ${icons.map(iconName => `
                <button type="button" class="settings-icon-chip${activeIcon === iconName ? " is-selected" : ""}" data-action="subject-icon-pick" data-subject-id="${escapeHtml(subj.id)}" data-icon="${iconName}" aria-pressed="${activeIcon === iconName}" title="${escapeHtml(iconName)}">
                  ${iconSvg(iconName, "icon icon-sm")}
                </button>`).join("")}
            </div>
          </div>`;
      }).join("")}
    </div>`;
}

function renderOrderVisibilityManager(kind, order, hiddenList, locale) {
  const cat = getSettingsCatalogue(locale);
  const hidden = new Set(Array.isArray(hiddenList) ? hiddenList : []);
  const labels = kind === "cards" ? cat.cards : cat.navTabs;
  const orderKey = kind === "cards" ? "cardOrder" : "navOrder";
  const hiddenKey = kind === "cards" ? "hiddenCards" : "hiddenNavTabs";
  return `
    <div class="settings-manager-list" data-setting-key="${orderKey}" data-hidden-key="${hiddenKey}">
      ${order.map((itemKey, idx) => {
        const visible = !hidden.has(itemKey);
        const name = labels[itemKey] ?? itemKey;
        const navIcon = kind === "nav" && NAV_ICONS[itemKey] ? iconSvg(NAV_ICONS[itemKey], "icon icon-sm") : "";
        return `
          <div class="settings-manager-row${visible ? "" : " is-hidden-item"}" data-item-key="${escapeHtml(itemKey)}">
            <span class="settings-manager-row__name">${navIcon}<span>${escapeHtml(name)}</span></span>
            <div class="settings-manager-row__actions">
              <button type="button" class="settings-chip${visible ? " is-selected" : ""}" data-action="manager-toggle" data-kind="${kind}" data-item-key="${escapeHtml(itemKey)}" aria-pressed="${visible}">
                ${escapeHtml(tSettings(locale, visible ? "enabled" : "disabled"))}
              </button>
              <button type="button" class="icon-button settings-order-btn" data-action="manager-move" data-kind="${kind}" data-item-key="${escapeHtml(itemKey)}" data-dir="-1" aria-label="${escapeHtml(tSettings(locale, "moveUp"))}: ${escapeHtml(name)}"${idx === 0 ? " disabled" : ""}>${iconSvg("arrow-up", "icon icon-sm")}</button>
              <button type="button" class="icon-button settings-order-btn" data-action="manager-move" data-kind="${kind}" data-item-key="${escapeHtml(itemKey)}" data-dir="1" aria-label="${escapeHtml(tSettings(locale, "moveDown"))}: ${escapeHtml(name)}"${idx === order.length - 1 ? " disabled" : ""}>${iconSvg("arrow-down", "icon icon-sm")}</button>
            </div>
          </div>`;
      }).join("")}
    </div>`;
}

function renderReaderThemeSwatches(def, value, locale) {
  const meta = getSettingMeta(locale, def.key);
  return `
    <div class="settings-reader-swatches" role="group" aria-label="${escapeHtml(meta.label)}" data-setting-key="reading.readerTheme">
      ${def.choices.map(choice => {
        const sw = READER_SWATCHES[choice] ?? READER_SWATCHES.paper;
        return `<button type="button" class="settings-reader-card${choice === value ? " is-selected" : ""}" data-action="setting-choice" data-key="reading.readerTheme" data-value="${escapeHtml(choice)}" aria-pressed="${choice === value}">
          <span class="settings-reader-card__preview" style="background:${sw.bg};color:${sw.fg};border-color:${sw.accent}" aria-hidden="true">Aa</span>
          <span>${escapeHtml(getChoiceLabel(locale, "reading.readerTheme", choice))}</span>
        </button>`;
      }).join("")}
    </div>`;
}

function renderReviewMultipliers(def, value, locale) {
  const cat = getSettingsCatalogue(locale);
  const grades = ["again", "hard", "good", "easy"];
  return `
    <div class="settings-review-grid" data-setting-key="reviewMultipliers">
      ${grades.map(grade => `
        <label class="settings-review-cell">
          <span>${escapeHtml(cat.reviewGrades[grade])}</span>
          <input type="number" class="settings-input settings-input--number" data-control="review-multiplier" data-grade="${grade}" min="1" max="10" step="0.05" value="${escapeHtml(value?.[grade] ?? 1)}">
        </label>`).join("")}
    </div>`;
}

function renderKeyRecorder(def, value, locale, uiState) {
  const cat = getSettingsCatalogue(locale);
  const custom = value && typeof value === "object" ? value : {};
  const conflicts = detectShortcutConflicts(custom);
  const recordingAction = uiState?.recordingShortcutAction ?? null;
  return `
    <div class="settings-key-recorder" data-setting-key="shortcutBindings">
      ${conflicts.length ? `<div class="settings-conflict-list" role="alert">
        ${conflicts.map(c => `<p>${escapeHtml(tSettings(locale, "shortcutConflictWarning", {
          key: c.key.toUpperCase(),
          actions: c.actions.map(a => cat.shortcuts[a] ?? a).join(", "),
        }))}</p>`).join("")}
      </div>` : ""}
      <div class="settings-shortcut-table">
        ${SHORTCUT_ACTION_ORDER.map(action => {
          const defaultKey = DEFAULT_SHORTCUT_BINDINGS[action];
          const activeKey = custom[action] ?? defaultKey;
          const isCustom = Object.hasOwn(custom, action) && custom[action] !== defaultKey;
          const isRecording = recordingAction === action;
          return `
            <div class="settings-shortcut-row${isRecording ? " is-recording" : ""}" data-shortcut-action="${action}">
              <span class="settings-shortcut-row__name">${escapeHtml(cat.shortcuts[action] ?? action)}</span>
              <div class="settings-shortcut-row__controls">
                <kbd class="keycap">${escapeHtml(String(activeKey).toUpperCase())}</kbd>
                <button type="button" class="button button-light button-sm" data-action="shortcut-record" data-shortcut-action="${action}" aria-pressed="${isRecording}">
                  ${escapeHtml(tSettings(locale, isRecording ? "shortcutRecordPrompt" : "shortcutRecordButton"))}
                </button>
                ${isCustom ? `<button type="button" class="settings-reset-one" data-action="shortcut-reset-one" data-shortcut-action="${action}" aria-label="${escapeHtml(tSettings(locale, "shortcutResetOne"))}" title="${escapeHtml(tSettings(locale, "shortcutResetOne"))}">${iconSvg("rotate-ccw", "icon icon-sm")}</button>` : ""}
              </div>
            </div>`;
        }).join("")}
      </div>
    </div>`;
}

function renderQuietHours(def, value, locale) {
  const q = value ?? {enabled: false, start: "22:00", end: "07:00"};
  return `
    <div class="settings-quiet-hours" data-setting-key="quietHours">
      <label class="settings-switch">
        <input type="checkbox" class="settings-switch__input" data-control="quiet-enabled"${q.enabled ? " checked" : ""} aria-label="${escapeHtml(getSettingMeta(locale, "quietHours").label)}">
        <span class="settings-switch__track" aria-hidden="true"></span>
        <span class="settings-switch__state">${escapeHtml(tSettings(locale, q.enabled ? "on" : "off"))}</span>
      </label>
      <div class="settings-quiet-times">
        <label class="settings-time-field">
          <span>${escapeHtml(tSettings(locale, "quietStartLabel"))}</span>
          <input type="time" class="settings-input settings-input--time" data-control="quiet-start" value="${escapeHtml(q.start || "22:00")}"${q.enabled ? "" : " disabled"}>
        </label>
        <label class="settings-time-field">
          <span>${escapeHtml(tSettings(locale, "quietEndLabel"))}</span>
          <input type="time" class="settings-input settings-input--time" data-control="quiet-end" value="${escapeHtml(q.end || "07:00")}"${q.enabled ? "" : " disabled"}>
        </label>
      </div>
    </div>`;
}

function renderBrowserNotifications(def, value, locale, context) {
  const permission = context?.notificationPermission ?? (typeof Notification === "function" ? Notification.permission : "unsupported");
  const statusKey = {
    granted: "browserPermissionGranted",
    denied: "browserPermissionDenied",
    default: "browserPermissionDefault",
  }[permission] ?? "browserPermissionUnsupported";
  return `
    <div class="settings-browser-notif">
      ${renderSwitch(def, value, locale)}
      <div class="settings-browser-notif__meta">
        <span class="settings-status-pill is-${escapeHtml(permission)}">${escapeHtml(tSettings(locale, statusKey))}</span>
        ${permission === "default" ? `<button type="button" class="button button-light button-sm" data-action="request-notification-permission">${escapeHtml(tSettings(locale, "requestPermission"))}</button>` : ""}
      </div>
    </div>`;
}

function renderControlWidget(def, resolved, locale, context, uiState) {
  const value = resolved.values[def.key];
  switch (def.control) {
    case "scheme-cards":
      return renderSchemeCards(def, value, locale);
    case "accent-swatches":
      return renderAccentSwatches(def, value, locale);
    case "theme-gallery":
      return renderThemeGallery(def, resolved, locale, uiState);
    case "theme-select": {
      const themes = listAllThemes(resolved.values.customThemes);
      const isOdd = def.key === "oddThemeId";
      const isMode = def.key === "lightThemeId" || def.key === "darkThemeId";
      const disabled = (isOdd && resolved.values.oddThemeMode !== "custom")
        || (isMode && !resolved.values.separateModeThemes);
      const hint = disabled
        ? `<p class="settings-hint">${escapeHtml(tSettings(locale, isOdd ? "oddThemeFollowNote" : "separateThemesDisabledNote"))}</p>`
        : "";
      return `<select class="settings-select" data-setting-key="${escapeHtml(def.key)}" data-control="setting-edit" aria-label="${escapeHtml(getSettingMeta(locale, def.key).label)}"${disabled ? " disabled" : ""}>
        <option value="">${escapeHtml(tSettings(locale, "useDefault"))}</option>
        ${themes.map(p => `<option value="${escapeHtml(p.id)}"${p.id === value ? " selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
      </select>${hint}`;
    }
    case "color-hex":
      return renderColorHex(def, value, resolved, locale);
    case "mode-overrides":
      return renderModeOverrides(def, value, resolved, locale);
    case "folder-progress": return '<div data-folder-progress></div>';
    case "range":
      return renderRange(def, value, locale);
    case "segmented":
      return renderSegmented(def, value, locale);
    case "switch":
      return renderSwitch(def, value, locale);
    case "number":
      return renderNumber(def, value, locale);
    case "text":
      return renderText(def, value, locale);
    case "font-select":
      return renderFontSelect(def, value, locale);
    case "token-editor":
      return renderTokenEditor(def, value, locale);
    case "preset-select":
      return renderPresetSelect(def, value, resolved, locale);
    case "preset-list":
      return renderPresetList(def, value, locale);
    case "weekday-goals":
      return renderWeekdayGoals(def, value, resolved, locale);
    case "weekday-chips":
      return renderWeekdayChips(def, value, resolved, locale);
    case "timezone-select":
      return renderTimeZonePicker(def, value, locale, uiState);
    case "hour-select":
      return renderHourSelect(def, value, locale);
    case "heatmap-swatches":
      return renderHeatmapSwatches(def, value, locale);
    case "subject-visuals":
      return renderSubjectVisuals(def, value, locale, context);
    case "card-manager":
      return renderOrderVisibilityManager("cards", resolved.values.cardOrder, resolved.values.hiddenCards, locale);
    case "nav-manager":
      return renderOrderVisibilityManager("nav", resolved.values.navOrder, resolved.values.hiddenNavTabs, locale);
    case "reader-theme-swatches":
      return renderReaderThemeSwatches(def, value, locale);
    case "review-multipliers":
      return renderReviewMultipliers(def, value, locale);
    case "key-recorder":
      return renderKeyRecorder(def, value, locale, uiState);
    case "quiet-hours":
      return renderQuietHours(def, value, locale);
    case "browser-notifications":
      return renderBrowserNotifications(def, value, locale, context);
    case "select":
    default:
      return renderSelect(def, value, locale);
  }
}

export function shouldRenderStandalone(def, resolved, {desktop = false, searching = false} = {}) {
  if (def.desktopOnly && !desktop) return false;
  if (def.webOnly && desktop) return false;
  // Merged controls: rendered inside their paired primary card
  if (def.key === "customThemes" || def.key === "hiddenCards" || def.key === "hiddenNavTabs") return false;
  // Mode override gating (Spec §11 Call 5): no inert controls!
  if (!searching) {
    const sep = Boolean(resolved.values.separateModeThemes);
    if (sep && ["accentHex", "bgHex", "fgHex", "mutedHex"].includes(def.key)) return false;
    if (!sep && ["lightThemeId", "darkThemeId", "lightOverrides", "darkOverrides"].includes(def.key)) return false;
    if (def.key === "oddThemeId" && resolved.values.oddThemeMode !== "custom") return false;
    if ((def.key === "longBreakEvery" || def.key === "longBreakMinutes") && !resolved.values.longBreakEnabled) return false;
    if (def.key === "maxPauses" && resolved.values.strictMode !== "limited") return false;
    if (def.key === "paceEchoDays" && !resolved.values.paceEcho) return false;
    if (def.key === "studyCompleteMessage" && !resolved.values.studyCompleteNotification) return false;
    if (def.key === "breakCompleteMessage" && !resolved.values.breakCompleteNotification) return false;
  }
  return true;
}

export function renderSettingCard(def, {resolved, locale, errors = {}, context = {}, uiState = {}} = {}) {
  const norm = normalizeSettingsLocale(locale);
  const extraReset = def.key === "cardOrder"
    ? ["hiddenCards"]
    : def.key === "navOrder"
      ? ["hiddenNavTabs"]
      : [];
  // Keep customThemes validation errors visible on the theme gallery card without deleting custom themes when resetting themeId.
  const extraErrorKeys = def.key === "themeId" ? ["customThemes", ...extraReset] : extraReset;
  const isSwitchRow = def.control === "switch";
  const widget = renderControlWidget(def, resolved, norm, context, uiState);
  const extraErrors = extraErrorKeys.map(k => validationBanner(k, errors)).join("");

  if (isSwitchRow) {
    const meta = getSettingMeta(norm, def.key);
    return `
      <div class="settings-item settings-item--row" data-row="${escapeHtml(def.key)}">
        <div class="settings-item__copy">
          <span class="settings-item__label">${escapeHtml(meta.label)}</span>
          <p class="settings-item__desc">${escapeHtml(meta.description)}</p>
        </div>
        <div class="settings-item__inline-control">
          ${widget}
          ${resetOneButton(def, resolved, norm, meta.label)}
        </div>
        ${validationBanner(def.key, errors)}
      </div>`;
  }

  return `
    <div class="settings-item" data-row="${escapeHtml(def.key)}">
      ${settingHeader(def, resolved, norm, extraReset)}
      <div class="settings-item__control">
        ${widget}
      </div>
      ${validationBanner(def.key, errors)}
      ${extraErrors}
    </div>`;
}

export function renderPrivacyDataActions({locale, context = {}, uiState = {}, resolved} = {}) {
  const norm = normalizeSettingsLocale(locale);
  const email = context?.userEmail ?? "";
  const maskedEmail = resolved?.values?.privacyMode && email
    ? email.replace(/(^.).*(@.*$)/, "$1••••$2")
    : email;
  const pending = uiState?.pendingImport ?? null;
  const importError = uiState?.importError ?? "";
  const importNotice = uiState?.importNotice ?? "";

  let importPreviewHtml = "";
  if (importError) {
    importPreviewHtml = `<output class="settings-item__error" role="alert">${escapeHtml(importError)}</output>`;
  } else if (importNotice) {
    importPreviewHtml = `<output class="settings-inline-status" role="status">${escapeHtml(importNotice)}</output>`;
  } else if (pending) {
    const skipped = pending.skippedKeys?.length
      ? `<p class="settings-hint">${escapeHtml(tSettings(norm, "importSkippedNote", {count: pending.skippedKeys.length}))} · ${escapeHtml(pending.skippedKeys.join(", "))}</p>`
      : "";
    if (!pending.changes.length) {
      importPreviewHtml = `<div class="settings-import-box">${skipped}<p class="settings-hint">${escapeHtml(tSettings(norm, "importNoChanges"))}</p></div>`;
    } else {
      importPreviewHtml = `
        <div class="settings-import-box">
          ${skipped}
          <ul class="settings-import-diff">
            ${pending.changes.map(c => `<li><strong>${escapeHtml(getSettingMeta(norm, c.key).label)}</strong>: <code>${escapeHtml(JSON.stringify(c.before))}</code> → <code>${escapeHtml(JSON.stringify(c.after))}</code></li>`).join("")}
          </ul>
          <button type="button" class="button button-primary button-sm" data-action="preferences-apply">${escapeHtml(tSettings(norm, "importApply"))}</button>
        </div>`;
    }
  }

  return `
    <div class="settings-item" data-special="transfer">
      <div class="settings-item__head">
        <div class="settings-item__copy">
          <span class="settings-item__label">${escapeHtml(tSettings(norm, "transferHeading"))}</span>
          <p class="settings-item__desc">${escapeHtml(tSettings(norm, "transferDescription"))}</p>
        </div>
      </div>
      <div class="settings-btn-row">
        <button type="button" class="button button-light" data-action="settings-export-json">${iconSvg("download", "icon icon-sm")}<span>${escapeHtml(tSettings(norm, "exportSettings"))}</span></button>
        <button type="button" class="button button-light" data-action="settings-import-json">${iconSvg("upload", "icon icon-sm")}<span>${escapeHtml(tSettings(norm, "importSettings"))}</span></button>
        ${globalThis.focusDesktop?.profile ? '<button type="button" class="button" data-action="restore-profile">'+(norm.startsWith("id")?"Pulihkan pengaturan sebelumnya":"Restore previous settings")+'</button>' : ""}
        <input type="file" accept="application/json,.json" data-control="preferences-file" hidden>
      </div>
      ${importPreviewHtml}
    </div>

    <div class="settings-immediate-block">
      <p class="settings-immediate-note">${iconSvg("hard-drive", "icon icon-sm")}<span>${escapeHtml(tSettings(norm, "immediateActionNote"))}</span></p>
      <div class="settings-item" data-special="backup">
        <div class="settings-item__head">
          <div class="settings-item__copy">
            <span class="settings-item__label">${escapeHtml(tSettings(norm, "backupHeading"))}</span>
            <p class="settings-item__desc">${escapeHtml(tSettings(norm, "backupDescription"))}</p>
          </div>
        </div>
        <div class="settings-btn-row">
          <button type="button" class="button button-light" data-action="backup-create">${escapeHtml(tSettings(norm, "backupCreate"))}</button>
          <button type="button" class="button button-light" data-action="backup-restore">${escapeHtml(tSettings(norm, "backupRestore"))}</button>
        </div>
      </div>

      <div class="settings-item" data-special="account">
        <div class="settings-item__head">
          <div class="settings-item__copy">
            <span class="settings-item__label">${escapeHtml(tSettings(norm, "accountHeading"))}</span>
            <p class="settings-item__desc">${email ? `${escapeHtml(tSettings(norm, "accountSignedInAs"))}: <strong class="privacy-sensitive">${escapeHtml(maskedEmail)}</strong>` : escapeHtml(tSettings(norm, "accountLocalMode"))}</p>
          </div>
          ${context?.canSignOut ? `<button type="button" class="button button-light" data-action="account-signout">${escapeHtml(tSettings(norm, "signOut"))}</button>` : ""}
        </div>
      </div>
    </div>`;
}

export function renderCategoryBody(sectionId, {resolved, locale, errors = {}, context = {}, uiState = {}, desktop = false, overriddenCount = 0} = {}) {
  const norm = normalizeSettingsLocale(locale);
  const meta = getCategoryMeta(norm, sectionId);
  const defs = SETTINGS_REGISTRY.filter(d => d.section === sectionId && shouldRenderStandalone(d, resolved, {desktop, searching: false}));
  const resetLabel = overriddenCount > 0
    ? tSettings(norm, "resetCategoryCount", {count: overriddenCount})
    : tSettings(norm, "resetCategory");

  let extra = "";
  if (sectionId === "desktop" && desktop) {
    extra = `
      <div class="settings-immediate-block">
        <p class="settings-immediate-note">${iconSvg("monitor", "icon icon-sm")}<span>${escapeHtml(tSettings(norm, "immediateActionNote"))}</span></p>
        <focus-desktop-settings data-locale="${escapeHtml(norm)}"></focus-desktop-settings>
      </div>`;
  } else if (sectionId === "privacy-data") {
    extra = renderPrivacyDataActions({locale: norm, context, uiState, resolved});
  }

  const colorWarningBanner = sectionId === "appearance"
    ? `<output class="settings-banner is-warning" data-color-warning role="status"${uiState?.colorWarning ? "" : " hidden"}>${escapeHtml(uiState?.colorWarning ?? "")}</output>`
    : "";

  return `
    <div class="settings-pane__header">
      <div>
        <h3 class="settings-pane__title">${escapeHtml(meta.name)}</h3>
        <p class="settings-pane__desc">${escapeHtml(meta.description)}</p>
      </div>
      <button type="button" class="button button-light button-sm" data-action="setting-reset-section" data-section="${escapeHtml(sectionId)}"${overriddenCount === 0 ? " disabled" : ""}>
        ${iconSvg("rotate-ccw", "icon icon-sm")}
        <span>${escapeHtml(resetLabel)}</span>
      </button>
    </div>
    <div class="settings-list">
      ${colorWarningBanner}
      ${defs.map(d => renderSettingCard(d, {resolved, locale: norm, errors, context, uiState})).join("")}
      ${extra}
    </div>`;
}

export function renderSearchResults(defs, {query, resolved, locale, errors = {}, context = {}, uiState = {}, desktop = false} = {}) {
  const norm = normalizeSettingsLocale(locale);
  const visible = defs.filter(d => shouldRenderStandalone(d, resolved, {desktop, searching: true}));
  if (!visible.length) {
    return `
      <div class="settings-search-empty">
        <p>${escapeHtml(tSettings(norm, "searchEmpty", {query}))}</p>
        <button type="button" class="button button-light button-sm" data-action="settings-clear-search">${escapeHtml(tSettings(norm, "clearSearch"))}</button>
      </div>`;
  }
  const bySection = new Map();
  for (const d of visible) {
    if (!bySection.has(d.section)) bySection.set(d.section, []);
    bySection.get(d.section).push(d);
  }
  return `
    <div class="settings-pane__header">
      <div>
        <h3 class="settings-pane__title">${escapeHtml(tSettings(norm, "searchResultsHeading", {count: visible.length}))}</h3>
      </div>
      <button type="button" class="button button-light button-sm" data-action="settings-clear-search">${escapeHtml(tSettings(norm, "clearSearch"))}</button>
    </div>
    ${[...bySection.entries()].map(([sectionId, items]) => `
      <section class="settings-search-group" data-section="${escapeHtml(sectionId)}">
        <h4 class="settings-search-group__title">${escapeHtml(getCategoryMeta(norm, sectionId).name)}</h4>
        <div class="settings-list">
          ${items.map(d => renderSettingCard(d, {resolved, locale: norm, errors, context, uiState})).join("")}
        </div>
      </section>`).join("")}`;
}
