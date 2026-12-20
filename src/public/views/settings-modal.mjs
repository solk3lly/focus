import {
  BUILT_IN_PRESET_IDS,
  RESET_SYMBOL,
  SETTINGS_REGISTRY,
  WEEKDAY_KEYS,
  getSettingDefinition,
  validateSettingValue,
} from "../../shared/settings-registry.mjs";
import {
  getCategoryMeta,
  getSettingMeta,
  getVisibleCategories,
  normalizeSettingsLocale,
  searchLocalizedSettings,
  tSettings,
} from "../../shared/settings-locales.mjs";
import {
  decodeThemeCode,
  duplicateTheme,
  encodeThemeCode,
  listAllThemes,
  validateThemePack,
} from "../../shared/theme-packs.mjs";
import {contrastRatio, deriveAccentTokens, mixHex, normalizeHex} from "../../shared/color-contrast.mjs";
import {parseCustomCssTokens} from "../../shared/custom-css.mjs";
import {DEFAULT_SHORTCUT_BINDINGS} from "../core/shortcuts.mjs";
import {
  createSettingsController,
  downloadFile,
  preferencesDownload,
  previewPreferencesImport,
} from "../core/settings-controller.mjs";
import {
  escapeHtml,
  iconSvg,
  listTimeZones,
  renderCategoryBody,
  renderSearchResults,
} from "./settings-controls.mjs";

function formatRangeDisplay(def, value, locale) {
  const unitMap = {
    minutes: "minutesUnit",
    seconds: "secondsUnit",
    pixels: "pixelsUnit",
    days: "daysUnit",
    cycles: "cyclesUnit",
    pauses: "pausesUnit",
    percent: "percentUnit",
  };
  if (def.unit === "percent") return `${value}%`;
  const key = unitMap[def.unit];
  return key ? `${value} ${tSettings(locale, key)}` : String(value);
}

function makePresetId(name, existing) {
  const base = String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "preset";
  const taken = new Set([...BUILT_IN_PRESET_IDS, ...existing.map(p => p.id)]);
  if (!taken.has(base)) return base;
  for (let i = 2; i < 99; i++) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `preset-${Date.now().toString(36)}`;
}

