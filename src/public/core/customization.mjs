import {fonts} from "../../shared/settings-registry.mjs";
import {normalizeHex, ensureReadableColor, deriveAccentTokens, mixHex} from "../../shared/color-contrast.mjs";
import {basePalette, resolveThemeTokens} from "../../shared/theme-packs.mjs";
import {parseCustomCssTokens} from "../../shared/custom-css.mjs";
import {getEffectiveSettings, safeModeEnabled} from "./preferences.mjs";

const cssName = key => "--" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());

function hasManualColorOverride(v) {
  return Boolean(
    normalizeHex(v.accentHex)
    || normalizeHex(v.bgHex)
    || normalizeHex(v.fgHex)
    || normalizeHex(v.mutedHex),
  );
}

export function installCustomization({
  root = document.documentElement,
  product = "focus",
  getSettings = () => getEffectiveSettings().values,
  onWarning = () => {},
} = {}) {
  const applied = new Map();
  let draft;

  function syncCustomCss(cssText) {
    const doc = root?.ownerDocument ?? globalThis.document;
    if (!doc?.head?.appendChild) return;
    let style = doc.getElementById("focus-custom-tokens");
    if (!cssText) {
      if (style) style.textContent = "";
      return;
    }
    if (!style) {
      style = doc.createElement("style");
      style.id = "focus-custom-tokens";
      doc.head.appendChild(style);
    }
    style.textContent = cssText;
  }

  function clear() {
    for (const [name, original] of applied) {
      if (original) root.style.setProperty(name, original);
      else root.style.removeProperty(name);
    }
    applied.clear();
    syncCustomCss("");
    if (root?.dataset) {
      for (const key of ["density", "radius", "motion", "width", "glass", "privacy", "heatmap"]) {
        delete root.dataset[key];
      }
    }
  }

  function set(key, value) {
    const name = key.startsWith("--") ? key : cssName(key);
    if (!applied.has(name)) applied.set(name, root.style.getPropertyValue?.(name));
    root.style.setProperty(name, String(value));
  }

  function applyOddSubjectPalette(colors, palette, mode) {
    const panel = colors.panel || palette.panel;
    const canvas = colors.canvas || palette.canvas;
    const raised = colors.raised || palette.raised;
    const chrome = colors.chrome || palette.chrome;
    const ink = colors.ink || palette.ink;
    const muted = colors.muted || palette.muted;
    const line = colors.line || palette.line;
    const controlLine = colors.controlLine || palette.controlLine;
    const accent = colors.accent || palette.accent;
    const accentHover = colors.accentHover || palette.accentHover;
    const accentInk = colors.accentInk || palette.accentInk;
    const accentTint = colors.accentTint || palette.accentTint;
    const danger = colors.danger || palette.danger;

    const mapping = {
      paper: panel,
      paperStrong: canvas,
      surfaceInput: raised,
      surfaceRaised: mixHex(panel, ink, mode === "dark" ? 0.08 : 0.04),
      surfaceRaisedStrong: mixHex(panel, ink, mode === "dark" ? 0.14 : 0.08),
      surfaceSelected: accentTint,
      surfaceHighlight: raised,
      headerSurface: chrome,
      headerSurfaceAlt: chrome,
      headerText: ink,
      headerTextSubtle: muted,
      headerTextAccent: accent,
      headerBorder: line,
      headerControlSurface: accentTint,
      headerControlBorder: line,
      textMain: ink,
      ink900: ink,
      textSubtle: muted,
      line,
      lineFaint: line,
      controlBorder: controlLine,
      accentMain: accent,
      accentHover,
      textAccent: accent,
      focusRing: accent,
      buttonStrongText: accentInk,
      buttonQuietText: ink,
      textDanger: danger,
    };
    for (const [k, val] of Object.entries(mapping)) {
      if (normalizeHex(val)) set(k, val);
    }
  }

  function apply(settings = getSettings(), {safeMode = safeModeEnabled()} = {}) {
    clear();
    if (safeMode || !root?.style?.setProperty) return;
    const mode = root.dataset.resolvedMode === "dark" ? "dark" : "light";
    const modeOverrides = settings[mode + "Overrides"] ?? {};
    const v = settings.separateModeThemes
      ? {...settings, accentHex: "", bgHex: "", fgHex: "", mutedHex: "", ...modeOverrides}
      : settings;

    let id = (v.separateModeThemes && v[mode + "ThemeId"]) || v.themeId || "";
    const isOddCustom = product === "odd-subject" && v.oddThemeMode === "custom";
    if (isOddCustom) {
      id = v.oddThemeId || "";
    }

    const manualColor = hasManualColorOverride(v);
    const hasContrastAdjust = Boolean(v.contrast && v.contrast !== 100);
    // Preserve Odd Subject classic palette when following defaults with no theme/color customization.
    const shouldApplyColors = product !== "odd-subject" || Boolean(id) || manualColor || hasContrastAdjust;

    const warnings = [];
    if (shouldApplyColors) {
      const palette = id ? resolveThemeTokens(id, mode, v.customThemes) : basePalette[mode];
      const colors = id ? {...palette} : {};
      const bg = normalizeHex(v.bgHex);
      if (bg) Object.assign(colors, {canvas: bg, panel: bg, raised: bg, chrome: bg});
      const panel = bg || palette.panel;
      const accent = normalizeHex(v.accentHex);
      if (accent) Object.assign(colors, deriveAccentTokens(accent, mode, panel));
      for (const [key, hex] of [["ink", v.fgHex], ["muted", v.mutedHex], ["accent", v.accentHex]]) {
        const color = normalizeHex(hex) || colors[key] || palette[key] || resolveThemeTokens(root.dataset.accent, mode).accent;
        const result = ensureReadableColor(color, panel);
        if (result.adjusted) warnings.push("Low contrast for " + key);
        if (result.adjusted && v.autoAdjustContrast) {
          if (key === "accent") Object.assign(colors, deriveAccentTokens(result.hex, mode, panel));
          else colors[key] = result.hex;
        } else if (normalizeHex(hex)) {
          colors[key] = color;
        }
      }
      if (hasContrastAdjust) {
        for (const key of ["line", "controlLine", "muted"]) {
          colors[key] = mixHex(
            colors[key] || palette[key],
            v.contrast > 100 ? (colors.ink || palette.ink) : panel,
            Math.min(0.3, Math.abs(v.contrast - 100) / 100),
          );
        }
      }
      for (const [key, value] of Object.entries(colors)) {
        if (normalizeHex(value)) set(key, value);
      }
      if (product === "odd-subject") {
        const fallbackPalette = id
          ? palette
          : {...basePalette[mode], ...resolveThemeTokens(root.dataset.accent || "spruce", mode)};
        applyOddSubjectPalette(colors, fallbackPalette, mode);
      }
    }

    for (const [key, value] of Object.entries({
      density: v.density,
      radius: v.radius,
      motion: v.reduceMotion,
      width: v.contentWidth,
    })) {
      if (value) root.dataset[key] = value;
    }
    for (const [key, name] of [["ui", "fontBody"], ["content", "contentFont"], ["timer", "timerFont"]]) {
      const font = v[key + "Font"];
      const scale = v[key + "FontScale"];
      if (Object.hasOwn(fonts, font) && fonts[font]) set(name, fonts[font]);
      if (scale && scale !== 100) set(key + "Scale", scale / 100);
    }
    if (v.glassOpacity < 100) {
      root.dataset.glass = "on";
      set("glassOpacity", v.glassOpacity / 100);
    }
    if (v.privacyMode) root.dataset.privacy = "on";
    if (v.heatmapPalette && v.heatmapPalette !== "accent") root.dataset.heatmap = v.heatmapPalette;
    if (v.customCss) {
      const parsed = parseCustomCssTokens(v.customCss);
      syncCustomCss(parsed.cssText);
      // Apply validated tokens inline after theme/font/scale tokens so customCss overrides them instead of losing to inline specificity.
      for (const [name, value] of Object.entries(parsed.tokens)) {
        set(name, value);
      }
      if (parsed.errors.length) {
        warnings.push(`Custom style tokens: ${parsed.errors[0].message} (line ${parsed.errors[0].line})`);
      }
    }
    onWarning(warnings.join(" · "));
  }

  apply();
  return {
    apply,
    preview(partial) {
      draft = partial;
      apply({...getSettings(), ...partial});
    },
    refresh() {
      apply({...getSettings(), ...draft});
    },
    clearPreview() {
      draft = null;
      apply();
    },
    dispose: clear,
  };
}