export function mountSettingsModal({
  dialog,
  getClient,
  getUserSettings,
  getColorWarning = () => "",
  getContext = () => ({}),
  saveUserSettings,
  persistClientState,
  isSafeMode,
  isDesktop = () => Boolean(globalThis.focusDesktop),
  onPreview = () => {},
  onRevert = () => {},
  onSaved = () => {},
  onCreateBackup = null,
  onRestoreBackup = null,
  onSignOut = null,
  onNotify = () => {},
} = {}) {
  const desktopHost = globalThis.focusDesktop;
  const profile = desktopHost?.profile;
  const controller = createSettingsController({
    getClient,
    getUserSettings,
    isSafeMode,
    isDesktop,
    saveUserSettings,
    persistClientState,
    onPreview,
    onRevert,
    onSaved,
  });

  if(profile) desktopHost.settingsBusy = () => dialog.open && (saving || controller.getStatus().dirty);
  let releaseProgress;
  function profilePreview(raw) {
    const current = controller.resolvedDraft().values;
    if(!profile)return previewPreferencesImport(raw,current);
    const {preferences,warnings}=desktopHost.decodeProfile(raw);
    const changes=Object.entries(preferences).filter(([key,v])=>JSON.stringify(v)!==JSON.stringify(current[key]))
      .map(([key,after])=>({key,before:current[key],after}));
    return {ok:true,changes,skippedKeys:warnings};
  }
  let activeSection = "appearance";
  let searchQuery = "";
  let saving = false;
  let saveErrorMsg = "";
  let confirmMode = null; // null | "discard" | "reset-all"
  const uiState = {
    editingThemeId: null,
    themeImportOpen: false,
    themeImportText: "",
    themeNotice: "",
    timeZoneQuery: "",
    recordingShortcutAction: null,
    pendingImport: null,
    importError: "",
    importNotice: "",
    colorWarning: getColorWarning?.() || "",
  };

  function currentLocale(status = controller.getStatus()) {
    return normalizeSettingsLocale(status.resolved.values.locale);
  }

  function dirtySummaryText(locale, status) {
    if (saving) return tSettings(locale, "saving");
    if (status.dirtyCount === 0) return tSettings(locale, "allSaved");
    if (status.dirtyCount === 1) return tSettings(locale, "unsavedOne");
    return tSettings(locale, "unsavedMany", {count: status.dirtyCount});
  }

  function buildShellMarkup(status) {
    const locale = currentLocale(status);
    const desktop = isDesktop();
    const categories = getVisibleCategories({desktop});
    if (!categories.some(c => c.id === activeSection)) activeSection = categories[0]?.id ?? "appearance";

    const sidebarItems = categories.map(cat => {
      const meta = getCategoryMeta(locale, cat.id);
      const selected = !searchQuery.trim() && cat.id === activeSection;
      const dirtyCount = status.dirtyByCategory[cat.id] ?? 0;
      const customCount = status.overriddenByCategory[cat.id] ?? 0;
      const badge = dirtyCount > 0
        ? `<span class="settings-nav__badge is-dirty" aria-hidden="true">${dirtyCount}</span>`
        : customCount > 0
          ? `<span class="settings-nav__dot" aria-hidden="true"></span>`
          : "";
      return `
        <button type="button" class="settings-nav__item${selected ? " is-active" : ""}" data-action="settings-nav" data-section="${escapeHtml(cat.id)}" aria-current="${selected ? "page" : "false"}">
          ${iconSvg(cat.icon, "icon settings-nav__icon")}
          <span class="settings-nav__label">${escapeHtml(meta.name)}</span>
          ${badge}
        </button>`;
    }).join("");

    return `
      <div class="settings-shell">
        <header class="settings-header">
          <div class="settings-header__title-wrap">
            ${iconSvg("sliders-horizontal", "icon")}
            <h2 id="settings-modal-title">${escapeHtml(tSettings(locale, "title"))}</h2>
          </div>
          <label class="settings-search">
            ${iconSvg("search", "icon icon-sm")}
            <span class="sr-only">${escapeHtml(tSettings(locale, "searchLabel"))}</span>
            <input type="search" class="settings-search__input" data-control="settings-search" value="${escapeHtml(searchQuery)}" placeholder="${escapeHtml(tSettings(locale, "searchPlaceholder"))}">
          </label>
          <button type="button" class="icon-button" data-action="settings-close" aria-label="${escapeHtml(tSettings(locale, "close"))}">
            ${iconSvg("x", "icon")}
          </button>
        </header>

        <div class="settings-body">
          <nav class="settings-sidebar" aria-label="${escapeHtml(tSettings(locale, "title"))}">
            ${sidebarItems}
          </nav>
          <div class="settings-pane" data-settings-pane tabindex="-1"></div>
        </div>

        <div class="settings-confirm-bar" data-settings-confirm hidden></div>

        <footer class="settings-footer">
          <div class="settings-footer__status" data-settings-status role="status" aria-live="polite"></div>
          <div class="settings-footer__actions">
            <button type="button" class="button button-light button-sm" data-action="settings-undo" disabled>
              ${iconSvg("undo-2", "icon icon-sm")}
              <span>${escapeHtml(tSettings(locale, "undo"))}</span>
            </button>
            <button type="button" class="button button-light button-sm" data-action="settings-reset-all">
              ${escapeHtml(tSettings(locale, "resetAll"))}
            </button>
            <button type="button" class="button button-light" data-action="settings-cancel">
              ${escapeHtml(tSettings(locale, "cancel"))}
            </button>
            <button type="button" class="button button-primary" data-action="settings-save" disabled>
              ${escapeHtml(tSettings(locale, "save"))}
            </button>
          </div>
        </footer>
      </div>`;
  }

  function renderPane(status) {
    const pane = dialog.querySelector("[data-settings-pane]");
    if (!pane) return;
    const locale = currentLocale(status);
    const desktop = isDesktop();
    const context = {
      ...getContext(),
      notificationPermission: typeof Notification === "function" ? Notification.permission : "unsupported",
    };

    const banners = [];
    if (status.safeMode) {
      banners.push(`<div class="settings-banner is-warning" role="status">${escapeHtml(tSettings(locale, "safeModeNotice"))}</div>`);
    }
    if (saveErrorMsg) {
      banners.push(`<div class="settings-banner is-error" role="alert">${escapeHtml(saveErrorMsg)}</div>`);
    } else if (status.errorCount > 0) {
      banners.push(`<div class="settings-banner is-error" role="alert">${escapeHtml(tSettings(locale, "fixErrorsNotice"))}</div>`);
    }

    const body = searchQuery.trim()
      ? renderSearchResults(
        searchLocalizedSettings(searchQuery, locale, {desktop}),
        {query: searchQuery.trim(), resolved: status.resolved, locale, errors: status.errors, context, uiState, desktop},
      )
      : renderCategoryBody(activeSection, {
        resolved: status.resolved,
        locale,
        errors: status.errors,
        context,
        uiState,
        desktop,
        overriddenCount: status.overriddenByCategory[activeSection] ?? 0,
      });

    const scrollTop = pane.scrollTop;
    if(profile?.damaged)banners.push('<div class="settings-banner is-warning">Settings file damaged. Restore a previous profile in Privacy or save a new profile.</div>');
    if(profile?.pendingStudy)banners.push('<div class="settings-banner is-warning">Study settings pending · <button type="button" data-action="retry-profile">Retry</button></div>');
    releaseProgress?.();
    pane.innerHTML = banners.join("") + body;
    const mount=pane.querySelector("[data-folder-progress]");
    if(mount)releaseProgress=desktopHost?.mountProgress?.(mount,status.resolved.values.folderProgress,value=>{
      controller.setValue("folderProgress",value);
      updateChrome(controller.getStatus());
    });
    pane.scrollTop = scrollTop;
  }

  function updateChrome(status) {
    const locale = currentLocale(status);
    const desktop = isDesktop();
    const categories = getVisibleCategories({desktop});

    // Update header & search text (preserves search input focus if active!)
    const titleEl = dialog.querySelector("#settings-modal-title");
    if (titleEl) titleEl.textContent = tSettings(locale, "title");
    const searchInput = dialog.querySelector('[data-control="settings-search"]');
    if (searchInput) searchInput.placeholder = tSettings(locale, "searchPlaceholder");
    const closeBtn = dialog.querySelector('[data-action="settings-close"]');
    if (closeBtn) closeBtn.setAttribute("aria-label", tSettings(locale, "close"));

    // Update sidebar active state, labels, and dirty/custom indicators
    const sidebar = dialog.querySelector(".settings-sidebar");
    if (sidebar) {
      for (const cat of categories) {
        const btn = sidebar.querySelector(`[data-section="${cat.id}"]`);
        if (!btn) continue;
        const meta = getCategoryMeta(locale, cat.id);
        const selected = !searchQuery.trim() && cat.id === activeSection;
        btn.classList.toggle("is-active", selected);
        btn.setAttribute("aria-current", selected ? "page" : "false");
        const label = btn.querySelector(".settings-nav__label");
        if (label) label.textContent = meta.name;
        btn.querySelector(".settings-nav__badge, .settings-nav__dot")?.remove();
        const dirtyCount = status.dirtyByCategory[cat.id] ?? 0;
        const customCount = status.overriddenByCategory[cat.id] ?? 0;
        if (dirtyCount > 0) {
          btn.insertAdjacentHTML("beforeend", `<span class="settings-nav__badge is-dirty" aria-hidden="true">${dirtyCount}</span>`);
        } else if (customCount > 0) {
          btn.insertAdjacentHTML("beforeend", `<span class="settings-nav__dot" aria-hidden="true"></span>`);
        }
      }
    }

    // Update category reset button live count
    const resetSectionBtn = dialog.querySelector('[data-action="setting-reset-section"]');
    if (resetSectionBtn) {
      const sec = resetSectionBtn.dataset.section;
      const count = status.overriddenByCategory[sec] ?? 0;
      resetSectionBtn.disabled = count === 0;
      const span = resetSectionBtn.querySelector("span");
      if (span) {
        span.textContent = count > 0
          ? tSettings(locale, "resetCategoryCount", {count})
          : tSettings(locale, "resetCategory");
      }
    }

    const colorWarnEl = dialog.querySelector("[data-color-warning]");
    if (colorWarnEl) {
      const msg = uiState.colorWarning || "";
      colorWarnEl.textContent = msg;
      colorWarnEl.hidden = !msg;
    }

    // Update footer status and buttons
    const statusEl = dialog.querySelector("[data-settings-status]");
    if (statusEl) {
      statusEl.textContent = dirtySummaryText(locale, status);
      statusEl.classList.toggle("is-dirty", status.dirty);
    }
    const undoBtn = dialog.querySelector('[data-action="settings-undo"]');
    if (undoBtn) {
      undoBtn.disabled = !status.canUndo || saving;
      const span = undoBtn.querySelector("span");
      if (span) span.textContent = tSettings(locale, "undo");
    }
    const resetAllBtn = dialog.querySelector('[data-action="settings-reset-all"]');
    if (resetAllBtn) {
      const totalOverridden = Object.values(status.overriddenByCategory).reduce((a, b) => a + b, 0);
      resetAllBtn.disabled = totalOverridden === 0 || saving;
      resetAllBtn.textContent = tSettings(locale, "resetAll");
    }
    const cancelBtn = dialog.querySelector('[data-action="settings-cancel"]');
    if (cancelBtn) {
      cancelBtn.disabled = saving;
      cancelBtn.textContent = tSettings(locale, "cancel");
    }
    const saveBtn = dialog.querySelector('[data-action="settings-save"]');
    if (saveBtn) {
      saveBtn.disabled = !status.dirty || status.errorCount > 0 || saving;
      saveBtn.textContent = saving ? tSettings(locale, "saving") : tSettings(locale, "save");
    }

    // Update confirmation bar
    const confirmBar = dialog.querySelector("[data-settings-confirm]");
    if (confirmBar) {
      if (confirmMode === "discard") {
        confirmBar.hidden = false;
        confirmBar.innerHTML = `
          <div class="settings-confirm-bar__copy">
            <strong>${escapeHtml(tSettings(locale, "discardTitle"))}</strong>
            <span>${escapeHtml(tSettings(locale, "discardMessage"))}</span>
          </div>
          <div class="settings-confirm-bar__actions">
            <button type="button" class="button button-light button-sm" data-action="confirm-keep-editing">${escapeHtml(tSettings(locale, "keepEditing"))}</button>
            <button type="button" class="button button-primary button-sm" data-action="confirm-discard">${escapeHtml(tSettings(locale, "discardChanges"))}</button>
          </div>`;
      } else if (confirmMode === "reset-all") {
        confirmBar.hidden = false;
        confirmBar.innerHTML = `
          <div class="settings-confirm-bar__copy">
            <strong>${escapeHtml(tSettings(locale, "resetAll"))}</strong>
            <span>${escapeHtml(tSettings(locale, "resetAllConfirm"))}</span>
          </div>
          <div class="settings-confirm-bar__actions">
            <button type="button" class="button button-light button-sm" data-action="confirm-dismiss">${escapeHtml(tSettings(locale, "cancel"))}</button>
            <button type="button" class="button button-primary button-sm" data-action="confirm-reset-all">${escapeHtml(tSettings(locale, "resetAllConfirmAction"))}</button>
          </div>`;
      } else {
        confirmBar.hidden = true;
        confirmBar.innerHTML = "";
      }
    }
  }

  function renderFull(rebuildShell = false) {
    const status = controller.getStatus();
    if (rebuildShell || !dialog.querySelector(".settings-shell")) {
      dialog.innerHTML = buildShellMarkup(status);
    }
    renderPane(status);
    updateChrome(status);
  }

  function updateFieldError(key, status) {
    const output = dialog.querySelector(`[data-error-for="${CSS.escape(key)}"]`);
    if (!output) return;
    const msg = status.errors[key] ?? "";
    output.textContent = msg;
    output.hidden = !msg;
  }

  function closeNow({discard = false} = {}) {
    uiState.recordingShortcutAction = null;
    uiState.editingThemeId = null;
    confirmMode = null;
    saveErrorMsg = "";
    if (discard) controller.discard();
    if (dialog.open) dialog.close();
  }

  function requestClose() {
    if (saving) return;
    if (uiState.recordingShortcutAction) {
      uiState.recordingShortcutAction = null;
      renderFull();
      return;
    }
    if (controller.getStatus().dirty) {
      confirmMode = "discard";
      updateChrome(controller.getStatus());
      dialog.querySelector('[data-action="confirm-keep-editing"]')?.focus();
      return;
    }
    closeNow({discard: false});
  }

  async function handleSave() {
    const status = controller.getStatus();
    const locale = currentLocale(status);
    if (status.errorCount > 0) {
      saveErrorMsg = tSettings(locale, "fixErrorsNotice");
      const firstErrKey = Object.keys(status.errors)[0];
      const def = getSettingDefinition(firstErrKey);
      if (def) {
        searchQuery = "";
        activeSection = def.section;
        renderFull();
        dialog.querySelector(`[data-row="${CSS.escape(firstErrKey)}"]`)?.scrollIntoView?.({block: "center"});
      }
      return;
    }
    saving = true;
    saveErrorMsg = "";
    confirmMode = null;
    updateChrome(controller.getStatus());
    try {
      const result = await controller.save();
      saving = false;
      if (!result.ok) {
        saveErrorMsg = result.reason === "validation"
          ? tSettings(locale, "fixErrorsNotice")
          : tSettings(locale, "saveError");
        renderFull();
        return;
      }
      onNotify(tSettings(currentLocale(result.status), "saved"));
      closeNow({discard: false});
    } catch (error) {
      saving = false;
      saveErrorMsg = error?.message || tSettings(locale, "saveError");
      renderFull();
    }
  }

  function selectedThemePack() {
    const values = controller.resolvedDraft().values;
    const all = listAllThemes(values.customThemes);
    return all.find(p => p.id === (values.themeId || values.accent)) ?? all[0];
  }

  function updateContrastPill(pill, fgHex, bgHex) {
    if (!pill) return;
    const fg = normalizeHex(fgHex);
    const bg = normalizeHex(bgHex || pill.dataset.contrastBg);
    if (!fg || !bg) {
      pill.textContent = "";
      pill.hidden = true;
      pill.classList.remove("is-low");
      return;
    }
    const ratio = contrastRatio(fg, bg);
    pill.textContent = `${ratio.toFixed(1)}:1`;
    pill.classList.toggle("is-low", ratio < 4.5);
    pill.hidden = false;
  }

  function applyThemeStudioFromDom() {
    const editor = dialog.querySelector("[data-theme-studio-editor]");
    if (!editor) return;
    const locale = currentLocale();
    const id = editor.dataset.themeStudioEditor;
    const values = controller.resolvedDraft().values;
    const list = structuredClone(values.customThemes ?? []);
    const idx = list.findIndex(p => p.id === id);
    if (idx < 0) return;

    const pack = list[idx];
    const nameInput = editor.querySelector("[data-studio-name]");
    const nextName = String(nameInput?.value ?? "").trim().slice(0, 80);
    if (!nextName) {
      uiState.themeNotice = tSettings(locale, "invalidValue");
      renderFull();
      return;
    }
    pack.name = nextName;

    const invalidTokens = [];
    for (const mode of ["light", "dark"]) {
      const next = {...pack[mode]};
      for (const inp of editor.querySelectorAll(`[data-studio-hex-mode="${mode}"]`)) {
        const tok = inp.dataset.studioHexToken;
        const raw = inp.value.trim();
        const hex = normalizeHex(raw);
        if (!hex) {
          invalidTokens.push(`${mode} ${tok || "colour"}`);
          continue;
        }
        if (tok) next[tok] = hex;
      }
      const derived = deriveAccentTokens(next.accent, mode, next.panel);
      pack[mode] = {
        ...next,
        ...derived,
        stage: mixHex("#09120f", next.accent, 0.16),
        stageInk: "#f3f1e4",
        stageMuted: "#b9c8be",
        stageKey: "#d2f39c",
      };
    }

    if (invalidTokens.length) {
      uiState.themeNotice = `${tSettings(locale, "invalidValue")} (${invalidTokens.join(", ")})`;
      renderFull();
      return;
    }

    const validated = validateThemePack(pack);
    if (!validated.ok) {
      uiState.themeNotice = validated.errors.join(" · ");
      renderFull();
      return;
    }
    list[idx] = validated.pack;
    // Keep the studio open when contrast warnings exist so the user can adjust colours immediately.
    uiState.editingThemeId = validated.warnings.length ? pack.id : null;
    uiState.themeNotice = validated.warnings.join(" · ") || tSettings(locale, "themeAdded");
    controller.setValue("customThemes", list);
    renderFull();
  }

  function handleSettingInput(target, {isCommit = false} = {}) {
    const key = target.dataset.settingKey;
    const def = getSettingDefinition(key);
    if (!def) return;
    const locale = currentLocale();

    let raw;
    if (def.type === "boolean") {
      raw = Boolean(target.checked);
    } else if (typeof def.default === "number") {
      const str = String(target.value ?? "").trim();
      if (str === "" || !Number.isFinite(Number(str))) {
        controller.setError(key, tSettings(locale, "invalidNumber", {min: def.min ?? 0, max: def.max ?? 9999}));
        const st = controller.getStatus();
        updateFieldError(key, st);
        updateChrome(st);
        return;
      }
      raw = Number(str);
    } else {
      raw = target.value;
    }

    const check = validateSettingValue(key, raw);
    if (!check.valid) {
      const msg = typeof def.default === "number" && def.min !== undefined
        ? tSettings(locale, "invalidNumber", {min: def.min, max: def.max})
        : tSettings(locale, "invalidValue");
      controller.setError(key, msg);
      const st = controller.getStatus();
      updateFieldError(key, st);
      updateChrome(st);
      return;
    }

    controller.setValue(key, check.value);
    const st = controller.getStatus();

    // Re-render full pane when structural visibility or locale changes; stay in-place for typing/sliding
    const structuralKeys = new Set([
      "locale", "themeId", "separateModeThemes", "oddThemeMode",
      "longBreakEnabled", "strictMode", "paceEcho",
      "studyCompleteNotification", "breakCompleteNotification",
      "uiFont", "contentFont", "timerFont", "dayStartHour",
      "dailyGoalMinutes", "weekStart", "privacyMode",
    ]);
    if (def.control === "range") {
      const out = dialog.querySelector(`[data-range-output="${CSS.escape(key)}"]`);
      if (out) out.textContent = formatRangeDisplay(def, check.value, currentLocale(st));
      updateFieldError(key, st);
      updateChrome(st);
      return;
    }
    if (def.control === "switch" || def.control === "select" || def.control === "theme-select" || def.control === "preset-select" || def.control === "hour-select" || def.control === "timezone-select" || structuralKeys.has(key)) {
      renderFull();
      return;
    }
    if (key === "customCss") {
      const parsed = check.value ? parseCustomCssTokens(check.value) : {errors: []};
      const row = target.closest("[data-row]");
      let warn = row?.querySelector(".settings-inline-warning");
      const msg = parsed.errors.map(e => `Line ${e.line}: ${e.message}`).join(" · ");
      if (msg && !warn && row) {
        warn = document.createElement("output");
        warn.className = "settings-inline-warning";
        warn.setAttribute("role", "status");
        target.parentElement?.appendChild(warn);
      }
      if (warn) {
        warn.textContent = msg;
        warn.hidden = !msg;
      }
      updateFieldError(key, st);
      updateChrome(st);
      return;
    }
    if (def.control === "color-hex") {
      if (isCommit) {
        renderFull();
        return;
      }
      const picker = dialog.querySelector(`[data-control="color-picker"][data-for-key="${CSS.escape(key)}"]`);
      if (picker && check.value) picker.value = check.value;
      if (key === "bgHex") {
        for (const k of ["accentHex", "fgHex", "mutedHex"]) {
          const pill = dialog.querySelector(`[data-contrast-for="${k}"]`);
          updateContrastPill(pill, st.resolved.values[k], check.value);
        }
      } else {
        updateContrastPill(dialog.querySelector(`[data-contrast-for="${CSS.escape(key)}"]`), check.value, st.resolved.values.bgHex);
      }
    }
    updateFieldError(key, st);
    updateChrome(st);
  }

  function handleControlChange(target, {isCommit = false} = {}) {
    const control = target.dataset.control;
    if (!control) return;

    if (control === "settings-search") {
      searchQuery = target.value;
      renderPane(controller.getStatus());
      updateChrome(controller.getStatus());
      return;
    }

    if (control === "setting-edit") {
      handleSettingInput(target, {isCommit});
      return;
    }

    if (control === "color-picker") {
      const key = target.dataset.forKey;
      const hex = normalizeHex(target.value);
      if (!key || !hex) return;
      controller.setValue(key, hex);
      const textInput = dialog.querySelector(`input[data-setting-key="${CSS.escape(key)}"]`);
      if (textInput) textInput.value = hex;
      if (isCommit) {
        renderFull();
        return;
      }
      const st = controller.getStatus();
      if (key === "bgHex") {
        for (const k of ["accentHex", "fgHex", "mutedHex"]) {
          const pill = dialog.querySelector(`[data-contrast-for="${k}"]`);
          updateContrastPill(pill, st.resolved.values[k], hex);
        }
      } else {
        updateContrastPill(dialog.querySelector(`[data-contrast-for="${CSS.escape(key)}"]`), hex, st.resolved.values.bgHex);
      }
      updateFieldError(key, st);
      updateChrome(st);
      return;
    }

    if (control === "mode-override-picker" || control === "mode-override-hex") {
      const key = target.dataset.key;
      const subKey = target.dataset.subkey;
      const val = target.value.trim();
      const current = structuredClone(controller.resolvedDraft().values[key] ?? {});
      if (val === "") {
        delete current[subKey];
        controller.clearError(key);
        controller.setValue(key, current);
        if (isCommit) {
          renderFull();
          return;
        }
        const st = controller.getStatus();
        if (subKey === "bgHex") {
          for (const k of ["accentHex", "fgHex", "mutedHex"]) {
            updateContrastPill(dialog.querySelector(`[data-mode-contrast-for="${CSS.escape(key)}:${k}"]`), current[k], "");
          }
        } else {
          updateContrastPill(dialog.querySelector(`[data-mode-contrast-for="${CSS.escape(key)}:${CSS.escape(subKey)}"]`), "", current.bgHex);
        }
        updateFieldError(key, st);
        updateChrome(st);
        return;
      }
      const hex = normalizeHex(val);
      if (!hex) {
        controller.setError(key, tSettings(currentLocale(), "invalidValue"));
        const st = controller.getStatus();
        updateFieldError(key, st);
        updateChrome(st);
        return;
      }
      current[subKey] = hex;
      controller.setValue(key, current);
      if (control === "mode-override-picker") {
        const sibling = target.parentElement?.querySelector('[data-control="mode-override-hex"]');
        if (sibling) sibling.value = hex;
      } else {
        const sibling = target.parentElement?.querySelector('[data-control="mode-override-picker"]');
        if (sibling) sibling.value = hex;
      }
      if (isCommit) renderFull();
      else {
        const st = controller.getStatus();
        if (subKey === "bgHex") {
          for (const k of ["accentHex", "fgHex", "mutedHex"]) {
            updateContrastPill(dialog.querySelector(`[data-mode-contrast-for="${CSS.escape(key)}:${k}"]`), current[k], hex);
          }
        } else {
          updateContrastPill(dialog.querySelector(`[data-mode-contrast-for="${CSS.escape(key)}:${CSS.escape(subKey)}"]`), hex, current.bgHex);
        }
        updateFieldError(key, st);
        updateChrome(st);
      }
      return;
    }

    if (control === "weekday-goal") {
      const day = target.dataset.day;
      const str = String(target.value ?? "").trim();
      const current = structuredClone(controller.resolvedDraft().values.dailyGoalsByWeekday ?? {});
      if (str === "") {
        delete current[day];
        controller.clearError("dailyGoalsByWeekday");
        controller.setValue("dailyGoalsByWeekday", current);
        if (isCommit) {
          renderFull();
          return;
        }
        const st = controller.getStatus();
        updateFieldError("dailyGoalsByWeekday", st);
        updateChrome(st);
        return;
      }
      const n = Number(str);
      if (!Number.isInteger(n) || n < 15 || n > 1440) {
        controller.setError("dailyGoalsByWeekday", tSettings(currentLocale(), "invalidNumber", {min: 15, max: 1440}));
        const st = controller.getStatus();
        updateFieldError("dailyGoalsByWeekday", st);
        updateChrome(st);
        return;
      }
      current[day] = n;
      controller.setValue("dailyGoalsByWeekday", current);
      const st = controller.getStatus();
      updateFieldError("dailyGoalsByWeekday", st);
      updateChrome(st);
      return;
    }

    if (control === "timezone-filter") {
      uiState.timeZoneQuery = target.value;
      const select = dialog.querySelector('select[data-setting-key="timeZone"]');
      if (select) {
        const currentTz = controller.resolvedDraft().values.timeZone;
        const q = target.value.trim().toLowerCase();
        const zones = q ? listTimeZones().filter(z => z.toLowerCase().includes(q)) : listTimeZones();
        if (currentTz && !zones.includes(currentTz)) zones.unshift(currentTz);
        select.innerHTML = zones.map(tz => `<option value="${escapeHtml(tz)}"${tz === currentTz ? " selected" : ""}>${escapeHtml(tz.replaceAll("_", " "))}</option>`).join("");
      }
      return;
    }

    if (control === "preset-edit-name" || control === "preset-edit-work" || control === "preset-edit-rest") {
      const id = target.dataset.presetId;
      const list = structuredClone(controller.resolvedDraft().values.timerPresets ?? []);
      const item = list.find(p => p.id === id);
      if (!item) return;
      if (control === "preset-edit-name") {
        const trimmed = target.value.trim();
        if (!trimmed) {
          controller.setError("timerPresets", tSettings(currentLocale(), "invalidValue"));
          const st = controller.getStatus();
          updateFieldError("timerPresets", st);
          updateChrome(st);
          return;
        }
        item.name = trimmed.slice(0, 80);
      } else if (control === "preset-edit-work") {
        const n = Number(target.value);
        if (!Number.isInteger(n) || n < 1 || n > 240) {
          controller.setError("timerPresets", tSettings(currentLocale(), "invalidNumber", {min: 1, max: 240}));
          const st = controller.getStatus();
          updateFieldError("timerPresets", st);
          updateChrome(st);
          return;
        }
        item.workMinutes = n;
      } else {
        const n = Number(target.value);
        if (!Number.isInteger(n) || n < 0 || n > 180) {
          controller.setError("timerPresets", tSettings(currentLocale(), "invalidNumber", {min: 0, max: 180}));
          const st = controller.getStatus();
          updateFieldError("timerPresets", st);
          updateChrome(st);
          return;
        }
        item.restMinutes = n;
      }
      controller.setValue("timerPresets", list);
      const st = controller.getStatus();
      updateFieldError("timerPresets", st);
      updateChrome(st);
      return;
    }

    if (control === "subject-color-picker" || control === "subject-color-hex") {
      const subjectId = target.dataset.subjectId;
      const val = target.value.trim();
      const visuals = structuredClone(controller.resolvedDraft().values.subjectVisuals ?? {});
      const entry = {...(visuals[subjectId] ?? {})};
      if (val === "") {
        delete entry.colorHex;
      } else {
        const hex = normalizeHex(val);
        if (!hex) {
          controller.setError("subjectVisuals", tSettings(currentLocale(), "invalidValue"));
          const st = controller.getStatus();
          updateFieldError("subjectVisuals", st);
          updateChrome(st);
          return;
        }
        entry.colorHex = hex;
        if (control === "subject-color-picker") {
          const sibling = target.parentElement?.querySelector('[data-control="subject-color-hex"]');
          if (sibling) sibling.value = hex;
        } else {
          const sibling = target.parentElement?.querySelector('[data-control="subject-color-picker"]');
          if (sibling) sibling.value = hex;
        }
      }
      if (!entry.colorHex && !entry.icon) delete visuals[subjectId];
      else visuals[subjectId] = entry;
      controller.setValue("subjectVisuals", visuals);
      if (isCommit) renderFull();
      else {
        const st = controller.getStatus();
        updateFieldError("subjectVisuals", st);
        updateChrome(st);
      }
      return;
    }

    if (control === "review-multiplier") {
      const grade = target.dataset.grade;
      const n = Number(target.value);
      if (!Number.isFinite(n) || n < 1 || n > 10) {
        controller.setError("reviewMultipliers", tSettings(currentLocale(), "invalidNumber", {min: 1, max: 10}));
        const st = controller.getStatus();
        updateFieldError("reviewMultipliers", st);
        updateChrome(st);
        return;
      }
      const next = {...controller.resolvedDraft().values.reviewMultipliers, [grade]: Number(n.toFixed(2))};
      controller.setValue("reviewMultipliers", next);
      const st = controller.getStatus();
      updateFieldError("reviewMultipliers", st);
      updateChrome(st);
      return;
    }

    if (control === "quiet-enabled" || control === "quiet-start" || control === "quiet-end") {
      const current = {...controller.resolvedDraft().values.quietHours};
      if (control === "quiet-enabled") current.enabled = Boolean(target.checked);
      if (control === "quiet-start" && target.value) current.start = target.value;
      if (control === "quiet-end" && target.value) current.end = target.value;
      controller.setValue("quietHours", current);
      if (control === "quiet-enabled") renderFull();
      else updateChrome(controller.getStatus());
      return;
    }

    if (control === "theme-file-input") {
      const file = target.files?.[0];
      target.value = "";
      if (!file) return;
      if (file.size > 8192) {
        uiState.themeNotice = tSettings(currentLocale(), "invalidValue");
        renderFull();
        return;
      }
      file.text().then(text => {
        uiState.themeImportText = text;
        uiState.themeNotice = "";
        renderFull();
      }).catch(() => {
        uiState.themeNotice = tSettings(currentLocale(), "invalidValue");
        renderFull();
      });
      return;
    }

    if (control === "preferences-file") {
      const file = target.files?.[0];
      target.value = "";
      if (!file) return;
      const load = file.size > 262144 ? Promise.resolve("") : file.text();
      load.then(text => {
        const preview = profilePreview(text);
        uiState.importNotice = "";
        if (!preview.ok) {
          uiState.pendingImport = null;
          uiState.importError = preview.errors.join(" · ");
        } else {
          uiState.importError = "";
          uiState.pendingImport = preview;
        }
        renderFull();
      }).catch(() => {
        uiState.pendingImport = null;
        uiState.importError = tSettings(currentLocale(), "invalidValue");
        renderFull();
      });
    }
  }

  async function handleAction(btn) {
    const action = btn.dataset.action;
    const locale = currentLocale();

    switch (action) {
      case "settings-nav": {
        activeSection = btn.dataset.section;
        searchQuery = "";
        const searchEl = dialog.querySelector('[data-control="settings-search"]');
        if (searchEl) searchEl.value = "";
        uiState.recordingShortcutAction = null;
        renderFull();
        const pane = dialog.querySelector("[data-settings-pane]");
        if (pane) pane.scrollTop = 0;
        return;
      }
      case "settings-clear-search": {
        searchQuery = "";
        const searchEl = dialog.querySelector('[data-control="settings-search"]');
        if (searchEl) searchEl.value = "";
        renderFull();
        return;
      }
      case "settings-close":
      case "settings-cancel":
        requestClose();
        return;
      case "confirm-keep-editing":
      case "confirm-dismiss":
        confirmMode = null;
        updateChrome(controller.getStatus());
        return;
      case "confirm-discard":
        closeNow({discard: true});
        return;
      case "settings-undo":
        confirmMode = null;
        controller.undo();
        renderFull();
        return;
      case "settings-reset-all":
        confirmMode = "reset-all";
        updateChrome(controller.getStatus());
        dialog.querySelector('[data-action="confirm-reset-all"]')?.focus();
        return;
      case "confirm-reset-all":
        confirmMode = null;
        controller.resetAll();
        renderFull();
        return;
      case "settings-save":
        await handleSave();
        return;
      case "setting-choice": {
        const key = btn.dataset.key;
        const def = getSettingDefinition(key);
        if (!def) return;
        const val = typeof def.default === "number" ? Number(btn.dataset.value) : btn.dataset.value;
        controller.setValue(key, val);
        renderFull();
        return;
      }
      case "setting-reset-one": {
        const key = btn.dataset.key;
        const extra = (btn.dataset.resetExtra ?? "").split(",").filter(Boolean);
        if (extra.length) {
          const batch = {[key]: RESET_SYMBOL};
          for (const k of extra) batch[k] = RESET_SYMBOL;
          controller.batchSet(batch);
        } else {
          controller.resetKey(key);
        }
        renderFull();
        return;
      }
      case "setting-reset-section":
        controller.resetCategory(btn.dataset.section);
        renderFull();
        return;
      case "color-clear":
        controller.setValue(btn.dataset.key, "");
        renderFull();
        return;
      case "mode-override-clear": {
        const key = btn.dataset.key;
        const subKey = btn.dataset.subkey;
        const next = structuredClone(controller.resolvedDraft().values[key] ?? {});
        delete next[subKey];
        controller.setValue(key, next);
        renderFull();
        return;
      }
      case "theme-pick":
        uiState.editingThemeId = null;
        uiState.themeNotice = "";
        controller.setValue("themeId", btn.dataset.themeId);
        renderFull();
        return;
      case "theme-create": {
        try {
          const values = controller.resolvedDraft().values;
          const next = duplicateTheme(listAllThemes()[0], values.customThemes);
          next.name = `${next.name.replace(/ copy$/, "")} ${values.customThemes.length + 1}`;
          uiState.editingThemeId = next.id;
          uiState.themeNotice = "";
          controller.batchSet({customThemes: [...values.customThemes, next], themeId: next.id});
        } catch (err) {
          uiState.themeNotice = err?.message || tSettings(locale, "invalidValue");
        }
        renderFull();
        return;
      }
      case "theme-duplicate": {
        try {
          const values = controller.resolvedDraft().values;
          const next = duplicateTheme(selectedThemePack(), values.customThemes);
          uiState.editingThemeId = null;
          uiState.themeNotice = tSettings(locale, "themeAdded");
          controller.batchSet({customThemes: [...values.customThemes, next], themeId: next.id});
        } catch (err) {
          uiState.themeNotice = err?.message || tSettings(locale, "invalidValue");
        }
        renderFull();
        return;
      }
      case "theme-edit": {
        const pack = selectedThemePack();
        if (!pack?.id?.startsWith("custom-")) return;
        uiState.editingThemeId = pack.id;
        renderFull();
        return;
      }
      case "theme-studio-save":
        applyThemeStudioFromDom();
        return;
      case "theme-studio-cancel":
        uiState.editingThemeId = null;
        renderFull();
        return;
      case "theme-delete": {
        const pack = selectedThemePack();
        if (!pack?.id?.startsWith("custom-")) {
          uiState.themeNotice = tSettings(locale, "themeDeleteBuiltInError");
          renderFull();
          return;
        }
        const values = controller.resolvedDraft().values;
        uiState.editingThemeId = null;
        uiState.themeNotice = "";
        controller.setValue("customThemes", values.customThemes.filter(p => p.id !== pack.id));
        renderFull();
        return;
      }
      case "theme-share": {
        try {
          const code = encodeThemeCode(selectedThemePack());
          uiState.themeImportOpen = true;
          uiState.themeImportText = code;
          uiState.themeNotice = tSettings(locale, "themeCodeCopied");
          try { await navigator.clipboard?.writeText(code); } catch { /* shown in box */ }
        } catch (err) {
          uiState.themeNotice = err?.message || tSettings(locale, "invalidValue");
        }
        renderFull();
        return;
      }
      case "theme-export":
        downloadFile({
          name: "theme-pack.v1.json",
          blob: new Blob([JSON.stringify(selectedThemePack(), null, 2)], {type: "application/json"}),
        });
        return;
      case "theme-import-toggle":
        uiState.themeImportOpen = !uiState.themeImportOpen;
        renderFull();
        return;
      case "theme-import-apply": {
        const raw = (dialog.querySelector("[data-theme-import-input]")?.value ?? "").trim();
        const result = raw.startsWith("{") ? validateThemePack(raw) : decodeThemeCode(raw);
        if (!result.ok) {
          uiState.themeNotice = result.errors.join(" · ");
          renderFull();
          return;
        }
        const values = controller.resolvedDraft().values;
        const list = values.customThemes ?? [];
        const p = result.pack;
        let nextList;
        let nextId;
        if (p.id.startsWith("custom-") && list.some(x => x.id === p.id)) {
          nextList = list.map(x => x.id === p.id ? p : x);
          nextId = p.id;
        } else {
          try {
            const copy = duplicateTheme(p, list);
            copy.name = p.name;
            nextList = [...list, copy];
            nextId = copy.id;
          } catch (err) {
            uiState.themeNotice = err?.message || tSettings(locale, "invalidValue");
            renderFull();
            return;
          }
        }
        uiState.themeImportOpen = false;
        uiState.themeImportText = "";
        uiState.themeNotice = result.warnings.join(" · ") || tSettings(locale, "themeAdded");
        controller.batchSet({customThemes: nextList, themeId: nextId});
        renderFull();
        return;
      }
      case "preset-add": {
        const row = dialog.querySelector("[data-preset-add-row]");
        const name = String(row?.querySelector("[data-preset-new-name]")?.value ?? "").trim();
        const work = Number(row?.querySelector("[data-preset-new-work]")?.value);
        const rest = Number(row?.querySelector("[data-preset-new-rest]")?.value);
        if (!name || !Number.isInteger(work) || work < 1 || work > 240 || !Number.isInteger(rest) || rest < 0 || rest > 180) {
          controller.setError("timerPresets", tSettings(locale, "invalidValue"));
          renderFull();
          return;
        }
        const list = structuredClone(controller.resolvedDraft().values.timerPresets ?? []);
        const id = makePresetId(name, list);
        list.push({id, name: name.slice(0, 80), workMinutes: work, restMinutes: rest});
        controller.setValue("timerPresets", list);
        renderFull();
        return;
      }
      case "preset-remove": {
        const id = btn.dataset.presetId;
        const list = (controller.resolvedDraft().values.timerPresets ?? []).filter(p => p.id !== id);
        controller.setValue("timerPresets", list);
        renderFull();
        return;
      }
      case "weekday-goals-clear":
        controller.setValue("dailyGoalsByWeekday", {});
        renderFull();
        return;
      case "rest-day-toggle": {
        const dayIndex = Number(btn.dataset.dayIndex);
        const current = new Set(controller.resolvedDraft().values.streakRestDays ?? []);
        if (current.has(dayIndex)) {
          current.delete(dayIndex);
          controller.clearError("streakRestDays");
        } else {
          if (current.size >= 6) {
            controller.setError("streakRestDays", tSettings(locale, "restDaysMaxError"));
            const st = controller.getStatus();
            updateFieldError("streakRestDays", st);
            updateChrome(st);
            return;
          }
          current.add(dayIndex);
          controller.clearError("streakRestDays");
        }
        controller.setValue("streakRestDays", [...current].sort((a, b) => a - b));
        renderFull();
        return;
      }
      case "subject-color-clear": {
        const subjectId = btn.dataset.subjectId;
        const visuals = structuredClone(controller.resolvedDraft().values.subjectVisuals ?? {});
        const entry = {...(visuals[subjectId] ?? {})};
        delete entry.colorHex;
        if (!entry.colorHex && !entry.icon) delete visuals[subjectId];
        else visuals[subjectId] = entry;
        controller.setValue("subjectVisuals", visuals);
        renderFull();
        return;
      }
      case "subject-icon-pick": {
        const subjectId = btn.dataset.subjectId;
        const icon = btn.dataset.icon ?? "";
        const visuals = structuredClone(controller.resolvedDraft().values.subjectVisuals ?? {});
        const entry = {...(visuals[subjectId] ?? {})};
        if (icon) entry.icon = icon;
        else delete entry.icon;
        if (!entry.colorHex && !entry.icon) delete visuals[subjectId];
        else visuals[subjectId] = entry;
        controller.setValue("subjectVisuals", visuals);
        renderFull();
        return;
      }
      case "manager-toggle": {
        const kind = btn.dataset.kind;
        const itemKey = btn.dataset.itemKey;
        const orderKey = kind === "cards" ? "cardOrder" : "navOrder";
        const hiddenKey = kind === "cards" ? "hiddenCards" : "hiddenNavTabs";
        const values = controller.resolvedDraft().values;
        const total = values[orderKey].length;
        const hidden = new Set(values[hiddenKey] ?? []);
        if (hidden.has(itemKey)) {
          hidden.delete(itemKey);
          controller.clearError(hiddenKey);
        } else {
          if (hidden.size + 1 >= total) {
            controller.setError(hiddenKey, tSettings(locale, kind === "cards" ? "cardMinVisibleError" : "navMinVisibleError"));
            const st = controller.getStatus();
            updateFieldError(hiddenKey, st);
            updateChrome(st);
            return;
          }
          hidden.add(itemKey);
          controller.clearError(hiddenKey);
        }
        controller.setValue(hiddenKey, [...hidden]);
        renderFull();
        return;
      }
      case "manager-move": {
        const kind = btn.dataset.kind;
        const itemKey = btn.dataset.itemKey;
        const dir = Number(btn.dataset.dir);
        const orderKey = kind === "cards" ? "cardOrder" : "navOrder";
        const list = [...controller.resolvedDraft().values[orderKey]];
        const idx = list.indexOf(itemKey);
        const targetIdx = idx + dir;
        if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
        [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
        controller.setValue(orderKey, list);
        renderFull();
        return;
      }
      case "shortcut-record": {
        const targetAction = btn.dataset.shortcutAction;
        uiState.recordingShortcutAction = uiState.recordingShortcutAction === targetAction ? null : targetAction;
        renderFull();
        if (uiState.recordingShortcutAction) {
          dialog.querySelector(`[data-action="shortcut-record"][data-shortcut-action="${CSS.escape(targetAction)}"]`)?.focus();
        }
        return;
      }
      case "shortcut-reset-one": {
        const targetAction = btn.dataset.shortcutAction;
        const next = structuredClone(controller.resolvedDraft().values.shortcutBindings ?? {});
        delete next[targetAction];
        controller.setValue("shortcutBindings", next);
        renderFull();
        return;
      }
      case "request-notification-permission": {
        if (typeof Notification !== "function" || typeof Notification.requestPermission !== "function") return;
        const perm = await Notification.requestPermission().catch(() => "denied");
        if (perm === "granted") {
          controller.setValue("browserNotifications", true);
        }
        renderFull();
        return;
      }
      case "settings-export-json":
        if(profile){
          try{await profile.export()}catch(error){saveErrorMsg=String(error);renderFull()}
          return;
        }
        downloadFile(preferencesDownload(getClient?.() ?? {}, getUserSettings?.() ?? {}));
        return;
      case "retry-profile":
        if (controller.getStatus().dirty) return;
        await profile.retry();
        controller.open({...getUserSettings?.(), ...profile.goals});
        renderFull();
        return;
      case "restore-profile":
        try {uiState.pendingImport=profilePreview({version:1,preferences:await profile.backup()});uiState.importError=""}
        catch {uiState.importError="No valid settings backup available."}
        renderFull();return;
      case "settings-import-json":
        dialog.querySelector('[data-control="preferences-file"]')?.click();
        return;
      case "preferences-apply": {
        const changes = uiState.pendingImport?.changes ?? [];
        if (!changes.length) return;
        const batch = {};
        for (const {key, after} of changes) batch[key] = after;
        controller.batchSet(batch);
        uiState.pendingImport = null;
        uiState.importNotice = tSettings(currentLocale(), "importAppliedNotice");
        renderFull();
        return;
      }
      case "backup-create":
        if (onCreateBackup) await onCreateBackup();
        return;
      case "backup-restore":
        if (controller.getStatus().dirty) {
          requestClose();
          return;
        }
        closeNow({discard: false});
        if (onRestoreBackup) onRestoreBackup();
        return;
      case "account-signout":
        closeNow({discard: true});
        if (onSignOut) await onSignOut();
        return;
    }
  }

  function onClick(event) {
    if (event.target === dialog) {
      requestClose();
      return;
    }
    const btn = event.target.closest?.("[data-action]");
    if (btn && dialog.contains(btn)) {
      event.preventDefault();
      void handleAction(btn);
    }
  }

  function onInput(event) {
    const target = event.target;
    if (!target || !dialog.contains(target)) return;
    // Sync studio color picker <-> hex input live
    if (target.dataset.studioMode && target.dataset.studioToken) {
      const hex = normalizeHex(target.value);
      const sibling = dialog.querySelector(`[data-studio-hex-mode="${target.dataset.studioMode}"][data-studio-hex-token="${target.dataset.studioToken}"]`);
      if (sibling && hex) sibling.value = hex;
      return;
    }
    if (target.dataset.studioHexMode && target.dataset.studioHexToken) {
      const hex = normalizeHex(target.value.trim());
      const sibling = dialog.querySelector(`[data-studio-mode="${target.dataset.studioHexMode}"][data-studio-token="${target.dataset.studioHexToken}"]`);
      if (sibling && hex) sibling.value = hex;
      return;
    }
    handleControlChange(target, {isCommit: false});
  }

  function onChange(event) {
    const target = event.target;
    if (!target || !dialog.contains(target)) return;
    handleControlChange(target, {isCommit: true});
  }

  function onKeydown(event) {
    if (!dialog.open || !uiState.recordingShortcutAction) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      const prevAction = uiState.recordingShortcutAction;
      uiState.recordingShortcutAction = null;
      renderFull();
      dialog.querySelector(`[data-action="shortcut-record"][data-shortcut-action="${CSS.escape(prevAction)}"]`)?.focus();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (typeof event.key !== "string" || event.key.length !== 1 || event.key === " ") return;
    const key = event.key.toLowerCase();
    const targetAction = uiState.recordingShortcutAction;
    const next = structuredClone(controller.resolvedDraft().values.shortcutBindings ?? {});
    if (key === DEFAULT_SHORTCUT_BINDINGS[targetAction]) delete next[targetAction];
    else next[targetAction] = key;
    uiState.recordingShortcutAction = null;
    controller.setValue("shortcutBindings", next);
    renderFull();
    dialog.querySelector(`[data-action="shortcut-record"][data-shortcut-action="${CSS.escape(targetAction)}"]`)?.focus();
  }

  function onCancel(event) {
    event.preventDefault();
    requestClose();
  }

  const keyTarget = dialog.ownerDocument ?? globalThis.document ?? dialog;
  dialog.addEventListener("click", onClick);
  dialog.addEventListener("input", onInput);
  dialog.addEventListener("change", onChange);
  keyTarget.addEventListener("keydown", onKeydown, true);
  dialog.addEventListener("cancel", onCancel);

  return {
    controller,
    isOpen: () => Boolean(dialog.open),
    open({section = null, userSettings = null} = {}) {
      if (section) activeSection = section;
      searchQuery = "";
      saving = false;
      saveErrorMsg = "";
      confirmMode = null;
      uiState.editingThemeId = null;
      uiState.themeImportOpen = false;
      uiState.themeNotice = "";
      uiState.recordingShortcutAction = null;
      uiState.pendingImport = null;
      uiState.importError = "";
      uiState.importNotice = "";
      uiState.colorWarning = getColorWarning?.() || "";
      controller.open(profile ? {...(userSettings??getUserSettings?.()),...profile.goals} : userSettings);
      renderFull(true);
      if (!dialog.open) dialog.showModal();
    },
    setColorWarning(message = "") {
      uiState.colorWarning = String(message || "");
      const colorWarnEl = dialog.querySelector("[data-color-warning]");
      if (colorWarnEl) {
        colorWarnEl.textContent = uiState.colorWarning;
        colorWarnEl.hidden = !uiState.colorWarning;
      }
    },
    refreshExternal(userSettings = null) {
      if (!dialog.open) return;
      if (controller.getStatus().dirty) return;
      controller.refreshBase(userSettings);
      renderFull();
    },
    close: () => requestClose(),
    dispose() {
      dialog.removeEventListener("click", onClick);
      dialog.removeEventListener("input", onInput);
      dialog.removeEventListener("change", onChange);
      keyTarget.removeEventListener("keydown", onKeydown, true);
      dialog.removeEventListener("cancel", onCancel);
    },
  };
}
